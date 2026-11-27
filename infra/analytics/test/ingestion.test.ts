import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { banc, collecteur, ev, ingerer, ingererBrut, jourSite, poser, postgresDisponible, sqlIngerer, uuid, visiteur, type Banc } from "./banc";

describe.skipIf(!postgresDisponible)("ingestion : une fois, et confirmée", () => {
  let b: Banc;
  beforeAll(() => { b = banc(); });
  afterAll(() => b?.arreter());
  const lignes = (id: string) => Number(b.sql(`select count(*) from analytics.evenement where id = '${id}'`));
  const rejets = (motif: string) => Number(b.sql(`select coalesce(sum(nombre), 0) from analytics.rejet where motif = '${motif}'`));

  it("réponse perdue puis renvoi : une seule page vue", () => {
    const id = uuid();
    expect(ingerer(b, { id })).toBe("ecrit");          // écriture réussie, la réponse se perd
    expect(ingerer(b, { id })).toBe("deja_recu");      // le script renvoie le même identifiant
    expect(lignes(id)).toBe(1);
  });

  it("renvoi après minuit : une seule page vue, comptée le premier jour", () => {
    const id = uuid();
    // Premier envoi reçu hier à 23:59:59 UTC (autre partition), renvoi maintenant.
    b.sql(`insert into analytics.evenement (id, site_id, client_id, recu_le, jour_site, visiteur, type, hote, chemin)
           values ('${id}', 'site-a', 'client-a', date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' - interval '1 second',
                   ((now() at time zone 'UTC')::date - 1), decode('${visiteur(7)}', 'hex'), 1, 'exemple-a.test', '/')`);
    expect(ingerer(b, { id })).toBe("deja_recu");
    expect(lignes(id)).toBe(1);
    expect(b.sql(`select jour_site = (now() at time zone 'UTC')::date - 1 from analytics.evenement where id = '${id}'`)).toBe("t");
  });

  it("vingt envois simultanés du même événement : une seule ligne", async () => {
    const id = uuid();
    const requete = sqlIngerer(ev(b, { id }));
    const r = await Promise.all(Array.from({ length: 20 }, () => b.sqlAsync(requete, collecteur)));
    expect(r.filter((x) => x === "ecrit")).toHaveLength(1);
    expect(r.filter((x) => x === "deja_recu")).toHaveLength(19);
    expect(lignes(id)).toBe(1);
  });

  it("le même identifiant sur deux sites reste deux événements", () => {
    const id = uuid();
    expect(ingerer(b, { id })).toBe("ecrit");
    expect(ingerer(b, { id, cle: "clebbbbbbbbbbbbbbbbb", hote: "exemple-b.test", jour_site: jourSite(b, "site-b"), consentement: true })).toBe("ecrit");
    expect(lignes(id)).toBe(2);
  });

  it("clé inconnue, site inactif, domaine non déclaré : refusés et comptés", () => {
    const avant = [rejets("cle_inconnue"), rejets("domaine_non_declare"), rejets("site_inactif")];
    expect(ingerer(b, { cle: "cleinconnue000000000" })).toBe("rejet:cle_inconnue");
    expect(ingerer(b, { hote: "autre-site.test" })).toBe("rejet:domaine_non_declare");
    expect(ingerer(b, { hote: "fauxexemple-a.test" })).toBe("rejet:domaine_non_declare");
    expect(ingerer(b, { hote: "www.exemple-a.test" })).toBe("ecrit");   // sous-domaine du domaine déclaré
    b.sql("update analytics.sites set actif = false where site_id = 'site-a'");
    expect(ingerer(b, {})).toBe("rejet:site_inactif");
    b.sql("update analytics.sites set actif = true where site_id = 'site-a'");
    expect([rejets("cle_inconnue"), rejets("domaine_non_declare"), rejets("site_inactif")]).toEqual([avant[0]! + 1, avant[1]! + 2, avant[2]! + 1]);
  });

  it("événement mal formé ou jour incohérent : refusé, aucune ligne", () => {
    const n = Number(b.sql("select count(*) from analytics.evenement"));
    expect(ingererBrut(b, { ...ev(b, {}), id: "pas-un-uuid" })).toBe("rejet:invalide");
    expect(ingererBrut(b, { ...ev(b, {}), visiteur: "abcd" })).toBe("rejet:invalide");
    expect(ingererBrut(b, { ...ev(b, {}), chemin: "/" + "x".repeat(600) })).toBe("rejet:invalide");
    expect(ingererBrut(b, { ...ev(b, {}), type: 2 })).toBe("rejet:invalide");            // événement sans nom
    expect(ingererBrut(b, { ...ev(b, {}), type: 9 })).toBe("rejet:invalide");
    expect(ingerer(b, { jour_site: "2020-01-01" })).toBe("rejet:jour_incoherent");
    expect(Number(b.sql("select count(*) from analytics.evenement"))).toBe(n);
  });

  it("mode essentiel : campagne, propriétés et signal de départ refusés, rien en base", () => {
    const a2 = { cle: "clea2aaaaaaaaaaaaaaa", hote: "exemple-a2.test", jour_site: jourSite(b, "site-a2") };
    expect(ingerer(b, { ...a2, utm_source: "lettre" })).toBe("rejet:incompatible_mode");
    expect(ingerer(b, { ...a2, type: 2, nom: "achat", proprietes: { plan: "pro" } })).toBe("rejet:incompatible_mode");
    expect(ingererBrut(b, { ...ev(b, a2), utm_campaign: "noel" })).toBe("rejet:incompatible_mode");
    expect(ingerer(b, { ...a2, type: 3 })).toBe("rejet:incompatible_mode");
    expect(ingerer(b, { ...a2 })).toBe("ecrit");
    expect(ingerer(b, { ...a2, type: 2, nom: "achat" })).toBe("ecrit");                  // nom seul : permis
    expect(b.sql(`select count(*) from analytics.evenement where site_id = 'site-a2'
      and (utm_source is not null or utm_medium is not null or utm_campaign is not null or utm_content is not null
           or utm_term is not null or parametre_source is not null or proprietes is not null)`)).toBe("0");
  });

  it("mode avancé avec consentement requis : refus sans consentement, écriture avec", () => {
    const sb = { cle: "clebbbbbbbbbbbbbbbbb", hote: "exemple-b.test", jour_site: jourSite(b, "site-b") };
    const n = Number(b.sql("select count(*) from analytics.evenement where site_id = 'site-b'"));
    expect(ingerer(b, { ...sb })).toBe("rejet:sans_consentement");
    expect(ingerer(b, { ...sb, consentement: false })).toBe("rejet:sans_consentement");
    expect(Number(b.sql("select count(*) from analytics.evenement where site_id = 'site-b'"))).toBe(n);
    expect(ingerer(b, { ...sb, consentement: true, utm_source: "lettre", proprietes: { plan: "pro" }, type: 2, nom: "achat" })).toBe("ecrit");
  });

  it("le premier événement vérifie le script et marque le jour à calculer", () => {
    b.sql("update analytics.sites set script_verifie_le = null, dernier_evenement_le = null where site_id = 'site-a'; delete from analytics.a_calculer");
    expect(b.sql("select statut_script from public.ana_sites_v1 where site_id = 'site-a'", { role: "postgres" })).toBe("en_attente");
    expect(ingerer(b, {})).toBe("ecrit");
    expect(b.sql("select script_verifie_le is not null and dernier_evenement_le is not null from analytics.sites where site_id = 'site-a'")).toBe("t");
    expect(b.sql("select count(*) from analytics.a_calculer where site_id = 'site-a'")).toBe("1");
  });

  it("le sel : stable dans la journée, hors fenêtre refusé, purgé après échéance", () => {
    const s1 = b.sql("select encode(analytics.sel_du_jour((now() at time zone 'UTC')::date), 'hex')", collecteur);
    expect(s1).toMatch(/^[0-9a-f]{64}$/);
    expect(b.sql("select encode(analytics.sel_du_jour((now() at time zone 'UTC')::date), 'hex')", collecteur)).toBe(s1);
    expect(() => b.sql("select analytics.sel_du_jour((now() at time zone 'UTC')::date - 5)", collecteur)).toThrow();
    b.sql("insert into analytics.sel values ((now() at time zone 'UTC')::date - 4, sha256('x')), ((now() at time zone 'UTC')::date - 9, sha256('y'))");
    expect(b.sql("select analytics.purger_sels()")).toBe("2");
    expect(b.sql("select count(*) from analytics.sel where (jour + 3)::timestamp + interval '12 hours' <= (now() at time zone 'UTC')")).toBe("0");
    expect(b.sql("select count(*) from analytics.sel")).toBe("1");
  });

  it("aucune colonne ne peut porter une adresse IP ni un agent utilisateur", () => {
    expect(b.sql("select count(*) from information_schema.columns where table_schema = 'analytics' and (column_name ~* '(^|_)ip($|_)' or column_name ~* 'agent|adresse') and data_type <> 'boolean'")).toBe("0");
    expect(b.sql("select count(*) from information_schema.columns where table_schema = 'analytics' and data_type in ('inet', 'cidr')")).toBe("0");
    void poser;
  });
});

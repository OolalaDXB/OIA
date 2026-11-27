import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { banc, collecteur, ev, ingerer, jourSite, poser, postgresDisponible, sqlIngerer, visiteur, type Banc } from "./banc";

const J = "2026-11-10", J1 = "2026-11-11";
const total = (b: Banc, site: string, jour: string) =>
  b.sql(`select visiteurs || '|' || visites || '|' || pages_vues || '|' || rebonds || '|' || duree_s from analytics.daily where site_id = '${site}' and jour = '${jour}' and dimension = 'total' and provenance = 'oia_analytics'`);
const dim = (b: Banc, site: string, jour: string, d: string) =>
  b.sql(`select string_agg(cle || '=' || coalesce(visites::text, '') || '/' || coalesce(pages_vues::text, occurrences::text, ''), ' ' order by cle) from analytics.daily where site_id = '${site}' and jour = '${jour}' and dimension = '${d}'`);

describe.skipIf(!postgresDisponible)("moteur : métriques aux valeurs calculées à la main", () => {
  let b: Banc;
  beforeAll(() => {
    b = banc();
    // Site à Paris (UTC+1 en novembre). Heures données en UTC ; heure de Paris en commentaire.
    poser(b, "site-a", [
      { v: 1, a: `${J} 09:00:00+00`, chemin: "/a", ref: "chatgpt.com" },                 // 10:00  v1 : 3 pages, 600 s
      { v: 1, a: `${J} 09:05:00+00`, chemin: "/b" },
      { v: 1, a: `${J} 09:10:00+00`, chemin: "/c" },
      { v: 2, a: `${J} 10:00:00+00`, chemin: "/a", utm: "chatgpt" },                      // 11:00  v2 : rebond, source déclarée
      { v: 3, a: `${J} 11:00:00+00`, chemin: "/a", ref: "google.com", pays: "BE" },      // 12:00  v3 : rebond
      { v: 3, a: `${J} 11:31:00+00`, chemin: "/b", pays: "BE" },                          // 12:31  v3 : 31 min plus tard = autre visite
      { v: 4, a: `${J} 12:00:00+00`, chemin: "/a", appareil: "mobile" },                  // 13:00  v4 : 1 page + 1 événement
      { v: 4, a: `${J} 12:01:00+00`, chemin: "/a", type: 2, nom: "inscription", appareil: "mobile" },
      { v: 5, a: `${J} 22:50:00+00`, chemin: "/a" },                                      // 23:50  v5 : dernière page du jour
      { v: 6, a: `${J} 23:05:00+00`, chemin: "/b" },                                      // 00:05 le lendemain à Paris : autre jour, autre identifiant
    ]);
    b.sql(`select analytics.recalculer('site-a', '${J}', '${J1}')`);
  });
  afterAll(() => b?.arreter());

  it("totaux du jour : 5 visiteurs, 6 visites, 8 pages vues, 4 rebonds, 660 s", () => {
    expect(total(b, "site-a", J)).toBe("5|6|8|4|660");
  });
  it("une navigation à cheval sur minuit compte deux visites, sur deux jours", () => {
    expect(total(b, "site-a", J1)).toBe("1|1|1|1|0");
    expect(b.sql(`select count(*) from analytics.session where site_id = 'site-a' and debut < timestamptz '${J} 23:00:00+00' and fin >= timestamptz '${J} 23:00:00+00'`)).toBe("0");
  });
  it("visite simple : entrée, sortie, durée", () => {
    expect(b.sql(`select page_entree || '>' || page_sortie || ' ' || pages_vues || ' ' || duree_s || ' ' || rebond from analytics.session where visiteur = decode('${visiteur(1)}', 'hex')`)).toBe("/a>/c 3 600 false");
  });
  it("retour après 31 minutes : deux visites ; un événement personnalisé annule le rebond", () => {
    expect(b.sql(`select count(*) || ' ' || bool_and(rebond) from analytics.session where visiteur = decode('${visiteur(3)}', 'hex')`)).toBe("2 true");
    expect(b.sql(`select pages_vues || ' ' || evenements || ' ' || rebond || ' ' || duree_s from analytics.session where visiteur = decode('${visiteur(4)}', 'hex')`)).toBe("1 1 false 60");
  });
  it("ventilations : pages, entrées, sorties, pays, appareil, événements", () => {
    expect(dim(b, "site-a", J, "page")).toBe("/a=5/5 /b=2/2 /c=1/1");
    expect(dim(b, "site-a", J, "page_entree")).toBe("/a=5/7 /b=1/1");                            // /a : v1 (3 pages), v2, v3, v4, v5
    expect(dim(b, "site-a", J, "page_sortie")).toBe("/a=4/4 /b=1/1 /c=1/3");
    expect(dim(b, "site-a", J, "pays")).toBe("BE=2/2 FR=4/6");
    expect(dim(b, "site-a", J, "appareil")).toBe("mobile=1/1 ordinateur=5/7");
    expect(dim(b, "site-a", J, "evenement")).toBe("inscription=1/1");
  });
  it("référent observé et campagne déclarée restent séparés", () => {
    expect(dim(b, "site-a", J, "referent")).toBe("(aucun)=4/4 chatgpt.com=1/3 google.com=1/1");
    expect(dim(b, "site-a", J, "utm_source")).toBe("chatgpt=1/1");
    expect(b.sql(`select referent_hote is null and utm_source = 'chatgpt' from analytics.session where visiteur = decode('${visiteur(2)}', 'hex')`)).toBe("t");
  });
  it("le fuseau du site décide du jour : même instant, autre jour pour un site en UTC", () => {
    poser(b, "site-b", [{ v: 6, a: `${J} 23:05:00+00`, chemin: "/b" }], "UTC");
    b.sql(`select analytics.recalculer('site-b', '${J}', '${J1}')`);
    expect(total(b, "site-b", J)).toBe("1|1|1|1|0");
    expect(total(b, "site-b", J1)).toBe("");
  });
  it("double calcul : aucune ligne en plus, aucune valeur changée", () => {
    const avant = b.sql("select md5(string_agg(d::text, '|' order by site_id, jour, dimension, cle)) from (select site_id, jour, dimension, cle, visiteurs, visites, pages_vues, rebonds, duree_s, occurrences from analytics.daily) d");
    const s = b.sql("select md5(string_agg(s::text, '|' order by session_id)) from analytics.session s");
    expect(b.sql(`select sum(sessions_ecrites) from analytics.calculer_jour('site-a', '${J}')`)).toBe("0");
    expect(b.sql("select md5(string_agg(d::text, '|' order by site_id, jour, dimension, cle)) from (select site_id, jour, dimension, cle, visiteurs, visites, pages_vues, rebonds, duree_s, occurrences from analytics.daily) d")).toBe(avant);
    expect(b.sql("select md5(string_agg(s::text, '|' order by session_id)) from analytics.session s")).toBe(s);
  });
  it("événement tardif qui fusionne deux visites : la session obsolète est supprimée", () => {
    poser(b, "site-a", [{ v: 3, a: `${J} 11:15:00+00`, chemin: "/z", pays: "BE" }]);       // entre 12:00 et 12:31
    b.sql(`select analytics.calculer_jour('site-a', '${J}')`);
    expect(b.sql(`select count(*) || ' ' || max(pages_vues) || ' ' || max(duree_s) from analytics.session where visiteur = decode('${visiteur(3)}', 'hex')`)).toBe("1 3 1860");
    expect(total(b, "site-a", J)).toBe("5|5|9|2|2520");                                    // rebonds restants : v2 et v5
    expect(b.sql(`select count(*) from analytics.session where site_id = 'site-a' and jour = '${J}'`)).toBe("5");
  });
  it("identifiant au volume anormal : écarté du calcul et compté", () => {
    b.sql("update analytics.parametre set valeur = 3 where cle = 'plafond_evenements_visiteur_jour'");
    b.sql(`select analytics.calculer_jour('site-a', '${J}')`);
    expect(total(b, "site-a", J)).toBe("5|5|9|2|2520");                                    // personne ne dépasse 3 événements : rien n'est écarté
    b.sql("update analytics.parametre set valeur = 2 where cle = 'plafond_evenements_visiteur_jour'");
    b.sql(`select analytics.calculer_jour('site-a', '${J}')`);
    expect(b.sql(`select nombre from analytics.rejet where site_id = 'site-a' and jour = '${J}' and motif = 'volume_anormal'`)).toBe("2");   // v1 et v3 (3 événements chacun)
    expect(total(b, "site-a", J)).toBe("3|3|3|2|60");                                      // restent v2, v4, v5
    b.sql("update analytics.parametre set valeur = 2000 where cle = 'plafond_evenements_visiteur_jour'");
    b.sql(`select analytics.calculer_jour('site-a', '${J}')`);
    expect(b.sql(`select count(*) from analytics.rejet where motif = 'volume_anormal'`)).toBe("0");
    expect(total(b, "site-a", J)).toBe("5|5|9|2|2520");
  });
});

describe.skipIf(!postgresDisponible)("moteur : concurrence avec l'ingestion", () => {
  let b: Banc;
  beforeAll(() => { b = banc(); });
  afterAll(() => b?.arreter());

  it("un événement reçu pendant un recalcul est pris au passage suivant, sur 40 répétitions", async () => {
    const jour = jourSite(b);
    let envoyes = 0;
    for (let i = 0; i < 40; i++) {
      expect(ingerer(b, { visiteur: visiteur(1000 + envoyes++) })).toBe("ecrit");           // la marque existe déjà
      const pendant = sqlIngerer(ev(b, { visiteur: visiteur(1000 + envoyes++) }));
      const [, r] = await Promise.all([b.sqlAsync("call analytics.calculer()"), b.sqlAsync(pendant, collecteur)]);
      expect(r).toBe("ecrit");
      // Invariant : tout événement validé est déjà compté, ou son jour est encore marqué à calculer.
      const comptes = Number(b.sql(`select coalesce((select pages_vues from analytics.daily where site_id = 'site-a' and jour = '${jour}' and dimension = 'total'), 0)`));
      const marque = b.sql(`select count(*) from analytics.a_calculer where site_id = 'site-a' and jour = '${jour}'`) === "1";
      expect(comptes === envoyes || marque, `répétition ${i} : ${comptes}/${envoyes}, marque ${marque}`).toBe(true);
    }
    b.sql("call analytics.calculer()");
    expect(b.sql(`select pages_vues from analytics.daily where site_id = 'site-a' and jour = '${jour}' and dimension = 'total'`)).toBe(String(envoyes));
    expect(b.sql("select count(*) from analytics.a_calculer")).toBe("0");
  });

  it("deux passages lancés ensemble ne se chevauchent pas et ne perdent rien", async () => {
    for (let i = 0; i < 20; i++) ingerer(b, { visiteur: visiteur(5000 + i) });
    await Promise.all([b.sqlAsync("call analytics.calculer()"), b.sqlAsync("call analytics.calculer()"), b.sqlAsync("call analytics.calculer()")]);
    b.sql("call analytics.calculer()");
    expect(b.sql("select pages_vues from analytics.daily where site_id = 'site-a' and dimension = 'total'")).toBe("100");
    expect(b.sql("select count(*) from analytics.passage where erreur is not null")).toBe("0");
  });

  it("un site sans événement nouveau ne coûte aucun calcul", () => {
    b.sql("call analytics.calculer()");
    expect(b.sql("select couples from analytics.passage order by id desc limit 1")).toBe("0");
  });
});

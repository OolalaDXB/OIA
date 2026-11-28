import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { banc, erreur, humain, poser, postgresDisponible, U, type Banc } from "./banc";

const J = "2026-11-10", J1 = "2026-11-11", J2 = "2026-11-12";
const A = humain(U.membreA);
/** n visites d'une page, à des heures distinctes, visiteurs numérotés à partir de v0. */
const visites = (n: number, v0: number, jour: string, o: { pays?: string; appareil?: string; ref?: string; utm?: string } = {}) =>
  Array.from({ length: n }, (_, i) => ({ v: v0 + i, a: `${jour} ${String(8 + (i % 10)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}:00+00`, chemin: "/", ...o }));

describe.skipIf(!postgresDisponible)("lecture : agrégats, arrondis et faibles effectifs", () => {
  let b: Banc;
  const un = (q: string, opts = A) => b.sql(q, opts);
  beforeAll(() => {
    b = banc();
    // site-a (avancé) : jour J = 23 FR sur ordinateur (dont 6 venus de chatgpt.com, 5 déclarant utm_source=chatgpt),
    // 6 BE sur ordinateur, 1 IS sur mobile (la visite à ne jamais isoler). Jour J1 = 4 IS sur mobile.
    poser(b, "site-a", [
      ...visites(6, 100, J, { ref: "chatgpt.com" }), ...visites(5, 200, J, { utm: "chatgpt" }), ...visites(12, 300, J),
      ...visites(6, 400, J, { pays: "BE" }), ...visites(1, 500, J, { pays: "IS", appareil: "mobile" }),
      ...visites(4, 600, J1, { pays: "IS", appareil: "mobile" }),
    ]);
    // site-a2 (essentiel) : 23 visites le jour J, 4 le jour J1.
    poser(b, "site-a2", [...visites(23, 700, J), ...visites(4, 800, J1)]);
    b.sql(`select analytics.recalculer('site-a', '${J}', '${J1}'), analytics.recalculer('site-a2', '${J}', '${J1}');
           update analytics.sites set bascule_le = '${J}' where site_id in ('site-a', 'site-a2')`);
  });
  afterAll(() => b?.arreter());

  it("mode avancé, sans filtre : valeurs exactes", () => {
    expect(un(`select visiteurs_quotidiens_cumules || '|' || visites || '|' || pages_vues || '|' || taux_rebond || '|' || jours_mesures || '|' || arrondi from public.ana_synthese_v1('site-a', '${J}', '${J1}')`)).toBe("34|34|34|1.000|2|false");
  });
  it("mode essentiel : toute valeur rendue est arrondie à la dizaine", () => {
    expect(un(`select visites || '|' || pages_vues || '|' || arrondi from public.ana_synthese_v1('site-a2', '${J}', '${J}')`)).toBe("20|20|true");
    expect(un(`select visites from public.ana_synthese_v1('site-a2', '${J}', '${J1}')`)).toBe("30");               // 27 → 30
    expect(un(`select string_agg(jour || '=' || visites, ' ' order by jour) from public.ana_serie_v1('site-a2', '${J}', '${J1}')`)).toBe(`${J}=20 ${J1}=0`);
    expect(un(`select string_agg(cle || '=' || visites, ' ') from public.ana_ventilation_v1('site-a2', '${J}', '${J1}', 'pays')`)).toBe("FR=30");
    const valeurs = un(`select string_agg(v::text, ',') from (
      select unnest(array[visiteurs_quotidiens_cumules, visites, pages_vues]) v from public.ana_synthese_v1('site-a2', '${J}', '${J1}')
      union all select unnest(array[visiteurs, visites, pages_vues]) from public.ana_serie_v1('site-a2', '${J}', '${J1}')
      union all select unnest(array[visiteurs, visites, pages_vues]) from public.ana_ventilation_v1('site-a2', '${J}', '${J1}', 'page')) x where v is not null`).split(",").map(Number);
    expect(valeurs.filter((v) => v % 10 !== 0)).toEqual([]);
  });
  it("ventilation : les clés sous le seuil disparaissent, sans regroupement révélateur", () => {
    expect(un(`select string_agg(cle || '=' || visites, ' ' order by cle) from public.ana_ventilation_v1('site-a', '${J}', '${J}', 'pays')`)).toBe("BE=5 FR=25");
    expect(un(`select string_agg(cle || '=' || visites, ' ' order by cle) from public.ana_ventilation_v1('site-a', '${J}', '${J1}', 'pays')`)).toBe("BE=5 FR=25 IS=5");
  });

  describe("attaques par comparaison : la visite unique venue d'Islande n'est jamais isolée", () => {
    const filtrer = (du: string, au: string, f: string) => un(`select disponible || '|' || coalesce(raison, '') || '|' || coalesce(visites::text, '') from public.ana_filtrer_v1('site-a', '${du}', '${au}', '${f}')`);
    it("filtre direct sur la cellule : effectif trop faible", () => {
      expect(filtrer(J, J, '{"pays":"IS"}')).toBe("false|effectif trop faible|");
      expect(filtrer(J, J, '{"pays":"IS","appareil":"mobile"}')).toBe("false|effectif trop faible|");
      expect(filtrer(J, J, '{"appareil":"mobile"}')).toBe("false|effectif trop faible|");
    });
    it("attaque 1, filtre et son complément : le complément d'une petite cellule est refusé lui aussi", () => {
      expect(filtrer(J, J, '{"appareil":"ordinateur"}')).toBe("false|effectif trop faible|");       // 29 sur 30 : révélerait 1
      expect(filtrer(J, J, '{"pays":"FR"}')).toBe("true||25");                                       // 23, complément 7 : rendu arrondi
    });
    it("attaque 2, total moins total filtré : la différence ne redonne pas l'effectif réel", () => {
      const total = Number(un(`select visites from public.ana_synthese_v1('site-a', '${J}', '${J}')`));
      const fr = Number(filtrer(J, J, '{"pays":"FR"}').split("|")[2]);
      const be = Number(filtrer(J, J, '{"pays":"BE"}').split("|")[2]);
      expect([total, fr, be]).toEqual([30, 25, 5]);
      expect(total - fr - be).not.toBe(1);                                                           // vrai reste : 1 (l'Islande)
    });
    it("attaque 3, période moins période amputée d'un jour : aucune soustraction exacte possible", () => {
      const deux = filtrer(J, J1, '{"pays":"IS"}');                                                 // 5 visites sur deux jours
      const seul = filtrer(J1, J1, '{"pays":"IS"}');                                                // 4 : refusé
      expect(deux).toBe("true||5");
      expect(seul).toBe("false|effectif trop faible|");
      expect(filtrer(J, J, '{"pays":"IS"}')).toBe("false|effectif trop faible|");
    });
    it("tout résultat filtré est un multiple du seuil", () => {
      for (const f of ['{"pays":"FR"}', '{"pays":"BE"}', '{"pays":"FR","appareil":"ordinateur"}', '{"referent_hote":"chatgpt.com"}', '{"utm_source":"chatgpt"}']) {
        const r = filtrer(J, J1, f).split("|");
        if (r[0] === "true") expect(Number(r[2]) % 5, f).toBe(0);
      }
    });
  });

  it("aucune fonction ni vue de contrat ne rend d'identifiant de visiteur ni de ligne de visite", () => {
    expect(b.sql(`select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname like 'ana\\_%' and pg_get_function_result(p.oid) ~* 'visiteur bytea|session_id|setof analytics\\.(session|evenement)'`)).toBe("0");
    expect(b.sql(`select count(*) from information_schema.columns where table_schema = 'public' and table_name like 'ana\\_%' and column_name in ('visiteur', 'session_id')`)).toBe("0");
    expect(b.sql("select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'ana\\_%'")).toBe("12");
  });

  it("filtre inconnu ou mal formé : refusé ; pas d'injection par la valeur", () => {
    expect(erreur(b, `select * from public.ana_filtrer_v1('site-a', '${J}', '${J}', '{"visiteur":"x"}')`, A)).toMatch(/filtre inconnu/);
    expect(erreur(b, `select * from public.ana_filtrer_v1('site-a', '${J}', '${J}', '{"session_id":"x"}')`, A)).toMatch(/filtre inconnu/);
    expect(erreur(b, `select * from public.ana_filtrer_v1('site-a', '${J}', '${J}', '{}')`, A)).toMatch(/au moins un filtre/);
    expect(erreur(b, `select * from public.ana_filtrer_v1('site-a', '${J}', '${J}', '{"pays":{"x":1}}')`, A)).toMatch(/texte/);
    expect(erreur(b, `select * from public.ana_ventilation_v1('site-a', '${J}', '${J}', 'visiteur')`, A)).toMatch(/dimension inconnue/);
  });

  it("intégrations (Visibility, SEO Command, Shyrka) : limitées en mode essentiel aux fonctions marquées", () => {
    expect(un(`select visites from public.ana_synthese_v1('site-a2', '${J}', '${J}', 'integration')`)).toBe("20");
    expect(erreur(b, `select * from public.ana_filtrer_v1('site-a2', '${J}', '${J}', '{"pays":"FR"}', 'integration')`, A)).toMatch(/non ouverte aux intégrations/);
    expect(erreur(b, `select * from public.ana_filtrer_v1('site-a', '${J}', '${J}', '{"pays":"FR"}', 'integration')`, A)).toBeNull();
    expect(erreur(b, `select * from public.ana_synthese_v1('site-a', '${J}', '${J}', 'autre')`, A)).toMatch(/usage inconnu/);
    b.sql("update analytics.contrat_fonction set integration_essentiel = false where nom = 'ana_synthese_v1'");
    expect(erreur(b, `select * from public.ana_synthese_v1('site-a2', '${J}', '${J}', 'integration')`, A)).toMatch(/non ouverte aux intégrations/);
    b.sql("update analytics.contrat_fonction set integration_essentiel = true where nom = 'ana_synthese_v1'");
  });

  it("trafic IA : référent observé et campagne déclarée jamais fondus ; règle changée sans déploiement", () => {
    const ia = () => un(`select coalesce(string_agg(moteur || ':' || preuve || '=' || visites, ' ' order by moteur, preuve), '') from public.ana_trafic_ia_v1('site-a', '${J}', '${J}')`);
    expect(ia()).toBe("chatgpt:referent_observe=5");                       // 6 → 5 ; la campagne déclarée n'a pas encore de règle
    b.sql("select analytics.classer_referent('libelle', 'chatgpt', 'chatgpt', 'Libellé de source observé dans les données de test', 'test')", { role: "service_role" });
    expect(ia()).toBe("chatgpt:campagne_declaree=5 chatgpt:referent_observe=5");
    b.sql("select analytics.classer_referent('domaine', 'chatgpt.com', null, 'Retrait de test', 'test')", { role: "service_role" });
    expect(ia()).toBe("chatgpt:campagne_declaree=5");                      // l'historique est reclassé sans réimport
    b.sql("select analytics.classer_referent('domaine', 'chatgpt.com', 'chatgpt', 'Rétablissement', 'test')", { role: "service_role" });
    expect(ia()).toBe("chatgpt:campagne_declaree=5 chatgpt:referent_observe=5");
    expect(b.sql("select string_agg(version || ':' || (retire_le is null), ' ' order by version) from analytics.ai_referrers where motif = 'chatgpt.com'")).toBe("1:false 2:true");
  });

  it("deux sources sur un même jour : une seule est retenue, jamais d'addition", () => {
    b.sql(`insert into analytics.daily (site_id, client_id, jour, provenance, dimension, cle, visiteurs, visites, pages_vues, lot) values
      ('site-a', 'client-a', '${J}', 'plausible_csv', 'total', '', 40, 44, 90, 'lot-test'),
      ('site-a', 'client-a', '${J2}', 'plausible_csv', 'total', '', 7, 8, 9, 'lot-test')`, { role: "service_role" });
    expect(un(`select visites || '|' || provenances::text from public.ana_synthese_v1('site-a', '${J}', '${J}')`)).toBe("30|{oia_analytics}");
    b.sql("update analytics.sites set bascule_le = null where site_id = 'site-a'");
    expect(un(`select visites || '|' || provenances::text from public.ana_synthese_v1('site-a', '${J}', '${J}')`)).toBe("44|{plausible_csv}");
    b.sql(`update analytics.sites set bascule_le = '${J1}' where site_id = 'site-a'`);
    expect(un(`select string_agg(jour || ':' || provenance || '=' || visites, ' ' order by jour) from public.ana_serie_v1('site-a', '${J}', '${J2}')`)).toBe(`${J}:plausible_csv=44 ${J1}:oia_analytics=4 ${J2}:plausible_csv=8`);
    expect(un(`select visites from public.ana_synthese_v1('site-a', '${J}', '${J2}')`)).toBe("56");
  });

  it("mesure absente de l'historique importé : vide, jamais zéro", () => {
    expect(un(`select coalesce(rebonds::text, 'vide') || '|' || coalesce(duree_s::text, 'vide') from public.ana_serie_v1('site-a', '${J2}', '${J2}')`)).toBe("vide|vide");
    expect(un(`select coalesce(taux_rebond::text, 'vide') from public.ana_synthese_v1('site-a', '${J2}', '${J2}')`)).toBe("vide");
  });

  it("filtres croisés hors des sessions mesurées : « non disponible sur cette période »", () => {
    expect(un(`select disponible || '|' || raison from public.ana_filtrer_v1('site-a', '${J}', '${J1}', '{"pays":"FR"}')`)).toMatch(/^false\|non disponible sur cette période/);
    expect(un(`select disponible || '|' || raison from public.ana_filtrer_v1('site-a', '2026-01-01', '${J1}', '{"pays":"FR"}')`)).toMatch(/^false\|non disponible sur cette période/);
    expect(un(`select disponible from public.ana_filtrer_v1('site-a', '${J1}', '${J1}', '{"pays":"IS"}')`)).toBe("f");
  });
});

describe.skipIf(!postgresDisponible)("surveillance de la collecte", () => {
  let b: Banc;
  beforeAll(() => { b = banc(); });
  afterAll(() => b?.arreter());
  const ouvertes = (opts = humain(U.membreA)) => b.sql("select coalesce(string_agg(site_id || ':' || type, ' ' order by site_id, type), '') from public.ana_alertes_v1()", opts);

  it("site vérifié qui cesse d'émettre : alerte ouverte, puis fermée au retour des données", () => {
    b.sql("update analytics.sites set script_verifie_le = now() - interval '9 days', dernier_evenement_le = now() - interval '30 hours' where site_id in ('site-a', 'site-b')");
    b.sql("select analytics.surveiller()");
    expect(ouvertes()).toBe("site-a:site_muet");
    expect(ouvertes(humain(U.membreB))).toBe("site-b:site_muet");                 // chacun ne voit que les siennes
    expect(b.sql("select statut_script from public.ana_sites_v1 where site_id = 'site-a'", humain(U.membreA))).toBe("muet");
    expect(b.sql("select analytics.surveiller()")).toBe("0");                       // pas de doublon
    b.sql("update analytics.sites set dernier_evenement_le = now() where site_id = 'site-a'");
    b.sql("select analytics.surveiller()");
    expect(ouvertes()).toBe("");
    expect(b.sql("select statut_script from public.ana_sites_v1 where site_id = 'site-a'", humain(U.membreA))).toBe("verifie");
    expect(b.sql("select count(*) from analytics.alerte where site_id = 'site-a' and fermee_le is not null")).toBe("1");
  });
  it("un site jamais vérifié n'est pas « muet » : il est « en attente »", () => {
    expect(b.sql("select statut_script from public.ana_sites_v1 where site_id = 'site-a2'", humain(U.membreA))).toBe("en_attente");
  });
  it("passage du moteur en échec, trop long, ou en retard : alertes de plateforme, fermées au retour à la normale", () => {
    b.sql("insert into analytics.passage (debute_le, duree_ms, couples, evenements_lus, sessions_ecrites, erreur) values (now(), 40000, 1, 0, 0, 'site-a 2026-11-10 : division par zéro')");
    b.sql("insert into analytics.a_calculer (site_id, jour, marque_le) values ('site-a', current_date, now() - interval '2 hours')");
    b.sql("select analytics.surveiller()");
    expect(b.sql("select string_agg(type, ' ' order by type) from analytics.alerte where fermee_le is null and site_id is null")).toBe("calcul_en_retard passage_echec passage_long");
    expect(ouvertes()).toBe("");                                                  // les alertes de plateforme ne vont pas aux clients
    b.sql("delete from analytics.a_calculer; insert into analytics.passage (debute_le, duree_ms, couples, evenements_lus, sessions_ecrites) values (now(), 20, 0, 0, 0)");
    b.sql("select analytics.surveiller()");
    expect(b.sql("select count(*) from analytics.alerte where fermee_le is null and site_id is null")).toBe("0");
  });
  it("rejets en forte hausse sur un site : alerte", () => {
    b.sql("insert into analytics.rejet values ('site-a', (now() at time zone 'UTC')::date, 'domaine_non_declare', 400), ('site-a', (now() at time zone 'UTC')::date - 1, 'domaine_non_declare', 20)");
    b.sql("select analytics.surveiller()");
    expect(ouvertes()).toBe("site-a:rejets_en_hausse");
  });
  it("purge : partitions échues supprimées, sessions au-delà de la durée du site supprimées", () => {
    b.sql("select analytics.creer_partitions((now() at time zone 'UTC')::date - 40, 2)");
    expect(b.sql("select analytics.purger_partitions()")).toBe("2");
    b.sql(`insert into analytics.session (site_id, client_id, session_id, jour, debut, fin, visiteur, pages_vues, evenements, rebond, duree_s, page_entree, page_sortie) values
      ('site-a', 'client-a', gen_random_uuid(), current_date - 800, now(), now(), '\\x00', 1, 0, true, 0, '/', '/'),
      ('site-a', 'client-a', gen_random_uuid(), current_date - 100, now(), now(), '\\x00', 1, 0, true, 0, '/', '/')`);
    b.sql("update analytics.sites set conservation_sessions_mois = 6 where site_id = 'site-b'");
    expect(b.sql("select analytics.purger_sessions()")).toBe("1");
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { preparer, type Charge, type ConfigSite } from "../src/core/evenement";
import { banc, erreur, humain, ingerer, jourSite, poser, postgresDisponible, U, visiteur, type Banc } from "./banc";

const J = "2026-11-10";
const A = humain(U.membreA);
const INTERNE = "00000000-0000-4000-8000-0000000000d1", LECTEUR = "00000000-0000-4000-8000-0000000000e1";

describe.skipIf(!postgresDisponible)("objectifs, temps réel, écart, règles IA, signal de départ", () => {
  let b: Banc;
  const un = (q: string, opts = A) => b.sql(q, opts);
  beforeAll(() => {
    b = banc();
    b.sql(`insert into vis.client (id, display_name, ownership, status, default_repo_action_mode) values ('maison', 'Maison', 'internal', 'active', 'lecture');
           insert into vis.client_member (user_id, client_id, role) values ('${INTERNE}', 'maison', 'owner'), ('${LECTEUR}', 'client-a', 'viewer')`);
    // site-a (avancé), jour J : 34 visites. 8 déclenchent « inscription », 6 voient /merci, 2 déclenchent « rare ».
    const lignes: Parameters<typeof poser>[2] = [];
    for (let i = 0; i < 34; i++) {
      const h = `${String(8 + (i % 10)).padStart(2, "0")}:${String(i).padStart(2, "0")}`;
      lignes.push({ v: 100 + i, a: `${J} ${h}:00+00`, chemin: "/" });
      if (i < 8) lignes.push({ v: 100 + i, a: `${J} ${h}:20+00`, chemin: "/", type: 2, nom: "inscription" });
      else if (i < 14) lignes.push({ v: 100 + i, a: `${J} ${h}:20+00`, chemin: "/merci" });
      else if (i < 16) lignes.push({ v: 100 + i, a: `${J} ${h}:20+00`, chemin: "/", type: 2, nom: "rare" });
    }
    poser(b, "site-a", lignes);
    b.sql(`select analytics.recalculer('site-a', '${J}', '${J}'); update analytics.sites set bascule_le = '${J}' where site_id = 'site-a'`);
  });
  afterAll(() => b?.arreter());

  describe("objectifs et conversions", () => {
    it("définis par un propriétaire, pour un site en mode avancé seulement", () => {
      expect(Number(un("select public.ana_definir_objectif_v1('site-a', 'Inscription', 'evenement', 'inscription')"))).toBeGreaterThan(0);
      un("select public.ana_definir_objectif_v1('site-a', 'Page de remerciement', 'page', '/merci')");
      un("select public.ana_definir_objectif_v1('site-a', 'Geste rare', 'evenement', 'rare')");
      expect(erreur(b, "select public.ana_definir_objectif_v1('site-a2', 'X', 'evenement', 'x')", A)).toMatch(/mode avancé/);
      expect(erreur(b, "select public.ana_definir_objectif_v1('site-a', 'X', 'evenement', 'x')", humain(LECTEUR))).toMatch(/accès non accordé/);
      expect(erreur(b, "select public.ana_definir_objectif_v1('site-a', 'X', 'evenement', 'x')", humain(U.membreB))).toMatch(/accès non accordé/);
      expect(erreur(b, "select public.ana_definir_objectif_v1('site-a', 'X', 'autre', 'x')", A)).toMatch(/inconnu/);
      expect(erreur(b, "select public.ana_definir_objectif_v1('site-a', 'Doublon', 'evenement', 'inscription')", A)).toMatch(/duplicate/);
      expect(erreur(b, "select public.ana_definir_objectif_v1('site-a', 'Chemin', 'page', 'merci')", A)).toMatch(/check/);
    });
    it("conversions arrondies au seuil, rapportées aux visites ; sous le seuil, non rendues", () => {
      // 8 inscriptions → 10 ; 6 pages /merci → 5 ; 2 « rare » → non rendu. 34 visites.
      expect(un(`select string_agg(nom || '=' || coalesce(conversions::text, 'vide') || '/' || visites || '/' || coalesce(taux::text, 'vide'), ' ; ' order by nom) from public.ana_objectifs_v1('site-a', '${J}', '${J}')`))
        .toBe("Geste rare=vide/34/vide ; Inscription=10/34/0.2941 ; Page de remerciement=5/34/0.1471");
    });
    it("lecture refusée hors du client, et aux intégrations en mode essentiel", () => {
      expect(erreur(b, `select * from public.ana_objectifs_v1('site-a', '${J}', '${J}')`, humain(U.membreB))).toMatch(/accès non accordé/);
      expect(erreur(b, `select * from public.ana_objectifs_v1('site-a2', '${J}', '${J}', 'integration')`, A)).toMatch(/non ouverte aux intégrations/);
      expect(erreur(b, `select * from public.ana_objectifs_v1('site-a', '${J}', '${J}')`, humain(LECTEUR))).toBeNull();
    });
    it("un objectif retiré ne compte plus ; seul un propriétaire ou approbateur du client le retire", () => {
      const id = b.sql("select id from analytics.objectif where cible = 'rare'");
      expect(erreur(b, `select public.ana_retirer_objectif_v1(${id})`, humain(U.membreB))).toMatch(/accès non accordé/);
      expect(erreur(b, `select public.ana_retirer_objectif_v1(${id})`, humain(LECTEUR))).toMatch(/accès non accordé/);
      un(`select public.ana_retirer_objectif_v1(${id})`);
      expect(un(`select count(*) from public.ana_objectifs_v1('site-a', '${J}', '${J}')`)).toBe("2");
    });
  });

  describe("temps réel", () => {
    it("compte les cinq dernières minutes, en nombres seulement", () => {
      ingerer(b, { visiteur: visiteur(900) }); ingerer(b, { visiteur: visiteur(900), chemin: "/b" }); ingerer(b, { visiteur: visiteur(901) });
      expect(un("select visiteurs_actifs || '|' || pages_vues from public.ana_temps_reel_v1('site-a')")).toBe("2|3");
      b.sql("update analytics.evenement set recu_le = recu_le where false");
      expect(erreur(b, "select * from public.ana_temps_reel_v1('site-a')", humain(U.membreB))).toMatch(/accès non accordé/);
    });
    it("mode essentiel : arrondi à la dizaine, donc 0 pour une poignée de visiteurs", () => {
      ingerer(b, { cle: "clea2aaaaaaaaaaaaaaa", hote: "exemple-a2.test", jour_site: jourSite(b, "site-a2"), visiteur: visiteur(902) });
      expect(un("select visiteurs_actifs || '|' || pages_vues from public.ana_temps_reel_v1('site-a2')")).toBe("0|0");
    });
  });

  describe("écart entre Plausible et OIA Analytics", () => {
    it("jour par jour sur les jours communs, valeurs exactes, réservé au service", () => {
      b.sql(`insert into analytics.daily (site_id, client_id, jour, provenance, dimension, cle, visiteurs, visites, pages_vues, lot) values
        ('site-a', 'client-a', '${J}', 'plausible_csv', 'total', '', 32, 36, 42, 'lot'), ('site-a', 'client-a', '2026-11-09', 'plausible_csv', 'total', '', 10, 10, 10, 'lot')`);
      // OIA : 34 visiteurs, 34 visites, 40 pages vues (34 + 6 pages /merci).
      expect(b.sql(`select jour || ' ' || plausible_visites || '/' || oia_visites || ' ' || ecart_visiteurs_pct || ' ' || ecart_visites_pct || ' ' || ecart_pages_vues_pct from analytics.ecart('site-a', '2026-11-01', '2026-11-30')`, { role: "service_role" }))
        .toBe(`${J} 36/34 6.3 -5.6 -4.8`);
      expect(erreur(b, `select * from analytics.ecart('site-a', '${J}', '${J}')`, A)).toMatch(/permission denied/);
    });
  });

  describe("règles de classement IA depuis le cockpit", () => {
    it("réservé aux propriétaires d'un client interne ; versionné", () => {
      expect(erreur(b, "select public.ana_classer_referent_v1('domaine', 'chat.mistral.ai', 'mistral', 'Observé dans les référents')", A)).toMatch(/réservé aux propriétaires/);
      expect(erreur(b, "select public.ana_classer_referent_v1('domaine', 'x', 'mistral', 'Observé')", humain(INTERNE))).toMatch(/incomplète/);
      expect(b.sql("select public.ana_classer_referent_v1('domaine', 'Chat.Mistral.ai', 'mistral', 'Observé dans les référents')", humain(INTERNE))).toBe("1");
      expect(b.sql("select public.ana_classer_referent_v1('domaine', 'chat.mistral.ai', 'mistral', 'Confirmé')", humain(INTERNE))).toBe("2");
      expect(b.sql("select string_agg(version || ':' || (retire_le is null) || ':' || cree_par, ' ' order by version) from analytics.ai_referrers where motif = 'chat.mistral.ai'")).toBe(`1:false:${INTERNE} 2:true:${INTERNE}`);
      expect(b.sql("select analytics.moteur_ia('domaine', 'chat.mistral.ai')")).toBe("mistral");
    });
  });

  describe("signal de départ de page", () => {
    const site = (o: Partial<ConfigSite>): ConfigSite => ({ site_id: "site-a", domaines: ["exemple-a.test"], fuseau: "Europe/Paris", actif: true, mode: "essentiel", consentement_requis: true, tronquer_ip: true, signal_depart: false, ...o });
    const depart: Charge = { k: "cleaaaaaaaaaaaaaaaaa", i: "3f2b8c1e-7a4d-4e9b-9c1a-2b3c4d5e6f70", t: 3, u: "https://exemple-a.test/" };
    const ctx = { adresse: "203.0.113.7", agent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", pays: "FR", maintenant: new Date() };
    it("refusé tant que le site ne l'a pas activé, accepté ensuite, dans les deux modes", () => {
      expect(preparer(depart, site({}), ctx)).toEqual({ ok: false, motif: "incompatible_mode" });
      expect(preparer(depart, site({ signal_depart: true }), ctx).ok).toBe(true);
      expect(preparer({ ...depart, c: 1 }, site({ mode: "avance", signal_depart: true }), ctx).ok).toBe(true);
      expect(ingerer(b, { type: 3 })).toBe("rejet:incompatible_mode");
      b.sql("update analytics.sites set signal_depart = true where site_id = 'site-a'");
      expect(ingerer(b, { type: 3 })).toBe("ecrit");
    });
    it("allonge la durée de la visite sans compter ni page ni événement : le rebond reste un rebond", () => {
      poser(b, "site-a", [{ v: 990, a: "2026-11-12 09:00:00+00", chemin: "/article" }, { v: 990, a: "2026-11-12 09:01:30+00", chemin: "/article", type: 3 }]);
      b.sql("select analytics.calculer_jour('site-a', '2026-11-12')");
      expect(b.sql(`select pages_vues || ' ' || evenements || ' ' || rebond || ' ' || duree_s || ' ' || page_sortie from analytics.session where visiteur = decode('${visiteur(990)}', 'hex')`)).toBe("1 0 true 90 /article");
      expect(b.sql("select visites || '|' || pages_vues || '|' || rebonds || '|' || duree_s from analytics.daily where site_id = 'site-a' and jour = '2026-11-12' and dimension = 'total'")).toBe("1|1|1|90");
    });
  });
});

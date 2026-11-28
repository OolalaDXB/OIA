import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { banc, collecteur, erreur, humain, ingerer, postgresDisponible, U, type Banc } from "./banc";

describe.skipIf(!postgresDisponible)("schéma, droits et isolation", () => {
  let b: Banc;
  beforeAll(() => { b = banc(); ingerer(b, {}); b.sql("call analytics.calculer()"); });
  afterAll(() => b?.arreter());

  it("la migration s'applique et crée les partitions du jour", () => {
    expect(Number(b.sql("select count(*) from pg_inherits where inhparent = 'analytics.evenement'::regclass"))).toBeGreaterThanOrEqual(6);
  });

  it("refuse une ligne dont le client n'est pas celui du site", () => {
    expect(erreur(b, "insert into analytics.sites (site_id, client_id, cle_publique, domaines) values ('site-b', 'client-a', 'clexxxxxxxxxxxxxxxxx', '{x.test}')")).toMatch(/foreign key|duplicate/);
    expect(erreur(b, "insert into analytics.daily (site_id, client_id, jour, provenance, dimension, cle, lot) values ('site-a', 'client-b', current_date, 'plausible_csv', 'total', '', 'x')")).toMatch(/foreign key/);
    expect(erreur(b, "insert into analytics.session (site_id, client_id, session_id, jour, debut, fin, visiteur, pages_vues, evenements, rebond, duree_s, page_entree, page_sortie) values ('site-a', 'client-b', gen_random_uuid(), current_date, now(), now(), '\\x00', 1, 0, true, 0, '/', '/')")).toMatch(/foreign key/);
  });

  it("le mode essentiel impose la troncature de l'adresse", () => {
    expect(erreur(b, "update analytics.sites set tronquer_ip = false where site_id = 'site-a2'")).toMatch(/check/);
  });

  const tables = ["objectif", "parametre", "sites", "sel", "evenement", "session", "daily", "a_calculer", "rejet", "passage", "alerte", "ai_referrers", "contrat_fonction"];
  const lisibles: Record<string, string[]> = { authenticated: ["sites", "alerte"], anon: [], ana_collecteur: [] };

  for (const [role, ok] of Object.entries(lisibles)) {
    it(`${role} ne lit que ${ok.length ? ok.join(", ") : "rien"}`, () => {
      const opts = role === "authenticated" ? humain(U.membreA) : { role };
      for (const t of tables) {
        const e = erreur(b, `select count(*) from analytics.${t}`, opts);
        if (ok.includes(t)) expect(e, t).toBeNull();
        else expect(e, t).toMatch(/permission denied/);
      }
    });
    it(`${role} n'écrit dans aucune table`, () => {
      const opts = role === "authenticated" ? humain(U.membreA) : { role };
      for (const t of tables) {
        expect(erreur(b, `delete from analytics.${t}`, opts), `delete ${t}`).toMatch(/permission denied/);
        expect(erreur(b, `insert into analytics.${t} default values`, opts), `insert ${t}`).toMatch(/permission denied/);
        expect(erreur(b, `update analytics.${t} set ctid = ctid`, opts), `update ${t}`).toMatch(/permission denied|cannot assign/);
      }
    });
  }

  it("un membre ne voit que les sites de son client", () => {
    expect(b.sql("select string_agg(site_id, ',' order by site_id) from public.ana_sites_v1", humain(U.membreA))).toBe("site-a,site-a2");
    expect(b.sql("select string_agg(site_id, ',' order by site_id) from public.ana_sites_v1", humain(U.membreB))).toBe("site-b");
    expect(b.sql("select count(*) from public.ana_sites_v1", humain(U.sansClient))).toBe("0");
    expect(erreur(b, "select count(*) from public.ana_sites_v1", { role: "anon" })).toMatch(/permission denied/);
  });

  const lectures = [
    "public.ana_synthese_v1('site-a', current_date - 1, current_date + 1)",
    "public.ana_serie_v1('site-a', current_date - 1, current_date + 1)",
    "public.ana_ventilation_v1('site-a', current_date - 1, current_date + 1, 'pays')",
    "public.ana_filtrer_v1('site-a', current_date - 1, current_date + 1, '{\"pays\":\"FR\"}')",
    "public.ana_trafic_ia_v1('site-a', current_date - 1, current_date + 1)",
    "public.ana_qualite_v1('site-a', current_date - 1, current_date + 1)",
  ];
  it("les fonctions de lecture répondent au membre du client", () => {
    for (const f of lectures) expect(erreur(b, `select * from ${f}`, humain(U.membreA)), f).toBeNull();
  });
  it("les fonctions de lecture refusent le membre d'un autre client, un compte sans client, anon et le collecteur", () => {
    for (const f of lectures) {
      expect(erreur(b, `select * from ${f}`, humain(U.membreB)), f).toMatch(/accès non accordé/);
      expect(erreur(b, `select * from ${f}`, humain(U.sansClient)), f).toMatch(/accès non accordé/);
      expect(erreur(b, `select * from ${f}`, { role: "anon" }), f).toMatch(/permission denied/);
      expect(erreur(b, `select * from ${f}`, collecteur), f).toMatch(/permission denied/);
    }
  });
  it("un site inexistant et un site d'un autre client donnent la même réponse", () => {
    const a = erreur(b, "select * from public.ana_synthese_v1('site-b', current_date, current_date)", humain(U.membreA));
    const c = erreur(b, "select * from public.ana_synthese_v1('nexiste-pas', current_date, current_date)", humain(U.membreA));
    expect(a).toMatch(/site introuvable ou accès non accordé/);
    expect(c).toMatch(/site introuvable ou accès non accordé/);
  });

  it("le collecteur n'exécute que ses quatre fonctions", () => {
    expect(erreur(b, "select analytics.sel_du_jour((now() at time zone 'UTC')::date)", collecteur)).toBeNull();
    expect(erreur(b, "select * from analytics.config_site('cleaaaaaaaaaaaaaaaaa')", collecteur)).toBeNull();
    for (const f of ["analytics.calculer_jour('site-a', current_date)", "analytics.recalculer('site-a', current_date, current_date)", "analytics.purger_sels()", "analytics.purger_partitions()", "analytics.surveiller()", "analytics.param('seuil_effectif')", "analytics.creer_partitions(current_date, 1)"]) {
      expect(erreur(b, `select ${f}`, collecteur), f).toMatch(/permission denied/);
    }
    expect(erreur(b, "call analytics.calculer()", collecteur)).toMatch(/permission denied/);
  });
  it("personne d'autre que le collecteur n'ingère ni ne lit le sel", () => {
    for (const opts of [humain(U.membreA), { role: "anon" }]) {
      expect(erreur(b, "select analytics.sel_du_jour(current_date)", opts)).toMatch(/permission denied/);
      expect(erreur(b, "select analytics.ingerer('{}'::jsonb)", opts)).toMatch(/permission denied/);
      expect(erreur(b, "select * from analytics.config_site('cleaaaaaaaaaaaaaaaaa')", opts)).toMatch(/permission denied/);
    }
  });

  it("toute fonction security definer fixe son search_path et n'est pas exécutable par public", () => {
    expect(b.sql(`select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where p.prosecdef and (n.nspname = 'analytics' or p.proname like 'ana\\_%')
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c = 'search_path=""')`)).toBe("0");
    expect(b.sql(`select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where (n.nspname = 'analytics' or (n.nspname = 'public' and p.proname like 'ana\\_%')) and has_function_privilege('public', p.oid, 'execute')`)).toBe("0");
  });

  it("droits effectifs conformes à la liste attendue", () => {
    const attendu = [
      "ana_collecteur:fonction:analytics.compter_rejet", "ana_collecteur:fonction:analytics.config_site", "ana_collecteur:fonction:analytics.ingerer", "ana_collecteur:fonction:analytics.sel_du_jour",
      "authenticated:fonction:analytics.est_membre", "authenticated:fonction:public.ana_alertes_v1", "authenticated:fonction:public.ana_classer_referent_v1", "authenticated:fonction:public.ana_definir_objectif_v1", "authenticated:fonction:public.ana_filtrer_v1",
      "authenticated:fonction:public.ana_objectifs_v1", "authenticated:fonction:public.ana_qualite_v1", "authenticated:fonction:public.ana_retirer_objectif_v1", "authenticated:fonction:public.ana_serie_v1",
      "authenticated:fonction:public.ana_synthese_v1", "authenticated:fonction:public.ana_temps_reel_v1", "authenticated:fonction:public.ana_trafic_ia_v1", "authenticated:fonction:public.ana_ventilation_v1",
      "authenticated:table:analytics.alerte:SELECT", "authenticated:table:analytics.sites:SELECT", "authenticated:table:public.ana_sites_v1:SELECT",
    ].sort();
    const reel = b.sql(`
      select string_agg(l, E'\\n' order by l) from (
        select r.rolname || ':fonction:' || n.nspname || '.' || p.proname as l
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        cross join (select rolname, oid from pg_roles where rolname in ('anon', 'authenticated', 'ana_collecteur')) r
        where (n.nspname = 'analytics' or (n.nspname = 'public' and p.proname like 'ana\\_%')) and has_function_privilege(r.oid, p.oid, 'execute')
        union all
        select r.rolname || ':table:' || n.nspname || '.' || c.relname || ':' || pr as l
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        cross join (select rolname, oid from pg_roles where rolname in ('anon', 'authenticated', 'ana_collecteur')) r
        cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) pr
        where c.relkind in ('r', 'v', 'p') and c.relispartition = false
          and (n.nspname = 'analytics' or (n.nspname = 'public' and c.relname like 'ana\\_%')) and has_table_privilege(r.oid, c.oid, pr)
      ) x`).split("\n").sort();
    expect(reel).toEqual(attendu);
  });

  it("les partitions héritent du refus de lecture", () => {
    const p = b.sql("select c.relname from pg_inherits i join pg_class c on c.oid = i.inhrelid where i.inhparent = 'analytics.evenement'::regclass limit 1");
    for (const opts of [humain(U.membreA), { role: "anon" }, collecteur]) expect(erreur(b, `select count(*) from analytics.${p}`, opts)).toMatch(/permission denied/);
  });
});

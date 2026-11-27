import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { creerDepotPg } from "../src/collector/depot-pg";
import { creerCollecteur } from "../src/collector/handler";
import { banc, connexionCollecteur, postgresDisponible, type Banc } from "./banc";

/**
 * Charge, EN LOCAL (Postgres jetable de la session, même machine que le collecteur). Ces mesures
 * ne disent rien de la production. Lancé à la demande : OIA_CHARGE=1 pnpm vitest run test/charge.test.ts
 */
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const SITES = [["cleaaaaaaaaaaaaaaaaa", "exemple-a.test", ""], ["clea2aaaaaaaaaaaaaaa", "exemple-a2.test", ""], ["clebbbbbbbbbbbbbbbbb", "exemple-b.test", "1"]] as const;

describe.skipIf(!postgresDisponible || !process.env.OIA_CHARGE)("charge locale", () => {
  let b: Banc; let depot: ReturnType<typeof creerDepotPg>;
  beforeAll(() => { b = banc(); depot = creerDepotPg({ ...connexionCollecteur(b), max: 10 }); });
  afterAll(async () => { await depot?.fermer(); b?.arreter(); });
  const mesure = (label: string, v: unknown) => console.log(`MESURE LOCALE | ${label} | ${v}`);

  it("10 000 événements par le collecteur, 50 en parallèle : aucun événement accusé puis absent", async () => {
    const collecter = creerCollecteur(depot, { adresseDe: (r) => r.headers.get("x-test-ip"), paysDe: () => "FR", relaisDetecte: () => false });
    const N = 10_000, durees: number[] = []; let accuses = 0, autres = 0, suivant = 0;
    const ids: string[] = [];
    const un = async (i: number) => {
      const [cle, hote, c] = SITES[i % 3]!;
      const id = crypto.randomUUID();
      const corps = JSON.stringify({ k: cle, i: id, t: 1, u: `https://${hote}/page-${i % 40}`, ...(c ? { c: 1 } : {}) });
      const t = performance.now();
      const r = await collecter(new Request("https://c.test/e", { method: "POST", body: corps, headers: { "user-agent": UA, "x-test-ip": `198.51.${(i % 2000) >> 8}.${(i % 2000) & 255}` } }));
      durees.push(performance.now() - t);
      if (r.status === 204) { accuses++; ids.push(id); } else autres++;
    };
    const debut = performance.now();
    await Promise.all(Array.from({ length: 50 }, async () => { while (suivant < N) await un(suivant++); }));
    const total = performance.now() - debut;
    durees.sort((x, y) => x - y);
    const enBase = Number(b.sql("select count(*) from analytics.evenement"));
    mesure("événements envoyés / accusés / autres réponses", `${N} / ${accuses} / ${autres}`);
    mesure("événements en base", enBase);
    mesure("débit", `${Math.round(N / (total / 1000))} par seconde`);
    mesure("écriture, médiane / 95e / 99e centile", `${durees[N >> 1]!.toFixed(1)} / ${durees[Math.floor(N * 0.95)]!.toFixed(1)} / ${durees[Math.floor(N * 0.99)]!.toFixed(1)} ms`);
    expect(autres).toBe(0);
    expect(enBase).toBe(accuses);
    // Chaque identifiant accusé est présent, une seule fois.
    b.sql(`create table _accuses (id uuid); insert into _accuses select unnest(array['${ids.join("','")}']::uuid[])`);
    expect(b.sql("select count(*) from _accuses a where (select count(*) from analytics.evenement e where e.id = a.id) <> 1")).toBe("0");
    const t = performance.now();
    b.sql("call analytics.calculer()");
    mesure("passage du moteur sur 10 000 événements, 3 sites", `${Math.round(performance.now() - t)} ms (dont le lancement de psql)`);
    mesure("passage, durée mesurée en base", b.sql("select duree_ms || ' ms, ' || couples || ' couples, ' || evenements_lus || ' événements, ' || sessions_ecrites || ' sessions' from analytics.passage order by id desc limit 1"));
    expect(b.sql("select sum(pages_vues) from analytics.daily where dimension = 'total'")).toBe(String(N));
  });

  it("100 000 événements sur un jour : durée du calcul et tailles réelles", () => {
    b.sql("truncate analytics.evenement, analytics.session, analytics.daily, analytics.a_calculer");
    const jour = b.sql("select (now() at time zone 'UTC')::date");
    // 20 000 visiteurs sur 3 sites, 5 événements chacun en moyenne, étalés sur la journée UTC.
    b.sql(`insert into analytics.evenement (id, site_id, client_id, recu_le, jour_site, visiteur, type, hote, chemin, referent_hote, pays, appareil, navigateur, systeme)
      select gen_random_uuid(), s.site_id, s.client_id, date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' + (g % 80000) * interval '1 second',
             '${jour}', decode(md5((g % 20000)::text || s.site_id), 'hex'), 1, 'exemple.test', '/page-' || (g % 200),
             case when g % 7 = 0 then 'chatgpt.com' when g % 5 = 0 then 'google.com' end, (array['FR','BE','CH','CA'])[1 + g % 4],
             (array['ordinateur','mobile','tablette'])[1 + g % 3], 'Chrome', 'Windows'
      from generate_series(1, 100000) g join analytics.sites s on s.site_id = (array['site-a','site-a2','site-b'])[1 + g % 3]`);
    b.sql(`insert into analytics.a_calculer (site_id, jour) select site_id, '${jour}' from analytics.sites`);
    b.sql("analyze analytics.evenement");
    b.sql("call analytics.calculer()");
    mesure("passage sur 100 000 événements d'un jour", b.sql("select duree_ms || ' ms, ' || evenements_lus || ' événements, ' || sessions_ecrites || ' sessions' from analytics.passage order by id desc limit 1"));
    b.sql("call analytics.calculer()");
    mesure("passage suivant, sans événement nouveau", b.sql("select duree_ms || ' ms, ' || couples || ' couples' from analytics.passage order by id desc limit 1"));
    const octetsE = Number(b.sql("select sum(pg_total_relation_size(inhrelid)) from pg_inherits where inhparent = 'analytics.evenement'::regclass"));
    const octetsS = Number(b.sql("select pg_total_relation_size('analytics.session')"));
    const nS = Number(b.sql("select count(*) from analytics.session"));
    mesure("taille par événement, index compris (hypothèse du chiffrage : 400 octets)", `${Math.round(octetsE / 100000)} octets`);
    mesure("taille par session, index compris (hypothèse du chiffrage : 450 octets)", `${Math.round(octetsS / nS)} octets (${nS} sessions)`);
    mesure("agrégats quotidiens", b.sql("select count(*) || ' lignes, ' || pg_size_pretty(pg_total_relation_size('analytics.daily')) from analytics.daily"));
    expect(Number(b.sql("select sum(pages_vues) from analytics.daily where dimension = 'total'"))).toBe(100000);
  });
});

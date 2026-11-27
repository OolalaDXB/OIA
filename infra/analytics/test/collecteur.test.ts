import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { creerDepotPg } from "../src/collector/depot-pg";
import { creerCollecteur, type Depot } from "../src/collector/handler";
import { banc, connexionCollecteur, postgresDisponible, uuid, type Banc } from "./banc";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const A = "cleaaaaaaaaaaaaaaaaa", A2 = "clea2aaaaaaaaaaaaaaa", B = "clebbbbbbbbbbbbbbbbb";

describe.skipIf(!postgresDisponible)("collecteur, avec le rôle dédié", () => {
  let b: Banc; let depot: ReturnType<typeof creerDepotPg>; let panne = false; let maintenant = new Date();
  const lignes: Record<string, unknown>[] = [];
  let collecter: (r: Request) => Promise<Response>;
  const envoyer = (corps: unknown, entetes: Record<string, string> = {}) =>
    collecter(new Request("https://collecte.test/e", { method: "POST", body: typeof corps === "string" ? corps : JSON.stringify(corps), headers: { "user-agent": UA, "x-test-ip": "203.0.113.7", "content-type": "text/plain", ...entetes } }));
  const page = (o: Record<string, unknown> = {}) => ({ k: A, i: uuid(), t: 1, u: "https://exemple-a.test/", ...o });
  const compter = (id: string) => Number(b.sql(`select count(*) from analytics.evenement where id = '${id}'`));

  beforeAll(() => {
    b = banc();
    depot = creerDepotPg(connexionCollecteur(b));
    const espion: Depot = {
      config: (c) => depot.config(c), sel: (j) => depot.sel(j), rejet: (s, m) => depot.rejet(s, m),
      ingerer: async (l) => { if (panne) throw new Error("base indisponible"); lignes.push(l); return depot.ingerer(l); },
    };
    collecter = creerCollecteur(espion, {
      adresseDe: (r) => r.headers.get("x-test-ip"), paysDe: () => "FR", relaisDetecte: (r) => Boolean(r.headers.get("via")),
      maintenant: () => maintenant, dureeCacheMs: 0,
    });
  });
  afterAll(async () => { await depot?.fermer(); b?.arreter(); });

  it("écrit puis répond 204 ; le renvoi du même identifiant ne crée rien", async () => {
    const p = page();
    expect((await envoyer(p)).status).toBe(204);
    expect(compter(p.i)).toBe(1);
    expect((await envoyer(p)).status).toBe(204);
    expect(compter(p.i)).toBe(1);
  });

  it("base indisponible : 503 et aucune ligne ; le renvoi suivant aboutit, une seule ligne", async () => {
    const p = page();
    panne = true;
    expect((await envoyer(p)).status).toBe(503);
    expect(compter(p.i)).toBe(0);
    panne = false;
    expect((await envoyer(p)).status).toBe(204);
    expect(compter(p.i)).toBe(1);
  });

  it("le rôle du collecteur ne peut rien lire ni écrire d'autre", async () => {
    const pg = (await import("pg")).default;
    const c = new pg.Client(connexionCollecteur(b));
    await c.connect();
    for (const q of ["select * from analytics.evenement limit 1", "select * from analytics.sel", "select * from analytics.session limit 1", "select * from analytics.sites", "delete from analytics.daily", "select * from vis.client", "select * from auth.users", "insert into analytics.rejet values ('', current_date, 'xxx', 1)"]) {
      await expect(c.query(q), q).rejects.toThrow(/permission denied/);
    }
    expect((await c.query("select current_user as u")).rows[0].u).toBe("ana_collecteur");
    await c.end();
  });

  it("robot, charge mal formée, clé inconnue : refus (200) comptés, aucune ligne", async () => {
    const n = Number(b.sql("select count(*) from analytics.evenement"));
    expect((await envoyer(page(), { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" })).status).toBe(200);
    expect((await envoyer("pas du json")).status).toBe(200);
    expect((await envoyer({ ...page(), ip: "1.2.3.4" })).status).toBe(200);
    expect((await envoyer(page({ k: "cleinconnue000000000" }))).status).toBe(200);
    expect((await envoyer("x".repeat(5000))).status).toBe(413);
    expect(Number(b.sql("select count(*) from analytics.evenement"))).toBe(n);
    expect(b.sql("select string_agg(motif || '=' || nombre, ' ' order by motif) from analytics.rejet")).toBe("cle_inconnue=1 invalide=2 robot=1");
  });

  it("le référent vient du corps ; l'en-tête HTTP Referer n'est jamais le référent", async () => {
    const sansCorps = page();
    await envoyer(sansCorps, { referer: "https://chatgpt.com/c/123", origin: "https://chatgpt.com" });
    expect(b.sql(`select referent_hote is null from analytics.evenement where id = '${sansCorps.i}'`)).toBe("t");
    const avecCorps = page({ r: "https://chatgpt.com/c/123" });
    await envoyer(avecCorps, { referer: "https://exemple-a.test/page" });
    expect(b.sql(`select referent_hote from analytics.evenement where id = '${avecCorps.i}'`)).toBe("chatgpt.com");
  });

  it("événement incompatible avec la configuration du site : refusé même si le script est contourné", async () => {
    const e1 = page({ k: A2, u: "https://exemple-a2.test/?utm_source=lettre" });
    const e2 = page({ k: A2, u: "https://exemple-a2.test/", t: 2, n: "achat", p: { plan: "pro" } });
    const e3 = page({ k: B, u: "https://exemple-b.test/" });                                   // consentement requis, absent
    const e4 = page({ k: B, u: "https://exemple-b.test/tarifs?utm_source=lettre", c: 1 });
    for (const e of [e1, e2, e3]) { expect((await envoyer(e)).status).toBe(200); expect(compter(e.i)).toBe(0); }
    expect((await envoyer(e4)).status).toBe(204);
    expect(b.sql(`select utm_source || ' ' || chemin from analytics.evenement where id = '${e4.i}'`)).toBe("lettre /tarifs");
    expect(b.sql("select string_agg(motif || '=' || nombre, ' ' order by motif) from analytics.rejet where site_id in ('site-a2', 'site-b')")).toBe("incompatible_mode=2 sans_consentement=1");
  });

  it("même adresse et même agent sur trois jours : trois identifiants que rien ne relie", async () => {
    const ids: string[] = [];
    for (const decalage of [-1, 0, 1]) {
      maintenant = new Date(Date.now() + decalage * 86_400_000);
      lignes.length = 0;
      await envoyer(page());
      ids.push(String(lignes[0]!.visiteur));
    }
    maintenant = new Date();
    expect(new Set(ids).size).toBe(3);
    // Rien en base ne rapproche deux jours : une seule empreinte par événement, aucune colonne de chaînage.
    expect(b.sql("select string_agg(column_name, ',' order by column_name) from information_schema.columns where table_schema = 'analytics' and table_name = 'evenement' and data_type = 'bytea'")).toBe("visiteur");
    expect(b.sql(`select count(distinct jour_site) from analytics.evenement where encode(visiteur, 'hex') in ('${ids.join("','")}') group by visiteur having count(distinct jour_site) > 1`)).toBe("");
  });

  it("même visiteur dans la journée : même identifiant ; autre adresse ou autre agent : autre identifiant", async () => {
    lignes.length = 0;
    await envoyer(page()); await envoyer(page());
    await envoyer(page(), { "x-test-ip": "198.51.100.9" });
    await envoyer(page(), { "user-agent": UA.replace("Chrome/131", "Chrome/130") });
    const v = lignes.map((l) => l.visiteur);
    expect(v[0]).toBe(v[1]);
    expect(new Set(v).size).toBe(3);
  });

  it("troncature de l'adresse (mode essentiel) : effet mesuré sur le décompte des visiteurs", async () => {
    lignes.length = 0;
    const voisins = ["203.0.113.7", "203.0.113.200", "203.0.114.7"];
    for (const ip of voisins) await envoyer(page({ k: A2, u: "https://exemple-a2.test/" }), { "x-test-ip": ip });
    const essentiel = new Set(lignes.map((l) => l.visiteur)).size;
    lignes.length = 0;
    for (const ip of voisins) await envoyer(page(), { "x-test-ip": ip });
    const avance = new Set(lignes.map((l) => l.visiteur)).size;
    console.log(`troncature : 3 adresses dont 2 du même /24 → ${essentiel} visiteurs en mode essentiel, ${avance} sans troncature`);
    expect(essentiel).toBe(2);
    expect(avance).toBe(3);
  });

  it("aucune adresse IP ni agent utilisateur en base", () => {
    const texte = b.sql("select coalesce(string_agg(e::text, ' '), '') from analytics.evenement e") + b.sql("select coalesce(string_agg(r::text, ' '), '') from analytics.rejet r");
    expect(texte).not.toMatch(/203\.0\.11[34]|198\.51\.100|Mozilla|AppleWebKit|Chrome\/1/);
  });

  it("le diagnostic du chemin réseau ne rend jamais l'adresse", async () => {
    const r = await collecter(new Request("https://collecte.test/diag", { headers: { "x-test-ip": "203.0.113.7", via: "1.1 relais" } }));
    const corps = await r.text();
    expect(JSON.parse(corps)).toEqual({ pays: "FR", adresse_vue: true, relais: true });
    expect(corps).not.toMatch(/203\.0\.113/);
  });

  it("méthode ou chemin inconnus : 404 ; OPTIONS : 204", async () => {
    expect((await collecter(new Request("https://collecte.test/autre", { method: "POST", body: "{}" }))).status).toBe(404);
    expect((await collecter(new Request("https://collecte.test/e", { method: "OPTIONS" }))).status).toBe(204);
  });
});

import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { creerDepotPg } from "../src/collector/depot-pg";
import type { Depot } from "../src/collector/handler";
import { demarrerServeur } from "../src/collector/serveur-local";
import { banc, connexionCollecteur, postgresDisponible, type Banc } from "./banc";

/**
 * Bout en bout : un vrai navigateur charge le script sur des pages de test, le collecteur local
 * écrit dans le Postgres jetable sous le rôle dédié. Trois sites fictifs :
 *   exemple-a2.test : mode essentiel ; exemple-a.test : avancé sans consentement requis ;
 *   exemple-b.test : avancé avec consentement requis.
 */
let chromium: { launch(o: unknown): Promise<any> } | null = null;
try { chromium = createRequire(import.meta.url)(process.env.OIA_PLAYWRIGHT ?? "playwright").chromium; } catch { /* navigateur absent : tests sautés, et dits tels */ }

const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const gabarit = (cle: string, attrs = "") => `<!doctype html><html><head><meta charset="utf-8"><title>Page de test</title>
<script>window.oia=window.oia||function(){(window.oia.q=window.oia.q||[]).push(arguments)}</script>
<script defer src="/oia.js" data-site="${cle}" ${attrs}></script></head><body><h1>Page de test</h1></body></html>`;

const SITES: Record<string, [string, string]> = {
  "exemple-a2.test": ["clea2aaaaaaaaaaaaaaa", ""],
  "exemple-a.test": ["cleaaaaaaaaaaaaaaaaa", 'data-mode="avance" data-consentement="non"'],
  "exemple-b.test": ["clebbbbbbbbbbbbbbbbb", 'data-mode="avance"'],
  "depart.exemple-a2.test": ["clea2aaaaaaaaaaaaaaa", 'data-depart="oui"'],
};

describe.skipIf(!postgresDisponible || !chromium)("bout en bout, dans un navigateur", () => {
  let b: Banc; let depot: ReturnType<typeof creerDepotPg>; let srv: Awaited<ReturnType<typeof demarrerServeur>>; let nav: any; let panne = 0;
  const port = () => new URL(srv.url).port;
  const url = (hote: string, chemin: string) => `http://${hote}:${port()}${chemin}`;
  const posts = () => srv.requetes.filter((r) => r.methode === "POST");
  const attendre = async (n: number, ms = 3000) => { const fin = Date.now() + ms; while (posts().length < n && Date.now() < fin) await new Promise((r) => setTimeout(r, 25)); };
  const calme = (ms = 400) => new Promise((r) => setTimeout(r, ms));
  const contexte = async (extra: Record<string, unknown> = {}) => nav.newContext({ userAgent: UA, ...extra });
  const sql = (q: string) => b.sql(q);

  beforeAll(async () => {
    b = banc();
    depot = creerDepotPg(connexionCollecteur(b));
    const fragile: Depot = { ...depot, ingerer: async (l) => { if (panne > 0) { panne--; throw new Error("base indisponible"); } return depot.ingerer(l); } };
    // Le HTML dépend de l'hôte : chaque site fictif a sa clé et ses attributs de script.
    srv = await demarrerServeur(fragile, (hote) => SITES[hote] ? gabarit(SITES[hote]![0], SITES[hote]![1]) : null, { dureeCacheMs: 0 });
    nav = await chromium!.launch({ args: ["--disable-blink-features=AutomationControlled", "--host-resolver-rules=MAP *.test 127.0.0.1"] });
  });
  afterAll(async () => { await nav?.close(); await srv?.fermer(); await depot?.fermer(); b?.arreter(); });

  /** Ouvre une page de test. Pas d'interception des requêtes : elle ferait échouer les envois « keepalive ». */
  async function ouvrir(ctx: any, hote: string, chemin: string, options: Record<string, unknown> = {}) {
    const page = await ctx.newPage();
    await page.goto(url(hote, chemin), options);
    return page;
  }
  const debut = () => { srv.requetes.length = 0; };

  it("mode essentiel : une requête par page vue, adresse expurgée, ni cookie ni stockage", async () => {
    debut();
    const ctx = await contexte();
    const page = await ouvrir(ctx, "exemple-a2.test", "/compte/jean.dupont@exemple.fr/commande/20261100042?utm_source=lettre&email=a@b.fr#x");
    await attendre(1); await calme();
    expect(posts()).toHaveLength(1);
    const corps = JSON.parse(posts()[0]!.corps);
    expect(corps.u).toBe(url("exemple-a2.test", "/compte/:x/commande/:x"));
    expect(posts()[0]!.corps).not.toMatch(/jean|dupont|lettre|a@b|20261100042/);
    expect(await ctx.cookies()).toEqual([]);
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, ""]);
    expect(sql("select chemin || ' ' || type || ' ' || coalesce(utm_source, '-') || ' ' || navigateur || ' ' || pays from analytics.evenement where site_id = 'site-a2'")).toBe("/compte/:x/commande/:x 1 - Chrome FR");
    expect(sql("select coalesce(string_agg(e::text, ' '), '') ~* 'jean|dupont|a@b|20261100042' from analytics.evenement e")).toBe("f");
    await ctx.close();
  });

  it("navigation SPA : une page vue par changement de chemin ; le référent externe avec la première seulement", async () => {
    debut();
    const ctx = await contexte();
    const page = await ouvrir(ctx, "exemple-a.test", "/accueil", { referer: "https://chatgpt.com/c/conversation-secrete?q=1" });
    await attendre(1);
    await page.evaluate(() => { history.pushState({}, "", "/tarifs"); });
    await attendre(2);
    await page.evaluate(() => { history.pushState({}, "", "/tarifs"); history.pushState({}, "", "/contact?utm_source=interne"); });
    await attendre(3);
    await page.goBack();
    await attendre(4); await calme();
    const c = posts().map((p) => JSON.parse(p.corps));
    expect(c.map((x) => new URL(x.u).pathname)).toEqual(["/accueil", "/tarifs", "/contact", "/tarifs"]);
    expect(c.map((x) => x.r ?? null)).toEqual(["https://chatgpt.com/c/conversation-secrete", null, null, null]);
    expect(new Set(c.map((x) => x.i)).size).toBe(4);
    expect(sql("select string_agg(chemin || ':' || coalesce(referent_hote, '-'), ' ' order by recu_le) from analytics.evenement where site_id = 'site-a'")).toBe("/accueil:chatgpt.com /tarifs:- /contact:- /tarifs:-");
    // Le moteur : une visite de quatre pages, attribuée au référent observé, comptée une fois.
    sql("call analytics.calculer()");
    expect(sql("select visiteurs || '|' || visites || '|' || pages_vues || '|' || rebonds from analytics.daily where site_id = 'site-a' and dimension = 'total'")).toBe("1|1|4|0");
    expect(sql("select page_entree || '>' || page_sortie || ' ' || referent_hote from analytics.session where site_id = 'site-a'")).toBe("/accueil>/tarifs chatgpt.com");
    await ctx.close();
  });

  it("consentement requis : rien avant l'acceptation, collecte après, arrêt au retrait", async () => {
    debut();
    const ctx = await contexte();
    const page = await ouvrir(ctx, "exemple-b.test", "/");
    await page.evaluate(() => { history.pushState({}, "", "/a"); history.pushState({}, "", "/b"); (window as any).oia("evenement", "clic"); });
    await calme(700);
    expect(posts(), "avant consentement").toHaveLength(0);
    expect(sql("select count(*) from analytics.evenement where site_id = 'site-b'")).toBe("0");

    await page.evaluate(() => (window as any).oia("consentement", true));
    await attendre(1); await calme();
    expect(posts(), "à l'acceptation : la page courante, rien d'antérieur").toHaveLength(1);
    expect(new URL(JSON.parse(posts()[0]!.corps).u).pathname).toBe("/b");
    expect(JSON.parse(posts()[0]!.corps).c).toBe(1);
    await page.evaluate(() => { history.pushState({}, "", "/c"); (window as any).oia("evenement", "achat", { plan: "pro" }); });
    await attendre(3); await calme();
    expect(posts()).toHaveLength(3);
    expect(sql("select string_agg(chemin || ':' || type, ' ' order by recu_le, type) from analytics.evenement where site_id = 'site-b'")).toBe("/b:1 /c:1 /c:2");

    await page.evaluate(() => (window as any).oia("consentement", false));
    await page.evaluate(() => { history.pushState({}, "", "/d"); history.pushState({}, "", "/e2"); (window as any).oia("evenement", "clic"); });
    await calme(700);
    expect(posts(), "après retrait").toHaveLength(3);
    expect(sql("select count(*) from analytics.evenement where site_id = 'site-b'")).toBe("3");
    await ctx.close();
  });

  it("retrait du consentement : le renvoi en attente est abandonné", async () => {
    debut();
    const ctx = await contexte();
    const page = await ouvrir(ctx, "exemple-b.test", "/attente");
    panne = 1;
    await page.evaluate(() => (window as any).oia("consentement", true));
    await attendre(1);
    await page.evaluate(() => (window as any).oia("consentement", false));     // avant le renvoi, prévu 2 s plus tard
    await calme(2800);
    expect(posts()).toHaveLength(1);
    expect(sql("select count(*) from analytics.evenement where chemin = '/attente'")).toBe("0");
    panne = 0;
    await ctx.close();
  });

  it("échec passager : un seul renvoi, même identifiant, une seule page vue", async () => {
    debut();
    const ctx = await contexte();
    panne = 1;
    await ouvrir(ctx, "exemple-a2.test", "/renvoi");
    await attendre(2, 5000); await calme();
    expect(posts()).toHaveLength(2);
    expect(JSON.parse(posts()[0]!.corps).i).toBe(JSON.parse(posts()[1]!.corps).i);
    expect(sql("select count(*) from analytics.evenement where chemin = '/renvoi'")).toBe("1");
    await ctx.close();
  });

  it("opposition du visiteur : persiste au rechargement, seule écriture de stockage", async () => {
    debut();
    const ctx = await contexte();
    const page = await ouvrir(ctx, "exemple-a2.test", "/opposition");
    await attendre(1);
    await page.evaluate(() => (window as any).oia("refuser"));
    expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(["oia_refus"]);
    await page.reload();
    await page.evaluate(() => { history.pushState({}, "", "/autre"); });
    await calme(700);
    expect(posts()).toHaveLength(1);
    await page.evaluate(() => (window as any).oia("accepter"));
    expect(await page.evaluate(() => localStorage.length)).toBe(0);
    await page.evaluate(() => { history.pushState({}, "", "/retour"); });
    await attendre(2);
    expect(posts()).toHaveLength(2);
    await ctx.close();
  });

  it("signal de départ : un seul envoi quand la page est quittée, si le site l'a activé", async () => {
    debut();
    sql("update analytics.sites set signal_depart = true where site_id = 'site-a2'");
    const ctx = await contexte();
    const page = await ouvrir(ctx, "depart.exemple-a2.test", "/article");
    await attendre(1);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
      document.dispatchEvent(new Event("visibilitychange"));                 // deux fois : un seul signal attendu
    });
    await attendre(2); await calme();
    expect(posts().map((p) => JSON.parse(p.corps).t)).toEqual([1, 3]);
    expect(sql("select string_agg(type::text, ',' order by recu_le) from analytics.evenement where chemin = '/article'")).toBe("1,3");
    sql("update analytics.sites set signal_depart = false where site_id = 'site-a2'");
    await ctx.close();
  });

  it("navigateur automatisé (navigator.webdriver) : rien n'est envoyé", async () => {
    debut();
    const automate = await chromium!.launch({ args: ["--host-resolver-rules=MAP *.test 127.0.0.1"] });
    const ctx = await automate.newContext({ userAgent: UA });
    const page = await ctx.newPage();
    await page.goto(url("exemple-a2.test", "/automate"));
    expect(await page.evaluate(() => navigator.webdriver)).toBe(true);
    await calme(700);
    expect(posts()).toHaveLength(0);
    await automate.close();
  });
});

describe.skipIf(Boolean(chromium))("bout en bout", () => {
  it("navigateur absent : tests de bout en bout NON EXÉCUTÉS", () => { expect(chromium).toBeNull(); });
});

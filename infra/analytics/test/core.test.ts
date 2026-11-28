import { describe, expect, it } from "vitest";
import { estRobot, familles } from "../src/core/agent";
import { Charge, preparer, signer, type ConfigSite } from "../src/core/evenement";
import { expurgerChemin, expurgerProprietes, hote } from "../src/core/expurger";
import { jourDuSite, tronquerAdresse, visiteur } from "../src/core/identite";
import { construire } from "../src/script/construire";

const ROBOTS = [
  "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
  "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
  "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
  "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
  "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
  "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)",
  "Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)",
  "Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)",
  "Mozilla/5.0 (compatible; Baiduspider/2.0; +http://www.baidu.com/search/spider.html)",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0.0.0 Safari/537.36",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Chrome-Lighthouse",
  "Mozilla/5.0 (Unknown; Linux x86_64) AppleWebKit/538.1 (KHTML, like Gecko) PhantomJS/2.1.1 Safari/538.1",
  "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  "Mozilla/5.0 (compatible; Pingdom.com_bot_version_1.4_(http://www.pingdom.com/))",
  "Mozilla/5.0 (compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)",
  "curl/8.4.0", "Wget/1.21.4", "python-requests/2.31.0", "Go-http-client/2.0", "axios/1.6.2", "node-fetch/1.0 (+https://github.com/bitinn/node-fetch)",
  "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)", "Twitterbot/1.0", "WhatsApp/2.23.20.0 A",
  "Mozilla/5.0 (compatible; MJ12bot/v1.4.8; http://mj12bot.com/)", "Mozilla/5.0 (compatible; DuckDuckBot-Https/1.1; https://duckduckgo.com/duckduckbot)",
  "Mozilla/5.0 (Linux; Android 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36 (compatible; Bytespider; spider-feedback@bytedance.com)",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 BingPreview/1.0b",
  "", "Mozilla/5.0",
];
const NAVIGATEURS: [string, string, string, string][] = [
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "Chrome", "Windows", "ordinateur"],
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0", "Edge", "Windows", "ordinateur"],
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0", "Firefox", "Windows", "ordinateur"],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15", "Safari", "macOS", "ordinateur"],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "Chrome", "macOS", "ordinateur"],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0", "Firefox", "macOS", "ordinateur"],
  ["Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "Chrome", "Linux", "ordinateur"],
  ["Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0", "Firefox", "Linux", "ordinateur"],
  ["Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "Chrome", "ChromeOS", "ordinateur"],
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1", "Safari", "iOS", "mobile"],
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1", "Chrome", "iOS", "mobile"],
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15", "Firefox", "iOS", "mobile"],
  ["Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1", "Safari", "iOS", "tablette"],
  ["Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36", "Chrome", "Android", "mobile"],
  ["Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36", "Samsung Internet", "Android", "mobile"],
  ["Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0", "Firefox", "Android", "mobile"],
  ["Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "Chrome", "Android", "tablette"],
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0", "Opera", "Windows", "ordinateur"],
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 YaBrowser/24.12.0.0 Safari/537.36", "Chrome", "Windows", "ordinateur"],
  ["Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 350.0.0.0", "Chrome", "Android", "mobile"],
];

describe("robots et familles d'agent", () => {
  it(`refuse ${ROBOTS.length} agents de robots sur ${ROBOTS.length}`, () => {
    expect(ROBOTS.filter((a) => !estRobot(a))).toEqual([]);
  });
  it(`accepte ${NAVIGATEURS.length} agents de navigateurs réels sur ${NAVIGATEURS.length}`, () => {
    expect(NAVIGATEURS.filter(([a]) => estRobot(a)).map(([a]) => a)).toEqual([]);
  });
  it("classe navigateur, système et appareil", () => {
    for (const [a, navigateur, systeme, appareil] of NAVIGATEURS) expect(familles(a), a).toEqual({ navigateur, systeme, appareil });
  });
});

describe("expurgation", () => {
  const PIEGES: [string, string][] = [
    ["/compte/jean.dupont@exemple.fr/commandes", "/compte/:x/commandes"],
    ["/compte/jean.dupont%40exemple.fr", "/compte/:x"],
    ["/reinitialiser/eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U", "/reinitialiser/:x"],
    ["/u/3f2b8c1e-7a4d-4e9b-9c1a-2b3c4d5e6f70/profil", "/u/:x/profil"],
    ["/partage/9f86d081884c7d659a2feaa0c55ad015a3bf4f1b", "/partage/:x"],
    ["/facture/20261100042", "/facture/:x"],
    ["/rappel/+33 6 12 34 56 78", "/rappel/:x"],
    ["/invitation/Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiYw", "/invitation/:x"],
    ["/blog/comment-choisir-un-velo?email=a@b.fr&token=abc#ancre", "/blog/comment-choisir-un-velo"],
    ["/produits/42", "/produits/42"],
    ["/blog/2026/11/les-dix-meilleures-randonnees-du-vercors", "/blog/2026/11/les-dix-meilleures-randonnees-du-vercors"],
    ["", "/"],
  ];
  it("retire les données personnelles des chemins, garde les chemins ordinaires", () => {
    for (const [entree, attendu] of PIEGES) expect(expurgerChemin(entree), entree).toBe(attendu);
  });
  it("du référent, ne garde que l'hôte", () => {
    expect(hote("https://www.ChatGPT.com/c/abc-123?q=secret#x")).toBe("chatgpt.com");
    expect(hote("android-app://com.google.android.gm/")).toBe("com.google.android.gm");   // référent d'application : conservé
    expect(hote("javascript:alert(1)")).toBeNull();
    expect(hote("")).toBeNull();
  });
  it("propriétés : noms refusés, valeurs sensibles remplacées, structure bornée", () => {
    expect(expurgerProprietes({ plan: "pro", quantite: 3, essai: true })).toEqual({ ok: true, proprietes: { plan: "pro", quantite: 3, essai: true } });
    for (const nom of ["email", "Email", "phone", "token", "password", "nom", "first_name", "user_id"]) expect(expurgerProprietes({ [nom]: "x" }), nom).toEqual({ ok: false });
    expect(expurgerProprietes({ contact: "jean@exemple.fr", ref: "3f2b8c1e-7a4d-4e9b-9c1a-2b3c4d5e6f70" })).toEqual({ ok: true, proprietes: { contact: ":x", ref: ":x" } });
    expect(expurgerProprietes({ a: { b: 1 } })).toEqual({ ok: false });
    expect(expurgerProprietes(Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`p${i}`, 1])))).toEqual({ ok: false });
    expect(expurgerProprietes(undefined)).toEqual({ ok: true, proprietes: null });
  });
});

describe("identité du visiteur", () => {
  const ua = NAVIGATEURS[0]![0];
  it("même adresse et même agent sur trois jours : trois identifiants sans relation", () => {
    const sels = [Buffer.alloc(32, 1), Buffer.alloc(32, 2), Buffer.alloc(32, 3)];
    const ids = sels.map((s) => visiteur(s, "site-a", "203.0.113.7", ua));
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{32}$/);
    // Aucun identifiant n'est dérivable d'un autre sans le sel : pas de préfixe ni de suffixe commun.
    expect(ids[0]!.slice(0, 8)).not.toBe(ids[1]!.slice(0, 8));
  });
  it("même visiteur sur deux sites le même jour : deux identifiants", () => {
    const s = Buffer.alloc(32, 9);
    expect(visiteur(s, "site-a", "203.0.113.7", ua)).not.toBe(visiteur(s, "site-b", "203.0.113.7", ua));
  });
  it("stable dans la journée pour un même visiteur", () => {
    const s = Buffer.alloc(32, 9);
    expect(visiteur(s, "site-a", "203.0.113.7", ua)).toBe(visiteur(s, "site-a", "203.0.113.7", ua));
  });
  it("troncature : dernier octet en IPv4, 80 derniers bits en IPv6", () => {
    expect(tronquerAdresse("203.0.113.7")).toBe("203.0.113.0");
    expect(tronquerAdresse("::ffff:203.0.113.7")).toBe("203.0.113.0");
    expect(tronquerAdresse("2001:0db8:85a3:0000:0000:8a2e:0370:7334")).toBe("2001:db8:85a3::");
    expect(tronquerAdresse("2001:db8:85a3::8a2e:370:7334")).toBe("2001:db8:85a3::");
    expect(tronquerAdresse("2001:db8::1")).toBe("2001:db8:0::");
  });
  it("jour civil du site", () => {
    expect(jourDuSite("Europe/Paris", new Date("2026-11-10T23:05:00Z"))).toBe("2026-11-11");
    expect(jourDuSite("UTC", new Date("2026-11-10T23:05:00Z"))).toBe("2026-11-10");
    expect(jourDuSite("America/Los_Angeles", new Date("2026-11-10T03:00:00Z"))).toBe("2026-11-09");
  });
});

describe("préparation d'un événement selon le mode du site", () => {
  const ua = NAVIGATEURS[0]![0];
  const ctx = { adresse: "203.0.113.7", agent: ua, pays: "fr", maintenant: new Date("2026-11-10T10:00:00Z") };
  const base = { site_id: "site-a", domaines: ["exemple-a.test"], fuseau: "Europe/Paris", actif: true, signal_depart: false };
  const essentiel: ConfigSite = { ...base, mode: "essentiel", consentement_requis: true, tronquer_ip: true };
  const avance: ConfigSite = { ...base, mode: "avance", consentement_requis: true, tronquer_ip: false };
  const c = (o: Partial<Charge> = {}): Charge => ({ k: "cleaaaaaaaaaaaaaaaaa", i: "3f2b8c1e-7a4d-4e9b-9c1a-2b3c4d5e6f70", t: 1, u: "https://exemple-a.test/produits/42", ...o });

  it("essentiel : page simple acceptée, adresse tronquée, aucun champ de campagne", () => {
    const r = preparer(c({ r: "https://chatgpt.com/c/xyz" }), essentiel, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.adresse).toBe("203.0.113.0");
    expect(r.ligne).toMatchObject({ chemin: "/produits/42", hote: "exemple-a.test", referent_hote: "chatgpt.com", pays: "FR", jour_site: "2026-11-10", appareil: "ordinateur" });
    expect(Object.keys(r.ligne).filter((k) => /utm|parametre|proprietes|consentement/.test(k))).toEqual([]);
  });
  it("essentiel : campagne, requête, propriétés ou signal de départ = événement refusé", () => {
    for (const o of [{ u: "https://exemple-a.test/?utm_source=lettre" }, { u: "https://exemple-a.test/?q=recherche" }, { t: 2 as const, n: "achat", p: { plan: "pro" } }, { t: 3 as const }]) {
      expect(preparer(c(o), essentiel, ctx)).toEqual({ ok: false, motif: "incompatible_mode" });
    }
    expect(preparer(c({ t: 2, n: "achat" }), essentiel, ctx).ok).toBe(true);
  });
  it("avancé : refus sans consentement ; avec consentement, campagne et propriétés conservées", () => {
    expect(preparer(c(), avance, ctx)).toEqual({ ok: false, motif: "sans_consentement" });
    const r = preparer(c({ c: 1, t: 2, n: "achat", p: { plan: "pro" }, u: "https://exemple-a.test/tarifs?utm_source=lettre&utm_campaign=noel&email=a@b.fr" }), avance, ctx);
    expect(r.ok && r.ligne).toMatchObject({ parametre_source: "utm_source", utm_source: "lettre", utm_campaign: "noel", proprietes: { plan: "pro" }, consentement: true, chemin: "/tarifs" });
    expect(r.ok && JSON.stringify(r.ligne)).not.toMatch(/a@b\.fr|email/);
    expect(r.ok && r.adresse).toBe("203.0.113.7");
  });
  it("une visite sans référent portant utm_source=chatgpt n'a pas de référent observé", () => {
    const r = preparer(c({ c: 1, u: "https://exemple-a.test/?utm_source=chatgpt" }), avance, ctx);
    expect(r.ok && r.ligne.referent_hote).toBeUndefined();
    expect(r.ok && r.ligne.utm_source).toBe("chatgpt");
  });
  it("référent interne ignoré ; robot, domaine étranger, site inactif, nom de propriété refusé", () => {
    const r = preparer(c({ r: "https://www.exemple-a.test/accueil" }), essentiel, ctx);
    expect(r.ok && r.ligne.referent_hote).toBeUndefined();
    expect(preparer(c(), essentiel, { ...ctx, agent: ROBOTS[0]! })).toEqual({ ok: false, motif: "robot" });
    expect(preparer(c({ u: "https://autre.test/" }), essentiel, ctx)).toEqual({ ok: false, motif: "domaine_non_declare" });
    expect(preparer(c(), { ...essentiel, actif: false }, ctx)).toEqual({ ok: false, motif: "site_inactif" });
    expect(preparer(c({ c: 1, t: 2, n: "achat", p: { email: "a@b.fr" } }), avance, ctx)).toEqual({ ok: false, motif: "propriete_refusee" });
    expect(preparer(c(), essentiel, { ...ctx, adresse: null })).toEqual({ ok: false, motif: "sans_adresse" });
  });
  it("la charge refuse tout champ inconnu", () => {
    expect(Charge.safeParse({ ...c(), ip: "1.2.3.4" }).success).toBe(false);
    expect(Charge.safeParse({ ...c(), i: "pas-un-uuid" }).success).toBe(false);
    expect(Charge.safeParse(c()).success).toBe(true);
  });
  it("la signature ajoute l'identifiant, sans adresse ni agent dans la ligne", () => {
    const r = preparer(c(), essentiel, ctx);
    if (!r.ok) throw new Error("préparation refusée");
    const l = signer(r.ligne, Buffer.alloc(32, 1), "site-a", r.adresse, r.agent);
    expect(l.visiteur).toMatch(/^[0-9a-f]{32}$/);
    expect(JSON.stringify(l)).not.toMatch(/203\.0\.113|Mozilla/);
  });
});

describe("script du navigateur", () => {
  it("taille compressée relevée, sous la cible de 1,5 Ko", () => {
    const r = construire();
    console.log(`script : ${r.octets} octets, ${r.compresse} octets compressés`);
    expect(r.compresse).toBeLessThanOrEqual(1536);
  });
  it("n'écrit ni cookie ni stockage, hors le drapeau d'opposition", () => {
    const { code } = construire();
    expect(code).not.toMatch(/document\.cookie|\.cookie\b|sessionStorage|indexedDB/);
    expect(code.match(/setItem\(/g) ?? []).toHaveLength(1);
    expect(code).toMatch(/setItem\("oia_refus"/);
  });
});

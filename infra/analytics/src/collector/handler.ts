import { Charge, preparer, signer, type ConfigSite, type Ligne, type Motif } from "../core/evenement.js";

/** Accès à la base, par le rôle dédié du collecteur. Quatre fonctions SQL, rien d'autre. */
export interface Depot {
  config(cle: string): Promise<ConfigSite | null>;
  sel(jour: string): Promise<Buffer>;
  ingerer(ligne: Ligne): Promise<string>;
  rejet(siteId: string | null, motif: string): Promise<void>;
}

export interface Options {
  /** Adresse du visiteur, donnée par l'hébergeur (en-tête non falsifiable par le client). */
  adresseDe(req: Request): string | null;
  paysDe(req: Request): string | null;
  /** Vrai si un relais s'intercale : l'adresse reçue serait alors celle du relais. */
  relaisDetecte(req: Request): boolean;
  maintenant?: () => Date;
  dureeCacheMs?: number;
}

const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type", "cache-control": "no-store" };
const rep = (status: number, corps: string | null = null) => new Response(corps, { status, headers: CORS });

/**
 * Le collecteur : un gestionnaire sans état. Il ne répond « reçu » (204) qu'après l'écriture en
 * base ; un refus est un 200 sans contenu ; un défaut technique est un 503, que le script renvoie
 * une fois avec le même identifiant. Ni l'adresse ni l'agent ne sont écrits ou journalisés.
 */
export function creerCollecteur(depot: Depot, opts: Options) {
  const maintenant = opts.maintenant ?? (() => new Date());
  const duree = opts.dureeCacheMs ?? 60_000;
  const configs = new Map<string, { a: number; v: ConfigSite | null }>();
  const sels = new Map<string, Buffer>();

  async function config(cle: string): Promise<ConfigSite | null> {
    const t = maintenant().getTime();
    const c = configs.get(cle);
    if (c && t - c.a < duree) return c.v;
    const v = await depot.config(cle);
    if (configs.size > 5000) configs.clear();
    configs.set(cle, { a: t, v });
    return v;
  }
  async function sel(jour: string): Promise<Buffer> {
    let s = sels.get(jour);
    if (!s) {
      s = await depot.sel(jour);
      for (const k of sels.keys()) if (k < jour) sels.delete(k);   // le sel de la veille ne reste pas en mémoire
      sels.set(jour, s);
    }
    return s;
  }
  const refuser = async (site: string | null, motif: Motif | "cle_inconnue") => {
    try { await depot.rejet(site, motif); } catch { /* le compteur de rejets ne doit jamais faire échouer une réponse */ }
    return rep(200);
  };

  return async function collecter(req: Request): Promise<Response> {
    const chemin = new URL(req.url).pathname;
    if (req.method === "OPTIONS") return rep(204);
    if (req.method === "GET" && chemin === "/diag") {
      // Diagnostic du chemin réseau : le pays vu et la présence d'un relais. Jamais l'adresse.
      return new Response(JSON.stringify({ pays: opts.paysDe(req), adresse_vue: opts.adresseDe(req) !== null, relais: opts.relaisDetecte(req) }), { status: 200, headers: { ...CORS, "content-type": "application/json" } });
    }
    if (req.method !== "POST" || chemin !== "/e") return rep(404);

    let brut: string;
    try { brut = await req.text(); } catch { return rep(400); }
    if (brut.length > 4096) return rep(413);
    let charge: Charge;
    try {
      const lu = Charge.safeParse(JSON.parse(brut));
      if (!lu.success) return refuser(null, "invalide");
      charge = lu.data;
    } catch { return refuser(null, "invalide"); }

    try {
      const site = await config(charge.k);
      if (!site) return refuser(null, "cle_inconnue");
      const p = preparer(charge, site, { adresse: opts.adresseDe(req), agent: req.headers.get("user-agent"), pays: opts.paysDe(req), maintenant: maintenant() });
      if (!p.ok) return refuser(site.site_id, p.motif);
      const ligne = signer(p.ligne, await sel(p.ligne.jour_site), site.site_id, p.adresse, p.agent);
      const r = await depot.ingerer(ligne);            // la réponse attend l'écriture
      return r === "ecrit" || r === "deja_recu" ? rep(204) : rep(200);
    } catch {
      return rep(503);                                 // rien n'est confirmé : le script renverra
    }
  };
}

/** Lecture des en-têtes de l'hébergeur Vercel (hypothèses à vérifier au déploiement, voir le rapport). */
export const optionsVercel: Options = {
  adresseDe: (req) => req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
  paysDe: (req) => req.headers.get("x-vercel-ip-country"),
  relaisDetecte: (req) => {
    const relaye = req.headers.get("x-vercel-forwarded-for");
    const vu = req.headers.get("x-real-ip");
    return Boolean(req.headers.get("via") || req.headers.get("forwarded") || req.headers.get("cf-connecting-ip") || (relaye && vu && relaye.split(",")[0]!.trim() !== vu));
  },
};

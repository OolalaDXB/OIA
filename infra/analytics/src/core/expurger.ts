/**
 * Expurgation : aucune donnée personnelle ne doit entrer par une adresse, un référent ou une
 * propriété d'événement. Appliquée dans le script du navigateur, puis de nouveau ici, côté
 * collecteur : le navigateur n'est jamais la seule barrière.
 */
export const MARQUE = ":x";

const COURRIEL = /[^/\s@]+(@|%40)[^/\s@]+\.[a-z]{2,}/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JETON = /^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/;
const HEXA = /^[0-9a-f]{16,}$/i;
const CHIFFRES = /\d{7,}/;
const TELEPHONE = /^\+?[\d\s().-]{9,}$/;
/** Longue chaîne opaque : au moins 24 caractères mêlant lettres et chiffres, sans tiret de mots. */
const OPAQUE = /^(?=.*\d)(?=.*[a-z])[A-Za-z0-9_=+~-]{24,}$/i;

export function estSensible(segment: string): boolean {
  let s = segment;
  try { s = decodeURIComponent(segment); } catch { /* segment mal encodé : jugé tel quel */ }
  return COURRIEL.test(s) || UUID.test(s) || JETON.test(s) || HEXA.test(s) || CHIFFRES.test(s) || TELEPHONE.test(s) || OPAQUE.test(s);
}

/** Chemin sans requête ni fragment, segments sensibles remplacés, longueur bornée. */
export function expurgerChemin(chemin: string): string {
  const brut = (chemin.split(/[?#]/)[0] ?? "") || "/";
  const net = brut.split("/").map((s) => (s && estSensible(s) ? MARQUE : s)).join("/");
  return (net.startsWith("/") ? net : `/${net}`).slice(0, 500);
}

const NOMS_REFUSES = /^(e-?mail|mail|courriel|phone|tel|telephone|mobile|token|jeton|password|passwd|pwd|mot_?de_?passe|name|nom|prenom|first_?name|last_?name|full_?name|address|adresse|ip|user_?id|uid|ssn|iban|card|carte)$/i;

/**
 * Propriétés d'un événement personnalisé : au plus 20, noms simples, valeurs courtes ; un nom
 * de la liste de refus fait rejeter l'événement entier ; une valeur sensible est remplacée.
 */
export function expurgerProprietes(p: unknown): { ok: true; proprietes: Record<string, string | number | boolean> | null } | { ok: false } {
  if (p === undefined || p === null) return { ok: true, proprietes: null };
  if (typeof p !== "object" || Array.isArray(p)) return { ok: false };
  const entrees = Object.entries(p as Record<string, unknown>);
  if (entrees.length > 20) return { ok: false };
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of entrees) {
    if (!/^[a-z][a-z0-9_]{0,39}$/i.test(k) || NOMS_REFUSES.test(k)) return { ok: false };
    if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    else if (typeof v === "boolean") out[k] = v;
    else if (typeof v === "string") out[k] = v.length > 200 || estSensible(v) || /\s/.test(v) && COURRIEL.test(v) ? MARQUE : v;
    else return { ok: false };
  }
  return { ok: true, proprietes: entrees.length ? out : null };
}

/** Hôte en minuscules, sans « www. ». Rien d'autre d'une adresse de référent n'est conservé. */
export function hote(adresse: string | null | undefined): string | null {
  if (!adresse) return null;
  try {
    const u = new URL(adresse);
    if (u.protocol !== "http:" && u.protocol !== "https:" && u.protocol !== "android-app:") return null;
    const h = u.hostname.toLowerCase().replace(/^www\./, "");
    return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h) ? h : null;
  } catch {
    return null;
  }
}

export const dansDomaine = (h: string, domaines: string[]) => domaines.some((d) => h === d || h.endsWith(`.${d}`));

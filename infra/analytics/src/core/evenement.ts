import { z } from "zod";
import { estRobot, familles } from "./agent.js";
import { dansDomaine, expurgerChemin, expurgerProprietes, hote } from "./expurger.js";
import { jourDuSite, tronquerAdresse, visiteur } from "./identite.js";

/** Ce que le script envoie. Champs inconnus refusés. */
export const Charge = z.object({
  k: z.string().regex(/^[a-z0-9]{16,40}$/),               // clé publique du site
  i: z.string().uuid(),                                    // identifiant de l'événement, réutilisé au renvoi
  t: z.union([z.literal(1), z.literal(2), z.literal(3)]),  // page, événement, départ de page
  u: z.string().min(8).max(2000),                          // adresse de la page, déjà expurgée par le script
  r: z.string().max(2000).optional(),                      // document.referrer (première page seulement)
  n: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9 _:.-]{0,63}$/).optional(),
  p: z.record(z.unknown()).optional(),
  c: z.literal(1).optional(),                              // consentement donné
}).strict();
export type Charge = z.infer<typeof Charge>;

export interface ConfigSite {
  site_id: string; domaines: string[]; fuseau: string; actif: boolean;
  mode: "essentiel" | "avance"; consentement_requis: boolean; tronquer_ip: boolean; signal_depart: boolean;
}

export interface Contexte { adresse: string | null; agent: string | null; pays: string | null; maintenant: Date }

export type Motif = "invalide" | "site_inactif" | "domaine_non_declare" | "robot" | "sans_adresse" | "incompatible_mode" | "sans_consentement" | "propriete_refusee";

const CAMPAGNE = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
const propre = (v: string | null) => (v ? v.trim().slice(0, 120) || null : null);

export interface Ligne extends Record<string, unknown> { cle: string; id: string; jour_site: string }

/**
 * Tous les contrôles qui ne demandent pas la base, dans l'ordre. Rend la ligne à écrire (sans le
 * visiteur, qui demande le sel) ou le motif du refus. Ne conserve ni adresse ni agent.
 */
export function preparer(c: Charge, site: ConfigSite, ctx: Contexte):
  { ok: true; ligne: Ligne; adresse: string; agent: string } | { ok: false; motif: Motif } {
  if (!site.actif) return { ok: false, motif: "site_inactif" };
  let page: URL;
  try { page = new URL(c.u); } catch { return { ok: false, motif: "invalide" }; }
  if (page.protocol !== "https:" && page.protocol !== "http:") return { ok: false, motif: "invalide" };
  const h = page.hostname.toLowerCase();
  if (!dansDomaine(h.replace(/^www\./, ""), site.domaines) && !dansDomaine(h, site.domaines)) return { ok: false, motif: "domaine_non_declare" };
  if (estRobot(ctx.agent)) return { ok: false, motif: "robot" };
  if (!ctx.adresse) return { ok: false, motif: "sans_adresse" };
  if ((c.t === 2) !== (c.n !== undefined)) return { ok: false, motif: "invalide" };

  // Campagne : lue dans l'adresse envoyée. En mode essentiel, le script n'en envoie pas : en
  // recevoir une signale un script mal configuré ou contourné, et l'événement est refusé.
  const q = page.searchParams;
  const source = q.get("utm_source") ? "utm_source" : q.get("source") ? "source" : q.get("ref") ? "ref" : null;
  const aCampagne = source !== null || CAMPAGNE.slice(1).some((k) => q.get(k));
  if (c.t === 3 && !site.signal_depart) return { ok: false, motif: "incompatible_mode" };
  if (site.mode === "essentiel" && (aCampagne || c.p !== undefined || [...q.keys()].length > 0)) return { ok: false, motif: "incompatible_mode" };
  if (site.mode === "avance" && site.consentement_requis && c.c !== 1) return { ok: false, motif: "sans_consentement" };

  const props = expurgerProprietes(c.p);
  if (!props.ok) return { ok: false, motif: "propriete_refusee" };

  // Référent : celui que le script a lu dans document.referrer. Jamais l'en-tête HTTP de la requête.
  const ref = hote(c.r);
  const referent = ref && !dansDomaine(ref, site.domaines) ? ref : null;

  const f = familles(ctx.agent!);
  const ligne: Ligne = {
    cle: c.k, id: c.i, type: c.t, hote: h, chemin: expurgerChemin(page.pathname), jour_site: jourDuSite(site.fuseau, ctx.maintenant),
    ...(c.n !== undefined ? { nom: c.n } : {}),
    ...(referent ? { referent_hote: referent } : {}),
    ...(site.mode === "avance" && source ? { parametre_source: source, utm_source: propre(q.get(source)) } : {}),
    ...(site.mode === "avance" ? Object.fromEntries(CAMPAGNE.slice(1).map((k) => [k, propre(q.get(k))]).filter(([, v]) => v)) : {}),
    ...(ctx.pays && /^[A-Za-z]{2}$/.test(ctx.pays) ? { pays: ctx.pays.toUpperCase() } : {}),
    appareil: f.appareil, navigateur: f.navigateur, systeme: f.systeme,
    ...(props.proprietes ? { proprietes: props.proprietes } : {}),
    ...(c.c === 1 ? { consentement: true } : {}),
  };
  return { ok: true, ligne, adresse: site.tronquer_ip ? tronquerAdresse(ctx.adresse) : ctx.adresse, agent: ctx.agent! };
}

export const signer = (ligne: Ligne, sel: Buffer, siteId: string, adresse: string, agent: string): Ligne =>
  ({ ...ligne, visiteur: visiteur(sel, siteId, adresse, agent) });

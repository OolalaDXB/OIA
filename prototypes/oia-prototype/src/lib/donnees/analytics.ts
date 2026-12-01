import { supabase } from "@/lib/supabase";

/**
 * OIA Analytics : lecture du contrat docs/interface/contrat-donnees-analytics.md (version 1).
 * Uniquement des fonctions de contrat, avec la session de l'utilisateur. Aucune table, aucune
 * ligne de visite, aucune clé de service. Sans connexion : démonstration, marquée fictive.
 */
export type Provenance = "oia_analytics" | "plausible_csv";
export type SiteAnalytics = { site_id: string; domaines: string[]; mode: "essentiel" | "avance"; statut_script: "en_attente" | "verifie" | "muet"; dernier_evenement_le: string | null; bascule_le: string | null; cle_publique: string; fuseau?: string; actif?: boolean; consentement_requis?: boolean; signal_depart?: boolean; script_verifie_le?: string | null; quota_atteint?: boolean | null };
/** État d'une valeur rendue : ne jamais confondre absence de trafic, effectif masqué, arrondi et mesure absente. */
export type Etat = "non_mesure" | "aucune" | "insuffisant" | "arrondi" | "exact";
export type Synthese = { visiteurs_quotidiens_cumules: number | null; visites: number | null; pages_vues: number | null; taux_rebond: number | null; duree_moyenne_s: number | null; jours_mesures: number; provenances: Provenance[] | null; arrondi: boolean; etat?: Etat };
export type JourSerie = { jour: string; provenance: Provenance; visiteurs: number | null; visites: number | null; pages_vues: number | null; rebonds: number | null; duree_s: number | null; etat?: Etat };
export type LigneVentilation = { cle: string; visiteurs: number | null; visites: number | null; pages_vues: number | null; occurrences: number | null };
export type Preuve = "referent_observe" | "campagne_declaree" | "source_plausible";
export type LigneIa = { moteur: string; preuve: Preuve; visites: number; version_regles: number };
export type LigneRejet = { jour: string; motif: string; nombre: number };
export type Dimension = "referent" | "page" | "page_entree" | "pays" | "appareil";

export type ClientRpc = { rpc: (nom: string, params?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>; from: (table: string) => { select: (colonnes: string) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }> } };
const defaut = supabase as unknown as ClientRpc;

/** La migration analytics n'est pas encore appliquée sur la base : le contrat n'existe pas. */
export class AnalyticsIndisponible extends Error {}
function lever(e: { message: string; code?: string }): never {
  if (e.code === "PGRST202" || e.code === "PGRST205" || e.code === "42883" || e.code === "42P01" || /could not find|does not exist/i.test(e.message)) throw new AnalyticsIndisponible("OIA Analytics n'est pas encore en service sur cette base.");
  throw new Error(e.message);
}
async function appeler<T>(nom: string, params: Record<string, unknown>, client: ClientRpc): Promise<T> {
  const { data, error } = await client.rpc(nom, params);
  if (error) lever(error);
  return data as T;
}

export async function lireSites(client: ClientRpc = defaut): Promise<SiteAnalytics[]> {
  const { data, error } = await client.from("ana_sites_v1").select("site_id, domaines, mode, statut_script, dernier_evenement_le, bascule_le, cle_publique, fuseau, actif, consentement_requis, signal_depart, script_verifie_le, quota_atteint");
  if (error) lever(error);
  return ((data as SiteAnalytics[] | null) ?? []).sort((a, b) => a.site_id.localeCompare(b.site_id));
}
const p = (site: string, per: Periode) => ({ p_site: site, p_du: per.du, p_au: per.au });
export const lireSynthese = async (site: string, per: Periode, c: ClientRpc = defaut) => (await appeler<Synthese[]>("ana_synthese_v1", p(site, per), c))[0] ?? null;
export const lireSerie = (site: string, per: Periode, c: ClientRpc = defaut) => appeler<JourSerie[]>("ana_serie_v1", p(site, per), c);
export const lireVentilation = (site: string, per: Periode, dimension: Dimension, c: ClientRpc = defaut) => appeler<LigneVentilation[]>("ana_ventilation_v1", { ...p(site, per), p_dimension: dimension, p_limite: 10 }, c);
export const lireTraficIa = (site: string, per: Periode, c: ClientRpc = defaut) => appeler<LigneIa[]>("ana_trafic_ia_v1", p(site, per), c);
export const lireQualite = (site: string, per: Periode, c: ClientRpc = defaut) => appeler<LigneRejet[]>("ana_qualite_v1", p(site, per), c);

// ---------------------------------------------------------------- périodes et présentation
export type Periode = { du: string; au: string };
export const PERIODES = [{ id: "7", label: "7 jours", jours: 7 }, { id: "30", label: "30 jours", jours: 30 }, { id: "90", label: "90 jours", jours: 90 }] as const;
const iso = (d: Date) => d.toISOString().slice(0, 10);
/** Les n derniers jours complets, hier compris : le jour en cours n'est pas fini. */
export function periode(jours: number, maintenant: Date = new Date()): Periode {
  const fin = new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate() - 1));
  const debut = new Date(fin); debut.setUTCDate(fin.getUTCDate() - (jours - 1));
  return { du: iso(debut), au: iso(fin) };
}

export const NON_MESURABLE = "Non mesurable";
export const nombre = (v: number | null | undefined) => v === null || v === undefined ? NON_MESURABLE : v.toLocaleString("fr-FR");
export const pourcent = (v: number | null | undefined) => v === null || v === undefined ? NON_MESURABLE : `${(v * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;
export function duree(s: number | null | undefined) {
  if (s === null || s === undefined) return NON_MESURABLE;
  const m = Math.floor(s / 60), r = Math.round(s % 60);
  return m ? `${m} min ${String(r).padStart(2, "0")} s` : `${r} s`;
}

export const LIBELLE_PREUVE: Record<Preuve, { court: string; explication: string }> = {
  referent_observe: { court: "Référent observé", explication: "Le navigateur du visiteur a transmis l'adresse de l'assistant." },
  campagne_declaree: { court: "Source déclarée dans le lien", explication: "Le lien nommait l'assistant, sans référent observé. Une déclaration, pas une observation." },
  source_plausible: { court: "Historique importé", explication: "Libellé repris de Plausible : on ne sait pas s'il était observé ou déclaré." },
};
export const LIBELLE_MOTEUR: Record<string, string> = { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini", perplexity: "Perplexity", copilot: "Copilot", mistral: "Mistral", deepseek: "DeepSeek", grok: "Grok", phind: "Phind", "meta-ai": "Meta AI" };
export const moteur = (id: string) => LIBELLE_MOTEUR[id] ?? id;
/** Moteurs que Visibility mesure : les autres n'ont que du trafic, sans mentions en regard. */
export const MOTEURS_VISIBILITY = ["chatgpt", "claude", "gemini", "perplexity", "mistral"];

export const LIBELLE_REJET: Record<string, string> = {
  robot: "Robots et navigateurs automatisés", domaine_non_declare: "Page d'un domaine non déclaré pour ce site", incompatible_mode: "Script réglé sur un autre mode que le site",
  sans_consentement: "Envoi sans consentement", invalide: "Envoi mal formé", propriete_refusee: "Propriété d'événement refusée (donnée personnelle possible)",
  site_inactif: "Site désactivé", sans_adresse: "Adresse du visiteur absente", jour_incoherent: "Horloge incohérente", volume_anormal: "Visiteurs au volume anormal, écartés du calcul", cle_inconnue: "Clé de site inconnue",
};
export const LIBELLE_CLE: Record<string, string> = { "(aucun)": "Accès direct ou référent absent", "(autres)": "Autres (regroupés)", "(inconnu)": "Inconnu" };
export const LIBELLE_STATUT: Record<SiteAnalytics["statut_script"], string> = { en_attente: "En attente du premier envoi", verifie: "Le script remonte des données", muet: "Le site n'émet plus" };

/** Lignes d'une ventilation, avec leur part du total affiché (jamais d'une valeur absente). */
const nomsPays = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["fr"], { type: "region" }) : null;
/** Nom français d'un pays à partir de son code ; le code tel quel s'il est inconnu. */
export function pays(code: string) {
  if (!/^[A-Z]{2}$/.test(code)) return LIBELLE_CLE[code] ?? code;
  try { return nomsPays?.of(code) ?? code; } catch { return code; }
}
export function parts(lignes: LigneVentilation[], mesure: "visites" | "pages_vues", dimension?: Dimension) {
  const total = lignes.reduce((s, l) => s + (l[mesure] ?? 0), 0);
  return lignes.map((l) => ({ cle: l.cle, libelle: dimension === "pays" ? pays(l.cle) : LIBELLE_CLE[l.cle] ?? l.cle, valeur: l[mesure], part: total > 0 && l[mesure] !== null ? (l[mesure] as number) / total : null }));
}
/** Trafic IA regroupé par moteur ; les preuves restent des lignes distinctes, jamais sommées. */
export function parMoteur(lignes: LigneIa[]) {
  const m = new Map<string, LigneIa[]>();
  for (const l of lignes) m.set(l.moteur, [...(m.get(l.moteur) ?? []), l]);
  const ordre: Preuve[] = ["referent_observe", "campagne_declaree", "source_plausible"];
  return [...m].map(([id, ls]) => ({ id, nom: moteur(id), mesureParVisibility: MOTEURS_VISIBILITY.includes(id), preuves: ls.sort((a, b) => ordre.indexOf(a.preuve) - ordre.indexOf(b.preuve)) }))
    .sort((a, b) => Math.max(...b.preuves.map((x) => x.visites)) - Math.max(...a.preuves.map((x) => x.visites)) || a.nom.localeCompare(b.nom));
}
export const rejetsParMotif = (lignes: LigneRejet[]) => {
  const m = new Map<string, number>();
  for (const l of lignes) m.set(l.motif, (m.get(l.motif) ?? 0) + l.nombre);
  return [...m].map(([motif, n]) => ({ motif, libelle: LIBELLE_REJET[motif] ?? motif, nombre: n })).sort((a, b) => b.nombre - a.nombre);
};
export const aHistoriqueImporte = (serie: JourSerie[]) => serie.some((j) => j.provenance === "plausible_csv");

// ---------------------------------------------------------------- démonstration (fictive, sans connexion)
export const sitesDemo: SiteAnalytics[] = [{ site_id: "studio-ardoise", domaines: ["studio-ardoise.exemple"], mode: "avance", statut_script: "verifie", dernier_evenement_le: new Date(Date.now() - 60_000).toISOString(), bascule_le: null, cle_publique: "cledemonstration0000" }];
export function serieDemo(per: Periode): JourSerie[] {
  const out: JourSerie[] = []; const d = new Date(`${per.du}T00:00:00Z`); const fin = new Date(`${per.au}T00:00:00Z`); let i = 0;
  for (; d <= fin; d.setUTCDate(d.getUTCDate() + 1), i++) {
    const semaine = d.getUTCDay() === 0 || d.getUTCDay() === 6 ? 0.6 : 1;
    const visites = Math.round((180 + 40 * Math.sin(i / 3) + i) * semaine);
    out.push({ jour: iso(d), provenance: "oia_analytics", visiteurs: Math.round(visites * 0.86), visites, pages_vues: Math.round(visites * 2.1), rebonds: Math.round(visites * 0.48), duree_s: visites * 74 });
  }
  return out;
}
export function syntheseDemo(serie: JourSerie[]): Synthese {
  const s = (k: "visiteurs" | "visites" | "pages_vues" | "rebonds" | "duree_s") => serie.reduce((t, j) => t + (j[k] ?? 0), 0);
  const visites = s("visites");
  return { visiteurs_quotidiens_cumules: s("visiteurs"), visites, pages_vues: s("pages_vues"), taux_rebond: visites ? s("rebonds") / visites : null, duree_moyenne_s: visites ? Math.round(s("duree_s") / visites) : null, jours_mesures: serie.length, provenances: ["oia_analytics"], arrondi: false };
}
const v = (cle: string, visites: number, pages_vues: number): LigneVentilation => ({ cle, visiteurs: Math.round(visites * 0.9), visites, pages_vues, occurrences: null });
export const ventilationsDemo: Record<Dimension, LigneVentilation[]> = {
  referent: [v("(aucun)", 2410, 4900), v("google.com", 1840, 3980), v("chatgpt.com", 215, 520), v("linkedin.com", 180, 300), v("perplexity.ai", 95, 230), v("bing.com", 70, 140)],
  page: [v("/", 2100, 2600), v("/realisations", 980, 1450), v("/tarifs", 760, 900), v("/contact", 410, 430), v("/blog/choisir-une-ardoise", 380, 400)],
  page_entree: [v("/", 2900, 6200), v("/blog/choisir-une-ardoise", 720, 1100), v("/realisations", 640, 1500), v("/tarifs", 330, 700)],
  pays: [v("FR", 3900, 8300), v("BE", 420, 880), v("CH", 310, 640), v("CA", 180, 360)],
  appareil: [v("mobile", 2700, 5200), v("ordinateur", 1950, 4600), v("tablette", 160, 380)],
};
export const traficIaDemo: LigneIa[] = [
  { moteur: "chatgpt", preuve: "referent_observe", visites: 215, version_regles: 1 }, { moteur: "chatgpt", preuve: "campagne_declaree", visites: 60, version_regles: 1 },
  { moteur: "perplexity", preuve: "referent_observe", visites: 95, version_regles: 1 }, { moteur: "gemini", preuve: "referent_observe", visites: 40, version_regles: 1 },
  { moteur: "copilot", preuve: "referent_observe", visites: 25, version_regles: 1 },
];
export const qualiteDemo: LigneRejet[] = [{ jour: "2026-11-20", motif: "robot", nombre: 412 }, { jour: "2026-11-21", motif: "robot", nombre: 380 }, { jour: "2026-11-21", motif: "domaine_non_declare", nombre: 6 }];

// ---------------------------------------------------------------- restitution, comparaison, export
export const INSUFFISANT = "—";
/** Zéro constaté : « 0 ». Effectif masqué : « — ». Valeur arrondie : « ≈ 120 ». Mesure absente : « Non mesurable ». */
export function afficher(valeur: number | null | undefined, etat: Etat | undefined): string {
  if (etat === "insuffisant") return INSUFFISANT;
  if (valeur === null || valeur === undefined || etat === "non_mesure") return NON_MESURABLE;
  return etat === "arrondi" ? `≈ ${valeur.toLocaleString("fr-FR")}` : valeur.toLocaleString("fr-FR");
}
export const LIBELLE_ETAT: Record<Etat, string> = { non_mesure: "Non mesuré sur cette période", aucune: "Aucune visite constatée", insuffisant: "Effectif insuffisant pour être affiché", arrondi: "Valeur arrondie à la dizaine", exact: "" };

/** La période de même durée qui précède immédiatement. */
export function periodePrecedente(per: Periode): Periode {
  const du = new Date(`${per.du}T00:00:00Z`), au = new Date(`${per.au}T00:00:00Z`);
  const jours = Math.round((au.getTime() - du.getTime()) / 86_400_000) + 1;
  const fin = new Date(du); fin.setUTCDate(du.getUTCDate() - 1);
  const debut = new Date(fin); debut.setUTCDate(fin.getUTCDate() - (jours - 1));
  return { du: iso(debut), au: iso(fin) };
}
/** Évolution en pourcentage ; null si l'une des deux valeurs est absente, masquée ou si la base est nulle. */
export function evolution(avant: number | null | undefined, apres: number | null | undefined): number | null {
  if (avant === null || avant === undefined || apres === null || apres === undefined || avant === 0) return null;
  return (apres - avant) / avant;
}
export const texteEvolution = (e: number | null) => e === null ? "Évolution non mesurable" : `${e > 0 ? "+" : ""}${(e * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;

/** Une cellule commençant par = + - @ (ou une tabulation) serait lue comme une formule par un tableur : on la neutralise. */
const champ = (v: unknown) => { const brut = v === null || v === undefined ? "" : String(v); const t = typeof v === "string" && /^[=+\-@\t\r]/.test(brut) ? `'${brut}` : brut; return /[",;\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
/** Export CSV de ce qui est affiché : les valeurs déjà arrondies ou masquées, jamais plus. */
export function versCsv(serie: JourSerie[], ventilations: Partial<Record<Dimension, LigneVentilation[]>>): string {
  const l: string[] = ["section,cle,visiteurs,visites,pages_vues,etat,provenance"];
  for (const j of serie) l.push(["jour", j.jour, j.visiteurs, j.visites, j.pages_vues, j.etat ?? "", j.provenance].map(champ).join(","));
  for (const [dim, lignes] of Object.entries(ventilations)) for (const x of lignes ?? []) l.push([dim, x.cle, x.visiteurs, x.visites, x.pages_vues, "", ""].map(champ).join(","));
  return `${l.join("\n")}\n`;
}

// ---------------------------------------------------------------- temps réel, objectifs, filtres, alertes
export type TempsReel = { visiteurs_actifs: number | null; pages_vues: number | null; depuis: string };
export type Objectif = { objectif_id: number; nom: string; type: "evenement" | "page"; cible: string; conversions: number | null; visites: number | null; taux: number | null };
export type ResultatFiltre = { disponible: boolean; raison: string | null; visites: number | null; pages_vues: number | null; rebonds: number | null; duree_s: number | null; couvert_du?: string | null; couvert_au?: string | null; partiel?: boolean | null };
export type EtatCollecte = { ouverte: boolean; raison: string | null };
export const lireCollecte = async (site: string, c: ClientRpc = defaut) => (await appeler<EtatCollecte[]>("ana_collecte_v1", { p_site: site }, c))[0] ?? null;
export type Alerte = { site_id: string; type: string; detail: string; ouverte_le: string };
export type CleFiltre = "referent_hote" | "pays" | "appareil" | "page_entree";
export const FILTRES: { cle: CleFiltre; label: string; dimension: Dimension }[] = [
  { cle: "referent_hote", label: "Référent", dimension: "referent" }, { cle: "pays", label: "Pays", dimension: "pays" },
  { cle: "appareil", label: "Appareil", dimension: "appareil" }, { cle: "page_entree", label: "Page d'entrée", dimension: "page_entree" },
];
export const lireTempsReel = async (site: string, c: ClientRpc = defaut) => (await appeler<TempsReel[]>("ana_temps_reel_v1", { p_site: site }, c))[0] ?? null;
export const lireObjectifs = (site: string, per: Periode, c: ClientRpc = defaut) => appeler<Objectif[]>("ana_objectifs_v1", p(site, per), c);
export const lireFiltre = async (site: string, per: Periode, filtres: Partial<Record<CleFiltre, string>>, c: ClientRpc = defaut) => (await appeler<ResultatFiltre[]>("ana_filtrer_v1", { ...p(site, per), p_filtres: filtres }, c))[0] ?? null;
export const lireAlertes = (c: ClientRpc = defaut) => appeler<Alerte[]>("ana_alertes_v1", {}, c);
export const LIBELLE_ALERTE: Record<string, string> = { site_muet: "Le site n'émet plus", rejets_en_hausse: "Envois écartés en forte hausse" };

// ---------------------------------------------------------------- organisations (comptes de la plateforme)
export type Organisation = { organisation_id: string; nom: string; offre: string; mon_role: "owner" | "admin" | "member" | "viewer"; sites_max: number; evenements_mensuels: number; evenements_du_mois: number; sites: number };
export async function lireOrganisations(client: ClientRpc = defaut): Promise<Organisation[]> {
  const { data, error } = await client.from("plateforme_organisations_v1").select("organisation_id, nom, offre, mon_role, sites_max, evenements_mensuels, evenements_du_mois, sites");
  if (error) lever(error);
  return ((data as Organisation[] | null) ?? []).sort((x, y) => x.nom.localeCompare(y.nom));
}
export const creerOrganisation = (nom: string, c: ClientRpc = defaut) => appeler<string>("plateforme_creer_organisation_v1", { p_nom: nom }, c);
export const peutAdministrer = (o: Organisation) => o.mon_role === "owner" || o.mon_role === "admin";
export const LIBELLE_OFFRE: Record<string, string> = { free: "Gratuite", pro: "Pro", business: "Business", agency: "Agence" };

// ---------------------------------------------------------------- réglages d'un site (installation autonome)
export const ajouterSite = (url: string, fuseau: string, organisation?: string, c: ClientRpc = defaut) => appeler<string>("ana_ajouter_site_v1", { p_url: url, p_fuseau: fuseau, ...(organisation ? { p_organisation: organisation } : {}) }, c);
export type Reglages = { mode?: "essentiel" | "avance"; fuseau?: string; domaines?: string[]; consentement_requis?: boolean; signal_depart?: boolean; actif?: boolean };
export const reglerSite = (site: string, r: Reglages, c: ClientRpc = defaut) => appeler<null>("ana_regler_site_v1", {
  p_site: site, p_mode: r.mode ?? null, p_fuseau: r.fuseau ?? null, p_domaines: r.domaines ?? null,
  p_consentement_requis: r.consentement_requis ?? null, p_signal_depart: r.signal_depart ?? null, p_actif: r.actif ?? null }, c);
export const definirObjectif = (site: string, nom: string, type: "evenement" | "page", cible: string, c: ClientRpc = defaut) => appeler<number>("ana_definir_objectif_v1", { p_site: site, p_nom: nom, p_type: type, p_cible: cible }, c);
export const retirerObjectif = (id: number, c: ClientRpc = defaut) => appeler<null>("ana_retirer_objectif_v1", { p_objectif: id }, c);

/** Adresse saisie → adresse acceptée par le contrat : https, minuscules, sans chemin. Null si invalide. */
export function normaliserAdresse(saisie: string): string | null {
  const t = saisie.trim().toLowerCase();
  if (!t) return null;
  try {
    const u = new URL(/^https?:\/\//.test(t) ? t : `https://${t}`);
    return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(u.hostname) ? `https://${u.hostname}` : null;
  } catch { return null; }
}
/** Domaine du collecteur : fixé au déploiement. Tant qu'il ne l'est pas, le script n'est pas utilisable. */
/** Adresse du collecteur pendant la phase d'essai (adresse fournie par l'hébergeur, sans domaine propre). */
export const COLLECTE_ESSAI = "oiaanalytics.vercel.app";
export const DOMAINE_COLLECTE: string | null = (import.meta.env?.["VITE_OIA_COLLECTE"] as string | undefined) || COLLECTE_ESSAI;
export function extraitScript(site: Pick<SiteAnalytics, "cle_publique" | "mode" | "consentement_requis" | "signal_depart">, collecte: string | null = DOMAINE_COLLECTE): string {
  const attrs = [`data-site="${site.cle_publique}"`];
  if (site.mode === "avance") { attrs.push('data-mode="avance"'); if (site.consentement_requis === false) attrs.push('data-consentement="non"'); }
  if (site.signal_depart) attrs.push('data-depart="oui"');
  return `<script defer src="https://${collecte ?? "DOMAINE-DE-COLLECTE"}/oia.js" ${attrs.join(" ")}></script>`;
}
export const FUSEAUX = ["Europe/Paris", "Europe/London", "Europe/Brussels", "Europe/Zurich", "Europe/Madrid", "Europe/Berlin", "America/New_York", "America/Los_Angeles", "America/Montreal", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney", "UTC"];
/**
 * Temps écoulé, en clair. `aLHeure` : l'instant est connu à l'heure près seulement (site en mode
 * essentiel) ; on ne prétend alors à aucune précision à la minute.
 */
export function ilYA(instant: string | null | undefined, maintenant: Date = new Date(), aLHeure = false): string {
  if (!instant) return "jamais";
  const s = Math.max(0, Math.round((maintenant.getTime() - new Date(instant).getTime()) / 1000));
  if (aLHeure) return s < 3600 ? "dans l'heure" : s < 129_600 ? `il y a environ ${Math.round(s / 3600)} h` : `il y a ${Math.round(s / 86_400)} j`;
  if (s < 90) return "à l'instant";
  if (s < 5400) return `il y a ${Math.round(s / 60)} min`;
  if (s < 129_600) return `il y a ${Math.round(s / 3600)} h`;
  return `il y a ${Math.round(s / 86_400)} j`;
}
export const objectifsDemo: Objectif[] = [{ objectif_id: 1, nom: "Demande de devis", type: "evenement", cible: "devis", conversions: 85, visites: 5414, taux: 0.0157 }, { objectif_id: 2, nom: "Page de remerciement", type: "page", cible: "/merci", conversions: 60, visites: 5414, taux: 0.0111 }];
export const tempsReelDemo: TempsReel = { visiteurs_actifs: 12, pages_vues: 31, depuis: "" };

// ---------------------------------------------------------------- qualité de collecte
/** État de la collecte d'un site : uniquement des compteurs et des dates (contrat ana_etat_collecte_v1). */
export type EtatCollecteSite = {
  statut_script: SiteAnalytics["statut_script"]; dernier_evenement_le: string | null;
  collecte_ouverte: boolean; raison_fermeture: string | null;
  acceptes_aujourdhui: number; acceptes_7j: number; refuses_aujourdhui: number; refuses_7j: number; arrondi: boolean;
  dernier_calcul_le: string | null; jours_en_attente: number; attente_depuis: string | null; calcul_en_erreur: boolean;
  quota_utilise: number; quota_mensuel: number | null; quota_atteint: boolean | null; plafond_minute: number;
  jours_mesures_30j: number; premier_jour_mesure: string | null;
  /**
   * Vrai si acceptés et écartés des sept jours sont comptés sur les mêmes journées (contrat 1.4.0).
   * Faux pendant la semaine qui suit le changement de décompte des refus. ABSENT sur une base qui
   * n'a pas encore ce champ : on ne suppose alors rien, et le rapport n'est pas affiché.
   */
  refus_homogenes?: boolean;
};
/** Le rapport écartés / acceptés n'a de sens que si les deux sont comptés sur les mêmes journées. */
export const refusComparables = (e: { refus_homogenes?: boolean }) => e.refus_homogenes === true;
export const lireEtatCollecte = async (site: string, c: ClientRpc = defaut) => (await appeler<EtatCollecteSite[]>("ana_etat_collecte_v1", { p_site: site }, c))[0] ?? null;

export type Niveau = "conforme" | "verifier" | "bloquant";
export type Constat = { code: string; niveau: Niveau; titre: string; detail: string; action: string | null };
const MINUTE = 60_000;
/**
 * Lit l'état d'un site et rend les constats, du plus grave au moins grave. Le premier est le verdict.
 * Règles simples et explicables, sans seuil caché : chaque constat dit ce qui est observé et quoi faire.
 */
export type EtatPourDiagnostic = Pick<EtatCollecteSite, "statut_script" | "dernier_evenement_le" | "collecte_ouverte" | "raison_fermeture" | "acceptes_7j" | "refuses_7j" | "arrondi" | "jours_en_attente" | "attente_depuis" | "calcul_en_erreur" | "quota_utilise" | "quota_mensuel" | "quota_atteint"> & { refus_homogenes?: boolean };
export function diagnostiquer(e: EtatPourDiagnostic, maintenant: Date = new Date()): Constat[] {
  const c: Constat[] = [];
  const depuis = (i: string | null) => i ? maintenant.getTime() - new Date(i).getTime() : null;
  if (!e.collecte_ouverte) c.push({ code: "collecte_fermee", niveau: "bloquant", titre: "La collecte est fermée", detail: e.raison_fermeture ?? "Les événements envoyés ne sont pas enregistrés.", action: "Demander l'ouverture de la collecte pour cette organisation." });
  if (e.quota_atteint) c.push({ code: "quota_atteint", niveau: "bloquant", titre: "Quota mensuel atteint", detail: "Les événements ne sont plus enregistrés jusqu'au mois prochain.", action: "Passer à une offre supérieure, ou attendre le début du mois." });
  if (e.statut_script === "en_attente") c.push({ code: "jamais_recu", niveau: "bloquant", titre: "Aucun événement reçu", detail: "Le script n'a encore rien envoyé pour ce site.", action: "Coller le script dans le <head> des pages, puis ouvrir une page dans un navigateur ordinaire." });
  if (e.statut_script === "muet") c.push({ code: "muet", niveau: "bloquant", titre: "Le site n'émet plus", detail: `Dernier événement reçu ${ilYA(e.dernier_evenement_le, maintenant, e.arrondi)}.`, action: "Vérifier que le script est toujours présent sur les pages et qu'aucun bloqueur de contenu du site ne l'écarte." });
  if (e.calcul_en_erreur) c.push({ code: "calcul_en_erreur", niveau: "verifier", titre: "Un calcul a échoué", detail: "Les statistiques d'au moins une journée n'ont pas pu être calculées ; une nouvelle tentative est programmée.", action: "Si le message persiste plus d'une heure, le signaler au support." });
  const attente = depuis(e.attente_depuis);
  if (!e.calcul_en_erreur && e.jours_en_attente > 0 && attente !== null && attente > 30 * MINUTE) c.push({ code: "calcul_en_retard", niveau: "verifier", titre: "Statistiques en retard", detail: `Des événements reçus ${ilYA(e.attente_depuis, maintenant, e.arrondi)} ne sont pas encore dans les statistiques.`, action: "Le calcul passe toutes les cinq minutes. Si le retard dure, le signaler au support." });
  const total = e.acceptes_7j + e.refuses_7j;
  if (refusComparables(e) && total >= 20 && e.refuses_7j / total > 0.5) c.push({ code: "beaucoup_de_refus", niveau: "verifier", titre: "Plus de la moitié des envois sont écartés", detail: `${e.refuses_7j.toLocaleString("fr-FR")} envois écartés sur 7 jours, pour ${e.arrondi ? "environ " : ""}${e.acceptes_7j.toLocaleString("fr-FR")} acceptés.`, action: "Regarder les motifs ci-dessous : chacun indique quoi corriger." });
  if (e.quota_mensuel && !e.quota_atteint && e.quota_utilise / e.quota_mensuel >= 0.8) c.push({ code: "quota_proche", niveau: "verifier", titre: "Quota mensuel bientôt atteint", detail: `${Math.round((e.quota_utilise / e.quota_mensuel) * 100)} % du quota du mois est utilisé.`, action: "Prévoir une offre supérieure avant la fin du mois." });
  if (c.length === 0) c.push({ code: "tout_va_bien", niveau: "conforme", titre: "La mesure fonctionne", detail: `Dernier événement reçu ${ilYA(e.dernier_evenement_le, maintenant, e.arrondi)}.`, action: null });
  const ordre: Niveau[] = ["bloquant", "verifier", "conforme"];
  return c.sort((a, b) => ordre.indexOf(a.niveau) - ordre.indexOf(b.niveau));
}
/** Ce qu'il faut faire pour chaque motif d'envoi écarté. Absent : rien à faire. */
export const ACTION_REJET: Record<string, string> = {
  domaine_non_declare: "Ajouter ce domaine au site, ou retirer le script des pages qui n'en font pas partie.",
  origine_non_declaree: "Le script est appelé depuis une autre adresse que celles du site : vérifier où il a été copié.",
  incompatible_mode: "Recopier le script depuis « Sites et installation » : il ne correspond plus au mode du site.",
  sans_consentement: "Normal si le visiteur n'a pas encore accepté. Sinon, vérifier le branchement du bandeau de consentement.",
  propriete_refusee: "Retirer les données personnelles (courriel, nom, téléphone) des propriétés d'événements.",
  invalide: "Recopier le script d'origine : l'envoi ne respecte pas le format attendu.",
  debit_depasse: "Trop d'événements par minute pour ce site : vérifier qu'un événement n'est pas envoyé en boucle.",
  quota_depasse: "Le quota du mois est atteint, ou la collecte n'est pas ouverte.",
  site_inactif: "Réactiver le site dans « Sites et installation ».",
  jour_incoherent: "Rien à faire : envoi arrivé avec une date impossible.",
  robot: "Rien à faire : les robots sont écartés pour ne pas fausser l'audience.",
  cle_inconnue: "Recopier le script : la clé du site est erronée.",
};
Object.assign(LIBELLE_REJET, { origine_non_declaree: "Envoi depuis une adresse étrangère au site", debit_depasse: "Trop d'événements par minute", quota_depasse: "Quota atteint ou collecte fermée" });
/** Les N derniers jours, aujourd'hui compris : la collecte se suit en direct, contrairement aux statistiques (journées complètes). */
export function jusquAujourdhui(jours: number, maintenant: Date = new Date()): Periode {
  const fin = Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate());
  return { du: new Date(fin - (jours - 1) * 86_400_000).toISOString().slice(0, 10), au: new Date(fin).toISOString().slice(0, 10) };
}
/** Les 30 derniers jours, du plus ancien au plus récent, avec leur mesure : présent, absent, ou avant le premier jour mesuré. */
export function couverture30j(serie: JourSerie[], premier: string | null, maintenant: Date = new Date()): { jour: string; etat: "mesure" | "absent" | "avant" }[] {
  const mesures = new Set(serie.filter((j) => j.provenance === "oia_analytics").map((j) => j.jour));
  const fin = Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate());
  return Array.from({ length: 30 }, (_, i) => {
    const jour = new Date(fin - (29 - i) * 86_400_000).toISOString().slice(0, 10);
    return { jour, etat: mesures.has(jour) ? "mesure" as const : premier && jour >= premier ? "absent" as const : "avant" as const };
  });
}
/** Démonstration : un site sain, avec des instants proches de maintenant. */
export const etatCollecteDemo = (maintenant: Date = new Date()): EtatCollecteSite => ({
  statut_script: "verifie", dernier_evenement_le: new Date(maintenant.getTime() - 20_000).toISOString(), collecte_ouverte: true, raison_fermeture: null,
  acceptes_aujourdhui: 1840, acceptes_7j: 12960, refuses_aujourdhui: 61, refuses_7j: 798, arrondi: false, refus_homogenes: true,
  dernier_calcul_le: new Date(maintenant.getTime() - 3 * 60_000).toISOString(), jours_en_attente: 0, attente_depuis: null, calcul_en_erreur: false,
  quota_utilise: 41200, quota_mensuel: 100000, quota_atteint: false, plafond_minute: 600, jours_mesures_30j: 30, premier_jour_mesure: null,
});
/** Libellé court de l'installation, pour une tuile. */
export const LIBELLE_INSTALLATION: Record<SiteAnalytics["statut_script"], string> = { en_attente: "En attente", verifie: "Détectée", muet: "Muette" };

// ---------------------------------------------------------------- portefeuille multisite
/** Une ligne par site accessible (contrat ana_portefeuille_v1) : sa synthèse, celle de la période précédente, l'état de sa collecte. */
export type LignePortefeuille = EtatPourDiagnostic & {
  site_id: string; organisation_id: string; organisation: string; domaine: string | null; mode: "essentiel" | "avance";
  visites: number | null; pages_vues: number | null; visiteurs_quotidiens_cumules: number | null; etat: Etat; jours_mesures: number; jours_periode: number;
  visites_avant: number | null; etat_avant: Etat; dernier_calcul_le: string | null;
};
export const lirePortefeuille = (per: Periode, organisation: string | null = null, c: ClientRpc = defaut) =>
  appeler<LignePortefeuille[]>("ana_portefeuille_v1", { p_du: per.du, p_au: per.au, p_organisation: organisation }, c);

export type SitePortefeuille = LignePortefeuille & { verdict: Constat; constats: Constat[]; evolution: number | null; partAcceptes: number | null };
export type ResumePortefeuille = {
  sites: SitePortefeuille[]; aTraiter: SitePortefeuille[];
  /** Somme des visites et des pages vues des sites dont la valeur est rendue. Jamais de somme de visiteurs. */
  visites: number | null; pagesVues: number | null;
  /** Vrai si au moins une valeur additionnée est arrondie : le total l'est aussi. */
  approche: boolean;
  comptes: { total: number; rendus: number; insuffisants: number; nonMesures: number; sansVisite: number };
};
const RANG: Record<Niveau, number> = { bloquant: 0, verifier: 1, conforme: 2 };
/**
 * Lit le portefeuille : verdict de chaque site, sites à traiter (les plus graves d'abord), et totaux.
 * Un total ne porte que sur les sites dont la valeur est rendue ; les autres sont comptés à part,
 * pour ne jamais faire passer une absence de mesure ou un effectif masqué pour un zéro.
 */
export function resumerPortefeuille(lignes: LignePortefeuille[], maintenant: Date = new Date()): ResumePortefeuille {
  const sites = lignes.map((l): SitePortefeuille => {
    const constats = diagnostiquer(l, maintenant);
    const envois = l.acceptes_7j + l.refuses_7j;
    // Une évolution compare deux périodes de même durée : si la période affichée n'est mesurée qu'en partie
    // (9 jours sur 30), la comparer à 30 jours pleins ferait croire à une chute. Elle n'est alors pas rendue.
    const comparable = (l.etat === "exact" || l.etat === "arrondi") && (l.etat_avant === "exact" || l.etat_avant === "arrondi") && l.jours_mesures >= l.jours_periode;
    return { ...l, constats, verdict: constats[0]!, evolution: comparable ? evolution(l.visites_avant, l.visites) : null, partAcceptes: refusComparables(l) && envois > 0 ? l.acceptes_7j / envois : null };
  });
  const rendus = sites.filter((s) => (s.etat === "exact" || s.etat === "arrondi" || s.etat === "aucune") && s.visites !== null);
  const somme = (cle: "visites" | "pages_vues") => rendus.length === 0 ? null : rendus.reduce((t, s) => t + (s[cle] ?? 0), 0);
  return {
    sites,
    aTraiter: sites.filter((s) => s.verdict.niveau !== "conforme").sort((a, b) => RANG[a.verdict.niveau] - RANG[b.verdict.niveau] || (b.visites ?? -1) - (a.visites ?? -1) || a.site_id.localeCompare(b.site_id)),
    visites: somme("visites"), pagesVues: somme("pages_vues"),
    approche: rendus.some((s) => s.etat === "arrondi"),
    comptes: { total: sites.length, rendus: rendus.length, insuffisants: sites.filter((s) => s.etat === "insuffisant").length, nonMesures: sites.filter((s) => s.etat === "non_mesure").length, sansVisite: sites.filter((s) => s.etat === "aucune").length },
  };
}
export type TriPortefeuille = "urgence" | "visites" | "evolution" | "nom";
export function trierPortefeuille(sites: SitePortefeuille[], tri: TriPortefeuille): SitePortefeuille[] {
  const nom = (s: SitePortefeuille) => s.domaine ?? s.site_id;
  const fin = (v: number | null) => v === null ? Number.NEGATIVE_INFINITY : v;   // valeurs absentes toujours en dernier
  return [...sites].sort((a, b) =>
    tri === "urgence" ? RANG[a.verdict.niveau] - RANG[b.verdict.niveau] || fin(b.visites) - fin(a.visites) || nom(a).localeCompare(nom(b))
    : tri === "visites" ? fin(b.visites) - fin(a.visites) || nom(a).localeCompare(nom(b))
    : tri === "evolution" ? fin(b.evolution) - fin(a.evolution) || nom(a).localeCompare(nom(b))
    : nom(a).localeCompare(nom(b)));
}
/** Démonstration : cinq sites fictifs, dont un muet, un en retard de calcul et un sans mesure. */
export function portefeuilleDemo(maintenant: Date = new Date(), jours = 30): LignePortefeuille[] {
  const il = (minutes: number) => new Date(maintenant.getTime() - minutes * 60_000).toISOString();
  const base = { organisation_id: "atelier", organisation: "Atelier Ardoise", mode: "avance" as const, arrondi: false, collecte_ouverte: true, raison_fermeture: null, jours_en_attente: 0, attente_depuis: null, calcul_en_erreur: false, quota_utilise: 41200, quota_mensuel: 100000, quota_atteint: false, refus_homogenes: true, jours_periode: jours, jours_mesures: jours, etat: "exact" as Etat, etat_avant: "exact" as Etat, statut_script: "verifie" as const, dernier_calcul_le: il(3) };
  // Le premier site est celui du tableau de bord : mêmes chiffres, calculés sur la même série et la même période.
  const per = periode(jours, maintenant); const studio = syntheseDemo(serieDemo(per)); const avant = syntheseDemo(serieDemo(periodePrecedente(per)));
  return [
    { ...base, site_id: "studio-ardoise", domaine: "studio-ardoise.exemple", visites: studio.visites, pages_vues: studio.pages_vues, visiteurs_quotidiens_cumules: studio.visiteurs_quotidiens_cumules, visites_avant: avant.visites, dernier_evenement_le: il(1), acceptes_7j: 12960, refuses_7j: 798 },
    { ...base, site_id: "boutique-ardoise", domaine: "boutique.studio-ardoise.exemple", visites: Math.round((studio.visites ?? 0) * 0.34), pages_vues: Math.round((studio.pages_vues ?? 0) * 0.48), visiteurs_quotidiens_cumules: Math.round((studio.visiteurs_quotidiens_cumules ?? 0) * 0.32), visites_avant: Math.round((studio.visites ?? 0) * 0.41), dernier_evenement_le: il(2), acceptes_7j: 5210, refuses_7j: 240 },
    { ...base, site_id: "journal-ardoise", domaine: "journal.studio-ardoise.exemple", mode: "essentiel", arrondi: true, etat: "arrondi", etat_avant: "arrondi", visites: Math.round((studio.visites ?? 0) * 0.013) * 10, pages_vues: Math.round((studio.pages_vues ?? 0) * 0.0075) * 10, visiteurs_quotidiens_cumules: Math.round((studio.visiteurs_quotidiens_cumules ?? 0) * 0.0115) * 10, visites_avant: Math.round((studio.visites ?? 0) * 0.011) * 10, dernier_evenement_le: il(6), acceptes_7j: 610, refuses_7j: 30, jours_en_attente: 1, attente_depuis: il(95) },
    { ...base, site_id: "evenements-ardoise", domaine: "evenements.studio-ardoise.exemple", statut_script: "muet", visites: Math.round((studio.visites ?? 0) * 0.022), pages_vues: Math.round((studio.pages_vues ?? 0) * 0.021), visiteurs_quotidiens_cumules: Math.round((studio.visiteurs_quotidiens_cumules ?? 0) * 0.02), visites_avant: Math.round((studio.visites ?? 0) * 0.067), jours_mesures: Math.min(9, jours), dernier_evenement_le: il(60 * 24 * 6), acceptes_7j: 0, refuses_7j: 0 },
    { ...base, site_id: "carnet-ardoise", domaine: "carnet.studio-ardoise.exemple", statut_script: "en_attente", etat: "non_mesure", etat_avant: "non_mesure", visites: null, pages_vues: null, visiteurs_quotidiens_cumules: null, visites_avant: null, jours_mesures: 0, dernier_evenement_le: null, dernier_calcul_le: null, acceptes_7j: 0, refuses_7j: 0 },
  ];
}

// ---------------------------------------------------------------- anomalies de fréquentation
/** Une journée comparée aux mêmes jours de semaine des huit semaines précédentes (contrat ana_anomalies_v1). */
export type LigneAnomalie = {
  jour: string; visites: number | null; reference: number | null; ecart: number | null; sens: "hausse" | "baisse" | null; seuil: number | null;
  jours_reference: number; juge: boolean; motif_non_juge: "jour_non_mesure" | "effectif_insuffisant" | "reference_insuffisante" | null; arrondi: boolean;
};
export const lireAnomalies = (site: string, per: Periode, c: ClientRpc = defaut) => appeler<LigneAnomalie[]>("ana_anomalies_v1", p(site, per), c);
export const LIBELLE_NON_JUGE: Record<NonNullable<LigneAnomalie["motif_non_juge"]>, string> = {
  jour_non_mesure: "sans mesure", effectif_insuffisant: "à l'effectif trop faible", reference_insuffisante: "sans assez d'historique comparable",
};
const jourSemaine = new Intl.DateTimeFormat("fr-FR", { weekday: "long", timeZone: "UTC" });
const jourEtDate = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
export type Anomalie = LigneAnomalie & { titre: string; phrase: string };
export type ResumeAnomalies = { anomalies: Anomalie[]; juges: number; total: number; nonJuges: { motif: NonNullable<LigneAnomalie["motif_non_juge"]>; nombre: number }[] };
/** Les journées signalées, les plus récentes d'abord, chacune avec une phrase qui dit la valeur, la référence et l'écart. */
export function resumerAnomalies(lignes: LigneAnomalie[]): ResumeAnomalies {
  const anomalies = lignes.filter((l) => l.sens && l.visites !== null && l.reference !== null).sort((a, b) => b.jour.localeCompare(a.jour)).map((l): Anomalie => {
    const d = new Date(`${l.jour}T00:00:00Z`); const env = l.arrondi ? "≈ " : "";
    const ecart = l.ecart === null ? "" : ` (${l.ecart > 0 ? "+" : ""}${Math.round(l.ecart * 100).toLocaleString("fr-FR")} %)`;
    return { ...l, titre: `${jourEtDate.format(d)} : ${l.sens === "hausse" ? "fréquentation inhabituellement haute" : "fréquentation inhabituellement basse"}`,
      phrase: `${env}${l.visites!.toLocaleString("fr-FR")} visites, pour ${env}${Math.round(l.reference!).toLocaleString("fr-FR")} habituellement un ${jourSemaine.format(d)}${ecart}.` };
  });
  const motifs = new Map<NonNullable<LigneAnomalie["motif_non_juge"]>, number>();
  for (const l of lignes) if (!l.juge && l.motif_non_juge) motifs.set(l.motif_non_juge, (motifs.get(l.motif_non_juge) ?? 0) + 1);
  return { anomalies, juges: lignes.filter((l) => l.juge).length, total: lignes.length, nonJuges: [...motifs].map(([motif, nombre]) => ({ motif, nombre })).sort((a, b) => b.nombre - a.nombre) };
}
/** Démonstration : facteur appliqué à deux journées de la période, un pic et un creux. */
const ecartDemo = (i: number, n: number) => i === n - 5 ? 1.9 : i === n - 12 ? 0.4 : 1;
/** Démonstration : la série ordinaire, avec ce pic et ce creux, pour que la courbe et la liste racontent la même chose. */
export function serieDemoAvecEcarts(per: Periode): JourSerie[] {
  return serieDemo(per).map((j, i, tous) => { const f = ecartDemo(i, tous.length); const v = Math.round((j.visites ?? 0) * f);
    return f === 1 ? j : { ...j, visites: v, visiteurs: Math.round(v * 0.86), pages_vues: Math.round(v * 2.1), rebonds: Math.round(v * 0.48), duree_s: v * 74 }; });
}
export function anomaliesDemo(per: Periode): LigneAnomalie[] {
  const ordinaire = serieDemo(per), reelle = serieDemoAvecEcarts(per);
  return reelle.map((j, i) => {
    const f = ecartDemo(i, reelle.length), ref = ordinaire[i]!.visites ?? 0, visites = j.visites ?? 0;
    return { jour: j.jour, visites, reference: ref, ecart: ref ? (visites - ref) / ref : null, sens: f > 1 ? "hausse" : f < 1 ? "baisse" : null, seuil: Math.round(ref * 0.3), jours_reference: 8, juge: true, motif_non_juge: null, arrondi: false };
  });
}

// ---------------------------------------------------------------- disponibilité (surveillance du site)
/** État de la surveillance d'un site (contrat ana_surveillance_v1). Rien du contenu des pages, aucune donnée de visiteur. */
export type ResultatSonde = "repond" | "repond_erreur" | "redirige" | "ne_repond_pas" | "certificat_invalide" | "resolution_echec" | "refuse_securite";
export type EtatSurveillance = {
  etat: "non_demandee" | "fermee" | "preuve_attendue" | "en_pause" | "hors_offre" | "active";
  domaine: string | null; enregistrement: string | null; valeur: string | null; preuve_verifiee_le: string | null; preuve_vue_le: string | null;
  frequence_min: number; dernier_resultat: ResultatSonde | null; dernier_code: number | null; derniere_duree_ms: number | null; derniere_sonde_le: string | null;
  certificat_expire_le: string | null; incident_depuis: string | null; incident_suivi: boolean;
  /** Nulle si moins de la moitié des vérifications prévues ont eu lieu : on n'annonce pas une disponibilité sur une observation partielle. */
  disponibilite_30j: number | null;
  /** Part des vérifications prévues réellement faites. Nulle si rien n'était encore prévu. */
  couverture_30j: number | null; sondes_30j: number; sondes_prevues_30j: number; duree_mediane_ms_30j: number | null;
  /** Nul tant que le lieu de mesure n'est pas confirmé. */
  lieu_de_mesure: string | null; peut_gerer: boolean;
};
export type Incident = { debut: string; fin: string | null; duree_min: number; cause: ResultatSonde };
export type JourDisponibilite = { jour: string; prevues: number; faites: number; reussites: number; echecs: number; duree_mediane_ms: number | null; etat: "ok" | "incident" | "partiel" | "non_observe" };
export type PreuveDns = { enregistrement: string; valeur: string };
export const lireSurveillance = async (site: string, c: ClientRpc = defaut) => (await appeler<EtatSurveillance[]>("ana_surveillance_v1", { p_site: site }, c))[0] ?? null;
export const lireIncidents = (site: string, per: Periode, c: ClientRpc = defaut) => appeler<Incident[]>("ana_incidents_v1", { p_site: site, p_du: per.du, p_au: per.au }, c);
export const lireDisponibiliteJours = (site: string, per: Periode, c: ClientRpc = defaut) => appeler<JourDisponibilite[]>("ana_disponibilite_jours_v1", { p_site: site, p_du: per.du, p_au: per.au }, c);
export const demanderSurveillance = async (site: string, c: ClientRpc = defaut) => (await appeler<PreuveDns[]>("ana_surveillance_demander_v1", { p_site: site }, c))[0] ?? null;
export const retirerSurveillance = (site: string, c: ClientRpc = defaut) => appeler<null>("ana_surveillance_retirer_v1", { p_site: site }, c);

export const LIBELLE_SONDE: Record<ResultatSonde, string> = {
  repond: "Le site répond", redirige: "Le site répond (redirection)", repond_erreur: "Le site répond avec une erreur", ne_repond_pas: "Le site ne répond pas",
  certificat_invalide: "Certificat de sécurité invalide", resolution_echec: "Nom de domaine introuvable", refuse_securite: "Vérification refusée par sécurité",
};
export const LIBELLE_JOUR_DISPO: Record<JourDisponibilite["etat"], string> = { ok: "aucun échec", incident: "au moins un échec", partiel: "observation partielle", non_observe: "non observé" };
const EN_PANNE: ResultatSonde[] = ["ne_repond_pas", "repond_erreur", "certificat_invalide", "resolution_echec"];
/** Jours entiers avant l'expiration du certificat ; négatif s'il est expiré ; null si la date est inconnue. */
export const joursAvantExpiration = (expire: string | null, maintenant: Date = new Date()) => expire ? Math.floor((new Date(expire).getTime() - maintenant.getTime()) / 86_400_000) : null;
/** Durée lisible d'un incident : jamais plus précise que l'intervalle entre deux vérifications. */
export function dureeIncident(minutes: number): string {
  if (minutes < 1) return "moins d'une minute";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
  return `${Math.floor(minutes / 1440)} j ${Math.floor((minutes % 1440) / 60)} h`;
}
/** Disponibilité affichée : deux décimales, et jamais « 100 % » s'il y a eu un seul échec ou si la couverture est incomplète. */
export function texteDisponibilite(e: Pick<EtatSurveillance, "disponibilite_30j" | "couverture_30j">): string {
  if (e.disponibilite_30j === null) return "—";
  const plein = e.disponibilite_30j >= 100 && (e.couverture_30j ?? 0) >= 99;
  const v = plein ? 100 : Math.min(e.disponibilite_30j, 99.99);
  return `${v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
}
/**
 * Verdict de disponibilité, du plus grave au moins grave. Mêmes règles que la qualité de collecte :
 * chaque constat dit ce qui est observé et quoi faire. Un incident n'existe qu'après deux échecs de
 * suite (règle du moteur) : un échec isolé est « à regarder », pas une panne.
 */
export function diagnostiquerDisponibilite(e: EtatSurveillance, maintenant: Date = new Date()): Constat[] {
  const c: Constat[] = [];
  const gerer = (texte: string) => e.peut_gerer ? texte : "Demander à un propriétaire ou à un administrateur de l'organisation.";
  if (e.etat === "non_demandee") return [{ code: "non_demandee", niveau: "verifier", titre: "Ce site n'est pas surveillé", detail: "Personne n'est prévenu si le site cesse de répondre.", action: gerer("Activer la surveillance ci-dessous, puis publier l'enregistrement indiqué chez votre gestionnaire de nom de domaine.") }];
  if (e.etat === "fermee") return [{ code: "fermee", niveau: "verifier", titre: "La surveillance n'est pas encore ouverte", detail: "Le service n'est pas en fonction pour cette organisation : aucune vérification n'est faite.", action: "Demander l'ouverture de la surveillance de disponibilité." }];
  if (e.etat === "hors_offre") return [{ code: "hors_offre", niveau: "bloquant", titre: "Ce site n'est plus couvert par votre offre", detail: "Votre offre surveille moins de sites que vous n'en avez demandé : celui-ci n'est plus vérifié.", action: gerer("Passer à une offre supérieure, ou arrêter la surveillance d'un autre site.") }];
  if (e.etat === "preuve_attendue") return [{ code: "preuve_attendue", niveau: "bloquant", titre: "Preuve de propriété attendue", detail: "Nous ne vérifions un site qu'après avoir lu, dans son DNS, la preuve que vous l'administrez. Elle n'y est pas, n'y est plus, ou n'a pas pu être relue depuis deux jours.", action: "Publier l'enregistrement TXT indiqué ci-dessous. La lecture est refaite chaque heure." }];
  if (e.etat === "en_pause") c.push({ code: "en_pause", niveau: "bloquant", titre: "Surveillance en pause", detail: "Trois vérifications de suite ont été refusées par sécurité ou n'ont pas trouvé le nom de domaine. Aucune vérification n'est faite tant que la pause dure.", action: gerer("Vérifier que le nom de domaine pointe vers une adresse publique, puis relancer la surveillance ci-dessous.") });
  const j = joursAvantExpiration(e.certificat_expire_le, maintenant);
  if (e.incident_depuis && e.incident_suivi) c.push({ code: "incident", niveau: "bloquant", titre: "Le site ne répond plus", detail: `Depuis ${ilYA(e.incident_depuis, maintenant).replace(/^il y a /, "")}. ${e.dernier_resultat ? LIBELLE_SONDE[e.dernier_resultat] : "Dernière vérification en échec"}${e.dernier_code ? ` (code ${e.dernier_code})` : ""}.`, action: "Vérifier l'hébergement du site. L'incident se ferme seul après deux vérifications réussies de suite." });
  else if (e.incident_depuis) c.push({ code: "incident_non_suivi", niveau: "verifier", titre: "Incident ouvert, mais plus observé", detail: "Le site ne répondait plus à la dernière vérification, et il n'est plus vérifié depuis : nous ne savons pas si la panne dure.", action: "Rétablir la surveillance pour connaître l'état réel du site." });
  else if (e.etat === "active" && e.dernier_resultat && EN_PANNE.includes(e.dernier_resultat)) c.push({ code: "echec_isole", niveau: "verifier", titre: "La dernière vérification a échoué", detail: `${LIBELLE_SONDE[e.dernier_resultat]}${e.dernier_code ? ` (code ${e.dernier_code})` : ""}. Un échec isolé n'est pas compté comme une panne.`, action: `La prochaine vérification a lieu dans ${e.frequence_min} minutes au plus.` });
  if (j !== null && j < 0) c.push({ code: "certificat_expire", niveau: "bloquant", titre: "Le certificat de sécurité a expiré", detail: "Les navigateurs affichent un avertissement à vos visiteurs.", action: "Renouveler le certificat chez votre hébergeur." });
  else if (j !== null && j <= 3) c.push({ code: "certificat_3j", niveau: "bloquant", titre: `Le certificat expire dans ${j} jour${j > 1 ? "s" : ""}`, detail: "Passé ce délai, les navigateurs afficheront un avertissement à vos visiteurs.", action: "Renouveler le certificat dès maintenant chez votre hébergeur." });
  else if (j !== null && j <= 14) c.push({ code: "certificat_14j", niveau: "verifier", titre: `Le certificat expire dans ${j} jours`, detail: "Le renouvellement est souvent automatique : vérifiez qu'il l'est bien.", action: "Contrôler le renouvellement chez votre hébergeur." });
  if (e.etat === "active" && !e.derniere_sonde_le) c.push({ code: "pas_encore", niveau: "verifier", titre: "Première vérification à venir", detail: "La preuve de propriété est lue ; aucune vérification n'a encore été faite.", action: null });
  else if (e.etat === "active" && e.couverture_30j !== null && e.couverture_30j < 50) c.push({ code: "couverture_faible", niveau: "verifier", titre: "Observation trop partielle", detail: `Seules ${e.couverture_30j.toLocaleString("fr-FR")} % des vérifications prévues ont eu lieu : la disponibilité n'est pas annoncée.`, action: "Rien à faire si la surveillance vient de commencer. Sinon, le signaler au support." });
  if (c.length === 0) c.push({ code: "tout_va_bien", niveau: "conforme", titre: "Le site répond", detail: `Dernière vérification ${ilYA(e.derniere_sonde_le, maintenant)}${e.derniere_duree_ms !== null ? `, réponse en ${e.derniere_duree_ms.toLocaleString("fr-FR")} ms` : ""}.`, action: null });
  const ordre: Niveau[] = ["bloquant", "verifier", "conforme"];
  return c.sort((a, b) => ordre.indexOf(a.niveau) - ordre.indexOf(b.niveau));
}
/** Démonstration : un site surveillé, sain, avec un incident passé. Les jours, les incidents et l'état racontent la même histoire. */
export const surveillanceDemo = (maintenant: Date = new Date()): EtatSurveillance => ({
  etat: "active", domaine: "studio-ardoise.exemple", enregistrement: "_oia-surveillance.studio-ardoise.exemple", valeur: "oia-surveillance=0123456789abcdef0123456789abcdef",
  preuve_verifiee_le: new Date(maintenant.getTime() - 41 * 86_400_000).toISOString(), preuve_vue_le: new Date(maintenant.getTime() - 5 * 3_600_000).toISOString(), frequence_min: 5,
  dernier_resultat: "repond", dernier_code: 200, derniere_duree_ms: 184, derniere_sonde_le: new Date(maintenant.getTime() - 2 * 60_000).toISOString(),
  certificat_expire_le: new Date(maintenant.getTime() - 60_000 + 79 * 86_400_000).toISOString(), incident_depuis: null, incident_suivi: false,
  disponibilite_30j: 99.98, couverture_30j: 99.7, sondes_30j: 8614, sondes_prevues_30j: 8640, duree_mediane_ms_30j: 184, lieu_de_mesure: null, peut_gerer: true,
});
export const incidentsDemo = (maintenant: Date = new Date()): Incident[] => {
  const debut = Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate()) - 12 * 86_400_000 + 14 * 3_600_000;
  return [{ debut: new Date(debut).toISOString(), fin: new Date(debut + 10 * 60_000).toISOString(), duree_min: 10, cause: "ne_repond_pas" }];
};
export function joursDisponibiliteDemo(maintenant: Date = new Date()): JourDisponibilite[] {
  const fin = Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate());
  const latence = [187, 165, 192, 240, 181, 175, 184];
  return Array.from({ length: 30 }, (_, i) => {
    const incident = i === 17;                                        // il y a 12 jours : celui de incidentsDemo
    return { jour: new Date(fin - (29 - i) * 86_400_000).toISOString().slice(0, 10), prevues: 288, faites: i === 29 ? 140 : 287, reussites: (i === 29 ? 140 : 287) - (incident ? 2 : 0), echecs: incident ? 2 : 0,
      duree_mediane_ms: i >= 23 ? latence[i - 23]! : Math.round(178 + 9 * Math.sin(i / 2.3)), etat: incident ? "incident" as const : "ok" as const };
  });
}

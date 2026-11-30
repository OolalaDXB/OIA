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
export const sitesDemo: SiteAnalytics[] = [{ site_id: "studio-ardoise", domaines: ["studio-ardoise.exemple"], mode: "avance", statut_script: "verifie", dernier_evenement_le: null, bascule_le: null, cle_publique: "cledemonstration0000" }];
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
export function ilYA(instant: string | null | undefined, maintenant: Date = new Date()): string {
  if (!instant) return "jamais";
  const s = Math.max(0, Math.round((maintenant.getTime() - new Date(instant).getTime()) / 1000));
  if (s < 90) return "à l'instant";
  if (s < 5400) return `il y a ${Math.round(s / 60)} min`;
  if (s < 129_600) return `il y a ${Math.round(s / 3600)} h`;
  return `il y a ${Math.round(s / 86_400)} j`;
}
export const objectifsDemo: Objectif[] = [{ objectif_id: 1, nom: "Demande de devis", type: "evenement", cible: "devis", conversions: 85, visites: 5414, taux: 0.0157 }, { objectif_id: 2, nom: "Page de remerciement", type: "page", cible: "/merci", conversions: 60, visites: 5414, taux: 0.0111 }];
export const tempsReelDemo: TempsReel = { visiteurs_actifs: 12, pages_vues: 31, depuis: "" };

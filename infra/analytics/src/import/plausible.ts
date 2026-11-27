import { createHash } from "node:crypto";
import { hote } from "../core/expurger.js";

/**
 * Import de l'export complet de Plausible (un fichier CSV par tableau, au grain quotidien).
 * Rien n'est inventé : une colonne absente donne une mesure nulle, déclarée en lacune ; un fichier
 * illisible fait refuser l'import entier. Les colonnes de plusieurs fichiers n'ont pas pu être
 * vérifiées sur un export réel : l'importateur lit l'en-tête et s'y adapte.
 */
export type Dimension = "total" | "referent" | "utm_source" | "utm_medium" | "utm_campaign" | "utm_content" | "utm_term" | "source_plausible" | "page" | "page_entree" | "page_sortie" | "pays" | "appareil" | "navigateur" | "systeme" | "evenement";
type Mesure = "visiteurs" | "visites" | "pages_vues" | "rebonds" | "duree_s" | "occurrences";
export interface LigneImport { jour: string; dimension: Dimension; cle: string; visiteurs: number | null; visites: number | null; pages_vues: number | null; rebonds: number | null; duree_s: number | null; occurrences: number | null }
export interface Lot { lot: string; jours: string[]; lignes: LigneImport[]; lacunes: string[]; fichiersIgnores: string[] }
export class ImportRefuse extends Error {}

const MESURES: Record<Mesure, string[]> = {
  visiteurs: ["visitors"], visites: ["visits", "entrances", "exits"], pages_vues: ["pageviews"],
  rebonds: ["bounces"], duree_s: ["visit_duration"], occurrences: ["events"],
};
interface Plan { dimension: Dimension; cle: string[] | null; transforme?: (v: string) => string; mesures: Mesure[] }
const SESSION: Mesure[] = ["visiteurs", "visites", "pages_vues", "rebonds", "duree_s"];
const PLANS: Record<string, Plan[]> = {
  imported_visitors: [{ dimension: "total", cle: null, mesures: SESSION }],
  imported_sources: [
    { dimension: "referent", cle: ["referrer"], transforme: (v) => hote(/^[a-z-]+:\/\//i.test(v) ? v : `https://${v}`) ?? "(aucun)", mesures: SESSION },
    { dimension: "source_plausible", cle: ["source"], mesures: SESSION },
    ...(["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const).map((d): Plan => ({ dimension: d, cle: [d], mesures: SESSION })),
  ],
  imported_pages: [{ dimension: "page", cle: ["page"], mesures: ["visiteurs", "visites", "pages_vues"] }],
  imported_entry_pages: [{ dimension: "page_entree", cle: ["entry_page"], mesures: SESSION }],
  imported_exit_pages: [{ dimension: "page_sortie", cle: ["exit_page"], mesures: SESSION }],
  imported_locations: [{ dimension: "pays", cle: ["country"], transforme: (v) => v.toUpperCase(), mesures: SESSION }],
  imported_devices: [{ dimension: "appareil", cle: ["device"], mesures: SESSION }],
  imported_browsers: [{ dimension: "navigateur", cle: ["browser"], mesures: SESSION }],
  imported_operating_systems: [{ dimension: "systeme", cle: ["operating_system"], mesures: SESSION }],
  imported_custom_events: [{ dimension: "evenement", cle: ["name"], mesures: ["visiteurs", "occurrences"] }],
};

/** Lecteur CSV (guillemets, virgules et retours à la ligne dans les champs). */
export function lireCsv(texte: string): string[][] {
  const lignes: string[][] = []; let champ = "", ligne: string[] = [], entre = false;
  const t = texte.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (entre) {
      if (c === '"' && t[i + 1] === '"') { champ += '"'; i++; }
      else if (c === '"') entre = false;
      else champ += c;
    } else if (c === '"') entre = true;
    else if (c === ",") { ligne.push(champ); champ = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      ligne.push(champ); champ = "";
      if (ligne.length > 1 || ligne[0] !== "") lignes.push(ligne);
      ligne = [];
    } else champ += c;
  }
  if (entre) throw new ImportRefuse("guillemet non fermé");
  if (champ !== "" || ligne.length) { ligne.push(champ); lignes.push(ligne); }
  return lignes;
}

const tableau = (nom: string) => /(imported_[a-z_]+?)(?:_\d{8}_\d{8})?\.csv$/i.exec(nom)?.[1]?.toLowerCase() ?? null;

export function lireExport(fichiers: { nom: string; contenu: string }[]): Lot {
  const somme = createHash("sha256");
  const cumul = new Map<string, LigneImport>(); const lacunes: string[] = []; const ignores: string[] = [];
  for (const f of [...fichiers].sort((a, b) => a.nom.localeCompare(b.nom))) {
    somme.update(f.nom).update("\0").update(f.contenu).update("\0");
    const plans = PLANS[tableau(f.nom) ?? ""];
    if (!plans) { ignores.push(f.nom); continue; }
    let lignes: string[][];
    try { lignes = lireCsv(f.contenu); } catch (e) { throw new ImportRefuse(`${f.nom} : ${(e as Error).message}`); }
    const entete = (lignes[0] ?? []).map((c) => c.trim().toLowerCase());
    const iDate = entete.indexOf("date");
    if (iDate < 0) throw new ImportRefuse(`${f.nom} : colonne « date » absente`);
    for (const plan of plans) {
      const iCle = plan.cle ? plan.cle.map((c) => entete.indexOf(c)).find((i) => i >= 0) ?? -1 : -1;
      if (plan.cle && iCle < 0) { lacunes.push(`${f.nom} : colonne « ${plan.cle[0]} » absente, dimension ${plan.dimension} non importée`); continue; }
      const cols = Object.fromEntries(plan.mesures.map((m) => [m, MESURES[m].map((c) => entete.indexOf(c)).find((i) => i >= 0) ?? -1])) as Record<Mesure, number>;
      for (const m of plan.mesures) if (cols[m] < 0) lacunes.push(`${f.nom} : mesure « ${m} » absente pour la dimension ${plan.dimension}`);
      lignes.slice(1).forEach((l, n) => {
        const jour = (l[iDate] ?? "").trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(jour) || Number.isNaN(Date.parse(jour))) throw new ImportRefuse(`${f.nom}, ligne ${n + 2} : date illisible « ${jour} »`);
        if (l.length !== entete.length) throw new ImportRefuse(`${f.nom}, ligne ${n + 2} : ${l.length} champs pour ${entete.length} colonnes`);
        const brute = plan.cle ? (l[iCle] ?? "").trim() : "";
        if (plan.cle && brute === "" && plan.dimension !== "referent") return;     // pas de valeur pour cette dimension
        const cle = plan.cle ? (plan.transforme ? plan.transforme(brute) : brute).slice(0, 500) : "";
        const k = `${jour}\0${plan.dimension}\0${cle}`;
        const a = cumul.get(k) ?? { jour, dimension: plan.dimension, cle, visiteurs: null, visites: null, pages_vues: null, rebonds: null, duree_s: null, occurrences: null };
        for (const m of plan.mesures) {
          if (cols[m] < 0) continue;
          const v = (l[cols[m]] ?? "").trim();
          if (v === "") continue;                                                   // cellule vide : la mesure reste nulle
          if (!/^\d+(\.\d+)?$/.test(v)) throw new ImportRefuse(`${f.nom}, ligne ${n + 2} : valeur illisible « ${v} » pour ${m}`);
          a[m] = (a[m] ?? 0) + Math.round(Number(v));
        }
        cumul.set(k, a);
      });
    }
  }
  const lignes = [...cumul.values()];
  // Seuls les jours présents dans le tableau des totaux sont réécrits : un jour sans total n'est pas un jour importé.
  const jours = [...new Set(lignes.filter((l) => l.dimension === "total").map((l) => l.jour))].sort();
  if (!jours.length) throw new ImportRefuse("aucun jour importable : le fichier imported_visitors est absent ou vide");
  const garde = new Set(jours);
  return { lot: somme.digest("hex"), jours, lignes: lignes.filter((l) => garde.has(l.jour)), lacunes: [...new Set(lacunes)], fichiersIgnores: ignores };
}

/** Aperçu avant écriture : ce qui sera importé, sans rien écrire. */
export function apercu(lot: Lot) {
  const total = lot.lignes.filter((l) => l.dimension === "total");
  return {
    lot: lot.lot, du: lot.jours[0], au: lot.jours[lot.jours.length - 1], jours: lot.jours.length, lignes: lot.lignes.length,
    dimensions: [...new Set(lot.lignes.map((l) => l.dimension))].sort(),
    visites: total.reduce((s, l) => s + (l.visites ?? 0), 0), pages_vues: total.reduce((s, l) => s + (l.pages_vues ?? 0), 0),
    lacunes: lot.lacunes, fichiersIgnores: lot.fichiersIgnores,
  };
}

/**
 * Écriture par jour entier, dans une transaction : les lignes plausible_csv des jours du lot sont
 * supprimées puis réécrites. Réimporter le même export, ou un export plus long, ne crée aucun doublon.
 */
export async function ecrire(requete: (sql: string, params: unknown[]) => Promise<unknown>, siteId: string, clientId: string, lot: Lot): Promise<void> {
  await requete("begin", []);
  try {
    await requete("delete from analytics.daily where site_id = $1 and provenance = 'plausible_csv' and jour = any($2::date[])", [siteId, lot.jours]);
    for (let i = 0; i < lot.lignes.length; i += 2000) {
      await requete(`insert into analytics.daily (site_id, client_id, jour, provenance, dimension, cle, visiteurs, visites, pages_vues, rebonds, duree_s, occurrences, lot)
        select $1, $2, x.jour, 'plausible_csv', x.dimension, x.cle, x.visiteurs, x.visites, x.pages_vues, x.rebonds, x.duree_s, x.occurrences, $3
        from jsonb_to_recordset($4::jsonb) as x(jour date, dimension text, cle text, visiteurs int, visites int, pages_vues int, rebonds int, duree_s bigint, occurrences int)`,
        [siteId, clientId, lot.lot, JSON.stringify(lot.lignes.slice(i, i + 2000))]);
    }
    await requete("commit", []);
  } catch (e) {
    await requete("rollback", []);
    throw e;
  }
}

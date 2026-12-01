import { useState } from "react";
import type React from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Section } from "@/components/oia/ui";
import { BarreColoree, couleursGraphique } from "@/components/oia/graphiques";
import { useOiaAuth } from "@/lib/oia-auth";
import { SectionAnomalies } from "@/components/oia/analytics-anomalies";
import {
  afficher, aHistoriqueImporte, anomaliesDemo, lireAnomalies, resumerAnomalies, serieDemoAvecEcarts, AnalyticsIndisponible, duree, evolution, FILTRES, LIBELLE_CLE, LIBELLE_ETAT, LIBELLE_PREUVE, LIBELLE_STATUT, lireFiltre, lireObjectifs, lireQualite,
  lireSerie, lireSites, lireSynthese, lireTempsReel, lireTraficIa, lireVentilation, nombre, objectifsDemo, parMoteur, parts, pays, periode, periodePrecedente, PERIODES, pourcent,
  qualiteDemo, rejetsParMotif, serieDemo, sitesDemo, syntheseDemo, tempsReelDemo, texteEvolution, traficIaDemo, ventilationsDemo, versCsv,
  type CleFiltre, type Dimension, type Etat, type JourSerie, type LigneVentilation, type Periode,
} from "@/lib/donnees/analytics";

export const MENTION_PLANCHER = "Ce trafic est un plancher : une partie des visites venues d'assistants arrive sans référent et reste comptée en accès direct.";
export const MENTION_ARRONDI = "Site en mode essentiel : toutes les valeurs sont arrondies à la dizaine, et les lignes de moins de 10 ne sont pas affichées.";
export const MENTION_CUMUL = "Somme des visiteurs de chaque jour : une personne revenue trois jours compte trois fois.";
const jourCourt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const jourLong = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const dj = (j: string) => jourCourt.format(new Date(`${j}T00:00:00Z`));

export const MENTION_MASQUE = "Un effectif masqué n'est jamais présenté comme zéro : « — » signale un effectif trop faible pour être affiché, « ≈ » une valeur arrondie.";

function Tuile({ titre, valeur, note, etat, evol }: { titre: string; valeur: string; note?: string | undefined; etat?: Etat | undefined; evol?: number | null | undefined }) {
  return <div className="card min-w-0 p-4" data-etat={etat}><p className="text-xs text-muted-foreground">{titre}</p><p className="mt-2 text-3xl font-semibold tracking-tight" data-valeur>{valeur}</p>
    {etat && LIBELLE_ETAT[etat] && <p className="mt-1 text-xs text-tertiary">{LIBELLE_ETAT[etat]}</p>}
    {evol !== undefined && <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" data-evolution>
      <span className={`num inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${evol === null || evol === 0 ? "bg-muted text-tertiary" : evol > 0 ? "bg-ok/15 text-ok" : "bg-warn/15 text-warn"}`}>{evol !== null && evol !== 0 && <span aria-hidden>{evol > 0 ? "▲" : "▼"}</span>}{texteEvolution(evol)}</span>
      <span className="text-tertiary">période précédente</span></p>}
    {note && <p className="mt-2 text-xs text-tertiary">{note}</p>}</div>;
}

/** Courbe lissée passant par tous les points, sans jamais dépasser les valeurs (interpolation monotone). */
export function lisser(p: { x: number; y: number }[]): string {
  if (p.length === 0) return "";
  if (p.length === 1) return `M${p[0]!.x.toFixed(1)},${p[0]!.y.toFixed(1)}`;
  const n = p.length, dx: number[] = [], pente: number[] = [], t: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) { dx.push(p[i + 1]!.x - p[i]!.x); pente.push((p[i + 1]!.y - p[i]!.y) / (dx[i] || 1)); }
  t[0] = pente[0]!; t[n - 1] = pente[n - 2]!;
  for (let i = 1; i < n - 1; i++) t[i] = pente[i - 1]! * pente[i]! <= 0 ? 0 : (pente[i - 1]! + pente[i]!) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (pente[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i]! / pente[i]!, b = t[i + 1]! / pente[i]!, h = Math.hypot(a, b);
    if (h > 3) { t[i] = (3 * a / h) * pente[i]!; t[i + 1] = (3 * b / h) * pente[i]!; }
  }
  let d = `M${p[0]!.x.toFixed(1)},${p[0]!.y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) d += `C${(p[i]!.x + dx[i]! / 3).toFixed(1)},${(p[i]!.y + (t[i]! * dx[i]!) / 3).toFixed(1)} ${(p[i + 1]!.x - dx[i]! / 3).toFixed(1)},${(p[i + 1]!.y - (t[i + 1]! * dx[i]!) / 3).toFixed(1)} ${p[i + 1]!.x.toFixed(1)},${p[i + 1]!.y.toFixed(1)}`;
  return d;
}
/** Graduation ronde juste au-dessus du maximum, pour trois lignes de repère lisibles. */
export function plafondRond(max: number): number {
  if (max <= 4) return 4;
  const pas = 10 ** Math.floor(Math.log10(max)), m = max / pas;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 4 ? 4 : m <= 5 ? 5 : m <= 8 ? 8 : 10) * pas;
}

export function CourbeVisites({ serie, precedente = [], signales = [] }: { serie: JourSerie[]; precedente?: JourSerie[]; signales?: string[] }) {
  const [survol, setSurvol] = useState<number | null>(null);
  const pts = serie.filter((j) => j.visites !== null);
  const avant = precedente.filter((j) => j.visites !== null);
  if (pts.length < 2) return <p className="text-sm text-muted-foreground">Pas assez de jours mesurés pour tracer une courbe.</p>;
  const L = 600, H = 200, haut = plafondRond(Math.max(...pts.map((j) => j.visites as number), ...avant.map((j) => j.visites as number), 1));
  const x = (i: number, n: number) => (i / (n - 1)) * L, y = (v: number) => H - (v / haut) * H;
  const dAvant = avant.length > 1 ? lisser(avant.map((j, i) => ({ x: x(i, avant.length), y: y(j.visites as number) }))) : "";
  // Un tracé par provenance : l'historique importé ne se confond jamais avec la mesure d'OIA.
  const traces: { provenance: string; points: { x: number; y: number }[] }[] = [];
  pts.forEach((j, i) => {
    const point = { x: x(i, pts.length), y: y(j.visites as number) }, dernier = traces[traces.length - 1];
    if (!dernier || dernier.provenance !== j.provenance) traces.push({ provenance: j.provenance, points: dernier ? [dernier.points[dernier.points.length - 1]!, point] : [point] });
    else dernier.points.push(point);
  });
  const pointe = survol === null ? null : pts[survol]!;
  const avantPointe = survol === null ? null : avant[Math.round((survol / (pts.length - 1)) * (avant.length - 1))] ?? null;
  const viser = (e: React.PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); if (r.width > 0) setSurvol(Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1))))); };
  return <figure>
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
      <div className="flex h-56 flex-col justify-between text-right text-[11px] leading-none text-tertiary" aria-hidden>{[haut, haut / 2, 0].map((v) => <span key={v} className="num">{v.toLocaleString("fr-FR")}</span>)}</div>
      <div className="relative h-56 touch-pan-y" onPointerMove={viser} onPointerDown={viser} onPointerLeave={() => setSurvol(null)} data-courbe>
        <svg viewBox={`0 0 ${L} ${H}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" role="img" aria-label={`Visites par jour, du ${dj(pts[0]!.jour)} au ${dj(pts[pts.length - 1]!.jour)}. Maximum : ${Math.max(...pts.map((j) => j.visites as number)).toLocaleString("fr-FR")}.`}>
          <defs><linearGradient id="oia-aire" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--chart-1)" stopOpacity="0.22" /><stop offset="100%" stopColor="var(--chart-1)" stopOpacity="0" /></linearGradient></defs>
          {[0, H / 2, H].map((g) => <line key={g} x1={0} x2={L} y1={g} y2={g} className="stroke-border" strokeWidth={1} strokeDasharray={g === H ? undefined : "3 5"} vectorEffect="non-scaling-stroke" />)}
          {traces.filter((t) => t.provenance !== "plausible_csv" && t.points.length > 1).map((t, i) => <path key={`a${i}`} d={`${lisser(t.points)}L${t.points[t.points.length - 1]!.x.toFixed(1)},${H}L${t.points[0]!.x.toFixed(1)},${H}Z`} fill="url(#oia-aire)" stroke="none" data-aire />)}
          {dAvant && <path d={dAvant} fill="none" data-serie="precedente" className="stroke-muted-foreground" strokeWidth={1.5} strokeDasharray="2 5" strokeLinecap="round" opacity={0.55} vectorEffect="non-scaling-stroke" />}
          {traces.map((t, i) => <path key={i} d={lisser(t.points)} fill="none" data-provenance={t.provenance} className={t.provenance === "plausible_csv" ? "stroke-chart-3" : "stroke-chart-1"} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={t.provenance === "plausible_csv" ? "5 4" : undefined} vectorEffect="non-scaling-stroke" />)}
        </svg>
        {pts.map((j, i) => signales.includes(j.jour) ? <span key={j.jour} data-signale={j.jour} aria-hidden className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-warn" style={{ left: `${(i / (pts.length - 1)) * 100}%`, top: `${(1 - (j.visites as number) / haut) * 100}%` }} /> : null)}
        {pointe && survol !== null && <>
          <span aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-border" style={{ left: `${(survol / (pts.length - 1)) * 100}%` }} />
          <span aria-hidden className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-chart-1" style={{ left: `${(survol / (pts.length - 1)) * 100}%`, top: `${(1 - (pointe.visites as number) / haut) * 100}%` }} />
          <div role="status" data-infobulle className={`pointer-events-none absolute top-0 z-10 rounded-md border border-border bg-background px-3 py-2 text-xs shadow-sm ${survol > pts.length / 2 ? "-translate-x-full" : ""}`} style={{ left: `calc(${(survol / (pts.length - 1)) * 100}% + ${survol > pts.length / 2 ? "-10px" : "10px"})` }}>
            <p className="text-tertiary">{jourLong.format(new Date(`${pointe.jour}T00:00:00Z`))}</p>
            <p className="num mt-0.5 text-sm font-medium">{(pointe.visites as number).toLocaleString("fr-FR")} visites</p>
            {avantPointe && <p className="num text-tertiary">{(avantPointe.visites as number).toLocaleString("fr-FR")} sur la période précédente</p>}
            {signales.includes(pointe.jour) && <p className="mt-0.5 text-warn">Journée inhabituelle</p>}
          </div></>}
      </div>
    </div>
    <figcaption className="mt-3 flex flex-wrap justify-between gap-2 pl-10 text-xs text-tertiary"><span>{dj(pts[0]!.jour)}</span>
      {aHistoriqueImporte(serie) && <span><span className="text-chart-1">Trait plein</span> : mesuré par OIA Analytics · <span className="text-chart-3">pointillé</span> : historique importé de Plausible</span>}
      {dAvant && <span>Pointillé fin : période précédente</span>}
      {signales.length > 0 && <span><span aria-hidden className="mr-1 inline-block size-2 rounded-full bg-warn" />Journée inhabituelle</span>}
      <span>{dj(pts[pts.length - 1]!.jour)}</span></figcaption>
  </figure>;
}

function Ventilation({ titre, lignes, mesure, chargement, dimension }: { titre: string; lignes: LigneVentilation[] | undefined; mesure: "visites" | "pages_vues"; chargement: boolean; dimension: Dimension }) {
  const l = parts(lignes ?? [], mesure, dimension);
  return <Section titre={titre} aside={<span className="text-xs text-tertiary">{mesure === "visites" ? "Visites" : "Pages vues"}</span>}>
    {chargement ? <p className="text-sm text-muted-foreground">Chargement…</p>
      : l.length === 0 ? <p className="text-sm text-muted-foreground">Aucune ligne à afficher sur cette période.</p>
      : <ul className="grid gap-3">{l.map((x, i) => <li key={x.cle} className="grid gap-1">
          <div className="flex justify-between gap-4 text-sm"><span className="min-w-0 truncate">{x.libelle}</span><span className="num shrink-0">{nombre(x.valeur)}</span></div>
          <BarreColoree label={x.libelle} largeur={Math.round((x.part ?? 0) * 100)} detail={nombre(x.valeur)} couleur={couleursGraphique[i % couleursGraphique.length]} />
        </li>)}</ul>}
  </Section>;
}

const VENTILATIONS: { dimension: Dimension; titre: string; mesure: "visites" | "pages_vues" }[] = [
  { dimension: "referent", titre: "D'où viennent les visites", mesure: "visites" }, { dimension: "page", titre: "Pages les plus vues", mesure: "pages_vues" },
  { dimension: "page_entree", titre: "Pages d'entrée", mesure: "visites" }, { dimension: "pays", titre: "Pays", mesure: "visites" }, { dimension: "appareil", titre: "Appareils", mesure: "visites" },
];

export function VueAnalytics({ maintenant }: { maintenant?: Date }) {
  const auth = useOiaAuth();
  const connecte = Boolean(auth.user);
  const userId = auth.user?.id ?? "";
  const [jours, setJours] = useState<number>(30);
  const [choix, setChoix] = useState<string>("");
  const per: Periode = periode(jours, maintenant);
  const base = { enabled: connecte && !auth.loading, retry: false, refetchOnWindowFocus: false } as const;

  const sitesQ = useQuery({ queryKey: ["analytics-sites", userId], queryFn: () => lireSites(), ...base });
  const sites = connecte ? sitesQ.data ?? [] : sitesDemo;
  const site = sites.find((s) => s.site_id === choix) ?? sites[0];
  const cle = [userId, site?.site_id ?? "", per.du, per.au];
  const actif = { ...base, enabled: base.enabled && Boolean(site) };
  const syntheseQ = useQuery({ queryKey: ["analytics-synthese", ...cle], queryFn: () => lireSynthese(site!.site_id, per), ...actif });
  const serieQ = useQuery({ queryKey: ["analytics-serie", ...cle], queryFn: () => lireSerie(site!.site_id, per), ...actif });
  const iaQ = useQuery({ queryKey: ["analytics-ia", ...cle], queryFn: () => lireTraficIa(site!.site_id, per), ...actif });
  // Même clé que la section « Journées inhabituelles » : une seule lecture, partagée, pour marquer ces journées sur la courbe.
  const anomQ = useQuery({ queryKey: ["analytics-anomalies", auth.user?.id, site?.site_id ?? null, per.du, per.au], queryFn: () => lireAnomalies(site!.site_id, per), ...actif });
  const signales = resumerAnomalies(connecte ? anomQ.data ?? [] : anomaliesDemo(per)).anomalies.map((a) => a.jour);
  const qualiteQ = useQuery({ queryKey: ["analytics-qualite", ...cle], queryFn: () => lireQualite(site!.site_id, per), ...actif });
  const ventQ = useQuery({ queryKey: ["analytics-ventilations", ...cle], queryFn: async () => Object.fromEntries(await Promise.all(VENTILATIONS.map(async (v) => [v.dimension, await lireVentilation(site!.site_id, per, v.dimension)]))) as Record<Dimension, LigneVentilation[]>, ...actif });

  const avant = periodePrecedente(per);
  const cleAvant = [userId, site?.site_id ?? "", avant.du, avant.au];
  const syntheseAvantQ = useQuery({ queryKey: ["analytics-synthese-avant", ...cleAvant], queryFn: () => lireSynthese(site!.site_id, avant), ...actif });
  const serieAvantQ = useQuery({ queryKey: ["analytics-serie-avant", ...cleAvant], queryFn: () => lireSerie(site!.site_id, avant), ...actif });
  const reelQ = useQuery({ queryKey: ["analytics-temps-reel", userId, site?.site_id ?? ""], queryFn: () => lireTempsReel(site!.site_id), ...actif, refetchInterval: 30_000 });
  const objectifsQ = useQuery({ queryKey: ["analytics-objectifs", ...cle], queryFn: () => lireObjectifs(site!.site_id, per), ...actif, enabled: actif.enabled && site?.mode === "avance" });
  const [filtre, setFiltre] = useState<{ cle: CleFiltre; valeur: string } | null>(null);
  const filtreQ = useQuery({ queryKey: ["analytics-filtre", ...cle, filtre?.cle ?? "", filtre?.valeur ?? ""], queryFn: () => lireFiltre(site!.site_id, per, { [filtre!.cle]: filtre!.valeur }), ...actif, enabled: actif.enabled && Boolean(filtre?.valeur) });

  const demoSerie = serieDemoAvecEcarts(per);
  const serie = connecte ? serieQ.data ?? [] : demoSerie;
  const synthese = connecte ? syntheseQ.data ?? null : syntheseDemo(demoSerie);
  const ventilations = connecte ? ventQ.data : ventilationsDemo;
  const ia = parMoteur(connecte ? iaQ.data ?? [] : traficIaDemo);
  const rejets = rejetsParMotif(connecte ? qualiteQ.data ?? [] : qualiteDemo);
  const demoAvant = serieDemo(avant);
  const serieAvant = connecte ? serieAvantQ.data ?? [] : demoAvant;
  const syntheseAvant = connecte ? syntheseAvantQ.data ?? null : syntheseDemo(demoAvant);
  const reel = connecte ? reelQ.data ?? null : tempsReelDemo;
  const objectifs = connecte ? objectifsQ.data ?? [] : objectifsDemo;
  const etat: Etat | undefined = synthese?.etat ?? (connecte ? undefined : "exact");
  const ev = (k: "visiteurs_quotidiens_cumules" | "visites" | "pages_vues") => evolution(syntheseAvant?.[k], synthese?.[k]);
  const exporter = () => {
    const blob = new Blob([versCsv(serie, ventilations ?? {})], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `oia-analytics-${site?.site_id ?? "site"}-${per.du}-${per.au}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  const valeursFiltre = filtre ? (ventilations?.[FILTRES.find((f) => f.cle === filtre.cle)!.dimension] ?? []).map((l) => l.cle).filter((c) => !c.startsWith("(")) : [];
  const erreur = [sitesQ, syntheseQ, serieQ, iaQ, qualiteQ, ventQ].map((q) => q.error).find(Boolean) as Error | undefined;
  const relire = () => { for (const q of [sitesQ, syntheseQ, serieQ, iaQ, qualiteQ, ventQ]) void q.refetch(); };

  if (connecte && erreur instanceof AnalyticsIndisponible) {
    return <Section titre="OIA Analytics n'est pas encore en service"><p className="text-sm text-muted-foreground">Le moteur de mesure est construit et testé, mais il n'est pas encore installé sur cette base. Aucune donnée n'est collectée pour l'instant, et aucun chiffre n'est affiché à la place.</p></Section>;
  }
  if (connecte && erreur) {
    return <Section titre="Lecture impossible"><p role="alert" className="text-sm text-block">{erreur.message}</p><button type="button" onClick={relire} className="mt-4 inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm">Réessayer</button></Section>;
  }
  if (connecte && sitesQ.isLoading) return <p className="mt-6 text-sm text-muted-foreground">Chargement des sites…</p>;
  if (connecte && !site) {
    return <Section titre="Aucun site mesuré"><p className="text-sm text-muted-foreground">Aucun site de vos comptes n'est encore déclaré dans OIA Analytics.</p></Section>;
  }

  const charge = connecte && (syntheseQ.isLoading || serieQ.isLoading);
  return <div className="mt-6 grid gap-6">
    <div className="flex flex-wrap items-end gap-4">
      <label className="grid gap-1 text-xs text-muted-foreground">Site
        <select aria-label="Site" value={site?.site_id ?? ""} onChange={(e) => setChoix(e.target.value)} className="min-h-11 rounded-md border border-border bg-background px-3 text-sm text-foreground">
          {sites.map((s) => <option key={s.site_id} value={s.site_id}>{s.domaines[0] ?? s.site_id}</option>)}
        </select></label>
      <div role="group" aria-label="Période" className="flex gap-1.5">{PERIODES.map((x) => <button key={x.id} type="button" aria-pressed={jours === x.jours} onClick={() => setJours(x.jours)} className={`inline-flex min-h-11 items-center rounded-md px-3 text-sm ${jours === x.jours ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}>{x.label}</button>)}</div>
      {site && <p className="text-xs text-tertiary" data-statut={site.statut_script}>{LIBELLE_STATUT[site.statut_script]} · mode {site.mode === "essentiel" ? "essentiel" : "avancé"}</p>}
      <div className="ml-auto flex flex-wrap gap-2" data-nav-ecran>
        <button type="button" onClick={exporter} disabled={charge || serie.length === 0} className="inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm disabled:opacity-50">Exporter en CSV</button>
        <Link to="/analytics/portefeuille" className="inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm">Portefeuille</Link>
        <Link to="/analytics/qualite" className="inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm">Qualité de collecte</Link>
        <Link to="/analytics/disponibilite" className="inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm">Disponibilité</Link>
        <Link to="/analytics/reglages" className="inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm">Sites et installation</Link>
      </div>
    </div>

    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <Tuile titre="Visiteurs quotidiens cumulés" valeur={charge ? "…" : afficher(synthese?.visiteurs_quotidiens_cumules, etat)} evol={charge ? undefined : ev("visiteurs_quotidiens_cumules")} note={MENTION_CUMUL} />
      <Tuile titre="Visites" valeur={charge ? "…" : afficher(synthese?.visites, etat)} etat={charge ? undefined : etat} evol={charge ? undefined : ev("visites")} />
      <Tuile titre="Pages vues" valeur={charge ? "…" : afficher(synthese?.pages_vues, etat)} evol={charge ? undefined : ev("pages_vues")} />
      <Tuile titre="Taux de rebond" valeur={charge ? "…" : etat === "insuffisant" ? "—" : pourcent(synthese?.taux_rebond)} note="Visites d'une seule page, sans action." />
      <Tuile titre="Durée moyenne d'une visite" valeur={charge ? "…" : etat === "insuffisant" ? "—" : duree(synthese?.duree_moyenne_s)} note="Le temps passé sur la dernière page n'est pas compté." />
    </div>
    {synthese?.arrondi && <p className="text-xs text-tertiary" data-mention="arrondi">{MENTION_ARRONDI} {MENTION_MASQUE}</p>}
    <p className="text-xs text-tertiary" data-temps-reel>En ce moment (5 dernières minutes) : {reel ? <><span className="num">{reel.visiteurs_actifs === null ? "—" : nombre(reel.visiteurs_actifs)}</span> visiteurs · <span className="num">{reel.pages_vues === null ? "—" : nombre(reel.pages_vues)}</span> pages vues</> : "non mesurable"}</p>

    <Section titre="Visites par jour" aside={<span className="text-xs text-tertiary">{dj(per.du)} – {dj(per.au)} · {synthese?.jours_mesures ?? 0} jours mesurés</span>}>
      {charge ? <p className="text-sm text-muted-foreground">Chargement…</p> : <CourbeVisites serie={serie} precedente={serieAvant} signales={signales} />}
    </Section>

    <SectionAnomalies site={site?.site_id ?? null} per={per} connecte={connecte} userId={auth.user?.id} />

    <Section titre="Visites venues des assistants IA" aside={<span className="text-xs text-tertiary">Par moteur et par nature de la preuve</span>}>
      {ia.length === 0 ? <p className="text-sm text-muted-foreground">Aucune visite attribuable à un assistant sur cette période, au-dessus du seuil d'affichage.</p>
        : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><caption className="sr-only">Visites par assistant IA et par nature de la preuve</caption>
          <thead><tr className="text-xs text-muted-foreground"><th scope="col" className="py-2 pr-4 font-normal">Assistant</th><th scope="col" className="py-2 pr-4 font-normal">Preuve</th><th scope="col" className="py-2 text-right font-normal">Visites</th></tr></thead>
          <tbody>{ia.flatMap((m) => m.preuves.map((l, i) => <tr key={`${m.id}-${l.preuve}`} className="border-t border-border" data-moteur={m.id} data-preuve={l.preuve}>
            <td className="py-2 pr-4 align-top">{i === 0 ? <>{m.nom}{!m.mesureParVisibility && <span className="block text-xs text-tertiary">Non mesuré par Visibility</span>}</> : null}</td>
            <td className="py-2 pr-4"><span>{LIBELLE_PREUVE[l.preuve].court}</span><span className="block text-xs text-tertiary">{LIBELLE_PREUVE[l.preuve].explication}</span></td>
            <td className="num py-2 text-right align-top">{nombre(l.visites)}</td></tr>))}</tbody></table></div>}
      <p className="mt-4 border-t border-border pt-3 text-xs text-tertiary" data-mention="plancher">{MENTION_PLANCHER} Les lignes d'un même assistant ne s'additionnent pas.</p>
    </Section>

    <div className="grid gap-6 lg:grid-cols-2">{VENTILATIONS.map((x) => <Ventilation key={x.dimension} dimension={x.dimension} titre={x.titre} mesure={x.mesure} lignes={ventilations?.[x.dimension]} chargement={connecte && ventQ.isLoading} />)}</div>

    {(!connecte || site?.mode === "avance") && <Section titre="Objectifs et conversions" aside={<span className="text-xs text-tertiary">Visites ayant atteint l'objectif</span>}>
      {objectifs.length === 0 ? <p className="text-sm text-muted-foreground">Aucun objectif défini pour ce site. Ils se créent dans « Sites et installation ».</p>
        : <table className="w-full text-left text-sm"><caption className="sr-only">Conversions par objectif</caption><thead><tr className="text-xs text-muted-foreground"><th scope="col" className="py-2 pr-4 font-normal">Objectif</th><th scope="col" className="py-2 pr-4 text-right font-normal">Conversions</th><th scope="col" className="py-2 text-right font-normal">Taux</th></tr></thead>
          <tbody>{objectifs.map((o) => <tr key={o.objectif_id} className="border-t border-border" data-objectif={o.objectif_id}><td className="py-2 pr-4">{o.nom}<span className="block text-xs text-tertiary">{o.type === "page" ? "Page" : "Événement"} : {o.cible}</span></td><td className="num py-2 pr-4 text-right">{o.conversions === null ? "—" : nombre(o.conversions)}</td><td className="num py-2 text-right">{o.taux === null ? "—" : pourcent(o.taux)}</td></tr>)}</tbody></table>}
      <p className="mt-3 text-xs text-tertiary">« — » : trop peu de visiteurs pour afficher la conversion.</p>
    </Section>}

    <Section titre="Croiser deux critères" aside={<span className="text-xs text-tertiary">Sur les visites mesurées par OIA Analytics</span>}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs text-muted-foreground">Critère
          <select aria-label="Critère du filtre" value={filtre?.cle ?? ""} onChange={(e) => setFiltre(e.target.value ? { cle: e.target.value as CleFiltre, valeur: "" } : null)} className="min-h-11 rounded-md border border-border bg-background px-3 text-sm text-foreground"><option value="">Aucun</option>{FILTRES.map((f) => <option key={f.cle} value={f.cle}>{f.label}</option>)}</select></label>
        {filtre && <label className="grid gap-1 text-xs text-muted-foreground">Valeur
          <select aria-label="Valeur du filtre" value={filtre.valeur} onChange={(e) => setFiltre({ cle: filtre.cle, valeur: e.target.value })} className="min-h-11 rounded-md border border-border bg-background px-3 text-sm text-foreground"><option value="">Choisir…</option>{valeursFiltre.map((v) => <option key={v} value={v}>{filtre.cle === "pays" ? pays(v) : LIBELLE_CLE[v] ?? v}</option>)}</select></label>}
      </div>
      {filtre?.valeur && <div className="mt-4 text-sm" data-filtre>
        {!connecte ? <p className="text-muted-foreground">Les filtres croisés ne sont pas disponibles dans la démonstration.</p>
          : filtreQ.isLoading ? <p className="text-muted-foreground">Chargement…</p>
          : filtreQ.data && !filtreQ.data.disponible ? <p className="text-muted-foreground" data-indisponible>{filtreQ.data.raison === "effectif trop faible" ? "Effectif trop faible : ce croisement n'est pas affiché, pour ne pas isoler quelques visiteurs." : filtreQ.data.raison}</p>
          : filtreQ.data ? <p><span className="num">≈ {nombre(filtreQ.data.visites)}</span> visites · <span className="num">≈ {nombre(filtreQ.data.pages_vues)}</span> pages vues <span className="text-xs text-tertiary">(valeurs arrondies)</span></p> : null}
        {connecte && filtreQ.data?.partiel && filtreQ.data.couvert_du && filtreQ.data.couvert_au && <p className="mt-1 text-xs text-tertiary" data-couverture>Période partiellement mesurée : calculé du {dj(filtreQ.data.couvert_du)} au {dj(filtreQ.data.couvert_au)}.</p>}
      </div>}
    </Section>

    <Section titre="Qualité de la collecte" aside={<Link to="/analytics/qualite" className="text-xs text-tertiary underline">Voir le détail et quoi corriger</Link>}>
      {rejets.length === 0 ? <p className="text-sm text-muted-foreground">Aucun envoi écarté sur cette période.</p>
        : <ul className="grid gap-2 text-sm">{rejets.map((r) => <li key={r.motif} className="flex justify-between gap-4 border-t border-border pt-2 first:border-t-0 first:pt-0"><span>{r.libelle}</span><span className="num">{nombre(r.nombre)}</span></li>)}</ul>}
    </Section>
  </div>;
}

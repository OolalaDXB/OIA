import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Section } from "@/components/oia/ui";
import { BarreColoree, couleursGraphique } from "@/components/oia/graphiques";
import { useOiaAuth } from "@/lib/oia-auth";
import {
  aHistoriqueImporte, AnalyticsIndisponible, duree, LIBELLE_PREUVE, LIBELLE_STATUT, lireQualite, lireSerie, lireSites, lireSynthese, lireTraficIa, lireVentilation,
  nombre, parMoteur, parts, periode, PERIODES, pourcent, qualiteDemo, rejetsParMotif, serieDemo, sitesDemo, syntheseDemo, traficIaDemo, ventilationsDemo,
  type Dimension, type JourSerie, type LigneVentilation, type Periode,
} from "@/lib/donnees/analytics";

export const MENTION_PLANCHER = "Ce trafic est un plancher : une partie des visites venues d'assistants arrive sans référent et reste comptée en accès direct.";
export const MENTION_ARRONDI = "Site en mode essentiel : toutes les valeurs sont arrondies à la dizaine, et les lignes de moins de 10 ne sont pas affichées.";
export const MENTION_CUMUL = "Somme des visiteurs de chaque jour : une personne revenue trois jours compte trois fois.";
const jourCourt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const dj = (j: string) => jourCourt.format(new Date(`${j}T00:00:00Z`));

function Tuile({ titre, valeur, note }: { titre: string; valeur: string; note?: string }) {
  return <div className="card min-w-0 p-4"><p className="text-xs text-muted-foreground">{titre}</p><p className="num mt-2 text-2xl">{valeur}</p>{note && <p className="mt-2 text-xs text-tertiary">{note}</p>}</div>;
}

export function CourbeVisites({ serie }: { serie: JourSerie[] }) {
  const pts = serie.filter((j) => j.visites !== null);
  if (pts.length < 2) return <p className="text-sm text-muted-foreground">Pas assez de jours mesurés pour tracer une courbe.</p>;
  const L = 600, H = 120, P = 6, max = Math.max(...pts.map((j) => j.visites as number), 1);
  const x = (i: number) => P + (i / (pts.length - 1)) * (L - 2 * P), y = (n: number) => H - P - (n / max) * (H - 2 * P);
  // Un tracé par provenance : l'historique importé ne se confond jamais avec la mesure d'OIA.
  const traces: { provenance: string; d: string }[] = [];
  pts.forEach((j, i) => {
    const dernier = traces[traces.length - 1];
    if (!dernier || dernier.provenance !== j.provenance) traces.push({ provenance: j.provenance, d: `M${x(i).toFixed(1)},${y(j.visites as number).toFixed(1)}` });
    else dernier.d += `L${x(i).toFixed(1)},${y(j.visites as number).toFixed(1)}`;
  });
  return <figure>
    <svg viewBox={`0 0 ${L} ${H}`} preserveAspectRatio="none" className="h-32 w-full" role="img" aria-label={`Visites par jour, du ${dj(pts[0]!.jour)} au ${dj(pts[pts.length - 1]!.jour)}. Maximum : ${max.toLocaleString("fr-FR")}.`}>
      {traces.map((t, i) => <path key={i} d={t.d} fill="none" data-provenance={t.provenance} className={t.provenance === "plausible_csv" ? "stroke-chart-3" : "stroke-chart-1"} strokeWidth={2} strokeDasharray={t.provenance === "plausible_csv" ? "5 4" : undefined} vectorEffect="non-scaling-stroke" />)}
    </svg>
    <figcaption className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-tertiary"><span>{dj(pts[0]!.jour)}</span>
      {aHistoriqueImporte(serie) && <span><span className="text-chart-1">Trait plein</span> : mesuré par OIA Analytics · <span className="text-chart-3">pointillé</span> : historique importé de Plausible</span>}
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
  const qualiteQ = useQuery({ queryKey: ["analytics-qualite", ...cle], queryFn: () => lireQualite(site!.site_id, per), ...actif });
  const ventQ = useQuery({ queryKey: ["analytics-ventilations", ...cle], queryFn: async () => Object.fromEntries(await Promise.all(VENTILATIONS.map(async (v) => [v.dimension, await lireVentilation(site!.site_id, per, v.dimension)]))) as Record<Dimension, LigneVentilation[]>, ...actif });

  const demoSerie = serieDemo(per);
  const serie = connecte ? serieQ.data ?? [] : demoSerie;
  const synthese = connecte ? syntheseQ.data ?? null : syntheseDemo(demoSerie);
  const ventilations = connecte ? ventQ.data : ventilationsDemo;
  const ia = parMoteur(connecte ? iaQ.data ?? [] : traficIaDemo);
  const rejets = rejetsParMotif(connecte ? qualiteQ.data ?? [] : qualiteDemo);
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
    </div>

    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <Tuile titre="Visiteurs quotidiens cumulés" valeur={charge ? "…" : nombre(synthese?.visiteurs_quotidiens_cumules)} note={MENTION_CUMUL} />
      <Tuile titre="Visites" valeur={charge ? "…" : nombre(synthese?.visites)} />
      <Tuile titre="Pages vues" valeur={charge ? "…" : nombre(synthese?.pages_vues)} />
      <Tuile titre="Taux de rebond" valeur={charge ? "…" : pourcent(synthese?.taux_rebond)} note="Visites d'une seule page, sans action." />
      <Tuile titre="Durée moyenne d'une visite" valeur={charge ? "…" : duree(synthese?.duree_moyenne_s)} note="Le temps passé sur la dernière page n'est pas compté." />
    </div>
    {synthese?.arrondi && <p className="text-xs text-tertiary" data-mention="arrondi">{MENTION_ARRONDI}</p>}

    <Section titre="Visites par jour" aside={<span className="text-xs text-tertiary">{dj(per.du)} – {dj(per.au)} · {synthese?.jours_mesures ?? 0} jours mesurés</span>}>
      {charge ? <p className="text-sm text-muted-foreground">Chargement…</p> : <CourbeVisites serie={serie} />}
    </Section>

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

    <Section titre="Qualité de la collecte" aside={<span className="text-xs text-tertiary">Ce qui a été écarté, et pourquoi</span>}>
      {rejets.length === 0 ? <p className="text-sm text-muted-foreground">Aucun envoi écarté sur cette période.</p>
        : <ul className="grid gap-2 text-sm">{rejets.map((r) => <li key={r.motif} className="flex justify-between gap-4 border-t border-border pt-2 first:border-t-0 first:pt-0"><span>{r.libelle}</span><span className="num">{nombre(r.nombre)}</span></li>)}</ul>}
    </Section>
  </div>;
}

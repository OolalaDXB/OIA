import { useQuery } from "@tanstack/react-query";
import { Section, Statut } from "@/components/oia/ui";
import { anomaliesDemo, LIBELLE_NON_JUGE, lireAnomalies, resumerAnomalies, type Periode } from "@/lib/donnees/analytics";

export const MENTION_METHODE = "Chaque journée complète est comparée à la médiane des mêmes jours de semaine sur les huit semaines précédentes. Elle est signalée si l'écart dépasse à la fois la dispersion habituelle de ces jours et 30 % de la référence. Un écart signale une journée à regarder, pas une cause.";

/** Journées à la fréquentation inhabituelle, pour un site et une période. Sans effet sur le reste de l'écran si la lecture échoue. */
export function SectionAnomalies({ site, per, connecte, userId }: { site: string | null; per: Periode; connecte: boolean; userId?: string | undefined }) {
  const q = useQuery({ queryKey: ["analytics-anomalies", userId, site, per.du, per.au], queryFn: () => lireAnomalies(site!, per), enabled: connecte && Boolean(site), retry: false, refetchOnWindowFocus: false });
  const r = resumerAnomalies(connecte ? q.data ?? [] : anomaliesDemo(per));
  const nonJuges = r.total - r.juges;
  return <Section titre="Journées inhabituelles" aside={<span className="text-xs text-tertiary" data-anomalies-portee>{connecte && q.isLoading ? "" : `${r.juges} journée${r.juges > 1 ? "s" : ""} comparée${r.juges > 1 ? "s" : ""} sur ${r.total}`}</span>}>
    {connecte && q.error ? <p className="text-sm text-muted-foreground" data-anomalies-erreur>La comparaison n'a pas pu être lue. Le reste de l'écran n'est pas concerné.</p>
      : connecte && q.isLoading ? <p className="text-sm text-muted-foreground">Chargement…</p>
      : r.juges === 0 ? <p className="text-sm text-muted-foreground" data-anomalies-vide>Pas encore assez d'historique pour comparer : il faut au moins quatre semaines de mesure.</p>
      : r.anomalies.length === 0 ? <p className="text-sm text-muted-foreground" data-anomalies-aucune>Aucune journée ne sort de l'ordinaire sur cette période.</p>
      : <ul className="grid gap-4 text-sm" data-anomalies>{r.anomalies.map((a) => <li key={a.jour} data-anomalie={a.jour} data-sens={a.sens} className="grid gap-1 border-t border-border pt-4 first:border-t-0 first:pt-0">
          <Statut etat="verifier" label={a.titre} /><p className="text-muted-foreground">{a.phrase}</p></li>)}</ul>}
    {!(connecte && (q.error || q.isLoading)) && nonJuges > 0 && <p className="mt-4 text-xs text-tertiary" data-anomalies-non-juges>
      {nonJuges} journée{nonJuges > 1 ? "s" : ""} non comparée{nonJuges > 1 ? "s" : ""} : {r.nonJuges.map((n) => `${n.nombre} ${LIBELLE_NON_JUGE[n.motif]}`).join(", ")}.</p>}
    <p className="mt-4 border-t border-border pt-3 text-xs text-tertiary" data-mention="methode">{MENTION_METHODE}</p>
  </Section>;
}

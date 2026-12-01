import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Section, Statut } from "@/components/oia/ui";
import { useOiaAuth } from "@/lib/oia-auth";
import {
  ACTION_REJET, AnalyticsIndisponible, couverture30j, diagnostiquer, etatCollecteDemo, ilYA, LIBELLE_INSTALLATION, LIBELLE_STATUT, lireEtatCollecte, lireQualite, lireSerie, lireSites,
  jusquAujourdhui, nombre, qualiteDemo, refusComparables, rejetsParMotif, serieDemo, sitesDemo, type Constat,
} from "@/lib/donnees/analytics";

export const MENTION_COMPTEURS = "Cet écran ne montre que des compteurs et des dates. Aucun événement individuel, aucune adresse, aucun identifiant de visiteur.";
const lien = "inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm";
const jourLong = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });
const COULEUR = { mesure: "bg-ok", absent: "bg-warn", avant: "bg-muted" } as const;
const LIBELLE_JOUR = { mesure: "mesuré", absent: "aucune mesure", avant: "avant la première mesure" } as const;

function Tuile({ titre, valeur, detail, nom }: { titre: string; valeur: string; detail?: string | null; nom: string }) {
  return <div className="card min-w-0 p-5" data-tuile={nom}>
    <p className="text-xs text-muted-foreground">{titre}</p>
    <p className="mt-2 text-xl">{valeur}</p>
    {detail && <p className="mt-1 text-xs text-tertiary">{detail}</p>}
  </div>;
}

function Verdict({ constat }: { constat: Constat }) {
  return <div className="card p-5 md:p-6" role="status" data-verdict={constat.code} data-niveau={constat.niveau}>
    <Statut etat={constat.niveau} label={constat.niveau === "conforme" ? "Tout va bien" : constat.niveau === "verifier" ? "À regarder" : "À corriger"} />
    <h2 className="mt-2 text-2xl">{constat.titre}</h2>
    <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{constat.detail}</p>
    {constat.action && <p className="mt-3 max-w-2xl text-sm"><span className="text-muted-foreground">Que faire : </span>{constat.action}</p>}
  </div>;
}

export function VueQualiteCollecte({ maintenant = new Date() }: { maintenant?: Date }) {
  const { user } = useOiaAuth();
  const connecte = Boolean(user);
  const [choix, setChoix] = useState<string | null>(null);
  const sitesQ = useQuery({ queryKey: ["analytics-sites", user?.id], queryFn: () => lireSites(), enabled: connecte, retry: false, refetchOnWindowFocus: false });
  const sites = connecte ? sitesQ.data ?? [] : sitesDemo;
  const site = sites.find((s) => s.site_id === choix) ?? sites[0] ?? null;
  const actif = { enabled: connecte && Boolean(site), retry: false, refetchOnWindowFocus: false };
  const per7 = jusquAujourdhui(7, maintenant); const per30 = jusquAujourdhui(30, maintenant);
  const etatQ = useQuery({ queryKey: ["analytics-etat-collecte", user?.id, site?.site_id], queryFn: () => lireEtatCollecte(site!.site_id), ...actif });
  const rejetsQ = useQuery({ queryKey: ["analytics-qualite", user?.id, site?.site_id, per7.du, per7.au], queryFn: () => lireQualite(site!.site_id, per7), ...actif });
  const serieQ = useQuery({ queryKey: ["analytics-serie", user?.id, site?.site_id, per30.du, per30.au], queryFn: () => lireSerie(site!.site_id, per30), ...actif });

  const erreur = [sitesQ, etatQ, rejetsQ, serieQ].map((q) => q.error).find(Boolean) as Error | undefined;
  if (connecte && erreur) return <div className="mt-8"><Section titre="Qualité de collecte">
    <p role="alert" className="text-sm text-muted-foreground" data-erreur>{erreur instanceof AnalyticsIndisponible ? erreur.message : "La lecture a échoué. Les autres écrans ne sont pas concernés."}</p>
    <button type="button" className={`${lien} mt-4`} onClick={() => { for (const q of [sitesQ, etatQ, rejetsQ, serieQ]) void q.refetch(); }}>Réessayer</button>
  </Section></div>;
  if (connecte && (sitesQ.isLoading || etatQ.isLoading)) return <p className="mt-8 text-sm text-muted-foreground" data-chargement>Chargement…</p>;
  if (connecte && !site) return <div className="mt-8"><Section titre="Aucun site">
    <p className="text-sm text-muted-foreground" data-vide>Ajoutez un site pour suivre la qualité de sa collecte.</p>
    <Link to="/analytics/reglages" className={`${lien} mt-4`}>Ajouter un site</Link></Section></div>;

  const etat = connecte ? etatQ.data ?? null : etatCollecteDemo(maintenant);
  if (!etat) return <p className="mt-8 text-sm text-muted-foreground" data-vide>Aucune information de collecte pour ce site.</p>;
  const constats = diagnostiquer(etat, maintenant);
  const rejets = rejetsParMotif(connecte ? rejetsQ.data ?? [] : qualiteDemo);
  const jours = couverture30j(connecte ? serieQ.data ?? [] : serieDemo(per30), connecte ? etat.premier_jour_mesure : per30.du, maintenant);
  const mesures = jours.filter((j) => j.etat === "mesure").length;
  const absents = jours.filter((j) => j.etat === "absent").length;
  const total = etat.acceptes_7j + etat.refuses_7j;
  const comparable = refusComparables(etat);
  const partAcceptes = comparable && total > 0 ? Math.round((etat.acceptes_7j / total) * 100) : null;
  const env = etat.arrondi ? "≈ " : "";
  const partQuota = etat.quota_mensuel ? Math.min(100, Math.round((etat.quota_utilise / etat.quota_mensuel) * 100)) : null;

  return <div className="mt-8 grid gap-6">
    <div className="flex flex-wrap items-end gap-4">
      <label className="grid gap-1 text-xs text-muted-foreground">Site
        <select aria-label="Site" value={site?.site_id ?? ""} onChange={(e) => setChoix(e.target.value)} className="min-h-11 rounded-md border border-border bg-background px-3 text-sm text-foreground">
          {sites.map((s) => <option key={s.site_id} value={s.site_id}>{s.domaines[0] ?? s.site_id}</option>)}
        </select></label>
      <div className="ml-auto flex flex-wrap gap-2" data-nav-ecran>
        <Link to="/analytics" className={lien}>Statistiques</Link>
        <Link to="/analytics/portefeuille" className={lien}>Portefeuille</Link>
        <Link to="/analytics/disponibilite" className={lien}>Disponibilité</Link>
        <Link to="/analytics/reglages" className={lien}>Sites et installation</Link>
      </div>
    </div>

    <Verdict constat={constats[0]!} />
    {constats.length > 1 && <Section titre="Autres points à regarder">
      <ul className="grid gap-4 text-sm">{constats.slice(1).map((c) => <li key={c.code} data-constat={c.code} className="grid gap-1 border-t border-border pt-4 first:border-t-0 first:pt-0">
        <Statut etat={c.niveau} label={c.titre} /><p className="text-muted-foreground">{c.detail}</p>{c.action && <p><span className="text-muted-foreground">Que faire : </span>{c.action}</p>}</li>)}</ul>
    </Section>}

    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Tuile nom="installation" titre="Installation" valeur={LIBELLE_INSTALLATION[etat.statut_script]} detail={etat.premier_jour_mesure ? `Première mesure le ${jourLong.format(new Date(`${etat.premier_jour_mesure}T00:00:00Z`))}` : LIBELLE_STATUT[etat.statut_script]} />
      <Tuile nom="dernier-evenement" titre="Dernier événement accepté" valeur={ilYA(etat.dernier_evenement_le, maintenant, etat.arrondi)} detail={`${env}${nombre(etat.acceptes_aujourdhui)} acceptés aujourd'hui`} />
      <Tuile nom="calcul" titre="Dernier calcul des statistiques" valeur={ilYA(etat.dernier_calcul_le, maintenant, etat.arrondi)} detail={etat.jours_en_attente > 0 ? `${etat.jours_en_attente} journée${etat.jours_en_attente > 1 ? "s" : ""} en attente de calcul` : "Rien en attente"} />
      <div className="card min-w-0 p-5" data-tuile="quota">
        <p className="text-xs text-muted-foreground">Quota du mois</p>
        <p className="mt-2 text-xl">{partQuota === null ? "—" : `${partQuota} %`}</p>
        {partQuota !== null && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${partQuota} % du quota mensuel utilisé`}><div className={`h-full ${partQuota >= 100 ? "bg-block" : partQuota >= 80 ? "bg-warn" : "bg-ok"}`} style={{ width: `${partQuota}%` }} /></div>}
        <p className="mt-1 text-xs text-tertiary">{nombre(etat.quota_utilise)} sur {nombre(etat.quota_mensuel)} événements</p>
      </div>
    </div>

    <Section titre="Envois des 7 derniers jours" aside={<span className="text-xs text-tertiary">Acceptés et écartés</span>}>
      {total === 0 ? <p className="text-sm text-muted-foreground" data-aucun-envoi>Aucun envoi reçu sur les 7 derniers jours.</p> : <div className="grid gap-5">
        <div>
          {partAcceptes !== null && <div className="flex h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${partAcceptes} % des envois acceptés, ${100 - partAcceptes} % écartés`} data-barre>
            <div className="h-full bg-ok" style={{ width: `${partAcceptes}%` }} /><div className="h-full bg-warn" style={{ width: `${100 - partAcceptes}%` }} /></div>}
          <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm">
            <p data-acceptes><span className="num">{env}{nombre(etat.acceptes_7j)}</span> <span className="text-muted-foreground">acceptés{partAcceptes !== null ? ` (${partAcceptes} %)` : ""}</span></p>
            <p data-refuses><span className="num">{nombre(etat.refuses_7j)}</span> <span className="text-muted-foreground">écartés</span></p>
          </div>
          {!comparable && <p className="mt-2 text-xs text-tertiary" data-rapport-masque>{etat.refus_homogenes === false
            ? "Le décompte des envois écartés vient de changer de règle (il suit désormais le jour du site, comme les envois acceptés). Pendant sept jours, les deux nombres ne portent pas exactement sur les mêmes journées : leur rapport n'est pas affiché."
            : "Les deux nombres ne portent pas forcément sur les mêmes journées : leur rapport n'est pas affiché."}</p>}
          {etat.arrondi && <p className="mt-1 text-xs text-tertiary" data-arrondi>Site en mode essentiel : le nombre d'envois acceptés est arrondi à la dizaine, et les heures sont données à l'heure près.</p>}
        </div>
        {rejets.length > 0 && <ul className="grid gap-3 text-sm" data-motifs>{rejets.map((r) => <li key={r.motif} data-motif={r.motif} className="grid gap-1 border-t border-border pt-3">
          <div className="flex justify-between gap-4"><span>{r.libelle}</span><span className="num">{nombre(r.nombre)}</span></div>
          {ACTION_REJET[r.motif] && <p className="text-xs text-muted-foreground">{ACTION_REJET[r.motif]}</p>}</li>)}</ul>}
      </div>}
    </Section>

    <Section titre="Couverture des 30 derniers jours" aside={<span className="text-xs text-tertiary" data-couverture-resume>{mesures} jour{mesures > 1 ? "s" : ""} mesuré{mesures > 1 ? "s" : ""} sur 30</span>}>
      <ol className="grid grid-cols-10 gap-1.5 sm:grid-cols-[repeat(15,minmax(0,1fr))] lg:grid-cols-[repeat(30,minmax(0,1fr))]" aria-label="Mesure jour par jour" data-couverture-jours>
        {jours.map((j) => <li key={j.jour} data-jour={j.jour} data-etat={j.etat} title={`${jourLong.format(new Date(`${j.jour}T00:00:00Z`))} : ${LIBELLE_JOUR[j.etat]}`} className={`h-6 rounded-sm ${COULEUR[j.etat]}`}><span className="sr-only">{jourLong.format(new Date(`${j.jour}T00:00:00Z`))} : {LIBELLE_JOUR[j.etat]}</span></li>)}
      </ol>
      <div className="mt-4 flex flex-wrap gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-sm bg-ok" />Mesuré</span>
        <span className="inline-flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-sm bg-warn" />Aucune mesure</span>
        <span className="inline-flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-sm bg-muted" />Avant la première mesure</span>
      </div>
      {absents > 0 && <p className="mt-3 text-sm text-muted-foreground" data-trous>{absents} jour{absents > 1 ? "s" : ""} sans mesure depuis la première : les statistiques de ces journées s'affichent « — » et non « 0 ».</p>}
    </Section>

    <p className="text-xs text-tertiary" data-mention="compteurs">{MENTION_COMPTEURS} Limite technique : {nombre(etat.plafond_minute)} événements par minute et par site.</p>
  </div>;
}

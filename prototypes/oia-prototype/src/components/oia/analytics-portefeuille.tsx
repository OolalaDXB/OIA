import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Section, Statut } from "@/components/oia/ui";
import { useOiaAuth } from "@/lib/oia-auth";
import {
  afficher, AnalyticsIndisponible, ilYA, LIBELLE_ETAT, lirePortefeuille, nombre, periode, PERIODES, portefeuilleDemo, resumerPortefeuille, texteEvolution, trierPortefeuille,
  type SitePortefeuille, type TriPortefeuille,
} from "@/lib/donnees/analytics";

export const MENTION_VISITEURS = "Les visiteurs ne sont pas additionnés entre les sites : un même visiteur n'est jamais relié d'un site à l'autre, la somme n'aurait pas de sens.";
const lien = "inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm";
const TRIS: { id: TriPortefeuille; label: string }[] = [{ id: "urgence", label: "À traiter d'abord" }, { id: "visites", label: "Visites" }, { id: "evolution", label: "Évolution" }, { id: "nom", label: "Nom" }];
const LIBELLE_NIVEAU = { conforme: "Tout va bien", verifier: "À regarder", bloquant: "À corriger" } as const;
const pourcent = (v: number | null) => v === null ? "—" : `${Math.round(v * 100)} %`;

function Chiffre({ titre, valeur, detail, nom }: { titre: string; valeur: string; detail?: string | null; nom: string }) {
  return <div className="card min-w-0 p-5" data-chiffre={nom}><p className="text-xs text-muted-foreground">{titre}</p><p className="mt-2 text-2xl">{valeur}</p>{detail && <p className="mt-1 text-xs text-tertiary">{detail}</p>}</div>;
}
function Cellule({ titre, children, nom, droite = false }: { titre: string; children: React.ReactNode; nom: string; droite?: boolean }) {
  return <div className={`min-w-0 ${droite ? "md:text-right" : ""}`} data-cellule={nom}><span className="block text-xs text-tertiary md:hidden">{titre}</span>{children}</div>;
}
const colonnes = "grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.6fr)_repeat(4,minmax(0,1fr))_minmax(0,1.2fr)] md:items-center";

function LigneSite({ s, maintenant, plusieursOrganisations }: { s: SitePortefeuille; maintenant: Date; plusieursOrganisations: boolean }) {
  const hausse = s.evolution !== null && s.evolution > 0;
  return <li className={`${colonnes} border-t border-border py-4 text-sm first:border-t-0`} data-site={s.site_id} data-niveau={s.verdict.niveau}>
    <div className="col-span-2 min-w-0 md:col-span-1"><p className="truncate font-medium">{s.domaine ?? s.site_id}</p>
      <p className="text-xs text-tertiary">{plusieursOrganisations ? `${s.organisation} · ` : ""}mode {s.mode === "essentiel" ? "essentiel" : "avancé"}</p></div>
    <Cellule titre="État" nom="etat"><Statut etat={s.verdict.niveau} label={s.verdict.titre} /></Cellule>
    <Cellule titre="Visites" nom="visites" droite><span className="num" title={LIBELLE_ETAT[s.etat] || undefined}>{afficher(s.visites, s.etat)}</span>
      {s.jours_mesures < s.jours_periode && s.etat !== "non_mesure" && <span className="block text-xs text-tertiary" data-partiel>{s.jours_mesures} j mesurés sur {s.jours_periode}</span>}</Cellule>
    <Cellule titre="Évolution" nom="evolution" droite><span className={`num ${s.evolution === null ? "text-tertiary" : hausse ? "text-ok" : s.evolution < 0 ? "text-warn" : ""}`}>{s.evolution === null ? "—" : texteEvolution(s.evolution)}</span></Cellule>
    <Cellule titre="Pages vues" nom="pages" droite><span className="num">{afficher(s.pages_vues, s.etat)}</span></Cellule>
    <Cellule titre="Envois acceptés (7 j)" nom="acceptes" droite><span className="num">{pourcent(s.partAcceptes)}</span></Cellule>
    <Cellule titre="Dernier événement" nom="dernier" droite><span className="num">{ilYA(s.dernier_evenement_le, maintenant, s.mode === "essentiel")}</span></Cellule>
  </li>;
}

export function VuePortefeuille({ maintenant = new Date() }: { maintenant?: Date }) {
  const { user } = useOiaAuth();
  const connecte = Boolean(user);
  const [jours, setJours] = useState(30);
  const [tri, setTri] = useState<TriPortefeuille>("urgence");
  const [organisation, setOrganisation] = useState<string>("");
  const per = periode(jours, maintenant);
  const q = useQuery({ queryKey: ["analytics-portefeuille", user?.id, per.du, per.au], queryFn: () => lirePortefeuille(per), enabled: connecte, retry: false, refetchOnWindowFocus: false });

  if (connecte && q.error) return <div className="mt-8"><Section titre="Portefeuille">
    <p role="alert" className="text-sm text-muted-foreground" data-erreur>{q.error instanceof AnalyticsIndisponible ? q.error.message : "La lecture a échoué. Les autres écrans ne sont pas concernés."}</p>
    <button type="button" className={`${lien} mt-4`} onClick={() => void q.refetch()}>Réessayer</button></Section></div>;
  if (connecte && q.isLoading) return <p className="mt-8 text-sm text-muted-foreground" data-chargement>Chargement…</p>;

  const toutes = connecte ? q.data ?? [] : portefeuilleDemo(maintenant, jours);
  if (toutes.length === 0) return <div className="mt-8"><Section titre="Aucun site">
    <p className="text-sm text-muted-foreground" data-vide>Ajoutez un premier site pour voir votre portefeuille.</p>
    <Link to="/analytics/reglages" className={`${lien} mt-4`}>Ajouter un site</Link></Section></div>;

  const organisations = [...new Map(toutes.map((l) => [l.organisation_id, l.organisation])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const lignes = organisation ? toutes.filter((l) => l.organisation_id === organisation) : toutes;
  const r = resumerPortefeuille(lignes, maintenant);
  const sites = trierPortefeuille(r.sites, tri);
  const env = r.approche ? "≈ " : "";
  const exclus = r.comptes.total - r.comptes.rendus;
  const portee = exclus === 0 ? `Sur les ${r.comptes.total} sites` : `Sur ${r.comptes.rendus} site${r.comptes.rendus > 1 ? "s" : ""} ; ${exclus} sans valeur affichable`;

  return <div className="mt-8 grid gap-6">
    <div className="flex flex-wrap items-end gap-4">
      {organisations.length > 1 && <label className="grid gap-1 text-xs text-muted-foreground">Organisation
        <select aria-label="Organisation" value={organisation} onChange={(e) => setOrganisation(e.target.value)} className="min-h-11 rounded-md border border-border bg-background px-3 text-sm text-foreground">
          <option value="">Toutes</option>{organisations.map(([id, nom]) => <option key={id} value={id}>{nom}</option>)}</select></label>}
      <div role="group" aria-label="Période" className="flex gap-1.5">{PERIODES.map((x) => <button key={x.id} type="button" aria-pressed={jours === x.jours} onClick={() => setJours(x.jours)} className={`inline-flex min-h-11 items-center rounded-md px-3 text-sm ${jours === x.jours ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}>{x.label}</button>)}</div>
      <div className="ml-auto flex flex-wrap gap-2" data-nav-ecran><Link to="/analytics" className={lien}>Statistiques d'un site</Link><Link to="/analytics/qualite" className={lien}>Qualité de collecte</Link><Link to="/analytics/disponibilite" className={lien}>Disponibilité</Link></div>
    </div>

    <div className="grid gap-4 sm:grid-cols-3">
      <Chiffre nom="sites" titre="Sites suivis" valeur={nombre(r.comptes.total)} detail={r.aTraiter.length === 0 ? "Aucun ne demande d'intervention" : `${r.aTraiter.length} demande${r.aTraiter.length > 1 ? "nt" : ""} une intervention`} />
      <Chiffre nom="visites" titre="Visites" valeur={r.visites === null ? "—" : `${env}${nombre(r.visites)}`} detail={portee} />
      <Chiffre nom="pages" titre="Pages vues" valeur={r.pagesVues === null ? "—" : `${env}${nombre(r.pagesVues)}`} detail={portee} />
    </div>
    {(r.comptes.nonMesures > 0 || r.comptes.insuffisants > 0) && <p className="text-sm text-muted-foreground" data-exclus>
      {r.comptes.nonMesures > 0 && <>{r.comptes.nonMesures} site{r.comptes.nonMesures > 1 ? "s" : ""} sans mesure sur cette période : ce n'est pas une absence de trafic. </>}
      {r.comptes.insuffisants > 0 && <>{r.comptes.insuffisants} site{r.comptes.insuffisants > 1 ? "s" : ""} à l'effectif trop faible pour être affiché. </>}
      Ces sites ne comptent pas dans les totaux.</p>}

    <Section titre="À traiter en premier" aside={<span className="text-xs text-tertiary">Du plus urgent au moins urgent</span>}>
      {r.aTraiter.length === 0 ? <p className="text-sm text-muted-foreground" data-rien-a-traiter>Tous les sites mesurent correctement.</p>
        : <ul className="grid gap-4 text-sm" data-a-traiter>{r.aTraiter.map((s) => <li key={s.site_id} data-urgent={s.site_id} data-niveau={s.verdict.niveau} className="grid gap-1 border-t border-border pt-4 first:border-t-0 first:pt-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2"><p className="font-medium">{s.domaine ?? s.site_id}</p><Statut etat={s.verdict.niveau} label={LIBELLE_NIVEAU[s.verdict.niveau]} /></div>
          <p>{s.verdict.titre}. <span className="text-muted-foreground">{s.verdict.detail}</span></p>
          {s.verdict.action && <p><span className="text-muted-foreground">Que faire : </span>{s.verdict.action}</p>}
          {s.constats.length > 1 && <p className="text-xs text-tertiary">Aussi : {s.constats.slice(1).map((c) => c.titre.toLowerCase()).join(", ")}.</p>}</li>)}</ul>}
    </Section>

    <Section titre="Tous les sites" aside={<label className="flex items-center gap-2 text-xs text-muted-foreground">Trier par
      <select aria-label="Trier par" value={tri} onChange={(e) => setTri(e.target.value as TriPortefeuille)} className="min-h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground">{TRIS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>}>
      <div className={`${colonnes} hidden pb-2 text-xs text-tertiary md:grid`} aria-hidden>
        <span>Site</span><span>État</span><span className="text-right">Visites</span><span className="text-right">Évolution</span><span className="text-right">Pages vues</span><span className="text-right">Envois acceptés (7 j)</span><span className="text-right">Dernier événement</span></div>
      <ul data-sites>{sites.map((s) => <LigneSite key={s.site_id} s={s} maintenant={maintenant} plusieursOrganisations={organisations.length > 1} />)}</ul>
    </Section>

    <p className="text-xs text-tertiary" data-mention="visiteurs">{MENTION_VISITEURS} « — » signale une valeur non affichable (non mesurée, ou effectif trop faible), jamais un zéro. L'évolution compare à la période précédente de même durée, quand les deux sont mesurées.</p>
  </div>;
}

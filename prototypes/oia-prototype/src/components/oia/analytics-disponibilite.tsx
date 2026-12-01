import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Section, Statut } from "@/components/oia/ui";
import { useOiaAuth } from "@/lib/oia-auth";
import {
  AnalyticsIndisponible, demanderSurveillance, diagnostiquerDisponibilite, dureeIncident, ilYA, incidentsDemo, joursAvantExpiration, joursDisponibiliteDemo, jusquAujourdhui,
  LIBELLE_JOUR_DISPO, LIBELLE_SONDE, lireDisponibiliteJours, lireIncidents, lireSites, lireSurveillance, nombre, retirerSurveillance, sitesDemo, surveillanceDemo, texteDisponibilite,
  type Constat, type EtatSurveillance, type JourDisponibilite,
} from "@/lib/donnees/analytics";

export const MENTION_SONDE = "Une vérification est une simple visite de la page d'accueil, sans cookie ni identifiant. Rien du contenu de la page n'est lu ni conservé.";
const lien = "inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm";
const bouton = "inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm text-primary-foreground disabled:opacity-60";
const instant = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const jourLong = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const jourCourt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const deJour = (j: string) => new Date(`${j}T00:00:00Z`);
const COULEUR_JOUR: Record<JourDisponibilite["etat"], string> = { ok: "bg-ok", incident: "bg-warn", partiel: "bg-chart-3", non_observe: "bg-muted" };

function Tuile({ titre, valeur, detail, nom, ton }: { titre: string; valeur: string; detail?: string | null; nom: string; ton?: "ok" | "warn" | "block" | undefined }) {
  return <div className="card min-w-0 p-5" data-tuile={nom}>
    <p className="text-xs text-muted-foreground">{titre}</p>
    <p className={`mt-2 text-2xl font-semibold tracking-tight num ${ton === "ok" ? "text-ok" : ton === "warn" ? "text-warn" : ton === "block" ? "text-block" : ""}`}>{valeur}</p>
    {detail && <p className="mt-1 text-xs text-tertiary">{detail}</p>}
  </div>;
}

function Verdict({ constat, sous }: { constat: Constat; sous: string }) {
  return <div className="card p-5 md:p-6" role="status" data-verdict={constat.code} data-niveau={constat.niveau}>
    <Statut etat={constat.niveau} label={constat.niveau === "conforme" ? "Tout va bien" : constat.niveau === "verifier" ? "À regarder" : "À corriger"} />
    <h2 className="mt-2 text-2xl">{constat.titre}</h2>
    <p className="mt-1 text-xs text-tertiary" data-verdict-sous>{sous}</p>
    <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{constat.detail}</p>
    {constat.action && <p className="mt-3 max-w-2xl text-sm"><span className="text-muted-foreground">Que faire : </span>{constat.action}</p>}
  </div>;
}

/** L'enregistrement DNS à publier : deux valeurs à recopier telles quelles. */
function Preuve({ etat }: { etat: EtatSurveillance }) {
  const [copie, setCopie] = useState<string | null>(null);
  const copier = (quoi: string, texte: string | null) => { if (texte) void navigator.clipboard?.writeText(texte).then(() => setCopie(quoi), () => setCopie(null)); };
  const ligne = (quoi: "nom" | "valeur", titre: string, texte: string | null) => <div>
    <dt className="text-xs text-muted-foreground">{titre}</dt>
    <dd className="mt-1 flex flex-wrap items-center gap-2">
      <code className="min-w-0 max-w-full overflow-x-auto rounded-md bg-muted px-3 py-2 text-[13px]" data-preuve={quoi}>{texte}</code>
      <button type="button" className="inline-flex min-h-9 items-center rounded-md border border-border px-3 text-xs" onClick={() => copier(quoi, texte)} aria-label={`Copier ${titre.toLowerCase()}`}>{copie === quoi ? "Copié" : "Copier"}</button>
    </dd></div>;
  return <dl className="mt-4 grid gap-3 text-sm" data-preuve-bloc>
    <div><dt className="text-xs text-muted-foreground">Type</dt><dd className="mt-1">TXT</dd></div>
    {ligne("nom", "Nom", etat.enregistrement)}{ligne("valeur", "Valeur", etat.valeur)}
  </dl>;
}

/** Trente jours, un carré par jour. La couleur n'est jamais seule : chaque carré porte son libellé. */
function BarreJours({ jours }: { jours: JourDisponibilite[] }) {
  return <div>
    <ol className="grid grid-cols-10 gap-1.5 sm:grid-cols-[repeat(15,minmax(0,1fr))] lg:grid-cols-[repeat(30,minmax(0,1fr))]" aria-label="Disponibilité jour par jour" data-jours>
      {jours.map((j) => { const texte = `${jourCourt.format(deJour(j.jour))} : ${LIBELLE_JOUR_DISPO[j.etat]}${j.faites > 0 ? `, ${nombre(j.faites)} vérification${j.faites > 1 ? "s" : ""} sur ${nombre(j.prevues)} prévues${j.echecs > 0 ? `, ${nombre(j.echecs)} en échec` : ""}` : ""}`;
        return <li key={j.jour} data-jour={j.jour} data-etat={j.etat} title={texte} className={`h-7 rounded-sm ${COULEUR_JOUR[j.etat]}`}><span className="sr-only">{texte}</span></li>; })}
    </ol>
    <div className="mt-2 flex justify-between text-xs text-tertiary"><span>Il y a {jours.length} jours</span><span>Aujourd'hui</span></div>
    <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-sm bg-ok" />Aucun échec</span>
      <span className="inline-flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-sm bg-warn" />Au moins un échec</span>
      <span className="inline-flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-sm bg-chart-3" />Observation partielle</span>
      <span className="inline-flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-sm bg-muted" />Non observé</span>
    </div>
  </div>;
}

/** Courbe lissée passant par les points (même tracé que la courbe des visites). */
function lisser(p: { x: number; y: number }[]): string {
  if (p.length < 2) return "";
  let d = `M${p[0]!.x},${p[0]!.y}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)]!, b = p[i]!, c = p[i + 1]!, e = p[Math.min(p.length - 1, i + 2)]!;
    d += ` C${b.x + (c.x - a.x) / 6},${b.y + (c.y - a.y) / 6} ${c.x - (e.x - b.x) / 6},${c.y - (e.y - b.y) / 6} ${c.x},${c.y}`;
  }
  return d;
}

/** Temps de réponse médian par jour. Un jour sans réussite n'a pas de point : la courbe s'interrompt, elle ne tombe pas à zéro. */
export function CourbeLatence({ jours }: { jours: JourDisponibilite[] }) {
  const [survol, setSurvol] = useState<number | null>(null);
  const mesures = jours.map((j, i) => ({ i, j, v: j.duree_mediane_ms })).filter((m): m is { i: number; j: JourDisponibilite; v: number } => m.v !== null);
  if (mesures.length < 2) return <p className="text-sm text-muted-foreground" data-latence-vide>Pas encore assez de mesures pour tracer une courbe.</p>;
  const L = 700, H = 200, g = 44, d = 12, h = 12, b = 26;
  const max = Math.max(...mesures.map((m) => m.v)), min = Math.min(...mesures.map((m) => m.v));
  const pas = [10, 25, 50, 100, 250, 500, 1000, 2500].find((p) => (max - min) / p <= 4) ?? 5000;
  const bas = Math.max(0, Math.floor(min / pas) * pas), haut = Math.max(bas + pas, Math.ceil(max / pas) * pas);
  const x = (i: number) => g + (jours.length === 1 ? 0 : (i / (jours.length - 1)) * (L - g - d));
  const y = (v: number) => h + (1 - (v - bas) / (haut - bas)) * (H - h - b);
  // Tronçons continus : un trou dans les mesures coupe la courbe.
  const troncons: { x: number; y: number }[][] = [];
  for (const m of mesures) { const dernier = troncons[troncons.length - 1]; const pt = { x: x(m.i), y: y(m.v) }; if (dernier && mesures[mesures.indexOf(m) - 1]?.i === m.i - 1) dernier.push(pt); else troncons.push([pt]); }
  const graduations = Array.from({ length: Math.round((haut - bas) / pas) + 1 }, (_, k) => bas + k * pas);
  const etiquettes = jours.map((j, i) => ({ j, i })).filter(({ i }) => i % Math.ceil(jours.length / 7) === 0 || i === jours.length - 1);
  const s = survol === null ? null : mesures.find((m) => m.i === survol) ?? null;
  // Sur un petit écran, la courbe garde une largeur lisible et défile dans son cadre : la page, elle, ne déborde pas.
  return <figure className="overflow-x-auto" data-latence><div className="relative min-w-[600px]">
    <svg viewBox={`0 0 ${L} ${H}`} className="w-full overflow-visible" role="img" aria-label={`Temps de réponse médian par jour, de ${nombre(min)} à ${nombre(max)} millisecondes`}
      onPointerLeave={() => setSurvol(null)}
      onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * L; setSurvol(mesures.reduce((a, m) => Math.abs(x(m.i) - px) < Math.abs(x(a.i) - px) ? m : a).i); }}>
      {graduations.map((v) => <g key={v}><line x1={g} x2={L - d} y1={y(v)} y2={y(v)} className="stroke-border" strokeDasharray="2 4" /><text x={g - 8} y={y(v) + 4} textAnchor="end" className="fill-current text-[11px] text-tertiary">{nombre(v)} ms</text></g>)}
      {etiquettes.map(({ j, i }) => <text key={j.jour} x={x(i)} y={H - 6} textAnchor="middle" className="fill-current text-[11px] text-tertiary">{jourCourt.format(deJour(j.jour))}</text>)}
      {troncons.map((t, k) => t.length > 1 && <path key={k} d={lisser(t)} fill="none" className="stroke-chart-1" strokeWidth="2" strokeLinecap="round" />)}
      {mesures.map((m) => <circle key={m.i} cx={x(m.i)} cy={y(m.v)} r={s?.i === m.i ? 4.5 : mesures.length > 14 ? 0 : 3} className="fill-current text-chart-1" data-point={m.j.jour} />)}
      {s && <line x1={x(s.i)} x2={x(s.i)} y1={h} y2={H - b} className="stroke-muted-foreground" strokeDasharray="2 3" />}
    </svg>
    {s && <div className="pointer-events-none absolute top-0 rounded-md border border-border bg-card px-3 py-2 text-xs shadow-sm" style={{ left: `${(x(s.i) / L) * 100}%`, transform: `translateX(${s.i > jours.length / 2 ? "-105%" : "5%"})` }} data-latence-bulle>
      <p className="text-muted-foreground">{jourCourt.format(deJour(s.j.jour))}</p><p className="num">{nombre(s.v)} ms</p></div>}
    </div><figcaption className="sr-only">{mesures.map((m) => `${jourCourt.format(deJour(m.j.jour))} : ${m.v} ms`).join(" ; ")}</figcaption>
  </figure>;
}

export function VueDisponibilite({ maintenant = new Date() }: { maintenant?: Date }) {
  const { user } = useOiaAuth();
  const connecte = Boolean(user);
  const [choix, setChoix] = useState<string | null>(null);
  const [encours, setEncours] = useState(false);
  const [echec, setEchec] = useState<string | null>(null);
  const sitesQ = useQuery({ queryKey: ["analytics-sites", user?.id], queryFn: () => lireSites(), enabled: connecte, retry: false, refetchOnWindowFocus: false });
  const sites = connecte ? sitesQ.data ?? [] : sitesDemo;
  const site = sites.find((s) => s.site_id === choix) ?? sites[0] ?? null;
  const actif = { enabled: connecte && Boolean(site), retry: false, refetchOnWindowFocus: false };
  const per30 = jusquAujourdhui(30, maintenant);
  const etatQ = useQuery({ queryKey: ["analytics-surveillance", user?.id, site?.site_id], queryFn: () => lireSurveillance(site!.site_id), ...actif });
  const incidentsQ = useQuery({ queryKey: ["analytics-incidents", user?.id, site?.site_id, per30.du, per30.au], queryFn: () => lireIncidents(site!.site_id, per30), ...actif });
  const joursQ = useQuery({ queryKey: ["analytics-disponibilite-jours", user?.id, site?.site_id, per30.du, per30.au], queryFn: () => lireDisponibiliteJours(site!.site_id, per30), ...actif });
  const requetes = [sitesQ, etatQ, incidentsQ, joursQ];

  const erreur = requetes.map((q) => q.error).find(Boolean) as Error | undefined;
  if (connecte && erreur) return <div className="mt-8"><Section titre="Disponibilité">
    <p role="alert" className="text-sm text-muted-foreground" data-erreur>{erreur instanceof AnalyticsIndisponible ? "La surveillance de disponibilité n'est pas encore en service sur cette base." : "La lecture a échoué. Les autres écrans ne sont pas concernés."}</p>
    <button type="button" className={`${lien} mt-4`} onClick={() => { for (const q of requetes) void q.refetch(); }}>Réessayer</button>
  </Section></div>;
  if (connecte && (sitesQ.isLoading || etatQ.isLoading)) return <p className="mt-8 text-sm text-muted-foreground" data-chargement>Chargement…</p>;
  if (connecte && !site) return <div className="mt-8"><Section titre="Aucun site">
    <p className="text-sm text-muted-foreground" data-vide>Ajoutez un site pour surveiller sa disponibilité.</p>
    <Link to="/analytics/reglages" className={`${lien} mt-4`}>Ajouter un site</Link></Section></div>;

  const etat = connecte ? etatQ.data ?? null : surveillanceDemo(maintenant);
  if (!etat) return <p className="mt-8 text-sm text-muted-foreground" data-vide>Aucune information de disponibilité pour ce site.</p>;
  const incidents = connecte ? incidentsQ.data ?? [] : incidentsDemo(maintenant);
  const jours = connecte ? joursQ.data ?? [] : joursDisponibiliteDemo(maintenant);
  const constats = diagnostiquerDisponibilite(etat, maintenant);
  const expire = joursAvantExpiration(etat.certificat_expire_le, maintenant);
  const mesure = etat.sondes_30j > 0 || etat.etat === "active" || etat.etat === "en_pause";
  const lieu = etat.lieu_de_mesure ? `mesuré depuis ${etat.lieu_de_mesure}` : "lieu de mesure précisé à la mise en service";
  const dernier = incidents[0] ?? null;
  const gerable = connecte && etat.peut_gerer;

  async function agir(action: (site: string) => Promise<unknown>) {
    if (!gerable || !site) return;
    setEncours(true); setEchec(null);
    try { await action(site.site_id); await Promise.all([etatQ.refetch(), incidentsQ.refetch(), joursQ.refetch()]); }
    catch (e) { setEchec(e instanceof AnalyticsIndisponible ? "La surveillance de disponibilité n'est pas encore en service sur cette base." : (e as Error).message); }
    finally { setEncours(false); }
  }

  return <div className="mt-8 grid gap-6">
    <div className="flex flex-wrap items-end gap-4">
      <label className="grid gap-1 text-xs text-muted-foreground">Site
        <select aria-label="Site" value={site?.site_id ?? ""} onChange={(e) => setChoix(e.target.value)} className="min-h-11 rounded-md border border-border bg-background px-3 text-sm text-foreground">
          {sites.map((s) => <option key={s.site_id} value={s.site_id}>{s.domaines[0] ?? s.site_id}</option>)}
        </select></label>
      <div className="ml-auto flex flex-wrap gap-2" data-nav-ecran>
        <Link to="/analytics" className={lien}>Statistiques</Link>
        <Link to="/analytics/portefeuille" className={lien}>Portefeuille</Link>
        <Link to="/analytics/qualite" className={lien}>Qualité de collecte</Link>
      </div>
    </div>

    <Verdict constat={constats[0]!} sous={`${etat.domaine ?? site?.domaines[0] ?? ""} · ${lieu}`} />
    {constats.length > 1 && <Section titre="Autres points à regarder">
      <ul className="grid gap-4 text-sm">{constats.slice(1).map((c) => <li key={c.code} data-constat={c.code} className="grid gap-1 border-t border-border pt-4 first:border-t-0 first:pt-0">
        <Statut etat={c.niveau} label={c.titre} /><p className="text-muted-foreground">{c.detail}</p>{c.action && <p><span className="text-muted-foreground">Que faire : </span>{c.action}</p>}</li>)}</ul>
    </Section>}

    {mesure && <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Tuile nom="disponibilite" titre="Disponibilité · 30 jours" valeur={texteDisponibilite(etat)} ton={etat.disponibilite_30j === null ? undefined : etat.disponibilite_30j >= 99.9 ? "ok" : etat.disponibilite_30j >= 99 ? "warn" : "block"}
        detail={etat.disponibilite_30j === null ? (etat.sondes_30j === 0 ? "Non mesurée : aucune vérification sur la période" : "Non annoncée : observation trop partielle") : `Sur ${nombre(etat.sondes_30j)} vérifications faites`} />
      <Tuile nom="latence" titre="Temps de réponse médian" valeur={etat.duree_mediane_ms_30j === null ? "—" : `${nombre(etat.duree_mediane_ms_30j)} ms`}
        detail={etat.derniere_sonde_le ? `Dernière vérification ${ilYA(etat.derniere_sonde_le, maintenant)}` : "Aucune vérification faite"} />
      <Tuile nom="couverture" titre="Couverture des vérifications" valeur={etat.couverture_30j === null ? "—" : `${etat.couverture_30j.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`} ton={etat.couverture_30j !== null && etat.couverture_30j < 50 ? "warn" : undefined}
        detail={etat.couverture_30j === null ? "Rien n'était encore prévu" : `${nombre(etat.sondes_30j)} faites sur ${nombre(etat.sondes_prevues_30j)} prévues, toutes les ${etat.frequence_min} min`} />
      <Tuile nom="certificat" titre="Expiration du certificat" valeur={expire === null ? "—" : expire < 0 ? "Expiré" : `${expire} jour${expire > 1 ? "s" : ""}`} ton={expire === null ? undefined : expire <= 3 ? "block" : expire <= 14 ? "warn" : undefined}
        detail={etat.certificat_expire_le ? `Le ${jourLong.format(new Date(etat.certificat_expire_le))}` : "Date non relevée"} />
    </div>}

    {etat.etat === "non_demandee" && <Section titre="Activer la surveillance">
      <p className="max-w-2xl text-sm text-muted-foreground">Nous vérifierons que la page d'accueil répond, et nous relèverons la date d'expiration du certificat. Avant toute vérification, vous devrez prouver que vous administrez ce nom de domaine, en publiant un enregistrement dans son DNS.</p>
      {gerable ? <button type="button" className={`${bouton} mt-4`} disabled={encours} onClick={() => agir(demanderSurveillance)} data-action="demander">{encours ? "Demande en cours…" : "Activer la surveillance"}</button>
        : <p className="mt-3 text-xs text-tertiary" data-lecture-seule>{connecte ? "Lecture seule : l'activation est réservée aux propriétaires et administrateurs de l'organisation." : "Connectez-vous pour activer la surveillance d'un de vos sites."}</p>}
    </Section>}

    {etat.etat !== "non_demandee" && etat.etat !== "active" && etat.enregistrement && <Section titre="Preuve de propriété" aside={<span className="text-xs text-tertiary">À publier chez votre gestionnaire de nom de domaine</span>}>
      <p className="max-w-2xl text-sm text-muted-foreground">Ajoutez cet enregistrement au DNS de <span className="text-foreground">{etat.domaine}</span>. Il prouve que vous administrez ce domaine : sans lui, nous ne vérifions rien. Laissez-le en place : il est relu chaque jour, et la surveillance s'arrête s'il disparaît.</p>
      <Preuve etat={etat} />
      {etat.etat === "en_pause" && gerable && <button type="button" className={`${bouton} mt-4`} disabled={encours} onClick={() => agir(demanderSurveillance)} data-action="relancer">{encours ? "Relance en cours…" : "Relancer la surveillance"}</button>}
    </Section>}

    {mesure && jours.length > 0 && <Section titre="Disponibilité sur 30 jours"><BarreJours jours={jours} /></Section>}
    {mesure && jours.length > 0 && <Section titre="Temps de réponse" aside={<span className="text-xs text-tertiary">Médiane par jour</span>}><CourbeLatence jours={jours} /></Section>}

    {mesure && <Section titre="Dernier incident" aside={dernier ? <span data-incident-etat><Statut etat={dernier.fin ? "conforme" : "bloquant"} label={dernier.fin ? "Résolu" : etat.incident_suivi ? "En cours" : "Non observé depuis"} /></span> : null}>
      {!dernier ? <p className="text-sm text-muted-foreground" data-aucun-incident>Aucun incident relevé sur les 30 derniers jours.</p> : <>
        <p className="text-sm" data-dernier-incident>{dernier.fin ? `Interruption de ${dureeIncident(dernier.duree_min)}` : `Interruption depuis ${dureeIncident(dernier.duree_min)}`} <span className="text-muted-foreground">· {instant.format(new Date(dernier.debut))} UTC · {LIBELLE_SONDE[dernier.cause]}</span></p>
        {incidents.length > 1 && <ul className="mt-4 grid gap-3 text-sm" data-incidents>{incidents.slice(1).map((i) => <li key={i.debut} data-incident={i.fin ? "ferme" : "ouvert"} className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-border pt-3">
          <span>{instant.format(new Date(i.debut))} UTC <span className="text-muted-foreground">· {LIBELLE_SONDE[i.cause]}</span></span><span className="num">{dureeIncident(i.duree_min)}</span></li>)}</ul>}
      </>}
      <p className="mt-4 text-xs text-tertiary">Un incident est ouvert après deux vérifications en échec de suite et fermé après deux réussites de suite. Les durées sont exactes à {etat.frequence_min} minutes près.</p>
    </Section>}

    {etat.etat === "active" && <Section titre="Surveillance active" aside={etat.preuve_verifiee_le ? <span className="text-xs text-tertiary">Domaine prouvé le {jourLong.format(new Date(etat.preuve_verifiee_le))}</span> : null}>
      <p className="max-w-2xl text-sm text-muted-foreground">La preuve de propriété de <span className="text-foreground">{etat.domaine}</span> est relue chaque jour dans le DNS{etat.preuve_vue_le ? ` (dernière lecture ${ilYA(etat.preuve_vue_le, maintenant)})` : ""}. Si elle disparaît, la surveillance s'arrête.</p>
      {gerable ? <button type="button" className={`${lien} mt-4`} disabled={encours} onClick={() => agir(retirerSurveillance)} data-action="retirer">{encours ? "Arrêt en cours…" : "Arrêter la surveillance"}</button>
        : connecte && <p className="mt-3 text-xs text-tertiary" data-lecture-seule>Lecture seule : l'arrêt est réservé aux propriétaires et administrateurs de l'organisation.</p>}
    </Section>}

    {echec && <p role="alert" className="text-sm text-block" data-echec>{echec}</p>}

    <p className="text-xs text-tertiary" data-mention="sonde">{MENTION_SONDE} La mesure est faite depuis un seul lieu : un site peut y répondre et être inaccessible ailleurs, ou l'inverse. La disponibilité est calculée sur les vérifications réellement faites ; elle n'est pas annoncée quand moins de la moitié des vérifications prévues ont eu lieu.</p>
  </div>;
}

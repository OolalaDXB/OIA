import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Section } from "@/components/oia/ui";
import { useOiaAuth } from "@/lib/oia-auth";
import {
  ajouterSite, AnalyticsIndisponible, COLLECTE_ESSAI, creerOrganisation, DOMAINE_COLLECTE, extraitScript, FUSEAUX, ilYA, LIBELLE_ALERTE, LIBELLE_OFFRE, LIBELLE_STATUT, lireAlertes, lireCollecte, lireOrganisations,
  lireSites, nombre, normaliserAdresse, peutAdministrer, reglerSite, sitesDemo, type Reglages, type SiteAnalytics,
} from "@/lib/donnees/analytics";

export const MENTION_COLLECTE = "Collecteur en phase d'essai : ce script ne doit être posé que sur une page de test, pas sur un site public.";
export const MENTION_MODES = "Essentiel : mesure d'audience sans campagnes, valeurs arrondies. Avancé : campagnes et propriétés d'événements, après consentement du visiteur.";
const champ = "min-h-11 rounded-md border border-border bg-background px-3 text-sm text-foreground";
const bouton = "inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm disabled:opacity-50";

function Script({ site }: { site: SiteAnalytics }) {
  const [copie, setCopie] = useState(false);
  const code = extraitScript(site);
  return <div className="grid gap-2">
    <p className="text-xs text-muted-foreground">Étape 2 · À coller dans le <code>&lt;head&gt;</code> de toutes les pages</p>
    <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs" data-script><code>{code}</code></pre>
    {(!DOMAINE_COLLECTE || DOMAINE_COLLECTE === COLLECTE_ESSAI) && <p className="text-xs text-warn" data-mention="collecte">{MENTION_COLLECTE}</p>}
    <div><button type="button" className={bouton} onClick={() => { void navigator.clipboard?.writeText(code).then(() => setCopie(true)); }}>{copie ? "Copié" : "Copier le script"}</button></div>
  </div>;
}

function FicheSite({ site, connecte, maintenant, apres }: { site: SiteAnalytics; connecte: boolean; maintenant: Date; apres: () => void }) {
  const [erreur, setErreur] = useState<string | null>(null);
  const [encours, setEncours] = useState(false);
  const collecteQ = useQuery({ queryKey: ["analytics-collecte", site.site_id], queryFn: () => lireCollecte(site.site_id), enabled: connecte, retry: false, refetchOnWindowFocus: false });
  const regler = async (r: Reglages) => {
    if (!connecte) return;
    setEncours(true); setErreur(null);
    try { await reglerSite(site.site_id, r); apres(); } catch (e) { setErreur((e as Error).message); } finally { setEncours(false); }
  };
  return <Section titre={site.domaines[0] ?? site.site_id} aside={<span className="text-xs text-tertiary" data-statut={site.statut_script}>{LIBELLE_STATUT[site.statut_script]}</span>}>
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end gap-4">
        <label className="grid gap-1 text-xs text-muted-foreground">Mode de mesure
          <select aria-label={`Mode de mesure de ${site.site_id}`} className={champ} value={site.mode} disabled={!connecte || encours} onChange={(e) => void regler({ mode: e.target.value as "essentiel" | "avance" })}>
            <option value="essentiel">Essentiel</option><option value="avance">Avancé</option></select></label>
        <label className="grid gap-1 text-xs text-muted-foreground">Fuseau horaire
          <select aria-label={`Fuseau horaire de ${site.site_id}`} className={champ} value={site.fuseau ?? "Europe/Paris"} disabled={!connecte || encours} onChange={(e) => void regler({ fuseau: e.target.value })}>
            {[...new Set([site.fuseau ?? "Europe/Paris", ...FUSEAUX])].map((f) => <option key={f} value={f}>{f}</option>)}</select></label>
        {site.mode === "avance" && <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={site.consentement_requis !== false} disabled={!connecte || encours} onChange={(e) => void regler({ consentement_requis: e.target.checked })} />Attendre le consentement du visiteur</label>}
      </div>
      <p className="text-xs text-tertiary">{MENTION_MODES}</p>
      <Script site={site} />
      <div className="grid gap-1 text-sm" data-verification>
        <p className="text-xs text-muted-foreground">Étape 3 · Vérification de l'installation</p>
        <p>{site.statut_script === "en_attente" ? "En attente du premier événement. Ouvrez une page du site dans un navigateur ordinaire, puis vérifiez."
          : site.statut_script === "muet" ? "Le script a déjà remonté des données, mais le site n'émet plus." : "Le script remonte des données."}
          {" "}Dernier événement reçu : <span className="num">{ilYA(site.dernier_evenement_le, maintenant, site.mode === "essentiel")}</span>.</p>
        {collecteQ.data && !collecteQ.data.ouverte && <p className="text-warn" data-collecte-fermee>{collecteQ.data.raison} Les événements envoyés ne sont pas enregistrés.</p>}
        {site.quota_atteint && <p className="text-warn" data-quota>Quota mensuel atteint : la collecte est suspendue jusqu'au mois prochain.</p>}
        <div className="flex flex-wrap gap-2"><button type="button" className={bouton} onClick={apres} disabled={!connecte}>Vérifier maintenant</button>
          <Link to="/analytics" className={bouton}>Étape 4 · Voir les statistiques</Link></div>
      </div>
      {erreur && <p role="alert" className="text-sm text-block">{erreur}</p>}
    </div>
  </Section>;
}

export function VueReglagesAnalytics({ maintenant = new Date() }: { maintenant?: Date }) {
  const auth = useOiaAuth();
  const connecte = Boolean(auth.user);
  const userId = auth.user?.id ?? "";
  const base = { enabled: connecte && !auth.loading, retry: false, refetchOnWindowFocus: false } as const;
  const sitesQ = useQuery({ queryKey: ["analytics-sites", userId], queryFn: () => lireSites(), ...base });
  const alertesQ = useQuery({ queryKey: ["analytics-alertes", userId], queryFn: () => lireAlertes(), ...base });
  const orgsQ = useQuery({ queryKey: ["plateforme-organisations", userId], queryFn: () => lireOrganisations(), ...base });
  const orgs = connecte ? orgsQ.data ?? [] : [];
  const administrables = orgs.filter(peutAdministrer);
  const [orgChoisie, setOrgChoisie] = useState("");
  const org = administrables.find((o) => o.organisation_id === orgChoisie) ?? administrables[0];
  const [nomOrg, setNomOrg] = useState("");
  const sites = connecte ? sitesQ.data ?? [] : sitesDemo;
  const alertes = connecte ? alertesQ.data ?? [] : [];
  const [adresse, setAdresse] = useState("");
  const [fuseau, setFuseau] = useState("Europe/Paris");
  const [erreur, setErreur] = useState<string | null>(null);
  const [encours, setEncours] = useState(false);
  const relire = () => { void sitesQ.refetch(); void alertesQ.refetch(); void orgsQ.refetch(); };
  const url = normaliserAdresse(adresse);
  const ajouter = async () => {
    if (!url) { setErreur("Adresse non reconnue. Exemple : exemple.fr"); return; }
    setEncours(true); setErreur(null);
    try { await ajouterSite(url, fuseau, org?.organisation_id); setAdresse(""); relire(); } catch (e) { setErreur((e as Error).message); } finally { setEncours(false); }
  };

  const creer = async () => {
    if (nomOrg.trim().length < 2) { setErreur("Donnez un nom à votre organisation."); return; }
    setEncours(true); setErreur(null);
    try { await creerOrganisation(nomOrg.trim()); setNomOrg(""); relire(); } catch (e) { setErreur((e as Error).message); } finally { setEncours(false); }
  };

  if (connecte && (sitesQ.error instanceof AnalyticsIndisponible || orgsQ.error instanceof AnalyticsIndisponible)) {
    return <Section titre="OIA Analytics n'est pas encore en service"><p className="text-sm text-muted-foreground">Le moteur de mesure n'est pas encore installé sur cette base : aucun site ne peut être ajouté pour l'instant.</p></Section>;
  }
  if (connecte && !orgsQ.isLoading && administrables.length === 0) {
    return <div className="mt-6 grid gap-6"><Section titre="Créer votre organisation" aside={<span className="text-xs text-tertiary">Avant le premier site</span>}>
      <p className="text-sm text-muted-foreground">Vos sites et vos statistiques appartiennent à une organisation. {orgs.length > 0 ? "Vous êtes membre d'une organisation, sans droit d'y ajouter des sites : créez la vôtre ou demandez ce droit." : "Créez-la pour commencer."}</p>
      <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void creer(); }}>
        <label className="grid gap-1 text-xs text-muted-foreground">Nom de l'organisation
          <input aria-label="Nom de l'organisation" className={`${champ} w-72 max-w-full`} value={nomOrg} onChange={(e) => setNomOrg(e.target.value)} /></label>
        <button type="submit" className={bouton} disabled={encours}>{encours ? "Création…" : "Créer l'organisation"}</button>
      </form>
      {erreur && <p role="alert" className="mt-3 text-sm text-block">{erreur}</p>}
    </Section></div>;
  }
  return <div className="mt-6 grid gap-6">
    {org && <p className="text-xs text-tertiary" data-organisation={org.organisation_id}>
      {administrables.length > 1 ? <label className="mr-2">Organisation <select aria-label="Organisation" className={`${champ} ml-2`} value={org.organisation_id} onChange={(e) => setOrgChoisie(e.target.value)}>{administrables.map((o) => <option key={o.organisation_id} value={o.organisation_id}>{o.nom}</option>)}</select></label> : <span className="font-medium text-foreground">{org.nom}</span>}
      {" "}· offre {LIBELLE_OFFRE[org.offre] ?? org.offre} · <span className="num">{nombre(org.sites)}</span> site{org.sites > 1 ? "s" : ""} sur <span className="num">{nombre(org.sites_max)}</span> · <span className="num">{nombre(org.evenements_du_mois)}</span> événements ce mois sur <span className="num">{nombre(org.evenements_mensuels)}</span>
    </p>}
    <Section titre="Ajouter un site" aside={<span className="text-xs text-tertiary">Étape 1</span>}>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void ajouter(); }}>
        <label className="grid gap-1 text-xs text-muted-foreground">Adresse du site
          <input aria-label="Adresse du site" className={`${champ} w-72 max-w-full`} placeholder="exemple.fr" value={adresse} onChange={(e) => setAdresse(e.target.value)} disabled={!connecte} /></label>
        <label className="grid gap-1 text-xs text-muted-foreground">Fuseau horaire
          <select aria-label="Fuseau horaire du nouveau site" className={champ} value={fuseau} onChange={(e) => setFuseau(e.target.value)} disabled={!connecte}>{FUSEAUX.map((f) => <option key={f} value={f}>{f}</option>)}</select></label>
        <button type="submit" className={bouton} disabled={!connecte || encours || !adresse.trim()}>{encours ? "Ajout…" : "Ajouter le site"}</button>
      </form>
      <p className="mt-3 text-xs text-tertiary">{connecte ? "Le site est créé en mode essentiel. Vous pourrez changer de mode ensuite." : "Connectez-vous pour ajouter un site. Ci-dessous, un exemple fictif."}</p>
      {erreur && <p role="alert" className="mt-3 text-sm text-block">{erreur}</p>}
    </Section>

    {alertes.length > 0 && <Section titre="À traiter" aside={<span className="text-xs text-tertiary">Alertes ouvertes</span>}>
      <ul className="grid gap-2 text-sm">{alertes.map((a) => <li key={`${a.site_id}-${a.type}`} data-alerte={a.type} className="border-t border-border pt-2 first:border-t-0 first:pt-0"><span className="font-medium">{a.site_id}</span> · {LIBELLE_ALERTE[a.type] ?? a.type}<span className="block text-xs text-tertiary">{a.detail}</span></li>)}</ul>
    </Section>}

    {connecte && sitesQ.isLoading ? <p className="text-sm text-muted-foreground">Chargement des sites…</p>
      : sites.length === 0 ? <p className="text-sm text-muted-foreground">Aucun site pour l'instant. Ajoutez le premier ci-dessus.</p>
      : sites.map((s) => <FicheSite key={s.site_id} site={s} connecte={connecte} maintenant={maintenant} apres={relire} />)}
  </div>;
}

import type React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MENTION_ARRONDI, MENTION_PLANCHER, VueAnalytics } from "@/components/oia/analytics";
import { MENTION_COLLECTE, VueReglagesAnalytics } from "@/components/oia/analytics-reglages";
import {
  afficher, ajouterSite, AnalyticsIndisponible, creerOrganisation, duree, evolution, extraitScript, ilYA, lireSites, lireSynthese, nombre, NON_MESURABLE, normaliserAdresse, parMoteur, parts, periode,
  periodePrecedente, pourcent, reglerSite, rejetsParMotif, texteEvolution, versCsv,
  type ClientRpc, type JourSerie, type LigneIa, type LigneVentilation, type SiteAnalytics, type Synthese,
} from "@/lib/donnees/analytics";

type Reponse = { data?: unknown; error?: Error | null; isLoading?: boolean };
const contexte = vi.hoisted(() => ({ connecte: true, reponses: {} as Record<string, { data?: unknown; error?: Error | null; isLoading?: boolean }>, cles: [] as unknown[][] }));
vi.mock("@/lib/oia-auth", () => ({ useOiaAuth: () => ({ user: contexte.connecte ? { id: "user-1" } : null, loading: false }) }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => {
    contexte.cles.push(queryKey);
    const r: Reponse = contexte.reponses[String(queryKey[0])] ?? {};
    return { data: r.data, error: r.error ?? null, isLoading: r.isLoading ?? false, refetch: vi.fn() };
  },
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@tanstack/react-router", () => ({ Link: ({ to, children, className }: { to: string; children: React.ReactNode; className?: string }) => <a href={to} className={className}>{children}</a> }));

const MAINTENANT = new Date("2026-11-28T10:00:00Z");
const site = (o: Partial<SiteAnalytics> = {}): SiteAnalytics => ({ site_id: "site-a", domaines: ["exemple-a.test"], mode: "avance", statut_script: "verifie", dernier_evenement_le: null, bascule_le: null, cle_publique: "cle", ...o });
const synthese = (o: Partial<Synthese> = {}): Synthese => ({ visiteurs_quotidiens_cumules: 1200, visites: 1500, pages_vues: 3100, taux_rebond: 0.42, duree_moyenne_s: 95, jours_mesures: 30, provenances: ["oia_analytics"], arrondi: false, ...o });
const jour = (j: string, visites: number | null, provenance: JourSerie["provenance"] = "oia_analytics"): JourSerie => ({ jour: j, provenance, visiteurs: visites, visites, pages_vues: visites, rebonds: null, duree_s: null });
const ia = (moteur: string, preuve: LigneIa["preuve"], visites: number): LigneIa => ({ moteur, preuve, visites, version_regles: 2 });
const vent = (cle: string, visites: number | null): LigneVentilation => ({ cle, visiteurs: visites, visites, pages_vues: visites, occurrences: null });
function poser(r: Record<string, Reponse>) { contexte.reponses = { "analytics-sites": { data: [site()] }, "analytics-synthese": { data: synthese() }, "analytics-serie": { data: [] }, "analytics-ia": { data: [] }, "analytics-qualite": { data: [] }, "analytics-ventilations": { data: {} }, ...r }; }
afterEach(() => { cleanup(); contexte.connecte = true; contexte.reponses = {}; contexte.cles = []; });

describe("analytics : calculs de présentation", () => {
  it("courbe lissée : passe par chaque point, sans jamais dépasser les valeurs voisines", async () => {
    const { lisser, plafondRond } = await import("@/components/oia/analytics");
    const d = lisser([{ x: 0, y: 100 }, { x: 100, y: 20 }, { x: 200, y: 20 }, { x: 300, y: 80 }]);
    expect(d.startsWith("M0.0,100.0C")).toBe(true);
    expect((d.match(/C/g) ?? [])).toHaveLength(3);
    for (const fin of ["100.0,20.0", "200.0,20.0", "300.0,80.0"]) expect(d).toContain(` ${fin}`);
    const ys = [...d.matchAll(/,(-?[\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(20);   // aucun creux inventé sous la plus petite valeur
    expect(Math.max(...ys)).toBeLessThanOrEqual(100);
    expect(lisser([])).toBe(""); expect(lisser([{ x: 5, y: 7 }])).toBe("M5.0,7.0");
    expect([3, 9, 187, 240, 456, 5272, 80000].map(plafondRond)).toEqual([4, 10, 200, 400, 500, 8000, 80000]);
  });
  it("la période couvre les n derniers jours complets, hier compris", () => {
    expect(periode(7, MAINTENANT)).toEqual({ du: "2026-11-21", au: "2026-11-27" });
    expect(periode(30, new Date("2026-03-01T00:30:00Z"))).toEqual({ du: "2026-01-30", au: "2026-02-28" });
  });
  it("une valeur absente est « Non mesurable », jamais zéro", () => {
    expect([nombre(null), pourcent(null), duree(null), nombre(undefined)]).toEqual([NON_MESURABLE, NON_MESURABLE, NON_MESURABLE, NON_MESURABLE]);
    expect(nombre(0)).toBe("0");
    expect(pourcent(0.4265)).toBe("42,7 %");
    expect([duree(95), duree(40), duree(600)]).toEqual(["1 min 35 s", "40 s", "10 min 00 s"]);
  });
  it("les parts d'une ventilation ignorent les valeurs absentes", () => {
    const p = parts([vent("google.com", 60), vent("(aucun)", 40), vent("x.test", null)], "visites");
    expect(p.map((x) => [x.libelle, x.part])).toEqual([["google.com", 0.6], ["Accès direct ou référent absent", 0.4], ["x.test", null]]);
    expect(parts([], "visites")).toEqual([]);
    expect(parts([vent("FR", 10), vent("(inconnu)", 5), vent("ZZ9", 1)], "visites", "pays").map((x) => x.libelle)).toEqual(["France", "Inconnu", "ZZ9"]);
  });
  it("le trafic IA est regroupé par moteur sans jamais additionner les preuves", () => {
    const m = parMoteur([ia("chatgpt", "campagne_declaree", 60), ia("copilot", "referent_observe", 25), ia("chatgpt", "referent_observe", 215)]);
    expect(m.map((x) => [x.nom, x.mesureParVisibility, x.preuves.map((p) => `${p.preuve}=${p.visites}`)])).toEqual([
      ["ChatGPT", true, ["referent_observe=215", "campagne_declaree=60"]], ["Copilot", false, ["referent_observe=25"]],
    ]);
    expect(JSON.stringify(m)).not.toContain("275");
  });
  it("les rejets sont cumulés par motif, en clair", () => {
    expect(rejetsParMotif([{ jour: "2026-11-20", motif: "robot", nombre: 10 }, { jour: "2026-11-21", motif: "robot", nombre: 5 }, { jour: "2026-11-21", motif: "inconnu_x", nombre: 1 }]))
      .toEqual([{ motif: "robot", libelle: "Robots et navigateurs automatisés", nombre: 15 }, { motif: "inconnu_x", libelle: "inconnu_x", nombre: 1 }]);
  });
});

describe("analytics : lecture du contrat", () => {
  const client = (rpc: ClientRpc["rpc"], from?: ClientRpc["from"]): ClientRpc => ({ rpc, from: from ?? (() => ({ select: async () => ({ data: [], error: null }) })) });
  it("appelle la fonction de contrat avec le site et la période, sans clé de service", async () => {
    const rpc = vi.fn(async () => ({ data: [synthese()], error: null }));
    expect(await lireSynthese("site-a", { du: "2026-11-01", au: "2026-11-27" }, client(rpc))).toMatchObject({ visites: 1500 });
    expect(rpc).toHaveBeenCalledWith("ana_synthese_v1", { p_site: "site-a", p_du: "2026-11-01", p_au: "2026-11-27" });
  });
  it("contrat absent de la base : erreur dédiée, jamais de repli sur des chiffres fictifs", async () => {
    const absent = client(async () => ({ data: null, error: { message: "Could not find the function public.ana_synthese_v1", code: "PGRST202" } }));
    await expect(lireSynthese("site-a", { du: "2026-11-01", au: "2026-11-27" }, absent)).rejects.toBeInstanceOf(AnalyticsIndisponible);
    const vue = client(vi.fn(), () => ({ select: async () => ({ data: null, error: { message: 'relation "public.ana_sites_v1" does not exist', code: "42P01" } }) }));
    await expect(lireSites(vue)).rejects.toBeInstanceOf(AnalyticsIndisponible);
  });
  it("une autre erreur reste une erreur ordinaire", async () => {
    const refus = client(async () => ({ data: null, error: { message: "site introuvable ou accès non accordé", code: "42501" } }));
    await expect(lireSynthese("site-b", { du: "2026-11-01", au: "2026-11-27" }, refus)).rejects.toThrow("site introuvable ou accès non accordé");
    await expect(lireSynthese("site-b", { du: "2026-11-01", au: "2026-11-27" }, refus)).rejects.not.toBeInstanceOf(AnalyticsIndisponible);
  });
});

describe("analytics : écran", () => {
  it("compte connecté : chiffres réels du contrat, aucune donnée de démonstration", () => {
    poser({ "analytics-serie": { data: [jour("2026-11-26", 40), jour("2026-11-27", 60)] } });
    render(<VueAnalytics maintenant={MAINTENANT} />);
    expect(screen.getByText("1 500")).toBeInTheDocument();
    expect(screen.getByText("42 %")).toBeInTheDocument();
    expect(screen.getByText("1 min 35 s")).toBeInTheDocument();
    expect(screen.queryByText(/studio-ardoise/)).toBeNull();
    expect(screen.getByRole("combobox", { name: "Site" })).toHaveValue("site-a");
  });
  it("chaque lecture est liée au compte, au site et à la période", () => {
    poser({});
    render(<VueAnalytics maintenant={MAINTENANT} />);
    expect(contexte.cles.find((k) => k[0] === "analytics-synthese")).toEqual(["analytics-synthese", "user-1", "site-a", "2026-10-29", "2026-11-27"]);
    fireEvent.click(screen.getByRole("button", { name: "7 jours" }));
    expect(contexte.cles.filter((k) => k[0] === "analytics-synthese").pop()).toEqual(["analytics-synthese", "user-1", "site-a", "2026-11-21", "2026-11-27"]);
    expect(screen.getByRole("button", { name: "7 jours" })).toHaveAttribute("aria-pressed", "true");
  });
  it("mesure absente : « Non mesurable », jamais 0", () => {
    poser({ "analytics-synthese": { data: synthese({ taux_rebond: null, duree_moyenne_s: null, provenances: ["plausible_csv"] }) } });
    render(<VueAnalytics maintenant={MAINTENANT} />);
    expect(screen.getAllByText(NON_MESURABLE)).toHaveLength(2);
  });
  it("mode essentiel : la mention d'arrondi est affichée", () => {
    poser({ "analytics-sites": { data: [site({ mode: "essentiel" })] }, "analytics-synthese": { data: synthese({ arrondi: true }) } });
    const { container } = render(<VueAnalytics maintenant={MAINTENANT} />);
    expect(container.querySelector('[data-mention="arrondi"]')).toHaveTextContent(MENTION_ARRONDI);
  });
  it("trafic IA : preuves séparées, mention « plancher » toujours présente, aucune causalité ni score", () => {
    poser({ "analytics-ia": { data: [ia("chatgpt", "referent_observe", 215), ia("chatgpt", "campagne_declaree", 60), ia("copilot", "referent_observe", 25)] } });
    const { container } = render(<VueAnalytics maintenant={MAINTENANT} />);
    expect(container.querySelectorAll('tr[data-moteur="chatgpt"]')).toHaveLength(2);
    expect(container.querySelector('tr[data-preuve="campagne_declaree"]')).toHaveTextContent("Une déclaration, pas une observation");
    expect(container.querySelector('tr[data-moteur="copilot"]')).toHaveTextContent("Non mesuré par Visibility");
    expect(container.querySelector('[data-mention="plancher"]')).toHaveTextContent(MENTION_PLANCHER);
    expect(container.textContent).not.toMatch(/275|grâce à|a généré|a causé|score/i);
  });
  it("la mention « plancher » reste affichée même sans visite IA", () => {
    poser({});
    const { container } = render(<VueAnalytics maintenant={MAINTENANT} />);
    expect(screen.getByText(/Aucune visite attribuable à un assistant/)).toBeInTheDocument();
    expect(container.querySelector('[data-mention="plancher"]')).not.toBeNull();
  });
  it("l'historique importé de Plausible est tracé à part, avec sa légende", () => {
    poser({ "analytics-serie": { data: [jour("2026-11-24", 30, "plausible_csv"), jour("2026-11-25", 35, "plausible_csv"), jour("2026-11-26", 40), jour("2026-11-27", 60)] } });
    const { container } = render(<VueAnalytics maintenant={MAINTENANT} />);
    expect([...container.querySelectorAll("path[data-provenance]")].map((p) => p.getAttribute("data-provenance"))).toEqual(["plausible_csv", "oia_analytics"]);
    expect(container.querySelectorAll("path[data-aire]")).toHaveLength(1);   // surface sous la mesure d'OIA seulement, pas sous l'historique importé
    expect(screen.getByText(/historique importé de Plausible/)).toBeInTheDocument();
  });
  it("ventilations et qualité de collecte : libellés en clair", () => {
    poser({ "analytics-ventilations": { data: { referent: [vent("(aucun)", 40), vent("google.com", 60)], page: [], page_entree: [], pays: [], appareil: [] } }, "analytics-qualite": { data: [{ jour: "2026-11-27", motif: "robot", nombre: 412 }] } });
    const { container } = render(<VueAnalytics maintenant={MAINTENANT} />);
    expect(container.textContent).toContain("Accès direct ou référent absent");
    expect(container.textContent).toContain("google.com");
    expect(screen.getByText("Robots et navigateurs automatisés")).toBeInTheDocument();
    expect(screen.getByText("412")).toBeInTheDocument();
  });
  it("moteur pas encore installé sur la base : message clair, aucun chiffre", () => {
    poser({ "analytics-sites": { error: new AnalyticsIndisponible("x") } });
    const { container } = render(<VueAnalytics maintenant={MAINTENANT} />);
    expect(screen.getByText("OIA Analytics n'est pas encore en service")).toBeInTheDocument();
    expect(container.querySelector(".num")).toBeNull();
  });
  it("autre erreur : message et bouton pour réessayer", () => {
    poser({ "analytics-synthese": { error: new Error("site introuvable ou accès non accordé") } });
    render(<VueAnalytics maintenant={MAINTENANT} />);
    expect(screen.getByRole("alert")).toHaveTextContent("site introuvable ou accès non accordé");
    expect(screen.getByRole("button", { name: "Réessayer" })).toBeInTheDocument();
  });
  it("aucun site déclaré : état vide, sans chiffre", () => {
    poser({ "analytics-sites": { data: [] } });
    render(<VueAnalytics maintenant={MAINTENANT} />);
    expect(screen.getByText("Aucun site mesuré")).toBeInTheDocument();
  });
  it("sans connexion : démonstration, sur un site fictif", () => {
    contexte.connecte = false;
    render(<VueAnalytics maintenant={MAINTENANT} />);
    expect(screen.getByRole("combobox", { name: "Site" })).toHaveValue("studio-ardoise");
    expect(screen.getByText("ChatGPT")).toBeInTheDocument();
  });
});

describe("analytics : restitution, comparaison et export", () => {
  it("zéro constaté, effectif masqué, valeur arrondie et mesure absente sont quatre affichages distincts", () => {
    expect([afficher(0, "aucune"), afficher(null, "insuffisant"), afficher(120, "arrondi"), afficher(null, "non_mesure"), afficher(1500, "exact")])
      .toEqual(["0", "—", "≈ 120", NON_MESURABLE, nombre(1500)]);
    expect(afficher(0, "insuffisant")).toBe("—");            // un effectif masqué n'est jamais rendu comme zéro
  });
  it("la période précédente a la même durée et se termine la veille", () => {
    expect(periodePrecedente({ du: "2026-11-21", au: "2026-11-27" })).toEqual({ du: "2026-11-14", au: "2026-11-20" });
    expect(periodePrecedente({ du: "2026-03-01", au: "2026-03-01" })).toEqual({ du: "2026-02-28", au: "2026-02-28" });
  });
  it("l'évolution n'est pas calculée sur une valeur absente, masquée ou nulle", () => {
    expect(evolution(100, 118)).toBeCloseTo(0.18);
    expect([evolution(null, 10), evolution(10, null), evolution(0, 10)]).toEqual([null, null, null]);
    expect([texteEvolution(0.182), texteEvolution(-0.05), texteEvolution(null)]).toEqual(["+18,2 %", "-5 %", "Évolution non mesurable"]);
  });
  it("l'export CSV reprend ce qui est affiché et neutralise les formules de tableur", () => {
    const csv = versCsv([{ ...jour("2026-11-27", 60), etat: "exact" }, { ...jour("2026-11-26", null), etat: "insuffisant" }], { page: [vent("=HYPERLINK(\"http://x\")", 5), vent("/tarifs, promo", 7), vent("+33612345678", 1), vent("@cmd", 1)] });
    const lignes = csv.trim().split("\n");
    expect(lignes[0]).toBe("section,cle,visiteurs,visites,pages_vues,etat,provenance");
    expect(lignes[1]).toBe("jour,2026-11-27,60,60,60,exact,oia_analytics");
    expect(lignes[2]).toBe("jour,2026-11-26,,,,insuffisant,oia_analytics");
    expect(lignes[3]).toBe("page,\"'=HYPERLINK(\"\"http://x\"\")\",5,5,5,,");
    expect(lignes[4]).toBe("page,\"/tarifs, promo\",7,7,7,,");
    expect(lignes[5]!.startsWith("page,'+33612345678")).toBe(true);
    expect(lignes[6]!.startsWith("page,'@cmd")).toBe(true);
    expect(lignes.slice(1).every((l) => !/^[^,]*,[=+@-]/.test(l) || l.startsWith("jour,"))).toBe(true);
  });
  it("tuiles : l'état vient du moteur ; un effectif insuffisant s'affiche « — », jamais 0", () => {
    poser({ "analytics-sites": { data: [site({ mode: "essentiel" })] }, "analytics-synthese": { data: synthese({ visites: null, visiteurs_quotidiens_cumules: null, pages_vues: null, taux_rebond: null, duree_moyenne_s: null, arrondi: true, etat: "insuffisant" }) } });
    const { container } = render(<VueAnalytics maintenant={MAINTENANT} />);
    expect(container.querySelector('[data-etat="insuffisant"]')).toHaveTextContent("—");
    expect(container.querySelector('[data-etat="insuffisant"]')).toHaveTextContent("Effectif insuffisant pour être affiché");
    expect([...container.querySelectorAll(".card [data-valeur]")].map((e) => e.textContent)).toEqual(["—", "—", "—", "—", "—"]);
  });
  it("tuiles : valeur arrondie précédée de « ≈ », et évolution par rapport à la période précédente", () => {
    poser({ "analytics-synthese": { data: synthese({ visites: 120, arrondi: true, etat: "arrondi" }) }, "analytics-synthese-avant": { data: synthese({ visites: 100 }) } });
    const { container } = render(<VueAnalytics maintenant={MAINTENANT} />);
    expect(container.querySelector('[data-etat="arrondi"]')).toHaveTextContent("≈ 120");
    expect(container.querySelector('[data-etat="arrondi"] [data-evolution]')).toHaveTextContent("+20 %");
    expect(contexte.cles.find((k) => k[0] === "analytics-synthese-avant")).toEqual(["analytics-synthese-avant", "user-1", "site-a", "2026-09-29", "2026-10-28"]);
  });
  it("filtre croisé : un effectif trop faible est dit, sans chiffre", () => {
    poser({ "analytics-ventilations": { data: { referent: [], page: [], page_entree: [], pays: [vent("FR", 40), vent("IS", 5)], appareil: [] } }, "analytics-filtre": { data: { disponible: false, raison: "effectif trop faible", visites: null, pages_vues: null, rebonds: null, duree_s: null } } });
    const { container } = render(<VueAnalytics maintenant={MAINTENANT} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Critère du filtre" }), { target: { value: "pays" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Valeur du filtre" }), { target: { value: "IS" } });
    expect(container.querySelector("[data-indisponible]")).toHaveTextContent("Effectif trop faible");
    expect(contexte.cles.filter((k) => k[0] === "analytics-filtre").pop()).toEqual(["analytics-filtre", "user-1", "site-a", "2026-10-29", "2026-11-27", "pays", "IS"]);
    cleanup(); contexte.cles = [];
    poser({ "analytics-ventilations": { data: { referent: [], page: [], page_entree: [], pays: [vent("FR", 40)], appareil: [] } }, "analytics-filtre": { data: { disponible: true, raison: null, visites: 25, pages_vues: 30, rebonds: 10, duree_s: 100, couvert_du: "2026-11-20", couvert_au: "2026-11-27", partiel: true } } });
    const v2 = render(<VueAnalytics maintenant={MAINTENANT} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Critère du filtre" }), { target: { value: "pays" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Valeur du filtre" }), { target: { value: "FR" } });
    expect(v2.container.querySelector("[data-couverture]")).toHaveTextContent("Période partiellement mesurée : calculé du 20 nov. au 27 nov.");
  });
});

const ORG = { organisation_id: "org-1", nom: "Maison Test", offre: "free", mon_role: "owner", sites_max: 3, evenements_mensuels: 10000, evenements_du_mois: 1200, sites: 2 } as const;

describe("analytics : sites et installation", () => {
  it("le script suit le mode et les options du site", () => {
    const base = { cle_publique: "cle123", mode: "essentiel" as const };
    expect(extraitScript(base, "collecte.test")).toBe('<script defer src="https://collecte.test/oia.js" data-site="cle123"></script>');
    expect(extraitScript({ ...base, mode: "avance", consentement_requis: true }, "collecte.test")).toContain('data-mode="avance"');
    expect(extraitScript({ ...base, mode: "avance", consentement_requis: false, signal_depart: true }, "collecte.test")).toBe('<script defer src="https://collecte.test/oia.js" data-site="cle123" data-mode="avance" data-consentement="non" data-depart="oui"></script>');
    expect(extraitScript(base, null)).toContain("DOMAINE-DE-COLLECTE");
  });
  it("l'adresse saisie est ramenée à ce que le contrat accepte", () => {
    expect([normaliserAdresse("Exemple.fr"), normaliserAdresse(" https://www.exemple.fr/page?x=1 "), normaliserAdresse("http://exemple.fr")]).toEqual(["https://exemple.fr", "https://www.exemple.fr", "https://exemple.fr"]);
    expect([normaliserAdresse(""), normaliserAdresse("localhost"), normaliserAdresse("pas une adresse")]).toEqual([null, null, null]);
  });
  it("ajout et réglages passent par les fonctions de contrat", async () => {
    const rpc = vi.fn(async () => ({ data: "exemple-fr", error: null }));
    const c: ClientRpc = { rpc, from: () => ({ select: async () => ({ data: [], error: null }) }) };
    expect(await ajouterSite("https://exemple.fr", "Europe/Paris", undefined, c)).toBe("exemple-fr");
    expect(rpc).toHaveBeenCalledWith("ana_ajouter_site_v1", { p_url: "https://exemple.fr", p_fuseau: "Europe/Paris" });
    await ajouterSite("https://exemple.fr", "Europe/Paris", "org-1", c);
    expect(rpc).toHaveBeenLastCalledWith("ana_ajouter_site_v1", { p_url: "https://exemple.fr", p_fuseau: "Europe/Paris", p_organisation: "org-1" });
    await creerOrganisation("Ma Maison", c);
    expect(rpc).toHaveBeenLastCalledWith("plateforme_creer_organisation_v1", { p_nom: "Ma Maison" });
    await reglerSite("exemple-fr", { mode: "avance" }, c);
    expect(rpc).toHaveBeenLastCalledWith("ana_regler_site_v1", { p_site: "exemple-fr", p_mode: "avance", p_fuseau: null, p_domaines: null, p_consentement_requis: null, p_signal_depart: null, p_actif: null });
  });
  it("dernier événement : libellé relatif", () => {
    const m = new Date("2026-11-28T10:00:00Z");
    expect([ilYA(null, m), ilYA("2026-11-28T09:59:30Z", m), ilYA("2026-11-28T09:40:00Z", m), ilYA("2026-11-28T04:00:00Z", m), ilYA("2026-11-25T10:00:00Z", m)]).toEqual(["jamais", "à l'instant", "il y a 20 min", "il y a 6 h", "il y a 3 j"]);
  });
  it("écran : script à copier, statut, dernier événement, alertes et quota", () => {
    contexte.reponses = { "analytics-sites": { data: [site({ statut_script: "en_attente", mode: "essentiel", fuseau: "Europe/Paris" }), site({ site_id: "site-b", domaines: ["exemple-b.test"], statut_script: "muet", dernier_evenement_le: "2026-11-27T10:00:00Z", quota_atteint: true })] }, "analytics-alertes": { data: [{ site_id: "site-b", type: "site_muet", detail: "Aucun événement depuis 24 h", ouverte_le: "2026-11-28T09:00:00Z" }] }, "plateforme-organisations": { data: [ORG] }, "analytics-collecte": { data: { ouverte: false, raison: "La collecte n'est pas encore ouverte pour cette organisation." } } };
    const { container } = render(<VueReglagesAnalytics maintenant={MAINTENANT} />);
    expect(container.querySelectorAll("[data-script]")).toHaveLength(2);
    expect(container.querySelector("[data-script]")).toHaveTextContent('data-site="cle"');
    expect(container.querySelector("[data-script]")).toHaveTextContent("https://oiaanalytics.vercel.app/oia.js");
    expect(container.querySelector('[data-mention="collecte"]')).toHaveTextContent(MENTION_COLLECTE);
    expect(container.querySelector("[data-verification]")).toHaveTextContent("En attente du premier événement");
    expect(container.querySelector('[data-alerte="site_muet"]')).toHaveTextContent("Le site n'émet plus");
    expect(container.querySelector("[data-quota]")).toHaveTextContent("Quota mensuel atteint");
    expect(container.querySelector("[data-collecte-fermee]")).toHaveTextContent("La collecte n'est pas encore ouverte pour cette organisation.");
    expect(container.textContent).toContain("Dernier événement reçu : il y a 24 h");
  });
  it("écran : une adresse invalide est refusée avant tout appel", () => {
    contexte.reponses = { "analytics-sites": { data: [] }, "analytics-alertes": { data: [] }, "plateforme-organisations": { data: [ORG] } };
    render(<VueReglagesAnalytics maintenant={MAINTENANT} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Adresse du site" }), { target: { value: "pas une adresse" } });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter le site" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Adresse non reconnue");
  });
  it("écran : sans organisation, on la crée d'abord ; avec, l'offre et la consommation sont affichées", () => {
    contexte.reponses = { "analytics-sites": { data: [] }, "analytics-alertes": { data: [] }, "plateforme-organisations": { data: [] } };
    render(<VueReglagesAnalytics maintenant={MAINTENANT} />);
    expect(screen.getByText("Créer votre organisation")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Adresse du site" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Créer l'organisation" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Donnez un nom");
    cleanup();
    contexte.reponses = { "analytics-sites": { data: [] }, "analytics-alertes": { data: [] }, "plateforme-organisations": { data: [ORG] } };
    const { container } = render(<VueReglagesAnalytics maintenant={MAINTENANT} />);
    expect(container.querySelector('[data-organisation="org-1"]')).toHaveTextContent("Maison Test");
    expect(container.querySelector('[data-organisation="org-1"]')).toHaveTextContent("offre Gratuite");
    expect(container.querySelector('[data-organisation="org-1"]')).toHaveTextContent("2 sites sur 3");
  });
  it("écran : membre sans droit d'administration, pas de formulaire d'ajout", () => {
    contexte.reponses = { "analytics-sites": { data: [] }, "analytics-alertes": { data: [] }, "plateforme-organisations": { data: [{ ...ORG, mon_role: "viewer" }] } };
    render(<VueReglagesAnalytics maintenant={MAINTENANT} />);
    expect(screen.getByText(/sans droit d'y ajouter des sites/)).toBeInTheDocument();
  });
  it("écran : moteur absent de la base, message clair ; sans connexion, exemple fictif et formulaire inactif", () => {
    contexte.reponses = { "analytics-sites": { error: new AnalyticsIndisponible("x") } };
    render(<VueReglagesAnalytics maintenant={MAINTENANT} />);
    expect(screen.getByText("OIA Analytics n'est pas encore en service")).toBeInTheDocument();
    cleanup(); contexte.connecte = false; contexte.reponses = {};
    render(<VueReglagesAnalytics maintenant={MAINTENANT} />);
    expect(screen.getByRole("textbox", { name: "Adresse du site" })).toBeDisabled();
    expect(screen.getByText(/exemple fictif/)).toBeInTheDocument();
  });
});

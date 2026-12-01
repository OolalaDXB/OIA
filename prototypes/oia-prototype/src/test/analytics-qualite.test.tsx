import type React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MENTION_COMPTEURS, VueQualiteCollecte } from "@/components/oia/analytics-qualite";
import { ACTION_REJET, AnalyticsIndisponible, couverture30j, diagnostiquer, LIBELLE_REJET, lireEtatCollecte, type ClientRpc, type EtatCollecteSite, type JourSerie, type SiteAnalytics } from "@/lib/donnees/analytics";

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

const M = new Date("2026-11-30T12:00:00Z");
const site = (o: Partial<SiteAnalytics> = {}): SiteAnalytics => ({ site_id: "site-a", domaines: ["exemple-a.test"], mode: "avance", statut_script: "verifie", dernier_evenement_le: null, bascule_le: null, cle_publique: "cle", ...o });
const etat = (o: Partial<EtatCollecteSite> = {}): EtatCollecteSite => ({
  statut_script: "verifie", dernier_evenement_le: "2026-11-30T11:58:00Z", collecte_ouverte: true, raison_fermeture: null,
  acceptes_aujourdhui: 120, acceptes_7j: 900, refuses_aujourdhui: 4, refuses_7j: 100, arrondi: false, refus_homogenes: true,
  dernier_calcul_le: "2026-11-30T11:55:00Z", jours_en_attente: 0, attente_depuis: null, calcul_en_erreur: false,
  quota_utilise: 2000, quota_mensuel: 10000, quota_atteint: false, plafond_minute: 600, jours_mesures_30j: 12, premier_jour_mesure: "2026-11-19", ...o,
});
const jour = (j: string, provenance: JourSerie["provenance"] = "oia_analytics"): JourSerie => ({ jour: j, provenance, visiteurs: 10, visites: 10, pages_vues: 10, rebonds: null, duree_s: null });
function poser(r: Record<string, Reponse> = {}) { contexte.reponses = { "analytics-sites": { data: [site()] }, "analytics-etat-collecte": { data: etat() }, "analytics-qualite": { data: [] }, "analytics-serie": { data: [] }, ...r }; }
afterEach(() => { cleanup(); contexte.connecte = true; contexte.reponses = {}; contexte.cles = []; });

describe("qualité de collecte : diagnostic", () => {
  const codes = (o: Partial<EtatCollecteSite>) => diagnostiquer(etat(o), M).map((c) => `${c.niveau}:${c.code}`);
  it("tout va bien : un seul constat, sans action", () => {
    const c = diagnostiquer(etat(), M);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ code: "tout_va_bien", niveau: "conforme", action: null, detail: "Dernier événement reçu il y a 2 min." });
  });
  it("chaque situation bloquante est nommée, avec quoi faire", () => {
    expect(codes({ collecte_ouverte: false, raison_fermeture: "Fermée." })).toEqual(["bloquant:collecte_fermee"]);
    expect(codes({ quota_atteint: true })).toEqual(["bloquant:quota_atteint"]);
    expect(codes({ statut_script: "en_attente", dernier_evenement_le: null })).toEqual(["bloquant:jamais_recu"]);
    expect(codes({ statut_script: "muet" })).toEqual(["bloquant:muet"]);
    for (const c of diagnostiquer(etat({ collecte_ouverte: false, quota_atteint: true, statut_script: "muet" }), M)) expect(c.action).toBeTruthy();
  });
  it("retard de calcul : signalé après trente minutes seulement, et jamais en double avec une erreur", () => {
    expect(codes({ jours_en_attente: 1, attente_depuis: "2026-11-30T11:50:00Z" })).toEqual(["conforme:tout_va_bien"]);
    expect(codes({ jours_en_attente: 1, attente_depuis: "2026-11-30T11:00:00Z" })).toEqual(["verifier:calcul_en_retard"]);
    expect(codes({ jours_en_attente: 1, attente_depuis: "2026-11-30T09:00:00Z", calcul_en_erreur: true })).toEqual(["verifier:calcul_en_erreur"]);
  });
  it("beaucoup de refus : seulement au-delà de la moitié et de vingt envois ; quota proche à 80 %", () => {
    expect(codes({ acceptes_7j: 5, refuses_7j: 9 })).toEqual(["conforme:tout_va_bien"]);
    expect(codes({ acceptes_7j: 100, refuses_7j: 100 })).toEqual(["conforme:tout_va_bien"]);
    expect(codes({ acceptes_7j: 100, refuses_7j: 101 })).toEqual(["verifier:beaucoup_de_refus"]);
    expect(codes({ quota_utilise: 7999 })).toEqual(["conforme:tout_va_bien"]);
    expect(codes({ quota_utilise: 8000 })).toEqual(["verifier:quota_proche"]);
    expect(codes({ quota_mensuel: null })).toEqual(["conforme:tout_va_bien"]);
  });
  it("temps écoulé : à la minute en mode avancé, à l'heure près en mode essentiel", async () => {
    const { ilYA } = await import("@/lib/donnees/analytics");
    expect([ilYA("2026-11-30T11:58:00Z", M), ilYA("2026-11-30T11:00:00Z", M), ilYA("2026-11-30T09:00:00Z", M)]).toEqual(["il y a 2 min", "il y a 60 min", "il y a 3 h"]);
    expect([ilYA("2026-11-30T11:58:00Z", M, true), ilYA("2026-11-30T11:00:00Z", M, true), ilYA("2026-11-30T09:00:00Z", M, true), ilYA("2026-11-25T09:00:00Z", M, true), ilYA(null, M, true)]).toEqual(["dans l'heure", "il y a environ 1 h", "il y a environ 3 h", "il y a 5 j", "jamais"]);
  });
  it("le plus grave vient en premier", () => {
    expect(codes({ quota_utilise: 9000, statut_script: "muet", calcul_en_erreur: true })).toEqual(["bloquant:muet", "verifier:calcul_en_erreur", "verifier:quota_proche"]);
  });
  it("chaque motif d'action a un libellé lisible", () => {
    for (const motif of Object.keys(ACTION_REJET)) expect(LIBELLE_REJET[motif], motif).toBeTruthy();
  });
});

describe("qualité de collecte : couverture et lecture", () => {
  it("trente jours, du plus ancien à aujourd'hui : mesuré, absent depuis la première mesure, ou avant", () => {
    const c = couverture30j([jour("2026-11-28"), jour("2026-11-30"), jour("2026-11-29", "plausible_csv")], "2026-11-28", M);
    expect(c).toHaveLength(30);
    expect([c[0]!.jour, c[29]!.jour]).toEqual(["2026-11-01", "2026-11-30"]);
    expect(c.slice(26).map((j) => j.etat)).toEqual(["avant", "mesure", "absent", "mesure"]);   // un import ne compte pas comme une mesure propre
    expect(couverture30j([], null, M).every((j) => j.etat === "avant")).toBe(true);
  });
  it("lecture : une seule fonction de contrat, une ligne ou rien ; contrat absent dit clairement", async () => {
    const appels: unknown[] = [];
    const client = (data: unknown, error: { message: string; code?: string } | null = null) => ({ rpc: (nom: string, params?: Record<string, unknown>) => { appels.push([nom, params]); return Promise.resolve({ data, error }); }, from: () => ({ select: () => Promise.resolve({ data: [], error: null }) }) }) as unknown as ClientRpc;
    expect(await lireEtatCollecte("site-a", client([etat()]))).toMatchObject({ acceptes_7j: 900 });
    expect(appels[0]).toEqual(["ana_etat_collecte_v1", { p_site: "site-a" }]);
    expect(await lireEtatCollecte("site-a", client([]))).toBeNull();
    await expect(lireEtatCollecte("site-a", client(null, { message: "Could not find the function", code: "PGRST202" }))).rejects.toBeInstanceOf(AnalyticsIndisponible);
    await expect(lireEtatCollecte("site-b", client(null, { message: "site introuvable ou accès non accordé", code: "42501" }))).rejects.toThrow("site introuvable ou accès non accordé");
  });
});

describe("qualité de collecte : écran", () => {
  it("tout va bien : verdict, quatre tuiles, envois, couverture, mention", () => {
    poser({ "analytics-serie": { data: [jour("2026-11-29"), jour("2026-11-30")] } });
    const { container } = render(<VueQualiteCollecte maintenant={M} />);
    const v = container.querySelector("[data-verdict]")!;
    expect(v.getAttribute("data-verdict")).toBe("tout_va_bien");
    expect(v).toHaveTextContent("La mesure fonctionne");
    expect(container.querySelectorAll("[data-tuile]")).toHaveLength(4);
    expect(container.querySelector('[data-tuile="installation"]')).toHaveTextContent("Détectée");
    expect(container.querySelector('[data-tuile="installation"]')).toHaveTextContent("Première mesure le 19 novembre");
    expect(container.querySelector('[data-tuile="dernier-evenement"]')).toHaveTextContent("il y a 2 min");
    expect(container.querySelector('[data-tuile="dernier-evenement"]')).toHaveTextContent("120 acceptés aujourd'hui");
    expect(container.querySelector('[data-tuile="calcul"]')).toHaveTextContent("il y a 5 min");
    expect(container.querySelector('[data-tuile="calcul"]')).toHaveTextContent("Rien en attente");
    expect(container.querySelector('[data-tuile="quota"]')).toHaveTextContent("20 %");
    expect(container.querySelector("[data-acceptes]")).toHaveTextContent("900 acceptés (90 %)");
    expect(container.querySelector("[data-refuses]")).toHaveTextContent("100 écartés");
    expect(container.querySelector("[data-arrondi]")).toBeNull();
    expect(container.querySelector("[data-couverture-resume]")).toHaveTextContent("2 jours mesurés sur 30");
    expect(container.querySelectorAll("[data-jour]")).toHaveLength(30);
    expect(container.querySelector("[data-trous]")).toHaveTextContent("10 jours sans mesure");
    expect(container.querySelector('[data-mention="compteurs"]')).toHaveTextContent(MENTION_COMPTEURS);
    expect(screen.getByRole("link", { name: "Statistiques" })).toHaveAttribute("href", "/analytics");
  });
  it("collecte fermée : le verdict le dit avec la raison rendue par le service, et quoi faire", () => {
    poser({ "analytics-etat-collecte": { data: etat({ collecte_ouverte: false, raison_fermeture: "La collecte n'est pas encore ouverte pour cette organisation.", quota_utilise: 9000 }) } });
    const { container } = render(<VueQualiteCollecte maintenant={M} />);
    const v = container.querySelector("[data-verdict]")!;
    expect(v.getAttribute("data-niveau")).toBe("bloquant");
    expect(v).toHaveTextContent("La collecte n'est pas encore ouverte pour cette organisation.");
    expect(v).toHaveTextContent("Que faire");
    expect(container.querySelector('[data-constat="quota_proche"]')).toHaveTextContent("90 % du quota");
  });
  it("motifs d'envois écartés : regroupés sur 7 jours, triés, chacun avec son action", () => {
    poser({ "analytics-qualite": { data: [{ jour: "2026-11-29", motif: "robot", nombre: 60 }, { jour: "2026-11-30", motif: "robot", nombre: 30 }, { jour: "2026-11-30", motif: "domaine_non_declare", nombre: 10 }, { jour: "2026-11-30", motif: "motif_nouveau", nombre: 1 }] } });
    const { container } = render(<VueQualiteCollecte maintenant={M} />);
    const motifs = [...container.querySelectorAll("[data-motif]")];
    expect(motifs.map((m) => m.getAttribute("data-motif"))).toEqual(["robot", "domaine_non_declare", "motif_nouveau"]);
    expect(motifs[0]).toHaveTextContent("Robots et navigateurs automatisés");
    expect(motifs[0]).toHaveTextContent("90");
    expect(motifs[1]).toHaveTextContent("Ajouter ce domaine au site");
    expect(motifs[2]).toHaveTextContent("motif_nouveau");   // un motif inconnu de l'écran reste affiché tel quel
    expect(contexte.cles.find((k) => k[0] === "analytics-qualite")).toEqual(["analytics-qualite", "user-1", "site-a", "2026-11-24", "2026-11-30"]);
  });
  it("mode essentiel : l'arrondi est dit et marqué ; aucun envoi : dit, sans barre", () => {
    poser({ "analytics-etat-collecte": { data: etat({ arrondi: true, acceptes_7j: 900, acceptes_aujourdhui: 120 }) } });
    const a = render(<VueQualiteCollecte maintenant={M} />);
    expect(a.container.querySelector("[data-acceptes]")).toHaveTextContent("≈ 900 acceptés");
    expect(a.container.querySelector("[data-arrondi]")).toHaveTextContent("arrondi à la dizaine");
    // Heures à l'heure près : aucune précision à la minute n'est affichée pour un site en mode essentiel.
    expect(a.container.querySelector('[data-tuile="dernier-evenement"]')).toHaveTextContent("dans l'heure");
    expect(a.container.querySelector('[data-tuile="calcul"]')).toHaveTextContent("dans l'heure");
    expect(a.container.querySelector("[data-verdict]")).toHaveTextContent("Dernier événement reçu dans l'heure.");
    expect(a.container).not.toHaveTextContent(/il y a \d+ min/);
    cleanup();
    poser({ "analytics-etat-collecte": { data: etat({ acceptes_7j: 0, refuses_7j: 0, acceptes_aujourdhui: 0, refuses_aujourdhui: 0, statut_script: "en_attente", dernier_evenement_le: null }) } });
    const b = render(<VueQualiteCollecte maintenant={M} />);
    expect(b.container.querySelector("[data-aucun-envoi]")).toHaveTextContent("Aucun envoi reçu");
    expect(b.container.querySelector("[data-barre]")).toBeNull();
    expect(b.container.querySelector("[data-verdict]")!.getAttribute("data-verdict")).toBe("jamais_recu");
  });
  it("plusieurs sites : le choix change la lecture ; chaque lecture porte l'utilisateur et le site", () => {
    poser({ "analytics-sites": { data: [site(), site({ site_id: "site-b", domaines: ["exemple-b.test"] })] } });
    render(<VueQualiteCollecte maintenant={M} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Site" }), { target: { value: "site-b" } });
    expect(contexte.cles.filter((k) => k[0] === "analytics-etat-collecte").pop()).toEqual(["analytics-etat-collecte", "user-1", "site-b"]);
  });
  it("chargement, erreur, contrat absent, aucun site : chaque état a son message", () => {
    poser({ "analytics-etat-collecte": { isLoading: true } });
    expect(render(<VueQualiteCollecte maintenant={M} />).container.querySelector("[data-chargement]")).toHaveTextContent("Chargement");
    cleanup();
    poser({ "analytics-etat-collecte": { error: new Error("détail technique") } });
    const e = render(<VueQualiteCollecte maintenant={M} />);
    expect(e.container.querySelector("[data-erreur]")).toHaveTextContent("La lecture a échoué");
    expect(e.container).not.toHaveTextContent("détail technique");
    expect(screen.getByRole("button", { name: "Réessayer" })).toBeInTheDocument();
    cleanup();
    poser({ "analytics-etat-collecte": { error: new AnalyticsIndisponible("OIA Analytics n'est pas encore en service sur cette base.") } });
    expect(render(<VueQualiteCollecte maintenant={M} />).container.querySelector("[data-erreur]")).toHaveTextContent("pas encore en service");
    cleanup();
    poser({ "analytics-sites": { data: [] }, "analytics-etat-collecte": { data: undefined } });
    expect(render(<VueQualiteCollecte maintenant={M} />).container.querySelector("[data-vide]")).toHaveTextContent("Ajoutez un site");
  });
  it("sans connexion : démonstration complète, sans aucune lecture réelle", () => {
    contexte.connecte = false;
    const { container } = render(<VueQualiteCollecte maintenant={M} />);
    expect(container.querySelector("[data-verdict]")!.getAttribute("data-verdict")).toBe("tout_va_bien");
    expect(container.querySelector("[data-verdict]")).toHaveTextContent("Dernier événement reçu à l'instant.");
    expect(container.querySelector('[data-tuile="calcul"]')).toHaveTextContent("il y a 3 min");
    expect(container.querySelectorAll("[data-tuile]")).toHaveLength(4);
    expect(container.querySelectorAll("[data-motif]").length).toBeGreaterThan(0);
    expect(container.querySelectorAll('[data-etat="mesure"]')).toHaveLength(30);
  });
});

describe("qualité de collecte : rapport acceptés / écartés (contrat 1.4.0)", () => {
  it("comptes comparables : pourcentage et barre ; changement de règle en cours ou champ absent : nombres seuls, sans rapport, et c'est dit", () => {
    poser();
    render(<VueQualiteCollecte maintenant={M} />);
    expect(document.querySelector("[data-barre]")).toBeTruthy();
    expect(document.querySelector("[data-acceptes]")?.textContent).toContain("(90 %)");
    expect(document.querySelector("[data-rapport-masque]")).toBeNull();
    cleanup();
    poser({ "analytics-etat-collecte": { data: etat({ refus_homogenes: false }) } });
    render(<VueQualiteCollecte maintenant={M} />);
    expect(document.querySelector("[data-barre]")).toBeNull();
    expect(document.querySelector("[data-acceptes]")?.textContent).not.toContain("%");
    expect(document.querySelector("[data-refuses]")?.textContent).toContain("100");
    expect(document.querySelector("[data-rapport-masque]")?.textContent).toContain("vient de changer de règle");
    cleanup();
    const { refus_homogenes: _absent, ...ancien } = etat();
    poser({ "analytics-etat-collecte": { data: ancien } });
    render(<VueQualiteCollecte maintenant={M} />);
    expect(document.querySelector("[data-barre]")).toBeNull();
    expect(document.querySelector("[data-rapport-masque]")?.textContent).toBe("Les deux nombres ne portent pas forcément sur les mêmes journées : leur rapport n'est pas affiché.");
  });
  it("le constat « plus de la moitié des envois sont écartés » n'est posé que sur des comptes comparables", () => {
    const codes = (o: Partial<EtatCollecteSite>) => diagnostiquer({ ...etat(), ...o }, M).map((c) => c.code);
    expect(codes({ acceptes_7j: 100, refuses_7j: 101 })).toEqual(["beaucoup_de_refus"]);
    expect(codes({ acceptes_7j: 100, refuses_7j: 101, refus_homogenes: false })).toEqual(["tout_va_bien"]);
  });
});

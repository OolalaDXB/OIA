import type React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MENTION_VISITEURS, VuePortefeuille } from "@/components/oia/analytics-portefeuille";
import { AnalyticsIndisponible, lirePortefeuille, periode, periodePrecedente, portefeuilleDemo, resumerPortefeuille, serieDemo, sitesDemo, syntheseDemo, trierPortefeuille, type ClientRpc, type LignePortefeuille } from "@/lib/donnees/analytics";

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
const ligne = (o: Partial<LignePortefeuille> = {}): LignePortefeuille => ({
  site_id: "site-a", organisation_id: "org-a", organisation: "Org A", domaine: "a.test", mode: "avance",
  visites: 1000, pages_vues: 2500, visiteurs_quotidiens_cumules: 800, etat: "exact", arrondi: false, jours_mesures: 30, jours_periode: 30, visites_avant: 800, etat_avant: "exact",
  statut_script: "verifie", dernier_evenement_le: "2026-11-30T11:58:00Z", collecte_ouverte: true, raison_fermeture: null,
  acceptes_7j: 900, refuses_7j: 100, refus_homogenes: true, dernier_calcul_le: "2026-11-30T11:55:00Z", jours_en_attente: 0, attente_depuis: null, calcul_en_erreur: false,
  quota_utilise: 2000, quota_mensuel: 10000, quota_atteint: false, ...o,
});
const poser = (lignes: LignePortefeuille[] | undefined, autre: Reponse = {}) => { contexte.reponses = { "analytics-portefeuille": { data: lignes, ...autre } }; };
afterEach(() => { cleanup(); contexte.connecte = true; contexte.reponses = {}; contexte.cles = []; });

describe("portefeuille : résumé et tri", () => {
  it("totaux : seulement les sites dont la valeur est rendue ; les autres comptés à part, jamais comme zéro", () => {
    const r = resumerPortefeuille([
      ligne(), ligne({ site_id: "b", visites: 30, pages_vues: 40, etat: "arrondi", arrondi: true }), ligne({ site_id: "c", visites: 0, pages_vues: 0, etat: "aucune" }),
      ligne({ site_id: "d", visites: null, pages_vues: null, etat: "insuffisant" }), ligne({ site_id: "e", visites: null, pages_vues: null, etat: "non_mesure", jours_mesures: 0 }),
    ], M);
    expect([r.visites, r.pagesVues, r.approche]).toEqual([1030, 2540, true]);
    expect(r.comptes).toEqual({ total: 5, rendus: 3, insuffisants: 1, nonMesures: 1, sansVisite: 1 });
    expect(resumerPortefeuille([ligne({ visites: null, pages_vues: null, etat: "non_mesure" })], M).visites).toBeNull();   // rien de mesuré : pas de total, pas zéro
    expect(resumerPortefeuille([ligne()], M).approche).toBe(false);
  });
  it("aucune somme de visiteurs n'est produite", () => {
    const r = resumerPortefeuille([ligne(), ligne({ site_id: "b" })], M);
    expect(Object.keys(r)).toEqual(["sites", "aTraiter", "visites", "pagesVues", "approche", "comptes"]);
    expect(JSON.stringify({ ...r, sites: [], aTraiter: [] })).not.toMatch(/visiteur/i);
  });
  it("évolution : seulement entre deux périodes mesurées ; part d'envois acceptés : seulement s'il y a des envois", () => {
    const [a, b, c, d] = resumerPortefeuille([
      ligne(), ligne({ site_id: "b", etat_avant: "non_mesure", visites_avant: null }), ligne({ site_id: "c", etat: "insuffisant", visites: null }), ligne({ site_id: "d", visites_avant: 0, acceptes_7j: 0, refuses_7j: 0 }),
    ], M).sites;
    expect([a!.evolution, b!.evolution, c!.evolution, d!.evolution]).toEqual([0.25, null, null, null]);
    expect([a!.partAcceptes, d!.partAcceptes]).toEqual([0.9, null]);
  });
  it("à traiter : les plus graves d'abord, puis les plus fréquentés ; un site sain n'y figure pas", () => {
    const r = resumerPortefeuille([
      ligne({ site_id: "sain" }), ligne({ site_id: "retard", jours_en_attente: 1, attente_depuis: "2026-11-30T10:00:00Z", visites: 5000 }),
      ligne({ site_id: "muet-petit", statut_script: "muet", visites: 10 }), ligne({ site_id: "muet-grand", statut_script: "muet", visites: 900 }), ligne({ site_id: "ferme", collecte_ouverte: false, visites: null, etat: "non_mesure" }),
    ], M);
    expect(r.aTraiter.map((s) => s.site_id)).toEqual(["muet-grand", "muet-petit", "ferme", "retard"]);
    expect(r.aTraiter.map((s) => s.verdict.code)).toEqual(["muet", "muet", "collecte_fermee", "calcul_en_retard"]);
  });
  it("tris : les valeurs absentes toujours en dernier", () => {
    const s = resumerPortefeuille([ligne({ site_id: "z", domaine: "z.test", visites: 5 }), ligne({ site_id: "y", domaine: "y.test", visites: null, etat: "non_mesure" }), ligne({ site_id: "x", domaine: "x.test", visites: 900, visites_avant: 1000 })], M).sites;
    expect(trierPortefeuille(s, "visites").map((x) => x.site_id)).toEqual(["x", "z", "y"]);
    expect(trierPortefeuille(s, "evolution").map((x) => x.site_id)).toEqual(["x", "z", "y"]);
    expect(trierPortefeuille(s, "nom").map((x) => x.site_id)).toEqual(["x", "y", "z"]);
  });
  it("lecture : une fonction de contrat, période et organisation ; contrat absent dit clairement", async () => {
    const appels: unknown[] = [];
    const client = (data: unknown, error: { message: string; code?: string } | null = null) => ({ rpc: (nom: string, params?: Record<string, unknown>) => { appels.push([nom, params]); return Promise.resolve({ data, error }); }, from: () => ({ select: () => Promise.resolve({ data: [], error: null }) }) }) as unknown as ClientRpc;
    expect(await lirePortefeuille({ du: "2026-11-01", au: "2026-11-30" }, null, client([ligne()]))).toHaveLength(1);
    await lirePortefeuille({ du: "2026-11-01", au: "2026-11-30" }, "org-a", client([]));
    expect(appels).toEqual([["ana_portefeuille_v1", { p_du: "2026-11-01", p_au: "2026-11-30", p_organisation: null }], ["ana_portefeuille_v1", { p_du: "2026-11-01", p_au: "2026-11-30", p_organisation: "org-a" }]]);
    await expect(lirePortefeuille({ du: "2026-11-01", au: "2026-11-30" }, null, client(null, { message: "Could not find the function", code: "PGRST202" }))).rejects.toBeInstanceOf(AnalyticsIndisponible);
  });
});

describe("portefeuille : écran", () => {
  it("chiffres, sites à traiter, liste : états affichés sans jamais confondre absence de mesure et zéro", () => {
    poser([
      ligne(), ligne({ site_id: "b", domaine: "b.test", mode: "essentiel", visites: 30, pages_vues: 40, etat: "arrondi", arrondi: true, etat_avant: "arrondi", visites_avant: 60 }),
      ligne({ site_id: "c", domaine: "c.test", visites: null, pages_vues: null, etat: "non_mesure", jours_mesures: 0, statut_script: "en_attente", dernier_evenement_le: null, acceptes_7j: 0, refuses_7j: 0 }),
      ligne({ site_id: "d", domaine: "d.test", visites: null, pages_vues: null, etat: "insuffisant" }), ligne({ site_id: "e", domaine: "e.test", visites: 0, pages_vues: 0, etat: "aucune", jours_mesures: 12 }),
    ]);
    const { container } = render(<VuePortefeuille maintenant={M} />);
    expect(container.querySelector('[data-chiffre="sites"]')).toHaveTextContent("5");
    expect(container.querySelector('[data-chiffre="sites"]')).toHaveTextContent("1 demande une intervention");
    expect(container.querySelector('[data-chiffre="visites"]')).toHaveTextContent("≈ 1 030");
    expect(container.querySelector('[data-chiffre="visites"]')).toHaveTextContent("Sur 3 sites ; 2 sans valeur affichable");
    expect(container.querySelector("[data-exclus]")).toHaveTextContent("1 site sans mesure sur cette période : ce n'est pas une absence de trafic.");
    expect(container.querySelector("[data-exclus]")).toHaveTextContent("1 site à l'effectif trop faible");
    expect([...container.querySelectorAll("[data-urgent]")].map((x) => x.getAttribute("data-urgent"))).toEqual(["c"]);
    expect(container.querySelector('[data-urgent="c"]')).toHaveTextContent("Aucun événement reçu");
    expect(container.querySelector('[data-urgent="c"]')).toHaveTextContent("Que faire");
    const cellule = (site: string, nom: string) => container.querySelector(`[data-site="${site}"] [data-cellule="${nom}"]`)!;
    expect(cellule("site-a", "visites")).toHaveTextContent("1 000");
    expect(cellule("site-a", "evolution")).toHaveTextContent("+25 %");
    expect(cellule("site-a", "acceptes")).toHaveTextContent("90 %");
    expect(cellule("b", "visites")).toHaveTextContent("≈ 30");
    expect(cellule("b", "evolution")).toHaveTextContent("-50 %");
    expect(cellule("c", "visites")).toHaveTextContent("Non mesurable");
    expect(cellule("c", "evolution")).toHaveTextContent("—");
    expect(cellule("c", "dernier")).toHaveTextContent("jamais");
    expect(cellule("d", "visites")).toHaveTextContent("—");
    expect(cellule("e", "visites")).toHaveTextContent("0");
    expect(cellule("e", "visites")).toHaveTextContent("12 j mesurés sur 30");
    expect(container.querySelector('[data-mention="visiteurs"]')).toHaveTextContent(MENTION_VISITEURS);
    expect(container).not.toHaveTextContent(/visiteurs uniques/i);
  });
  it("ordre par défaut : à traiter d'abord ; le tri et la période se changent ; la lecture porte l'utilisateur et la période", () => {
    poser([ligne({ site_id: "petit", domaine: "petit.test", visites: 10 }), ligne({ site_id: "muet", domaine: "muet.test", statut_script: "muet", visites: 50 }), ligne({ site_id: "grand", domaine: "grand.test", visites: 9000 })]);
    const { container } = render(<VuePortefeuille maintenant={M} />);
    const ordre = () => [...container.querySelectorAll("[data-site]")].map((x) => x.getAttribute("data-site"));
    expect(ordre()).toEqual(["muet", "grand", "petit"]);
    fireEvent.change(screen.getByRole("combobox", { name: "Trier par" }), { target: { value: "nom" } });
    expect(ordre()).toEqual(["grand", "muet", "petit"]);
    expect(contexte.cles.pop()).toEqual(["analytics-portefeuille", "user-1", "2026-10-31", "2026-11-29"]);
    fireEvent.click(screen.getByRole("button", { name: "7 jours" }));
    expect(contexte.cles.pop()).toEqual(["analytics-portefeuille", "user-1", "2026-11-23", "2026-11-29"]);
  });
  it("plusieurs organisations : filtre proposé, totaux et liste suivent ; une seule : pas de filtre", () => {
    poser([ligne(), ligne({ site_id: "b", domaine: "b.test", organisation_id: "org-b", organisation: "Org B", visites: 200, pages_vues: 300 })]);
    const { container } = render(<VuePortefeuille maintenant={M} />);
    expect(container.querySelector('[data-chiffre="visites"]')).toHaveTextContent("1 200");
    expect(container.querySelector('[data-site="b"]')).toHaveTextContent("Org B");
    fireEvent.change(screen.getByRole("combobox", { name: "Organisation" }), { target: { value: "org-b" } });
    expect(container.querySelector('[data-chiffre="visites"]')).toHaveTextContent("200");
    expect(container.querySelectorAll("[data-site]")).toHaveLength(1);
    cleanup(); poser([ligne()]);
    render(<VuePortefeuille maintenant={M} />);
    expect(screen.queryByRole("combobox", { name: "Organisation" })).toBeNull();
  });
  it("tout va bien : dit ; chargement, erreur, contrat absent, aucun site : chaque état a son message", () => {
    poser([ligne()]);
    expect(render(<VuePortefeuille maintenant={M} />).container.querySelector("[data-rien-a-traiter]")).toHaveTextContent("Tous les sites mesurent correctement");
    cleanup(); poser(undefined, { isLoading: true });
    expect(render(<VuePortefeuille maintenant={M} />).container.querySelector("[data-chargement]")).toHaveTextContent("Chargement");
    cleanup(); poser(undefined, { error: new Error("détail technique") });
    const e = render(<VuePortefeuille maintenant={M} />);
    expect(e.container.querySelector("[data-erreur]")).toHaveTextContent("La lecture a échoué");
    expect(e.container).not.toHaveTextContent("détail technique");
    cleanup(); poser(undefined, { error: new AnalyticsIndisponible("OIA Analytics n'est pas encore en service sur cette base.") });
    expect(render(<VuePortefeuille maintenant={M} />).container.querySelector("[data-erreur]")).toHaveTextContent("pas encore en service");
    cleanup(); poser([]);
    expect(render(<VuePortefeuille maintenant={M} />).container.querySelector("[data-vide]")).toHaveTextContent("Ajoutez un premier site");
  });
  it("sans connexion : démonstration complète, avec ses sites à traiter", () => {
    contexte.connecte = false;
    const { container } = render(<VuePortefeuille maintenant={M} />);
    expect(container.querySelectorAll("[data-site]")).toHaveLength(portefeuilleDemo(M).length);
    expect([...container.querySelectorAll("[data-urgent]")].map((x) => x.getAttribute("data-urgent"))).toEqual(["evenements-ardoise", "carnet-ardoise", "journal-ardoise"]);
    // Le total affiché est la somme des sites de la démonstration (arrondi dès qu'un site l'est), pas un nombre posé à la main.
    const total = resumerPortefeuille(portefeuilleDemo(M), M).visites!;
    expect(container.querySelector('[data-chiffre="visites"]')?.textContent?.replace(/[\u202f\u00a0]/g, " ")).toContain(`≈ ${total.toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ")}`);
  });
  it("démonstration cohérente d'un écran à l'autre : le site du tableau de bord a les mêmes visites dans le portefeuille, sur la même période", () => {
    for (const jours of [7, 30, 90]) {
      const per = periode(jours, M); const tableau = syntheseDemo(serieDemo(per));
      const studio = portefeuilleDemo(M, jours).find((l) => l.site_id === "studio-ardoise")!;
      expect([studio.visites, studio.pages_vues, studio.visiteurs_quotidiens_cumules]).toEqual([tableau.visites, tableau.pages_vues, tableau.visiteurs_quotidiens_cumules]);
      expect(studio.visites_avant).toBe(syntheseDemo(serieDemo(periodePrecedente(per))).visites);
    }
    expect(sitesDemo[0]!.statut_script).toBe("verifie"); expect(sitesDemo[0]!.dernier_evenement_le).not.toBeNull();   // script détecté : il y a forcément un dernier événement
  });
  it("période mesurée en partie : aucune évolution n'est rendue (9 jours comparés à 30 feraient croire à une chute)", () => {
    const [partiel, complet] = resumerPortefeuille([ligne({ site_id: "p", visites: 410, visites_avant: 1240, jours_mesures: 9, jours_periode: 30 }), ligne({ site_id: "c", visites: 410, visites_avant: 1240, jours_mesures: 30, jours_periode: 30 })], M).sites;
    expect(partiel!.evolution).toBeNull();
    expect(complet!.evolution).toBeCloseTo(-0.669, 3);
    const demo = resumerPortefeuille(portefeuilleDemo(M), M).sites.find((x) => x.site_id === "evenements-ardoise")!;
    expect(demo.jours_mesures).toBeLessThan(demo.jours_periode); expect(demo.evolution).toBeNull();
  });
});

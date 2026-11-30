import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MENTION_METHODE, SectionAnomalies } from "@/components/oia/analytics-anomalies";
import { lireAnomalies, resumerAnomalies, type ClientRpc, type LigneAnomalie } from "@/lib/donnees/analytics";

type Reponse = { data?: unknown; error?: Error | null; isLoading?: boolean };
const contexte = vi.hoisted(() => ({ reponse: {} as { data?: unknown; error?: Error | null; isLoading?: boolean }, cles: [] as unknown[][], actifs: [] as boolean[] }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey, enabled }: { queryKey: unknown[]; enabled?: boolean }) => { contexte.cles.push(queryKey); contexte.actifs.push(Boolean(enabled)); const r: Reponse = contexte.reponse; return { data: r.data, error: r.error ?? null, isLoading: r.isLoading ?? false, refetch: vi.fn() }; },
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
afterEach(() => { cleanup(); contexte.reponse = {}; contexte.cles = []; contexte.actifs = []; });

const PER = { du: "2026-11-16", au: "2026-11-22" };
const l = (o: Partial<LigneAnomalie> = {}): LigneAnomalie => ({ jour: "2026-11-16", visites: 20, reference: 20, ecart: 0, sens: null, seuil: 6, jours_reference: 8, juge: true, motif_non_juge: null, arrondi: false, ...o });
const SEMAINE = [
  l(), l({ jour: "2026-11-17", visites: null, reference: 20, ecart: null, juge: false, motif_non_juge: "jour_non_mesure" }),
  l({ jour: "2026-11-18", visites: 60, ecart: 2, sens: "hausse" }), l({ jour: "2026-11-19" }), l({ jour: "2026-11-20", visites: 5, ecart: -0.75, sens: "baisse" }),
  l({ jour: "2026-11-21", visites: null, reference: null, ecart: null, seuil: null, juge: false, motif_non_juge: "effectif_insuffisant" }), l({ jour: "2026-11-22", visites: 8, reference: 8 }),
];

describe("anomalies : résumé", () => {
  it("les plus récentes d'abord, chacune avec sa valeur, sa référence, le jour de semaine et l'écart", () => {
    const r = resumerAnomalies(SEMAINE);
    expect(r.anomalies.map((a) => a.jour)).toEqual(["2026-11-20", "2026-11-18"]);
    expect(r.anomalies[1]).toMatchObject({ titre: "mercredi 18 novembre : fréquentation inhabituellement haute", phrase: "60 visites, pour 20 habituellement un mercredi (+200 %)." });
    expect(r.anomalies[0]!.phrase).toBe("5 visites, pour 20 habituellement un vendredi (-75 %).");
    expect([r.juges, r.total]).toEqual([5, 7]);
    expect(r.nonJuges).toEqual([{ motif: "jour_non_mesure", nombre: 1 }, { motif: "effectif_insuffisant", nombre: 1 }]);
  });
  it("mode essentiel : valeurs marquées comme approchées ; une journée non jugée n'est jamais une anomalie", () => {
    expect(resumerAnomalies([l({ visites: 60, ecart: 2, sens: "hausse", arrondi: true })]).anomalies[0]!.phrase).toBe("≈ 60 visites, pour ≈ 20 habituellement un lundi (+200 %).");
    expect(resumerAnomalies([l({ visites: null, sens: null, juge: false, motif_non_juge: "reference_insuffisante" })]).anomalies).toEqual([]);
  });
  it("lecture : une fonction de contrat, le site et la période", async () => {
    const appels: unknown[] = [];
    const client = { rpc: (nom: string, params?: Record<string, unknown>) => { appels.push([nom, params]); return Promise.resolve({ data: SEMAINE, error: null }); }, from: () => ({ select: () => Promise.resolve({ data: [], error: null }) }) } as unknown as ClientRpc;
    expect(await lireAnomalies("site-a", PER, client)).toHaveLength(7);
    expect(appels).toEqual([["ana_anomalies_v1", { p_site: "site-a", p_du: "2026-11-16", p_au: "2026-11-22" }]]);
  });
});

describe("anomalies : section du tableau de bord", () => {
  const rendre = (o: Partial<Parameters<typeof SectionAnomalies>[0]> = {}) => render(<SectionAnomalies site="site-a" per={PER} connecte userId="user-1" {...o} />).container;
  it("journées signalées, portée de la comparaison, journées non comparées et méthode", () => {
    contexte.reponse = { data: SEMAINE };
    const c = rendre();
    expect([...c.querySelectorAll("[data-anomalie]")].map((x) => `${x.getAttribute("data-anomalie")}:${x.getAttribute("data-sens")}`)).toEqual(["2026-11-20:baisse", "2026-11-18:hausse"]);
    expect(c.querySelector('[data-anomalie="2026-11-18"]')).toHaveTextContent("60 visites, pour 20 habituellement un mercredi (+200 %).");
    expect(c.querySelector("[data-anomalies-portee]")).toHaveTextContent("5 journées comparées sur 7");
    expect(c.querySelector("[data-anomalies-non-juges]")).toHaveTextContent("2 journées non comparées : 1 sans mesure, 1 à l'effectif trop faible.");
    expect(c.querySelector('[data-mention="methode"]')).toHaveTextContent(MENTION_METHODE);
    expect(contexte.cles[0]).toEqual(["analytics-anomalies", "user-1", "site-a", "2026-11-16", "2026-11-22"]);
  });
  it("rien d'inhabituel : dit ; pas assez d'historique : dit, sans prétendre que tout est normal", () => {
    contexte.reponse = { data: [l(), l({ jour: "2026-11-17" })] };
    expect(rendre().querySelector("[data-anomalies-aucune]")).toHaveTextContent("Aucune journée ne sort de l'ordinaire");
    cleanup(); contexte.reponse = { data: [l({ juge: false, motif_non_juge: "reference_insuffisante", jours_reference: 2 })] };
    const c = rendre();
    expect(c.querySelector("[data-anomalies-vide]")).toHaveTextContent("Pas encore assez d'historique");
    expect(c.querySelector("[data-anomalies-aucune]")).toBeNull();
    expect(c.querySelector("[data-anomalies-non-juges]")).toHaveTextContent("1 journée non comparée : 1 sans assez d'historique comparable.");
  });
  it("erreur de lecture : message local, sans détail technique ; chargement ; sans connexion : démonstration, aucune lecture", () => {
    contexte.reponse = { error: new Error("détail technique") };
    const e = rendre();
    expect(e.querySelector("[data-anomalies-erreur]")).toHaveTextContent("Le reste de l'écran n'est pas concerné");
    expect(e).not.toHaveTextContent("détail technique");
    cleanup(); contexte.reponse = { isLoading: true };
    expect(rendre()).toHaveTextContent("Chargement");
    cleanup(); contexte.reponse = {}; contexte.actifs = [];
    const d = rendre({ connecte: false, per: { du: "2026-10-24", au: "2026-11-22" } });
    expect(contexte.actifs).toEqual([false]);
    expect(d.querySelectorAll("[data-anomalie]")).toHaveLength(2);
    cleanup(); contexte.actifs = [];
    rendre({ site: null });
    expect(contexte.actifs).toEqual([false]);
  });
});

import type React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CourbeLatence, MENTION_SONDE, VueDisponibilite } from "@/components/oia/analytics-disponibilite";
import {
  AnalyticsIndisponible, demanderSurveillance, diagnostiquerDisponibilite, dureeIncident, incidentsDemo, joursAvantExpiration, joursDisponibiliteDemo, lireDisponibiliteJours, lireIncidents, lireSurveillance,
  retirerSurveillance, surveillanceDemo, texteDisponibilite, type ClientRpc, type EtatSurveillance, type Incident, type JourDisponibilite, type SiteAnalytics,
} from "@/lib/donnees/analytics";

type Reponse = { data?: unknown; error?: Error | null; isLoading?: boolean };
const contexte = vi.hoisted(() => ({ connecte: true, reponses: {} as Record<string, { data?: unknown; error?: Error | null; isLoading?: boolean }>, relectures: 0, rpc: [] as [string, unknown][], echecRpc: null as Error | null }));
vi.mock("@/lib/oia-auth", () => ({ useOiaAuth: () => ({ user: contexte.connecte ? { id: "user-1" } : null, loading: false }) }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => {
    const r: Reponse = contexte.reponses[String(queryKey[0])] ?? {};
    return { data: r.data, error: r.error ?? null, isLoading: r.isLoading ?? false, refetch: vi.fn(async () => { contexte.relectures++; }) };
  },
}));
vi.mock("@/lib/supabase", () => ({ supabase: { rpc: async (nom: string, params: unknown) => { contexte.rpc.push([nom, params]); return contexte.echecRpc ? { data: null, error: contexte.echecRpc } : { data: [{ enregistrement: "_oia-surveillance.exemple-a.test", valeur: "oia-surveillance=" + "a".repeat(32) }], error: null }; } } }));
vi.mock("@tanstack/react-router", () => ({ Link: ({ to, children, className }: { to: string; children: React.ReactNode; className?: string }) => <a href={to} className={className}>{children}</a> }));

const M = new Date("2026-12-01T12:00:00Z");
const site = (o: Partial<SiteAnalytics> = {}): SiteAnalytics => ({ site_id: "site-a", domaines: ["exemple-a.test"], mode: "avance", statut_script: "verifie", dernier_evenement_le: null, bascule_le: null, cle_publique: "cle", ...o });
const etat = (o: Partial<EtatSurveillance> = {}): EtatSurveillance => ({
  etat: "active", domaine: "exemple-a.test", enregistrement: "_oia-surveillance.exemple-a.test", valeur: "oia-surveillance=" + "a".repeat(32), preuve_verifiee_le: "2026-11-01T09:00:00Z", preuve_vue_le: "2026-12-01T06:00:00Z",
  frequence_min: 5, dernier_resultat: "repond", dernier_code: 200, derniere_duree_ms: 184, derniere_sonde_le: "2026-12-01T11:58:00Z",
  certificat_expire_le: "2027-02-17T12:00:00Z", incident_depuis: null, incident_suivi: false,
  disponibilite_30j: 99.98, couverture_30j: 99.7, sondes_30j: 8614, sondes_prevues_30j: 8640, duree_mediane_ms_30j: 184, lieu_de_mesure: null, peut_gerer: true, ...o,
});
const jour = (j: string, o: Partial<JourDisponibilite> = {}): JourDisponibilite => ({ jour: j, prevues: 288, faites: 288, reussites: 288, echecs: 0, duree_mediane_ms: 180, etat: "ok", ...o });
const incident = (o: Partial<Incident> = {}): Incident => ({ debut: "2026-11-20T14:00:00Z", fin: "2026-11-20T14:10:00Z", duree_min: 10, cause: "ne_repond_pas", ...o });
function poser(r: Record<string, Reponse> = {}) { contexte.reponses = { "analytics-sites": { data: [site()] }, "analytics-surveillance": { data: etat() }, "analytics-incidents": { data: [] }, "analytics-disponibilite-jours": { data: [jour("2026-11-29"), jour("2026-11-30"), jour("2026-12-01")] }, ...r }; }
/** Élément, dont le texte est lu avec des espaces ordinaires (les nombres français portent des espaces insécables). */
const q = (sel: string) => { const e = document.querySelector(sel); return e ? Object.assign(e, {}) as Element & { textContent: string | null } : null; };
const t = (sel: string) => document.querySelector(sel)?.textContent?.replace(/[\u202f\u00a0]/g, " ") ?? "";
afterEach(() => { cleanup(); contexte.connecte = true; contexte.reponses = {}; contexte.relectures = 0; contexte.rpc = []; contexte.echecRpc = null; });

describe("disponibilité : diagnostic", () => {
  const codes = (o: Partial<EtatSurveillance>) => diagnostiquerDisponibilite(etat(o), M).map((c) => `${c.niveau}:${c.code}`);
  it("tout va bien : un seul constat, sans action", () => {
    const c = diagnostiquerDisponibilite(etat(), M);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ code: "tout_va_bien", niveau: "conforme", action: null, detail: "Dernière vérification il y a 2 min, réponse en 184 ms." });
  });
  it("chaque état qui empêche la surveillance est nommé, avec quoi faire", () => {
    expect(codes({ etat: "non_demandee" })).toEqual(["verifier:non_demandee"]);
    expect(codes({ etat: "fermee" })).toEqual(["verifier:fermee"]);
    expect(codes({ etat: "preuve_attendue" })).toEqual(["bloquant:preuve_attendue"]);
    expect(codes({ etat: "hors_offre" })).toEqual(["bloquant:hors_offre"]);
    expect(codes({ etat: "en_pause" })).toEqual(["bloquant:en_pause"]);
    for (const e of ["non_demandee", "fermee", "preuve_attendue", "hors_offre", "en_pause"] as const) expect(diagnostiquerDisponibilite(etat({ etat: e }), M)[0]!.action).toBeTruthy();
  });
  it("incident suivi : bloquant ; incident plus observé : on dit qu'on ne sait pas ; échec isolé : à regarder, pas une panne", () => {
    expect(codes({ incident_depuis: "2026-12-01T11:30:00Z", incident_suivi: true, dernier_resultat: "repond_erreur", dernier_code: 503 })).toEqual(["bloquant:incident"]);
    expect(diagnostiquerDisponibilite(etat({ incident_depuis: "2026-12-01T11:30:00Z", incident_suivi: true, dernier_resultat: "repond_erreur", dernier_code: 503 }), M)[0]!.detail).toBe("Depuis 30 min. Le site répond avec une erreur (code 503).");
    expect(codes({ etat: "en_pause", incident_depuis: "2026-12-01T09:00:00Z", incident_suivi: false })).toEqual(["bloquant:en_pause", "verifier:incident_non_suivi"]);
    expect(codes({ dernier_resultat: "ne_repond_pas", dernier_code: null })).toEqual(["verifier:echec_isole"]);
  });
  it("certificat : à regarder à 14 jours, à corriger à 3 jours, expiré", () => {
    expect(joursAvantExpiration("2026-12-15T12:00:00Z", M)).toBe(14); expect(joursAvantExpiration(null, M)).toBeNull();
    expect(codes({ certificat_expire_le: "2026-12-16T12:00:00Z" })).toEqual(["conforme:tout_va_bien"]);
    expect(codes({ certificat_expire_le: "2026-12-15T12:00:00Z" })).toEqual(["verifier:certificat_14j"]);
    expect(codes({ certificat_expire_le: "2026-12-04T12:00:00Z" })).toEqual(["bloquant:certificat_3j"]);
    expect(codes({ certificat_expire_le: "2026-11-30T12:00:00Z" })).toEqual(["bloquant:certificat_expire"]);
  });
  it("couverture faible ou première vérification à venir : dit, sans annoncer de disponibilité", () => {
    expect(codes({ couverture_30j: 3.5, disponibilite_30j: null })).toEqual(["verifier:couverture_faible"]);
    expect(codes({ derniere_sonde_le: null, dernier_resultat: null, derniere_duree_ms: null, sondes_30j: 0, couverture_30j: null, disponibilite_30j: null })).toEqual(["verifier:pas_encore"]);
  });
  it("lecteur : les actions renvoient vers un propriétaire ou un administrateur", () => {
    expect(diagnostiquerDisponibilite(etat({ etat: "non_demandee", peut_gerer: false }), M)[0]!.action).toContain("propriétaire");
  });
  it("jamais « 100 % » s'il y a eu un échec ou si la couverture est incomplète ; « — » si la disponibilité n'est pas annoncée", () => {
    expect(texteDisponibilite({ disponibilite_30j: 100, couverture_30j: 100 })).toBe("100,00 %");
    expect(texteDisponibilite({ disponibilite_30j: 100, couverture_30j: 80 })).toBe("99,99 %");
    expect(texteDisponibilite({ disponibilite_30j: 99.996, couverture_30j: 100 })).toBe("99,99 %");
    expect(texteDisponibilite({ disponibilite_30j: 99.5, couverture_30j: 69.4 })).toBe("99,50 %");
    expect(texteDisponibilite({ disponibilite_30j: null, couverture_30j: 3.5 })).toBe("—");
  });
  it("durées d'incident lisibles", () => {
    expect([0, 10, 59, 60, 135, 1440, 3000].map(dureeIncident)).toEqual(["moins d'une minute", "10 min", "59 min", "1 h 00", "2 h 15", "1 j 0 h", "2 j 2 h"]);
  });
  it("démonstration cohérente : l'incident affiché tombe sur le jour marqué, et l'état n'annonce pas 100 %", () => {
    const jours = joursDisponibiliteDemo(M), inc = incidentsDemo(M), e = surveillanceDemo(M);
    expect(jours).toHaveLength(30);
    expect(jours.filter((j) => j.etat === "incident").map((j) => j.jour)).toEqual([inc[0]!.debut.slice(0, 10)]);
    expect(e.disponibilite_30j).toBeLessThan(100); expect(e.lieu_de_mesure).toBeNull();
    expect(diagnostiquerDisponibilite(e, M)[0]!.code).toBe("tout_va_bien");
  });
});

describe("disponibilité : lectures et gestes", () => {
  const client = (data: unknown, error: { message: string; code?: string } | null = null) => { const appels: [string, unknown][] = []; const c = { rpc: async (n: string, p: unknown) => { appels.push([n, p]); return { data, error }; } } as unknown as ClientRpc; return { c, appels }; };
  it("chaque lecture appelle sa fonction du contrat, avec le site et la période", async () => {
    const a = client([etat()]); expect(await lireSurveillance("site-a", a.c)).toMatchObject({ etat: "active" }); expect(a.appels).toEqual([["ana_surveillance_v1", { p_site: "site-a" }]]);
    const b = client([]); await lireIncidents("site-a", { du: "2026-11-02", au: "2026-12-01" }, b.c); expect(b.appels).toEqual([["ana_incidents_v1", { p_site: "site-a", p_du: "2026-11-02", p_au: "2026-12-01" }]]);
    const c = client([]); await lireDisponibiliteJours("site-a", { du: "2026-11-02", au: "2026-12-01" }, c.c); expect(c.appels[0]![0]).toBe("ana_disponibilite_jours_v1");
    const d = client([{ enregistrement: "n", valeur: "v" }]); expect(await demanderSurveillance("site-a", d.c)).toEqual({ enregistrement: "n", valeur: "v" }); expect(d.appels[0]![0]).toBe("ana_surveillance_demander_v1");
    const e = client(null); await retirerSurveillance("site-a", e.c); expect(e.appels).toEqual([["ana_surveillance_retirer_v1", { p_site: "site-a" }]]);
    expect(await lireSurveillance("site-a", client([]).c)).toBeNull();
  });
  it("fonction absente de la base : erreur « pas encore en service », pas une erreur brute", async () => {
    await expect(lireSurveillance("site-a", client(null, { message: "Could not find the function", code: "PGRST202" }).c)).rejects.toBeInstanceOf(AnalyticsIndisponible);
  });
});

describe("disponibilité : écran", () => {
  it("site surveillé et sain : verdict, quatre tuiles (disponibilité, temps de réponse, couverture, certificat), trente jours, courbe, aucun incident", () => {
    poser();
    render(<VueDisponibilite maintenant={M} />);
    expect(q("[data-verdict]")?.getAttribute("data-verdict")).toBe("tout_va_bien");
    expect(q("[data-verdict-sous]")?.textContent).toBe("exemple-a.test · lieu de mesure précisé à la mise en service");   // aucun lieu annoncé tant qu'il n'est pas confirmé
    expect(t('[data-tuile="disponibilite"]')).toContain("99,98 %"); expect(t('[data-tuile="disponibilite"]')).toContain("Sur 8 614 vérifications faites");
    expect(q('[data-tuile="latence"]')?.textContent).toContain("184 ms");
    expect(t('[data-tuile="couverture"]')).toContain("99,7 %"); expect(t('[data-tuile="couverture"]')).toContain("8 614 faites sur 8 640 prévues, toutes les 5 min");
    expect(q('[data-tuile="certificat"]')?.textContent).toContain("78 jours");
    expect(document.querySelectorAll("[data-jours] li")).toHaveLength(3);
    expect(q("[data-latence]")).toBeTruthy();
    expect(q("[data-aucun-incident]")).toBeTruthy();
    expect(q('[data-action="retirer"]')).toBeTruthy(); expect(q("[data-preuve-bloc]")).toBeNull();
    expect(q('[data-mention="sonde"]')?.textContent).toContain(MENTION_SONDE);
  });

  it("observation partielle : la disponibilité n'est pas annoncée, la couverture l'explique", () => {
    poser({ "analytics-surveillance": { data: etat({ disponibilite_30j: null, couverture_30j: 3.5, sondes_30j: 100, sondes_prevues_30j: 2880 }) } });
    render(<VueDisponibilite maintenant={M} />);
    expect(q('[data-tuile="disponibilite"]')?.textContent).toContain("—"); expect(q('[data-tuile="disponibilite"]')?.textContent).toContain("Non annoncée : observation trop partielle");
    expect(q('[data-tuile="disponibilite"]')?.textContent).not.toContain("%");
    expect(q('[data-tuile="couverture"]')?.textContent).toContain("3,5 %");
    expect(q("[data-verdict]")?.getAttribute("data-verdict")).toBe("couverture_faible");
  });

  it("jours : chaque carré dit son état en toutes lettres (la couleur n'est jamais seule)", () => {
    poser({ "analytics-disponibilite-jours": { data: [jour("2026-11-28", { etat: "non_observe", faites: 0, reussites: 0, duree_mediane_ms: null, prevues: 0 }), jour("2026-11-29", { etat: "partiel", faites: 20, reussites: 20 }), jour("2026-11-30", { etat: "incident", echecs: 3, faites: 243 }), jour("2026-12-01")] } });
    render(<VueDisponibilite maintenant={M} />);
    const cases = [...document.querySelectorAll("[data-jours] li")];
    expect(cases.map((c) => c.getAttribute("data-etat"))).toEqual(["non_observe", "partiel", "incident", "ok"]);
    expect(cases[0]!.textContent).toBe("28 nov. : non observé");
    expect(cases[2]!.textContent).toBe("30 nov. : au moins un échec, 243 vérifications sur 288 prévues, 3 en échec");
  });

  it("incident en cours et suivi : verdict bloquant, dernier incident « En cours » ; résolu : « Résolu » et historique", () => {
    poser({ "analytics-surveillance": { data: etat({ incident_depuis: "2026-12-01T11:30:00Z", incident_suivi: true, dernier_resultat: "ne_repond_pas", dernier_code: null }) }, "analytics-incidents": { data: [incident({ debut: "2026-12-01T11:30:00Z", fin: null, duree_min: 30 }), incident()] } });
    render(<VueDisponibilite maintenant={M} />);
    expect(q("[data-verdict]")?.getAttribute("data-niveau")).toBe("bloquant");
    expect(q("[data-incident-etat]")?.textContent).toBe("En cours");
    expect(q("[data-dernier-incident]")?.textContent).toContain("Interruption depuis 30 min");
    expect(document.querySelectorAll("[data-incidents] li")).toHaveLength(1);
    cleanup();
    poser({ "analytics-incidents": { data: [incident()] } });
    render(<VueDisponibilite maintenant={M} />);
    expect(q("[data-incident-etat]")?.textContent).toBe("Résolu");
    expect(q("[data-dernier-incident]")?.textContent).toContain("Interruption de 10 min");
  });

  it("incident ouvert mais site plus vérifié : « Non observé depuis », pas « En cours »", () => {
    poser({ "analytics-surveillance": { data: etat({ etat: "en_pause", incident_depuis: "2026-12-01T09:00:00Z", incident_suivi: false }) }, "analytics-incidents": { data: [incident({ debut: "2026-12-01T09:00:00Z", fin: null, duree_min: 180 })] } });
    render(<VueDisponibilite maintenant={M} />);
    expect(q("[data-incident-etat]")?.textContent).toBe("Non observé depuis");
    expect(q('[data-constat="incident_non_suivi"]')).toBeTruthy();
    expect(q('[data-action="relancer"]')).toBeTruthy();
  });

  it("non demandée, propriétaire : bouton d'activation, qui appelle la fonction du contrat puis relit", async () => {
    poser({ "analytics-surveillance": { data: etat({ etat: "non_demandee", domaine: null, enregistrement: null, valeur: null, preuve_verifiee_le: null, preuve_vue_le: null, dernier_resultat: null, dernier_code: null, derniere_duree_ms: null, derniere_sonde_le: null, certificat_expire_le: null, disponibilite_30j: null, couverture_30j: null, sondes_30j: 0, sondes_prevues_30j: 0, duree_mediane_ms_30j: null }) }, "analytics-disponibilite-jours": { data: [] } });
    render(<VueDisponibilite maintenant={M} />);
    expect(q("[data-tuile]")).toBeNull(); expect(q("[data-jours]")).toBeNull();           // rien n'est mesuré : aucune tuile, pas de faux zéros
    await act(async () => { fireEvent.click(q('[data-action="demander"]')!); });
    expect(contexte.rpc).toEqual([["ana_surveillance_demander_v1", { p_site: "site-a" }]]);
    expect(contexte.relectures).toBe(3);
  });

  it("preuve attendue : l'enregistrement TXT à publier, nom et valeur copiables", () => {
    poser({ "analytics-surveillance": { data: etat({ etat: "preuve_attendue", preuve_verifiee_le: null, sondes_30j: 0, disponibilite_30j: null, couverture_30j: null, derniere_sonde_le: null, dernier_resultat: null }) } });
    render(<VueDisponibilite maintenant={M} />);
    expect(q('[data-preuve="nom"]')?.textContent).toBe("_oia-surveillance.exemple-a.test");
    expect(q('[data-preuve="valeur"]')?.textContent).toBe("oia-surveillance=" + "a".repeat(32));
    expect(screen.getByRole("button", { name: "Copier nom" })).toBeTruthy(); expect(screen.getByRole("button", { name: "Copier valeur" })).toBeTruthy();
    expect(q("[data-verdict]")?.getAttribute("data-verdict")).toBe("preuve_attendue");
  });

  it("lecteur : tout est lisible, aucun bouton de gestion, et c'est dit", () => {
    poser({ "analytics-surveillance": { data: etat({ peut_gerer: false }) } });
    render(<VueDisponibilite maintenant={M} />);
    expect(q("[data-action]")).toBeNull();
    expect(q("[data-lecture-seule]")?.textContent).toContain("Lecture seule");
    expect(q('[data-tuile="disponibilite"]')).toBeTruthy();
    cleanup();
    poser({ "analytics-surveillance": { data: etat({ etat: "non_demandee", peut_gerer: false, sondes_30j: 0 }) } });
    render(<VueDisponibilite maintenant={M} />);
    expect(q('[data-action="demander"]')).toBeNull(); expect(q("[data-lecture-seule]")).toBeTruthy();
  });

  it("geste refusé par le serveur : le message est affiché, rien n'est prétendu fait", async () => {
    poser(); contexte.echecRpc = new Error("réservé aux propriétaires et administrateurs");
    render(<VueDisponibilite maintenant={M} />);
    await act(async () => { fireEvent.click(q('[data-action="retirer"]')!); });
    expect(q("[data-echec]")?.textContent).toBe("réservé aux propriétaires et administrateurs");
    expect(contexte.relectures).toBe(0);
  });

  it("base sans la surveillance : message clair ; autre erreur : message générique ; chargement ; aucun site", () => {
    poser({ "analytics-surveillance": { error: new AnalyticsIndisponible("x") } });
    render(<VueDisponibilite maintenant={M} />);
    expect(q("[data-erreur]")?.textContent).toBe("La surveillance de disponibilité n'est pas encore en service sur cette base.");
    cleanup(); poser({ "analytics-incidents": { error: new Error("détail technique") } });
    render(<VueDisponibilite maintenant={M} />);
    expect(q("[data-erreur]")?.textContent).toBe("La lecture a échoué. Les autres écrans ne sont pas concernés.");
    cleanup(); poser({ "analytics-surveillance": { isLoading: true } });
    render(<VueDisponibilite maintenant={M} />);
    expect(q("[data-chargement]")).toBeTruthy();
    cleanup(); poser({ "analytics-sites": { data: [] } });
    render(<VueDisponibilite maintenant={M} />);
    expect(q("[data-vide]")).toBeTruthy();
  });

  it("sans connexion : démonstration complète, aucun appel, aucun bouton de gestion actif", () => {
    contexte.connecte = false;
    render(<VueDisponibilite maintenant={M} />);
    expect(q("[data-verdict]")?.getAttribute("data-verdict")).toBe("tout_va_bien");
    expect(document.querySelectorAll("[data-jours] li")).toHaveLength(30);
    expect(document.querySelectorAll('[data-jours] li[data-etat="incident"]')).toHaveLength(1);
    expect(q("[data-incident-etat]")?.textContent).toBe("Résolu");
    expect(q("[data-action]")).toBeNull();
    expect(contexte.rpc).toEqual([]);
  });

  it("courbe de latence : un jour sans mesure coupe la courbe, il ne la fait pas tomber à zéro ; trop peu de points : pas de courbe", () => {
    render(<CourbeLatence jours={[jour("2026-11-27", { duree_mediane_ms: 150 }), jour("2026-11-28", { duree_mediane_ms: 170 }), jour("2026-11-29", { duree_mediane_ms: null, etat: "non_observe" }), jour("2026-11-30", { duree_mediane_ms: 240 }), jour("2026-12-01", { duree_mediane_ms: 180 })]} />);
    expect(document.querySelectorAll("[data-latence] path")).toHaveLength(2);
    expect(document.querySelectorAll("[data-point]")).toHaveLength(4);
    expect(q("[data-latence] figcaption")?.textContent).toBe("27 nov. : 150 ms ; 28 nov. : 170 ms ; 30 nov. : 240 ms ; 1 déc. : 180 ms");
    expect(q("[data-latence] svg")?.getAttribute("aria-label")).toBe("Temps de réponse médian par jour, de 150 à 240 millisecondes");
    cleanup();
    render(<CourbeLatence jours={[jour("2026-12-01")]} />);
    expect(q("[data-latence-vide]")).toBeTruthy();
  });
});

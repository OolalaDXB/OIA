import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

/** Aucune dépendance sous licence contaminante : seules ces licences sont admises. */
const ADMISES = /^(MIT|ISC|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|Unlicense|0BSD)$/;

export const nonResolus = new Set<string>();

function arbre(depuis: string, noms: string[], vus = new Map<string, string>()): Map<string, string> {
  const req = createRequire(join(depuis, "package.json"));
  for (const nom of noms) {
    let dossier: string | null = null;
    try { dossier = dirname(realpathSync(req.resolve(`${nom}/package.json`))); } catch {
      // Manifeste non exporté : on part de l'entrée principale et on remonte jusqu'au manifeste du paquet.
      try {
        let d = dirname(realpathSync(req.resolve(nom)));
        while (d !== dirname(d)) {
          if (existsSync(join(d, "package.json")) && (JSON.parse(readFileSync(join(d, "package.json"), "utf8")) as { name?: string }).name === nom) { dossier = d; break; }
          d = dirname(d);
        }
      } catch { /* introuvable */ }
    }
    if (!dossier) { nonResolus.add(nom); continue; }
    const p = JSON.parse(readFileSync(join(dossier, "package.json"), "utf8")) as { name: string; version: string; license?: string; dependencies?: Record<string, string> };
    const cle = `${p.name}@${p.version}`;
    if (vus.has(cle)) continue;
    vus.set(cle, typeof p.license === "string" ? p.license : "INCONNUE");
    arbre(dossier, Object.keys(p.dependencies ?? {}), vus);
  }
  return vus;
}

describe("licences des dépendances", () => {
  const racine = join(dirname(new URL(import.meta.url).pathname), "..");
  const paquet = JSON.parse(readFileSync(join(racine, "package.json"), "utf8")) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
  it("dépendances d'exécution, arbre complet : toutes sous licence admise", () => {
    const a = arbre(racine, Object.keys(paquet.dependencies));
    console.log(`licences (exécution) : ${[...a].map(([k, v]) => `${k} ${v}`).join(", ")}`);
    expect(a.size).toBeGreaterThanOrEqual(2);
    // Dépendances optionnelles (absentes de l'installation) : les seules admises comme non résolues.
    console.log(`licences, non résolus : ${[...nonResolus].join(", ") || "aucun"}`);
    expect([...nonResolus].filter((n) => !/^(pg-native|pg-cloudflare)$/.test(n))).toEqual([]);
    expect([...a].filter(([, l]) => !ADMISES.test(l))).toEqual([]);
  });
  it("outils de développement directs : sous licence admise", () => {
    const a = arbre(racine, Object.keys(paquet.devDependencies).filter((n) => !n.startsWith("@types/")));
    const directs = Object.keys(paquet.devDependencies).filter((n) => !n.startsWith("@types/"));
    expect([...a].filter(([k, l]) => directs.some((d) => k.startsWith(`${d}@`)) && !ADMISES.test(l))).toEqual([]);
  });
  it("aucune bibliothèque de lecture d'agent utilisateur ni de détection de robots tierce", () => {
    const tout = JSON.stringify({ ...paquet.dependencies, ...paquet.devDependencies });
    expect(tout).not.toMatch(/ua-parser|isbot|device-detector|bowser|detect-browser/);
    expect(existsSync(join(racine, "src/core/agent.ts"))).toBe(true);
  });
});

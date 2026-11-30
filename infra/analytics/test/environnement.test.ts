import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { BIN, postgresDisponible } from "../../../packages/database/test/pg/banc";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

/**
 * Garde d'environnement. En CI, un environnement incomplet doit faire échouer la suite : sans cela,
 * les tests PostgreSQL et navigateur seraient sautés et la suite paraîtrait verte à tort.
 */
describe("environnement de test", () => {
  it.runIf(process.env.OIA_EXIGER_POSTGRES)("PostgreSQL est présent (exigé)", () => {
    expect(postgresDisponible).toBe(true);
  });
  it.runIf(process.env.OIA_PG_ATTENDU)("PostgreSQL est à la version attendue", () => {
    const version = execFileSync(join(BIN!, "postgres"), ["--version"], { encoding: "utf8" });
    console.log(`environnement : ${version.trim()}`);
    expect(version).toMatch(new RegExp(`\\b${process.env.OIA_PG_ATTENDU}\\.`));
  });
  it.runIf(process.env.OIA_EXIGER_NAVIGATEUR)("le navigateur des tests de bout en bout est présent (exigé)", () => {
    expect(() => createRequire(import.meta.url)(process.env.OIA_PLAYWRIGHT ?? "playwright").chromium).not.toThrow();
  });
  it("état de l'environnement, pour le rapport", () => {
    let navigateur = true;
    try { createRequire(import.meta.url)(process.env.OIA_PLAYWRIGHT ?? "playwright"); } catch { navigateur = false; }
    console.log(`environnement : PostgreSQL ${postgresDisponible ? "présent" : "ABSENT"}, navigateur ${navigateur ? "présent" : "ABSENT"}`);
    expect(true).toBe(true);
  });
});

import { transformSync } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const chemin = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));

/** Minifie le script. Rend le code et sa taille compressée. */
export function construire(): { code: string; octets: number; compresse: number } {
  const source = readFileSync(chemin("./oia.js"), "utf8");
  const { code } = transformSync(source, { minify: true, target: "es2018", legalComments: "none" });
  return { code, octets: Buffer.byteLength(code), compresse: gzipSync(code, { level: 9 }).length };
}

if (process.argv[1] === chemin("./construire.ts")) {
  const r = construire();
  mkdirSync(chemin("../../dist"), { recursive: true });
  writeFileSync(chemin("../../dist/oia.js"), r.code);
  console.log(`dist/oia.js : ${r.octets} octets, ${r.compresse} octets compressés`);
}

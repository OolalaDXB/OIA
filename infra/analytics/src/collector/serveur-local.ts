import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { construire } from "../script/construire.js";
import { creerCollecteur, type Depot, type Options } from "./handler.js";

/**
 * Serveur local pour les tests de bout en bout : le collecteur, le script, et des pages de test.
 * L'adresse du visiteur vient de l'en-tête de test `x-test-ip` (jamais utilisé en production).
 */
export async function demarrerServeur(depot: Depot, pages: (hote: string, chemin: string) => string | null, opts: Partial<Options> = {}): Promise<{ url: string; fermer(): Promise<void>; requetes: { methode: string; chemin: string; corps: string }[] }> {
  const requetes: { methode: string; chemin: string; corps: string }[] = [];
  const collecter = creerCollecteur(depot, {
    adresseDe: (req) => req.headers.get("x-test-ip") ?? "203.0.113.7",
    paysDe: (req) => req.headers.get("x-test-pays") ?? "FR",
    relaisDetecte: (req) => Boolean(req.headers.get("via")),
    ...opts,
  });
  const script = construire().code;
  const serveur: Server = createServer(async (req, res) => {
    const morceaux: Buffer[] = [];
    for await (const m of req) morceaux.push(m as Buffer);
    const corps = Buffer.concat(morceaux).toString("utf8");
    const chemin = (req.url ?? "/").split("?")[0]!;
    if (chemin === "/oia.js") { res.writeHead(200, { "content-type": "text/javascript" }).end(script); return; }
    if (chemin === "/e" || chemin === "/diag") {
      requetes.push({ methode: req.method ?? "", chemin, corps });
      const r = await collecter(new Request(`http://local${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, ...(req.method === "POST" ? { body: corps } : {}) }));
      res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
      return;
    }
    const page = pages((req.headers.host ?? "").split(":")[0]!, chemin);
    if (page) { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page); return; }
    res.writeHead(404).end();
  });
  await new Promise<void>((ok) => serveur.listen(0, "127.0.0.1", ok));
  const port = (serveur.address() as AddressInfo).port;
  return { url: `http://127.0.0.1:${port}`, requetes, fermer: () => new Promise((ok) => serveur.close(() => ok())) };
}

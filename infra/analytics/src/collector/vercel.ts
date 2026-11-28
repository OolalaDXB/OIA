import { creerDepotPg } from "./depot-pg.js";
import { creerCollecteur, optionsVercel } from "./handler.js";

/**
 * Branchement du collecteur à une fonction Vercel (signature Web standard). NON DÉPLOYÉ, NON TESTÉ
 * sur Vercel : écrit d'après la documentation. À vérifier au premier déploiement, avec le point
 * /diag, avant toute collecte réelle.
 *
 * Variable d'environnement attendue (projet Vercel, jamais dans le dépôt) :
 *   OIA_ANALYTICS_DATABASE_URL : chaîne de connexion du rôle `ana_collecteur`, par le pooler de
 *   Supabase en mode transaction. Jamais celle d'un rôle plus large, jamais la clé de service.
 */
let collecter: ((req: Request) => Promise<Response>) | null = null;

function pret() {
  if (!collecter) {
    const url = process.env.OIA_ANALYTICS_DATABASE_URL;
    if (!url) throw new Error("OIA_ANALYTICS_DATABASE_URL absente");
    if (/service_role|postgres:/.test(new URL(url).username + ":")) throw new Error("le collecteur refuse de démarrer avec un rôle autre que le sien");
    collecter = creerCollecteur(creerDepotPg({ connectionString: url, ssl: { rejectUnauthorized: true } }), optionsVercel);
  }
  return collecter;
}

/** La route est fixée par la méthode : une réécriture d'adresse côté hébergeur ne change rien. */
const vers = (req: Request, chemin: string) => new Request(new URL(chemin, "https://collecte.invalid"), req);

export const POST = (req: Request) => pret()(vers(req, "/e"));
export const GET = (req: Request) => pret()(vers(req, "/diag"));
export const OPTIONS = (req: Request) => pret()(vers(req, "/e"));

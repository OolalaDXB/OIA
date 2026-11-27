import { fileURLToPath } from "node:url";
import { demarrer, erreur, postgresDisponible, type Banc } from "../../../packages/database/test/pg/banc";

export { erreur, postgresDisponible, type Banc };

const chemin = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
export const MIGRATION = chemin("../sql/0001_analytics.sql");

/** Identités fictives. A et B sont deux clients sans rapport. */
export const U = {
  membreA: "00000000-0000-4000-8000-0000000000a1",
  membreB: "00000000-0000-4000-8000-0000000000b1",
  sansClient: "00000000-0000-4000-8000-0000000000c1",
};
export const humain = (u: string) => ({ role: "authenticated", utilisateur: u });
export const collecteur = { role: "ana_collecteur" };

/**
 * Postgres jetable avec l'émulation Supabase, les vraies migrations `vis` 0001 à 0004 (tenancy)
 * et la migration analytics. Deux clients fictifs, trois sites fictifs.
 */
export function banc(): Banc {
  const b = demarrer();
  b.fichier(chemin("../../../packages/database/test/pg/supabase-emulation.sql"));
  for (const n of ["0001_evidence", "0002_decision_journal", "0003_client_action_log", "0004_auth_identity"]) {
    b.fichier(chemin(`../../visibility/migrations/${n}.sql`));
  }
  b.fichier(MIGRATION);
  b.sql(`
    insert into vis.client (id, display_name, ownership, status, default_repo_action_mode) values
      ('client-a', 'Client A', 'external', 'active', 'lecture'), ('client-b', 'Client B', 'external', 'active', 'lecture');
    insert into vis.site (id, client_id, primary_url, status) values
      ('site-a', 'client-a', 'https://exemple-a.test', 'active'),
      ('site-a2', 'client-a', 'https://exemple-a2.test', 'active'),
      ('site-b', 'client-b', 'https://exemple-b.test', 'active');
    insert into vis.client_member (user_id, client_id, role) values
      ('${U.membreA}', 'client-a', 'owner'), ('${U.membreB}', 'client-b', 'owner');
    insert into analytics.sites (site_id, client_id, cle_publique, domaines, fuseau, mode, consentement_requis, tronquer_ip) values
      ('site-a', 'client-a', 'cleaaaaaaaaaaaaaaaaa', '{exemple-a.test}', 'Europe/Paris', 'avance', false, false),
      ('site-a2', 'client-a', 'clea2aaaaaaaaaaaaaaa', '{exemple-a2.test}', 'Europe/Paris', 'essentiel', true, true),
      ('site-b', 'client-b', 'clebbbbbbbbbbbbbbbbb', '{exemple-b.test}', 'UTC', 'avance', true, false);
  `);
  return b;
}

let compteur = 0;
/** UUID déterministe pour les tests. */
export function uuid(n?: number): string {
  const v = (n ?? ++compteur).toString(16).padStart(12, "0");
  return `00000000-0000-4000-9000-${v}`;
}
export const visiteur = (n: number) => n.toString(16).padStart(32, "0");

export interface Ev {
  cle?: string; id?: string; hote?: string; chemin?: string; type?: number; nom?: string | null; visiteur?: string;
  jour_site?: string; referent_hote?: string | null; utm_source?: string | null; parametre_source?: string | null;
  pays?: string | null; appareil?: string | null; consentement?: boolean; proprietes?: unknown;
}
/** Jour civil d'un site « maintenant », tel que le collecteur le calcule. */
export const jourSite = (b: Banc, site = "site-a") => b.sql(`select (now() at time zone fuseau)::date from analytics.sites where site_id = '${site}'`);

export function ev(b: Banc, e: Ev): Record<string, unknown> {
  return {
    cle: e.cle ?? "cleaaaaaaaaaaaaaaaaa", id: e.id ?? uuid(), hote: e.hote ?? "exemple-a.test", chemin: e.chemin ?? "/",
    type: e.type ?? 1, ...(e.nom ? { nom: e.nom } : {}), visiteur: e.visiteur ?? visiteur(1), jour_site: e.jour_site ?? jourSite(b),
    ...(e.referent_hote ? { referent_hote: e.referent_hote } : {}), ...(e.utm_source ? { utm_source: e.utm_source, parametre_source: e.parametre_source ?? "utm_source" } : {}),
    pays: e.pays ?? "FR", appareil: e.appareil ?? "ordinateur", navigateur: "Firefox", systeme: "Linux",
    ...(e.consentement !== undefined ? { consentement: e.consentement } : {}), ...(e.proprietes ? { proprietes: e.proprietes } : {}),
  };
}
const q = (o: unknown) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;
/** Passe par la porte du collecteur, avec son rôle. */
export const ingerer = (b: Banc, e: Ev) => b.sql(`select analytics.ingerer(${q(ev(b, e))})`, collecteur);
export const ingererBrut = (b: Banc, o: unknown) => b.sql(`select analytics.ingerer(${q(o)})`, collecteur);
export const sqlIngerer = (o: unknown) => `select analytics.ingerer(${q(o)})`;

/**
 * Pose directement des événements datés (scénarios de métriques) : l'ingestion horodate à
 * l'instant présent, un scénario a besoin d'heures choisies. Réservé aux tests du moteur.
 */
export function poser(b: Banc, site: string, lignes: { v: number; a: string; chemin?: string; type?: number; nom?: string; ref?: string; utm?: string; pays?: string; appareil?: string; jour?: string }[], fuseau = "Europe/Paris") {
  const jours = new Set<string>();
  const valeurs = lignes.map((l) => {
    const jour = l.jour ?? `(timestamptz '${l.a}' at time zone '${fuseau}')::date`;
    const j = l.jour ? `'${l.jour}'::date` : jour;
    return `('${uuid()}'::uuid, '${site}', (select client_id from analytics.sites where site_id = '${site}'), timestamptz '${l.a}', ${j}, decode('${visiteur(l.v)}', 'hex'), ${l.type ?? 1}, ${l.nom ? `'${l.nom}'` : "null"}, 'h.test', '${l.chemin ?? "/"}', ${l.ref ? `'${l.ref}'` : "null"}, ${l.utm ? `'utm_source'` : "null"}, ${l.utm ? `'${l.utm}'` : "null"}, '${l.pays ?? "FR"}', '${l.appareil ?? "ordinateur"}', 'Firefox', 'Linux')`;
  });
  const dates = [...new Set(lignes.map((l) => l.a.slice(0, 10)))];
  for (const d of dates) b.sql(`select analytics.creer_partitions(date '${d}' - 1, 3)`);
  b.sql(`insert into analytics.evenement (id, site_id, client_id, recu_le, jour_site, visiteur, type, nom, hote, chemin, referent_hote, parametre_source, utm_source, pays, appareil, navigateur, systeme) values ${valeurs.join(",")}`);
  void jours;
}

/** Connexion Postgres du collecteur de test : par le socket du banc, sous le rôle dédié. */
export function connexionCollecteur(b: Banc): { host: string; port: number; user: string; database: string } {
  b.sql("alter role ana_collecteur login");
  return { host: b.sql("show unix_socket_directories").split(",")[0]!.trim(), port: Number(b.sql("show port")), user: "ana_collecteur", database: "postgres" };
}

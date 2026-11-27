import pg from "pg";
import type { ConfigSite, Ligne } from "../core/evenement.js";
import type { Depot } from "./handler.js";

/**
 * Dépôt Postgres du collecteur. La chaîne de connexion est celle du rôle dédié `ana_collecteur`
 * (variable d'environnement, jamais dans le dépôt) : ce rôle n'a le droit que sur quatre fonctions.
 */
export function creerDepotPg(connexion: pg.PoolConfig): Depot & { fermer(): Promise<void> } {
  const pool = new pg.Pool({ max: 2, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 3_000, statement_timeout: 4_000, ...connexion });
  pool.on("error", () => { /* connexion inactive perdue : la suivante en ouvrira une autre */ });
  return {
    async config(cle) {
      const r = await pool.query<ConfigSite>("select * from analytics.config_site($1)", [cle]);
      return r.rows[0] ?? null;
    },
    async sel(jour) {
      const r = await pool.query<{ s: Buffer }>("select analytics.sel_du_jour($1::date) as s", [jour]);
      return r.rows[0]!.s;
    },
    async ingerer(ligne: Ligne) {
      const r = await pool.query<{ r: string }>("select analytics.ingerer($1::jsonb) as r", [JSON.stringify(ligne)]);
      return r.rows[0]!.r;
    },
    async rejet(siteId, motif) {
      await pool.query("select analytics.compter_rejet($1, $2)", [siteId, motif]);
    },
    fermer: () => pool.end(),
  };
}

# OIA Analytics Engine

Moteur propriétaire de mesure d'audience d'OIA : script du navigateur, collecteur, moteur de sessions et d'agrégats, fonctions de lecture. Aucun code tiers repris, aucune dépendance à un outil d'audience.

**État : construit et testé sur données synthétiques. Rien n'est déployé, rien n'est appliqué en production.**

| Dossier | Contenu |
| --- | --- |
| `sql/0001_analytics.sql` | Schéma `analytics`, ingestion, moteur, surveillance, fonctions de lecture, droits |
| `src/core/` | Logique pure : expurgation, robots, agent utilisateur, identité, règles des modes |
| `src/collector/` | Gestionnaire HTTP du collecteur, accès Postgres sous rôle dédié, serveur local de test |
| `src/script/oia.js` | Script du navigateur (1,3 Ko compressé) |
| `src/import/plausible.ts` | Importateur de l'export CSV de Plausible |
| `test/` | Tests sur Postgres jetable et dans un navigateur |
| `deploy/vercel/` | Branchement du collecteur à Vercel, préparé, non déployé |
| `docs/installation.md` | Ce qu'un projet doit ajouter à son code pour être mesuré |
| `reports/` | Rapports d'exécution |

```bash
pnpm --filter @oia/analytics-engine test
```

```bash
OIA_CHARGE=1 pnpm --filter @oia/analytics-engine exec vitest run test/charge.test.ts
```

Cadrage : `docs/analytics/`. Contrat de lecture : `docs/interface/contrat-donnees-analytics.md`.

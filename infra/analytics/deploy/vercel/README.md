# Déploiement du collecteur sur Vercel

**Non déployé. Aucun projet Vercel n'a été créé.** Ce dossier prépare le déploiement ; chaque étape ci-dessous est un geste de Mickaël, après son accord sur le projet et son plafond de dépense.

## Ce que contient le dossier

| Fichier | Rôle |
| --- | --- |
| `api/collecte.ts` | La fonction : reçoit `POST /e` (événements) et `GET /diag` (diagnostic du chemin réseau) |
| `vercel.json` | Région `fra1` (Francfort), réécritures de `/e` et `/diag`, cache du script |
| `public/oia.js` | Le script, à produire par `pnpm --filter @oia/analytics-engine build:script` puis à copier ici depuis `dist/` |

## Étapes

1. Appliquer la migration `sql/0001_analytics.sql` sur la base, puis activer le rôle du collecteur avec un mot de passe (à faire dans la base, jamais dans le dépôt) :

```sql
alter role ana_collecteur login password '…';
```

2. Créer un projet Vercel dans l'équipe existante, avec ce dossier comme répertoire racine.
3. Y poser une seule variable d'environnement : `OIA_ANALYTICS_DATABASE_URL`, la chaîne de connexion du rôle `ana_collecteur` par le pooler de Supabase (port 6543). La fonction refuse de démarrer avec un autre rôle.
4. Poser un plafond de dépense avec alerte sur le projet, et une règle de limite de débit par adresse sur `/e`.
5. Rattacher le sous-domaine de collecte, **sans proxy intermédiaire** (résolution DNS directe vers Vercel).
6. Avant toute pose du script sur un site, ouvrir `https://COLLECTE/diag` depuis deux réseaux différents : `pays` doit être le bon, `adresse_vue` vrai, `relais` faux.

## Hypothèses à vérifier au premier déploiement

- La signature de fonction (`export const POST = (req: Request) => …`) et la résolution de l'import hors du dossier `api/`.
- Les en-têtes `x-real-ip` et `x-vercel-ip-country`.
- La connexion par le pooler en mode transaction avec le pilote `pg` (pas de requêtes préparées nommées : le dépôt n'en utilise pas).
- La durée de conservation des journaux d'accès de Vercel, qui contiennent des adresses IP ; n'activer aucun export de journaux.

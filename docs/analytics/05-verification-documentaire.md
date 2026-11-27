# OIA Analytics · Livrable 5 : vérification sur documentation officielle

> **Mise à jour du 27 novembre 2026.** La partie Umami ne décrit plus une dépendance : Umami n'est plus déployé (ADR 0002). Les constats sur Plausible et sur l'hébergement restent valables.

Date : 27 novembre 2026.

## Limite de cette vérification

Le réseau de cette session bloque `umami.is`, `plausible.io`, `supabase.com` et `vercel.com`. Les niveaux de preuve ci-dessous en tiennent compte :

| Niveau | Signification |
| --- | --- |
| **Vérifié (source)** | Lu dans le dépôt officiel : code d'Umami (`umami-software/umami`, v3.5.0, commit `dbb8d60`) ou source de sa documentation (`umami-software/docs`, commit `9fef3bc`) ; ou texte intégral de la documentation Supabase par son connecteur |
| **Extrait** | Lu dans un extrait de moteur de recherche d'une page officielle, pas dans la page elle-même. À confirmer |
| **Hypothèse** | Non trouvé ou déduit. À vérifier par un appel réel |

Aucun appel réel aux API n'a été fait. Les commandes pour le faire sont en fin de document.

## 1. Umami

| Sujet | Constat | Niveau |
| --- | --- | --- |
| Licence | MIT. Mention à conserver : `Copyright (c) 2022 Umami Software, Inc. <hello@umami.is>` | Vérifié (source) |
| Version | v3.5.0 (étiquette du 11 novembre 2026) | Vérifié (source) |
| Prérequis | Node 20.19 ou plus (22 recommandé). PostgreSQL seulement, 12.14 au minimum. MySQL retiré en v3 | Vérifié (source) |
| Authentification auto-hébergée | Clés d'API (méthode recommandée, Réglages › API keys) ou `POST /api/auth/login`. En-tête `Authorization: Bearer …` | Vérifié (source) |
| Total d'un site | `GET /api/websites/{id}/stats` → `pageviews`, `visitors`, `visits`, `bounces`, `totaltime` | Vérifié (source) |
| Par référent, par page d'entrée | `GET /api/websites/{id}/metrics/expanded?type=domain` ou `type=entry` → par valeur : `pageviews`, `visitors`, `visits`. `type=referrer` et `type=domain` existent tous deux | Vérifié (source) |
| Granularité | Série `GET …/pageviews?unit=day&timezone=…`. Bornes `startAt` / `endAt` en millisecondes | Vérifié (source) |
| Jour × référent en un appel | Pas trouvé. D'où un appel par jour et par dimension : 3 appels par site et par jour | Hypothèse |
| Limite de débit auto-hébergé | Aucune documentée (50 appels par 15 secondes ne concerne qu'Umami Cloud). Aucune plage maximale | Vérifié (source) pour l'absence |
| Limite de lignes | `limit` par défaut à 500 sur les métriques (dans le code, non documenté) : paginer | Vérifié (source) |
| Création d'un site | `POST /api/websites` `{name, domain}` → objet dont l'`id` est le `data-website-id` du script | Vérifié (source) |
| Vérifier que le script remonte | `GET …/active` (visiteurs en cours) et `/stats` sur les dernières 24 h | Vérifié (source) pour l'existence |
| Identifiants par défaut | `admin` / `umami`. Depuis v3.5.0, le changement du mot de passe est imposé à la première connexion | Vérifié (source) |
| Script | `script.js`, attribut `data-website-id` ; `data-domains` limite la collecte aux domaines voulus. Renommage par `TRACKER_SCRIPT_NAME` et `COLLECT_API_ENDPOINT` | Vérifié (source) |
| Cookies | « Umami's web tracker does not use cookies » | Vérifié (source) |
| Adresse IP | Sert au calcul d'un identifiant de session haché (site, IP, agent, sel tournant), « is not stored ». Aucune colonne IP dans le schéma. Rotation du sel réglable (`SALT_ROTATION`) | Vérifié (source) |
| Géolocalisation | Par les en-têtes de Vercel (pays, région, ville), sans base tierce | Vérifié (source) |
| Vercel et Supabase | `DATABASE_URL` par le pooler (port 6543, `?pgbouncer=true&connection_limit=1`), `DIRECT_DATABASE_URL` (port 5432) pour les migrations, `APP_SECRET` obligatoire. Migrations exécutées pendant le build | Vérifié (source) |
| Schéma non public (`?schema=umami`) | Non documenté. Prévu dans le code (`src/lib/prisma.ts`). Comportement à travers le pooler non testé | Hypothèse |
| Référents IA | Umami stocke le domaine référent. Canal `llm` intégré, liste codée en dur : `chatgpt.com`, `claude.ai`, `copilot.microsoft.com`, `gemini.google.com`, `meta.ai`, `perplexity.ai` | Vérifié (source) |
| Référents exclus | Les métriques de référents excluent les référents vides et le site lui-même | Vérifié (source) |

## 2. Plausible

| Sujet | Constat | Niveau |
| --- | --- | --- |
| API Stats | Version 2, `/api/v2/query`, requête JSON. La v1 est « legacy » | Extrait |
| **Disponibilité selon l'offre** | **Réservée à l'offre Business (et Enterprise), et à l'essai de 30 jours. Absente de Starter et Growth** | Extrait |
| Limite | 600 appels par heure. Par clé selon une page, par équipe selon une autre : compter par équipe | Extrait, contradictoire |
| Requête | `site_id`, `metrics` (`visitors`, `visits`, `pageviews`…), `date_range`, `dimensions`, `filters`, `pagination` (10 000 lignes par défaut) | Extrait |
| Dimensions utiles | `time:day`, `visit:source` (nom normalisé), `visit:referrer` (référent brut), `visit:entry_page`, `visit:channel` | Extrait |
| Jour × source en une requête | Non interdit par la seule restriction documentée, mais aucun exemple lu | Hypothèse |
| Plage personnalisée | Format `["AAAA-MM-JJ","AAAA-MM-JJ"]` | Hypothèse |
| Fuseau | Celui du site, réglé chez Plausible | Extrait |
| Canal IA | Canal « AI Assistants » intégré depuis juin 2026 | Extrait |
| Export complet | Réglages du site › Imports & Exports › Export. Envoyé par courriel, téléchargeable 24 h. **N'inclut pas les données elles-mêmes importées** (par exemple depuis Google Analytics) | Extrait |
| Fichiers de l'export | `imported_visitors`, `imported_sources`, `imported_pages`, `imported_entry_pages`, `imported_exit_pages`, `imported_locations`, `imported_devices`, `imported_browsers`, `imported_operating_systems`, `imported_custom_events` | Extrait (page de l'import CSV) |
| Colonnes | `imported_visitors` : `date, visitors, pageviews, bounces, visits, visit_duration`. `imported_sources` : `date, source, referrer, utm_*, pageviews, visitors, visits, visit_duration, bounces` | Extrait |
| Colonnes de `imported_entry_pages` | `date, entry_page, visitors, entrances…` | Hypothèse |
| Granularité de l'export | Quotidienne (colonne `date`) | Hypothèse forte |
| Export selon l'offre | Toutes les offres | Hypothèse |
| Export du tableau de bord | Autre export : agrégé sur la période choisie, plafonné en lignes. Inutilisable pour un historique quotidien | Extrait |
| Liste des sites | API Sites réservée à Enterprise ; la lecture fonctionnerait avec une clé Stats | Extrait |

**Conséquence pour le plan.** Si l'abonnement Plausible actuel n'est pas Business, l'adaptateur `plausible_api` n'a pas d'accès, et y remédier serait une dépense : à ne pas engager. Repli sans coût : des exports CSV réguliers jusqu'à la bascule de chaque site (l'import est idempotent, donc réimporter un export plus récent ne crée aucun doublon). **Question à Mickaël : quelle est l'offre Plausible actuelle ?**

## 3. Hébergement

| Sujet | Constat | Niveau |
| --- | --- | --- |
| Supabase, projet supplémentaire | Micro : 0,01344 $ l'heure, environ 10 $ par mois. Un seul crédit de 10 $ par organisation. Pas d'instance Nano ni de mise en veille sur une offre payante | Vérifié (source) |
| Supabase, quotas | Disque 8 Go par projet puis 0,125 $ le Go ; trafic sortant 250 Go mutualisés puis 0,09 $ le Go | Vérifié (source) |
| Supabase, connexions | Micro : 60 connexions, 200 clients par le pooler | Vérifié (source) |
| Supabase, schémas | Seul `public` est exposé à l'API de données par défaut | Vérifié (source) |
| Supabase, région UE | Francfort (`eu-central-1`) : le projet OIA y est déjà | Vérifié (lecture de l'organisation) |
| Vercel Pro, projet supplémentaire | Pas de frais par projet | Extrait |
| Vercel Pro, région | Fonctions épinglables en UE (`"regions": ["fra1"]`) | Extrait, syntaxe confirmée par le connecteur de documentation |
| Vercel Pro, coût à l'usage | Chaque page vue = une requête et une invocation de fonction. Tarifs relevés : 2 $ par million de requêtes, 0,60 $ par million d'invocations, temps de calcul facturé hors attente. Les quotas inclus dans Pro sont donnés de façon contradictoire selon les pages | Extrait, contradictoire |

**Coût Vercel : estimation, non vérifiée.** Pour 100 000 pages vues par mois, l'ordre de grandeur est inférieur à 1 $ avant quotas inclus. Ce n'est pas une dépense fixe, mais c'est un usage facturable au-delà des quotas de l'offre Pro : à lire sur la page tarifaire de Vercel et à surveiller dans le tableau d'usage le premier mois.

## 4. Jeu initial de règles `ai_referrers`

| Motif | Moteur | Niveau |
| --- | --- | --- |
| `chatgpt.com` | `chatgpt` | Vérifié (liste d'Umami) |
| `perplexity.ai` | `perplexity` | Vérifié (liste d'Umami) |
| `gemini.google.com` | `gemini` | Vérifié (liste d'Umami) |
| `copilot.microsoft.com` | `copilot` | Vérifié (liste d'Umami) |
| `claude.ai` | `claude` | Vérifié (liste d'Umami) |
| `meta.ai` | `meta-ai` | Vérifié (liste d'Umami) |
| `chat.openai.com` (ancien domaine) | `chatgpt` | Hypothèse |
| `chat.mistral.ai` | `mistral` | Hypothèse |
| `grok.com`, `chat.deepseek.com` | `grok`, `deepseek` | Hypothèse |
| Libellés de source Plausible (`chatgpt`, `perplexity`…) | selon le libellé | Hypothèse : à relever dans le premier export réel |

Les règles en hypothèse ne sont pas semées d'office : elles sont proposées, puis ajoutées par `ana_classer_referent` une fois observées dans les données ou confirmées.

## 5. Commandes à lancer hors sandbox

À lancer en local. Les secrets restent dans l'environnement du terminal, jamais dans un fichier du dépôt. Chaque commande lit seulement.

```bash
curl -s -H "Authorization: Bearer $OIA_ANALYTICS_API_KEY" "$OIA_ANALYTICS_URL/api/websites"
```

```bash
curl -s -H "Authorization: Bearer $OIA_ANALYTICS_API_KEY" "$OIA_ANALYTICS_URL/api/websites/$UMAMI_WEBSITE_ID/metrics/expanded?type=domain&startAt=$(date -d 'yesterday 00:00' +%s)000&endAt=$(date -d 'today 00:00' +%s)000"
```

```bash
curl -s -X POST https://plausible.io/api/v2/query -H "Authorization: Bearer $PLAUSIBLE_API_KEY" -H "Content-Type: application/json" -d "{\"site_id\":\"$PLAUSIBLE_SITE\",\"metrics\":[\"visitors\",\"visits\",\"pageviews\"],\"date_range\":\"7d\",\"dimensions\":[\"time:day\",\"visit:source\"]}"
```

```bash
unzip -l "$EXPORT_PLAUSIBLE_ZIP" && unzip -p "$EXPORT_PLAUSIBLE_ZIP" 'imported_entry_pages*.csv' | head -3
```

La troisième commande tranche trois hypothèses d'un coup : accès selon l'offre (une erreur 401 ou 402 dit que l'offre ne l'inclut pas), requête jour × source, forme de la réponse. La quatrième donne la liste réelle des fichiers et les colonnes des pages d'entrée. Les réponses, une fois anonymisées, deviennent les fixtures des tests.

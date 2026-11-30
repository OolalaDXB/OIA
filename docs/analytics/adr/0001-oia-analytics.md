# ADR 0001 · OIA Analytics et son branchement à Visibility

- Statut : **abandonné** le 27 novembre 2026 (décision de Mickaël : pas de fork d'Umami). Remplacé par l'ADR 0002
- Date : 27 novembre 2026
- Une décision reste ouverte et n'est pas tranchée ici : la base de données d'Umami (section 4)

## 1. Contexte

Visibility mesure les mentions et citations d'une marque dans les réponses des assistants IA. Rien ne mesure le trafic réel des sites. Il faut un outil d'audience sans cookies, sans plafond de sites, hébergé en UE, et le moyen de lire ses chiffres, ainsi que ceux de Plausible pendant la transition, à côté des mesures de Visibility.

Décisions déjà prises par Mickaël, non rediscutées : fork d'Umami (MIT) dans un dépôt séparé ; Vercel Pro et Supabase Pro existants ; le cockpit lit par des connecteurs, jamais dans la base d'Umami ; aucune configuration de site dans le code ; aucun secret dans le dépôt.

## 2. Architecture retenue

```
Sites des clients ──script──▶ OIA Analytics (fork d'Umami, Vercel, région fra1)
                                   │ événements bruts
                                   ▼
                              Base d'Umami (Postgres Supabase, UE)   ← décision ouverte : où

Plausible (transition) ──API Stats──┐
Export CSV Plausible ──fichiers─────┤
OIA Analytics ──API d'Umami─────────┤
                                    ▼
                    @oia/analytics (packages/analytics)
                    interface AnalyticsSource, 3 adaptateurs
                                    │ agrégats quotidiens, avec provenance
                                    ▼
              Base OIA : schéma analytics (sites, daily, ai_referrers), RLS par client
                                    │ vues public.*_v1 (security_invoker)
                                    ▼
              Cockpit : Résultats › Trafic IA, à côté des mentions de Visibility
```

1. **OIA Analytics** est un service à part : dépôt séparé (fork d'Umami v3.5.0, licence et mention de copyright conservées), projet Vercel séparé, fonctions épinglées en UE (`fra1`). OIA ne contient aucun code d'Umami.
2. **Les modifications du fork sont réduites au minimum** (configuration, nom, région). Tout ce qui est propre à OIA (classification des référents, multi-tenant, croisement) vit côté OIA. Raison : chaque écart avec l'amont rend les mises à jour de sécurité d'Umami plus coûteuses.
3. **Seul le worker parle à Umami**, par son API et une clé d'API d'un compte dédié. Le navigateur ne parle jamais à Umami ; le cockpit ne lit que des vues de la base OIA.
4. **Côté OIA, des agrégats quotidiens seulement**, dans un schéma `analytics` qui réutilise la tenancy de Visibility (`vis.client`, `vis.client_member`, `vis.site`).
5. **Provenance obligatoire** sur chaque ligne ; toutes les provenances sont conservées ; une seule est retenue par site et par jour (règle dans le livrable 3). Jamais d'addition entre sources.
6. **Classification des référents en SQL, à la lecture**, à partir d'une table versionnée : corriger une règle reclasse l'historique sans réimport ni déploiement. La liste « LLM » codée en dur dans Umami n'est pas utilisée : elle ne se modifie qu'en redéployant, et ne s'appliquerait pas aux données Plausible.
7. **Synchronisation quotidienne par GitHub Actions**, sur le modèle du moteur Visibility (gratuit sur dépôt public, secrets du dépôt, journaux sans donnée sensible). Chaque passage relit les trois derniers jours, pour absorber un passage manqué.
8. **Ajout d'un site** : un geste dans les Réglages du site appelle une fonction de contrat ; une fonction Edge de Supabase (incluse dans l'offre Pro, clé d'API d'Umami en secret) crée le site chez Umami, range son identifiant dans `analytics.sites` et rend l'extrait de script. La même fonction vérifie ensuite que des événements arrivent. Raison du choix : la file du moteur ne passe que toutes les 10 minutes, ce qui ne tient pas le critère « mesuré en moins de 10 minutes ».
9. **Écran croisé** : deux séries côte à côte par moteur (mentions et citations de Visibility ; visites d'Analytics), sans score fusionné, sans vocabulaire de causalité, avec la mention que le trafic IA mesuré est un plancher.

## 3. Alternatives écartées

| Alternative | Raison de l'écart |
| --- | --- |
| Lire la base d'Umami depuis le cockpit (vues SQL sur ses tables) | Interdit par le mandat. Couplerait le cockpit au schéma interne d'Umami, qui change à chaque version, et exposerait des données de session à la RLS d'OIA |
| Fusionner le code d'Umami dans le monorepo OIA | Interdit par le mandat. Mélangerait deux licences d'usage, deux chaînes de build, et rendrait le suivi de l'amont impraticable |
| Ajouter le multi-tenant et la classification IA dans le fork | Écart durable avec l'amont. La tenancy existe déjà dans OIA |
| Utiliser le canal « llm » intégré d'Umami | Liste codée en dur (6 domaines), non versionnée, inapplicable à Plausible |
| Classer les référents au moment de l'import | Une règle corrigée n'atteindrait pas l'historique sans réimport |
| Une colonne par dimension croisée (référent × page d'entrée) | Aucune source ne fournit ce croisement dans son export courant |
| Garder Plausible seul | Plafond de sites et de volume selon l'offre ; l'API Stats est réservée à l'offre Business (livrable 5) |
| Synchroniser par Vercel Cron ou `pg_cron` | Possible, mais un second mécanisme planifié à surveiller. GitHub Actions est déjà en place, visible et gratuit |
| Additionner Plausible et OIA Analytics pendant le recouvrement | Double comptage certain. Interdit par le mandat |

## 4. Décision ouverte : la base d'Umami

Constat lu dans l'organisation Supabase : offre Pro, 4 projets (OIA à Francfort, trois autres à Zurich). La base OIA pèse 36 Mo et tourne sur la plus petite taille payante (60 connexions).

| | Option A : nouveau projet dédié | Option B : schéma `umami` dans un projet existant |
| --- | --- | --- |
| Coût | **Environ 10 $ par mois, soit environ 120 $ par an** : une instance Micro à 0,01344 $ l'heure. Le crédit de 10 $ inclus dans l'offre Pro est déjà consommé par un projet existant | **0 $** de calcul supplémentaire |
| Disque | 8 Go inclus pour ce projet, puis 0,125 $ par Go et par mois | Pris sur les 8 Go du projet hôte, même tarif au-delà |
| Trafic sortant, autres quotas | Mutualisés au niveau de l'organisation (250 Go inclus) | Identique |
| Mise en veille pour économiser | Impossible sur une offre payante : le coût court tant que le projet existe | Sans objet |
| Isolation | Complète : charge, connexions, sauvegardes, migrations | Partagée : la collecte consomme les connexions du projet hôte (60 directes, 200 par le pooler) |
| Migrations d'Umami | Dans leur propre base | Exécutées à chaque build Vercel (`prisma migrate deploy`) dans une base qui contient d'autres données. Atténuation : rôle Postgres dédié, limité au schéma `umami` |
| Risque technique | Configuration documentée par Umami pour Supabase | Schéma non public **non documenté** par Umami. Le code le prévoit (`?schema=` lu dans `src/lib/prisma.ts`), mais non testé ici, en particulier le `SET search_path` à travers le pooler en mode transaction |
| Cohérence avec les décisions passées | Contredit la note du 7 novembre 2026 (« il n'y aura pas de projet Supabase séparé »), écrite pour OIA et non pour un service tiers | Contredit « la base OIA est réservée à OIA » si le projet hôte est OIA |
| Exposition | Aucune table d'Umami dans un projet doté d'une API de données ouverte au cockpit | Le schéma `umami` n'est pas exposé par défaut ; à garder hors des « schémas exposés » |
| Réversibilité | Suppression du projet | Passage à A par `pg_dump` du schéma, à tout moment |

Source des prix : documentation Supabase (pages « compute », « billing FAQ », « billing on Supabase »), lue le 27 novembre 2026. La page tarifaire publique n'a pas pu être ouverte depuis cette session : **à confirmer sur supabase.com/pricing avant d'engager la dépense**.

Recommandation, à titre d'avis : **option A**. Dix dollars par mois achètent l'absence des deux hypothèses techniques de B et gardent Umami « service à part » jusque dans sa base. Si la priorité est le coût nul, B est défendable à condition de la valider d'abord par un essai sans engagement (rôle dédié, schéma `umami`, un build), réversible vers A.

**Rien n'est créé tant que Mickaël n'a pas choisi.**

## 5. Conséquences

- Un nouveau dépôt, un nouveau projet Vercel, et selon la décision un nouveau projet Supabase.
- Une migration côté OIA (`0025_analytics.sql`), appliquée par Mickaël selon la procédure habituelle.
- Les chiffres du cockpit ont au plus un jour de retard (agrégats quotidiens). Le temps réel reste dans l'interface d'Umami.
- La conformité repose sur la configuration d'Umami (pas de cookies, IP non stockée) et sur la région : à vérifier au déploiement, puis à chaque montée de version du fork.
- Le fork doit suivre l'amont : prévoir une revue des versions d'Umami, au moins pour les correctifs de sécurité.

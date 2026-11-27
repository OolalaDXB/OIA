# OIA Analytics · Livrable 1 : inventaire de l'existant et points de branchement

Date : 27 novembre 2026. Lecture seule du dépôt et de la base OIA (aucune écriture).

## 1. Ce qui existe déjà

### Base de données (projet Supabase « OIA », `eu-central-1` Francfort, Postgres 17, 36 Mo)

| Élément | Où | Rôle pour Analytics |
| --- | --- | --- |
| Schéma `vis` | `infra/visibility/migrations/0001` à `0006`, puis `packages/database/supabase/migrations/0012` à `0024` | Tables métier de Visibility. Non exposé à l'interface |
| Schéma `vis_ui` | `packages/database/supabase/migrations/0006` et suivantes | Tables et fonctions propres à l'interface |
| Vues `public.vis_*_v1/v2/v3` | mêmes migrations | Seul contrat lu par le cockpit, en `security_invoker` (la RLS de l'appelant s'applique) |
| `vis.client`, `vis.client_member` | `0001_evidence.sql`, `0004_auth_identity.sql` | **Tenancy existante** : un client, ses membres (`owner`, `approver`, `viewer`), `user_id = auth.uid()::text` |
| `vis.site` | `0001_evidence.sql` | Site (`id` en kebab-case, `client_id`, `primary_url`, `additional_urls`). 6 sites, 7 clients en base aujourd'hui |
| `vis.subject`, `vis.subject_site` | idem | Le « sujet » mesuré (la marque) et ses sites |
| `vis.evidence.engine` | idem | Identifiant du moteur de chaque réponse. Valeurs présentes en base : `chatgpt`, `claude`, `gemini`, `grok`, `mistral`, `perplexity` |
| `vis_ui.domaine()`, `vis_ui.dans_domaine()` | `0006_visibility_vues.sql` | Normalisation d'hôte (minuscules, sans `www.`) et test de sous-domaine : réutilisables telles quelles pour classer un référent |
| `vis.demande` et fonctions `vis_moteur_*` | `0006_pilotage.sql`, `0011` | File de travail du moteur, déjà utilisée pour `SITE_ADD`, `HYGIENE`, `AUDIT_IA`, etc. |
| Extensions `pg_cron`, `pg_net`, `pgmq`, `vault` | présentes dans la base | Disponibles, non nécessaires au plan proposé |

Aucune table, vue ni fichier ne traite aujourd'hui du trafic web : la seule trace de « Plausible » est le contrôle manuel A03 de `infra/visibility/verification/a-acces.yaml` (« outil d'audience en place »).

### Mesures de Visibility disponibles pour le croisement

| Vue | Grain | Utile pour P3 |
| --- | --- | --- |
| `vis_reponses_v1` | une ligne par réponse : `subject_id`, `moteur`, `jour`, `marque_citee`, `nb_citations` | **Mentions** par moteur et par jour (`marque_citee = true`) |
| `vis_citations_v1` | par fenêtre, moteur, URL citée, avec `categorie = 'marque'`, `premier_jour`, `dernier_jour` | **Citations** du site par moteur |
| `vis_apercu_v1` | par fenêtre et moteur : présence, part de voix, citation de la marque | Indicateurs déjà affichés |
| `vis_efficacite_mesures_v3` | une ligne par audit IA mensuel, `moteurs` en JSON | Mesure mensuelle récurrente |
| `vis_sujets_v1` | sujet, client, rôle de l'appelant, domaines de la marque | Rattachement site ↔ sujet |

Limite à connaître : Visibility mesure par **fenêtres** (quelques jours) et par audit mensuel, pas en continu. Le trafic, lui, est quotidien. L'écran croisé doit donc aligner les deux sur une période choisie, sans interpoler les jours non mesurés par Visibility.

### Moteurs suivis

- Cockpit (`prototypes/oia-prototype/src/data/visibility.ts`) : ChatGPT, Claude, Gemini, Perplexity, Mistral (Le Chat). Grok a été retiré (test `visibility-sans-grok.test.tsx`), mais des preuves `grok` subsistent en base.
- Copilot n'est **pas** mesuré par Visibility. Il peut apparaître côté trafic : l'écran croisé affichera alors des visites sans mentions, avec la mention « non mesuré par Visibility ».

### Cockpit (`prototypes/oia-prototype`, TanStack Start, synchronisé avec Lovable)

| Élément | Fichier | Rôle |
| --- | --- | --- |
| Routage des onglets | `src/routes/visibility.$onglet.tsx`, table `vuesVisibility` dans `src/components/oia/visibility-vues.tsx` | Un onglet = une entrée dans une table |
| Navigation du site | `entreesSite` dans `src/components/oia/visibility.tsx` : Vue d'ensemble, Plan d'action, **Résultats** (10 sous-onglets), Études, Réglages | Emplacement naturel de l'écran croisé : un sous-onglet de « Résultats » |
| Adaptateurs de données | `src/lib/donnees/visibility-*.ts`, lecture par `lireVueVisibilityBrute` (`visibility-reel.ts`), pages de 500 lignes, cache par compte | Modèle à suivre pour un adaptateur `visibility-trafic.ts` |
| États d'écran | `EtatEcran`, `SourcesProvider` | Chargement, vide, erreur, accès refusé |
| Graphiques | `src/components/oia/graphiques.tsx` (`couleurSerie`, `BarreColoree`), `Courbe` dans `mesure.tsx`, jetons `--chart-1` à `--chart-5`, `--module-visibility` | Direction visuelle à respecter |
| Écran le plus proche | `visibility-efficacite.tsx` (indicateurs Google et Bing jour par jour, point de départ et aujourd'hui) | Gabarit pour l'écran croisé |

Règles du cockpit qui contraignent le travail (`prototypes/oia-prototype/AGENTS.md`) :

- Le schéma Supabase ne se modifie pas depuis le cockpit. Les migrations vivent dans `packages/database/supabase/migrations/` et sont appliquées par Mickaël selon la procédure de la 0008 (sauvegarde, répétition terminée par `rollback`, puis application).
- Le cockpit lit seulement des vues de contrat et n'appelle que des fonctions de contrat, avec la session de l'utilisateur. Jamais de clé de service dans le navigateur.
- Un compte connecté ne voit jamais de donnée fictive. Une absence s'affiche « Non mesurable » avec sa raison, jamais 0.
- Pas de réécriture d'historique git (Lovable).

### Exécution planifiée et tests

| Élément | Fichier | Rôle |
| --- | --- | --- |
| Moteur Visibility | `.github/workflows/visibility-moteur.yml` (toutes les 10 minutes et chaque heure), `infra/visibility/src/engine/run.ts` | Modèle pour la synchronisation quotidienne : GitHub Actions, secrets du dépôt, clé de service, journaux sans donnée sensible. Gratuit sur un dépôt public |
| Client externe gratuit | `infra/visibility/src/hygiene/gsc.ts` et `bing.ts` | Modèle d'adaptateur : `fetch` injecté, donc testable sans réseau |
| Postgres jetable | `packages/database/test/pg/banc.ts` | Banc existant pour les tests de RLS et de migrations (`visibility-pilotage.test.ts` teste déjà l'isolation entre clients) |
| Garde anti-codage en dur | `infra/visibility/test/no-hardcoded-subjects.test.ts` | À étendre au paquet Analytics |

## 2. Points de branchement retenus

| Besoin du mandat | Branchement |
| --- | --- |
| Tenancy et RLS | Réutiliser `vis.client` et `vis.client_member`. Pas de second modèle de comptes |
| Identité du site | `analytics.sites.site_id` référence `vis.site(id)` : un site Analytics est un site Visibility |
| Moteur IA | Mêmes identifiants que `vis.evidence.engine` (`chatgpt`, `claude`, `gemini`, `perplexity`, `mistral`), plus ceux que Visibility ne mesure pas (`copilot`, etc.) |
| Classification | `vis_ui.dans_domaine()` pour le rapprochement domaine ↔ moteur |
| Contrat cockpit | Nouvelles vues `public.ana_*_v1` en `security_invoker`, sur le modèle des `vis_*` |
| Synchronisation quotidienne | Nouveau workflow GitHub Actions `analytics-sync.yml`, même modèle que le moteur |
| Code des connecteurs | Nouveau paquet `packages/analytics` (`@oia/analytics`), tests Vitest |
| Ajout d'un site | Fonction de contrat `ana_demander_site` appelée depuis les Réglages du site ; la création côté Umami est faite par le worker (le navigateur ne parle jamais à Umami) |
| Écran croisé | Sous-onglet « Trafic IA » dans « Résultats », gabarit `visibility-efficacite.tsx` |

## 3. Écarts entre le mandat et l'environnement de cette session

| Sujet | Mandat | Constat | Conséquence |
| --- | --- | --- | --- |
| Branche | Commits directs sur `main` | Cette session n'a le droit de pousser que sur `claude/oia-analytics-visibility-flmw7u` | Les livrables sont sur cette branche. À fusionner par Mickaël, ou autorisation explicite à donner |
| Repo séparé pour le fork | Fork d'Umami dans un repo distinct | L'accès GitHub de la session est limité à `oolaladxb/oia` | Le fork doit être créé par Mickaël (un clic sur GitHub), puis ajouté à la session |
| Base « OIA » | Option « schéma séparé dans un projet existant » | `packages/database/supabase/migrations/README.md` : la base OIA est « réservée à OIA » depuis le 7 novembre 2026, « il n'y aura pas de projet Supabase séparé » | Décision antérieure à relire au moment de trancher (voir l'ADR) |
| Schéma du cockpit | Créer trois tables | Les migrations ne sont jamais appliquées par un agent | La migration est proposée et testée sur Postgres jetable ; l'application reste un geste de Mickaël |

# OIA Analytics · Livrable 6 : plan P1, P2, P3

> **Remplacé le 27 novembre 2026.** Ce document décrit le premier cadrage (fork d'Umami), abandonné. Voir `adr/0002-moteur-proprietaire.md`, `08-metriques-et-donnees.md` et `10-parite-et-plan.md`. Conservé pour la définition de `ai_referrers` et l'historique des décisions.

Date : 27 novembre 2026. Les charges sont des estimations en jours de travail d'agent, relecture comprise, hors délais de validation. Elles sont indicatives : aucune n'a de précédent mesuré sur ce chantier.

## Préalables (gestes de Mickaël, aucun n'est fait)

| # | Geste | Coût | Bloque |
| --- | --- | --- | --- |
| 0.1 | Trancher la base d'Umami (ADR, section 4) | 0 $ ou environ 10 $ par mois | P1 |
| 0.2 | Créer le fork d'Umami sur GitHub (dépôt séparé) et l'ouvrir à la session | 0 $ | P1 |
| 0.3 | Dire si les commits vont sur `main` : la session actuelle ne peut pousser que sur `claude/oia-analytics-visibility-flmw7u` | 0 $ | organisation |
| 0.4 | Indiquer l'offre Plausible actuelle (Business ou non) | 0 $ | P2 |
| 0.5 | Choisir le site pilote et le sous-domaine du service (par exemple un sous-domaine d'un domaine déjà possédé) | 0 $ | P1 |

## P1 : OIA Analytics opérationnel (environ 5 jours)

| Étape | Contenu | Charge | Fin vérifiable |
| --- | --- | --- | --- |
| 1.1 | Déploiement du fork : projet Vercel, région `fra1`, variables (`DATABASE_URL`, `DIRECT_DATABASE_URL`, `APP_SECRET`), mot de passe administrateur changé, compte et clé d'API dédiés au worker, inscription publique fermée | 0,5 j et 30 min de Mickaël | Connexion avec les identifiants par défaut refusée ; une page de test remonte un événement ; aucun cookie posé (vérifié au navigateur) |
| 1.2 | Migration `0025_analytics.sql` et tests RLS sur Postgres jetable | 1 j | Les 9 tests du livrable 3 passent ; application par Mickaël |
| 1.3 | Paquet `@oia/analytics` : interface, adaptateur Umami, normalisation, classification, priorité, tests Vitest | 1,5 j | Tests verts sans réseau ; commande de lecture réelle fournie |
| 1.4 | Ajout d'un site en une étape : fonction de contrat, fonction Edge (création chez Umami, extrait de script, vérification automatique), écran dans les Réglages du site | 1,5 j | Un site ajouté depuis le cockpit passe à « vérifié » sans toucher au code |
| 1.5 | Synchronisation quotidienne : workflow GitHub Actions, relecture des 3 derniers jours, journal sans donnée sensible | 0,5 j | Deux passages consécutifs donnent les mêmes lignes |

## P2 : Plausible (environ 2,5 jours)

| Étape | Contenu | Charge | Fin vérifiable |
| --- | --- | --- | --- |
| 2.1 | Import CSV de l'historique, idempotent, avec aperçu avant écriture | 1 j | Importer deux fois le même export ne change rien ; l'historique s'affiche avec la provenance `plausible_csv` |
| 2.2 | Adaptateur API Plausible pour les sites non migrés, **seulement si l'offre actuelle l'inclut** | 1 j | Lecture réelle d'un site ; arrêt propre avant la limite horaire |
| 2.3 | Rapport d'écart par site sur la période de recouvrement, et geste de bascule (`bascule_le`) | 0,5 j | Écart jour par jour visible ; après bascule, la provenance retenue change, sans addition |

## P3 : mesure croisée dans le cockpit (environ 2,5 jours)

| Étape | Contenu | Charge | Fin vérifiable |
| --- | --- | --- | --- |
| 3.1 | Vue de contrat croisée : par site, moteur et période, mentions et citations (Visibility) et visites (Analytics), provenance, version des règles | 0,5 j | Colonnes conformes au contrat ; RLS testée |
| 3.2 | Écran « Trafic IA » dans Résultats : deux séries côte à côte par moteur, filtre de période, mention « plancher », états vide et non mesurable, gestion des règles `ai_referrers` | 1,5 j | Site pilote : mentions et visites IA sur la même période |
| 3.3 | Tests d'écran, garde sur le vocabulaire (aucun terme de causalité, aucun score fusionné), relecture mobile | 0,5 j | Tests verts |

Total : environ 10 jours d'agent, plus les validations.

## Risques

| # | Risque | Effet | Parade |
| --- | --- | --- | --- |
| R1 | L'API Stats de Plausible n'est pas dans l'offre actuelle | Pas d'adaptateur `plausible_api` sans dépense | Repli gratuit : exports CSV réguliers jusqu'à la bascule. Aucune montée d'offre sans validation |
| R2 | Le trafic IA est sous-compté : applications mobiles et certains assistants n'envoient pas de référent | Lecture trop optimiste d'un chiffre faible | Mention « plancher » permanente sur l'écran ; « direct » affiché à côté, sans le répartir |
| R3 | Bloqueurs de publicité qui filtrent le script | Écart avec Plausible, lui-même filtré différemment | Le rapport d'écart le rend visible. Service derrière un sous-domaine propre, script renommable par configuration |
| R4 | Deux outils ne comptent pas pareil (définition d'une visite, robots) | Écart non nul même sans erreur | Écart présenté sans seuil de jugement ; bascule décidée par un humain |
| R5 | Option B : schéma non public non documenté par Umami | Blocage au déploiement | Essai préalable sans engagement, repli sur l'option A |
| R6 | Migrations d'Umami exécutées à chaque build | Changement de schéma non voulu lors d'une mise à jour | Montées de version décidées, pas automatiques ; sauvegarde avant |
| R7 | Coût Vercel à l'usage au-delà des quotas | Dépense non prévue | Chiffrage sur la page tarifaire avant ouverture ; alerte de dépense Vercel ; suivi le premier mois |
| R8 | Volume d'événements au-delà de 8 Go de disque | Surcoût de 0,125 $ par Go et par mois | Suivi de la taille ; purge des événements bruts anciens à décider (les agrégats OIA restent) |
| R9 | Fenêtres de Visibility discontinues, trafic quotidien | Comparaison trompeuse sur des jours non mesurés | Jamais d'interpolation : les jours sans mesure Visibility sont marqués comme tels |
| R10 | Cockpit synchronisé avec Lovable | Conflit ou historique réécrit | Commits simples, jamais de réécriture ; schéma changé hors du cockpit |
| R11 | Divergence du fork avec l'amont | Correctifs de sécurité en retard | Modifications du fork limitées à la configuration ; revue des versions |
| R12 | Fuseau horaire différent entre sources | Jours décalés, écart artificiel | Fuseau porté par `analytics.sites`, appliqué à toutes les sources ; test dédié |
| R13 | Conformité (sans cookies, IP non stockée, UE) dépendante de la configuration | Écart avec l'engagement | Vérification au déploiement et à chaque montée de version : cookies au navigateur, schéma sans colonne IP, région des fonctions et de la base |

## Critères d'acceptation et étape qui les porte

| Critère | Étape |
| --- | --- |
| Un nouveau site est mesuré en moins de 10 minutes, sans toucher au code | 1.4 |
| L'historique Plausible d'un site est visible avec sa provenance | 2.1 |
| Pour un site pilote, l'écran croisé affiche mentions et visites IA sur la même période | 3.2 |
| Aucune dépense engagée sans validation | Préalables 0.1 et 0.4, risques R1 et R7 |

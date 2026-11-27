# OIA Analytics Engine · Parité avec Plausible et plan d'exécution

Date : 27 novembre 2026. Remplace `06-plan.md`.

## 1. Matrice de parité fonctionnelle

Colonne « Plausible » : d'après ses sources et sa documentation (extraits). Colonne « OIA » : la phase où la fonction arrive, ou le choix de ne pas la faire.

| Fonction | Plausible | OIA | Remarque |
| --- | --- | --- | --- |
| Sans cookie, script léger, SPA | Oui | **Phase 1** | |
| Visiteurs uniques, pages vues, visites | Oui | **Phase 1** | Même définition des visiteurs sur une période (cumul des jours) |
| Taux de rebond, durée de visite | Oui | **Phase 1** | Même convention de calcul |
| Sources, référents | Oui | **Phase 1** | Classement à la lecture, règles versionnées |
| Campagnes UTM | Oui | **Phase 1** | |
| Pages, pages d'entrée, pages de sortie | Oui | **Phase 1** | |
| Pays | Oui | **Phase 1** | |
| Région, ville | Oui | **Non, par choix** | Minimisation des données |
| Appareil, navigateur, système | Oui | **Phase 1** | Familles seulement, sans numéro de version |
| Multisite, multi-tenant | Oui (équipes) | **Phase 1** | Tenancy de Visibility |
| Tableau de bord, filtres, périodes, comparaison de périodes | Oui | **Phase 2** | Filtres croisés sur les sessions |
| Événements personnalisés et propriétés | Oui | **Phase 2** | |
| Objectifs et conversions | Oui | **Phase 2** | |
| Temps réel | Oui | **Phase 2** | Fenêtre de 5 minutes |
| Liens sortants, téléchargements, pages 404 | Oui (variantes du script) | **Phase 2** | Sous forme d'événements, par options du script |
| Temps sur la page, profondeur de défilement | Oui | **Option par site** | Double le nombre de requêtes |
| Exclusion de pages, d'adresses, opposition du visiteur | Oui | **Phase 1** (opposition), **Phase 2** (exclusions) | |
| Import d'historique | Depuis Google Analytics et CSV | **Phase 3** | Depuis l'export de Plausible |
| Export CSV | Oui | **Phase 3** | |
| Canal « assistants IA » | Oui, depuis juin 2026 | **Phase 2** | Par moteur, pas seulement par canal |
| Tunnels de conversion | Offre Business | **Plus tard (P2)** | |
| Parcours des visiteurs | Non | **Plus tard (P2)** | |
| Rapports par courriel, alertes de pic | Oui | **Plus tard** | Remplacé à terme par les anomalies signalées par Shyrka |
| Lien de tableau de bord public ou partagé, intégration en iframe | Oui | **Non prévu** | À décider selon la demande des clients |
| Intégration Google Search Console | Oui | **Déjà là** | Données Google et Bing présentes dans Visibility |
| Revenu par conversion | Offre Business | **Non prévu** | |
| API de statistiques | Offre Business | **Plus tard** | Les vues de contrat en tiennent lieu en interne |
| Passage par un proxy du domaine du client | Oui | **Plus tard** | Réduit l'effet des bloqueurs |
| Filtrage des robots par adresses de centres de données | Oui (service hébergé) | **Non en première version** | Règle d'anomalie de volume à la place ; à réévaluer |
| **Mentions et citations dans les réponses des IA** | Non | **Déjà là** (Visibility) | |
| **Trafic IA à côté de la visibilité IA, par moteur** | Non | **Phase 3** | Deux séries côte à côte, sans causalité |
| **Trafic réel des pages pour prioriser les actions SEO et AEO** | Non | **Phase 3** | SEO Command |
| **Agent qui répond sur les chiffres et signale les anomalies** | Non | **Plus tard (P2)** | Shyrka, sur calcul déterministe |
| **Qualité de collecte visible (rejets par motif)** | Non | **Phase 1** | |

Ce qu'il faut pour résilier Plausible : tout ce qui est marqué Phase 1 à 3. Ce qui est « non prévu » ou « plus tard » n'est pas utilisé aujourd'hui, à confirmer par Mickaël (liens publics et rapports par courriel en particulier).

## 2. Plan d'exécution

Les jours sont des jours de travail d'agent. Ils ne comptent ni les validations, ni l'application des migrations par Mickaël, ni les 14 jours de collecte parallèle.

**Avis sur le calendrier proposé (J1 à J10, puis 14 jours).** Il est tenable pour une première version exploitable, à deux conditions : les migrations sont appliquées le jour où elles sont prêtes, et le tableau de bord de la phase 2 se limite au périmètre ci-dessous. Mon estimation est de 11 jours plutôt que 10. Le chemin critique n'est pas le code : c'est la validation des chiffres.

### Phase 1 · Moteur (J1 à J4)

| Étape | Contenu | Charge |
| --- | --- | --- |
| 1.1 | Migration `0025_analytics.sql` : tables, partitions, fonctions `ingerer` et `calculer`, tâches `pg_cron`, RLS, vues de contrat ; tests sur Postgres jetable | 1,5 j |
| 1.2 | `packages/analytics` : schéma d'événement, détection des robots, lecture de l'agent utilisateur, attribution, classement ; tests | 1 j |
| 1.3 | Script et collecteur (`apps/collector`) : fonction en région `fra1`, règle de débit, plafond de dépense ; test de bout en bout au navigateur | 1 j |
| 1.4 | Scénarios de métriques, parité TypeScript et SQL, test de charge, contrôle des licences des dépendances | 0,5 j |

Critères d'acceptation, mesurables :

- Script : 1,5 Ko compressé au plus ; une requête par page vue ; aucun cookie ni écriture de stockage (constaté par test au navigateur).
- Scénarios de métriques : valeurs exactes sur tous les cas de `08-metriques-et-donnees.md`, section 5.
- Double envoi d'un même événement : une seule ligne.
- Robots : 100 % de refus sur la liste de robots, 0 refus sur la liste de navigateurs réels.
- Charge : 10 000 événements en rafale, perte inférieure à 0,5 %, réponse du collecteur sous 150 ms au 95e centile.
- RLS : un membre du client A ne lit rien du client B ; personne ne lit d'identifiant de visiteur ; le rôle du collecteur n'écrit que par `ingerer`.
- Vie privée : aucune adresse IP en base ; aucun sel de plus de 48 heures.
- Calcul : moins de 10 secondes par passage pour 100 000 événements par jour.
- Un site ajouté par configuration reçoit son premier événement et passe à « vérifié » en moins de 10 minutes, sans toucher au code.

### Phase 2 · Remplacer Plausible (J5 à J9)

| Étape | Contenu | Charge |
| --- | --- | --- |
| 2.1 | Module Analytics du cockpit : synthèse, courbe, sources, pages, entrées et sorties, pays, appareils, campagnes ; périodes et comparaison ; états vide et non mesurable | 2,5 j |
| 2.2 | Filtres croisés sur les sessions ; réglages du site (script à coller, statut, domaines, exclusions) | 1 j |
| 2.3 | Événements personnalisés, objectifs, temps réel, options du script (liens sortants, téléchargements) | 1,5 j |

Critères d'acceptation :

- Chaque chiffre affiché se retrouve par une requête sur la vue de contrat correspondante (test par écran).
- Chargement d'une période de 30 jours sous 1 seconde au 95e centile, à 100 000 pages vues par mois.
- Aucune donnée fictive pour un compte connecté ; une mesure absente s'affiche « non mesurable » avec sa raison.
- Direction visuelle du cockpit respectée (jetons et composants de graphiques existants).

### Phase 3 · Migration et intégrations (J10 à J11)

| Étape | Contenu | Charge |
| --- | --- | --- |
| 3.1 | Import de l'export Plausible, aperçu avant écriture, export CSV, écran d'écart, geste de bascule | 1 j |
| 3.2 | Pose du script sur les sites pilotes ; écran « Trafic IA » de Visibility ; vue des pages pour SEO Command | 1 j |

Critères d'acceptation :

- Importer deux fois le même export ne change aucune ligne ; l'historique s'affiche avec sa provenance.
- Aucune valeur importée n'est inventée : toute mesure absente du fichier est nulle et affichée comme telle (test sur un export tronqué).
- Site pilote : mentions et visites IA sur la même période, côte à côte, avec la mention « plancher ».

### Phase 4 · Validation (14 jours de collecte parallèle)

Plausible et OIA Analytics mesurent les mêmes sites. Relevé quotidien automatique dans `ana_ecart_v1`.

| Mesure | Seuil au-delà duquel on enquête avant de résilier |
| --- | --- |
| Pages vues par jour | Écart de plus de 5 % |
| Visites par jour | Écart de plus de 10 % |
| Visiteurs par jour | Écart de plus de 10 % |
| Classement des dix premières sources et des dix premières pages | Différence d'ordre non expliquée |
| Taux de rebond | Écart de plus de 5 points |
| Jours sans donnée | Aucun |
| Coût Vercel réel par million de pages vues | Plus du double de l'estimation |

Ces seuils sont des déclencheurs d'enquête, pas des objectifs à atteindre en ajustant le calcul : deux outils ne comptent jamais exactement pareil, et un écart expliqué (bloqueurs, robots) est acceptable. **La résiliation de Plausible est un geste de Mickaël**, après un dernier export importé et vérifié.

### Après (P2 de la liste de Mickaël)

Parcours, tunnels, détection d'anomalies racontée par Shyrka, API publique, proxy par domaine client : non chiffrés ici, à planifier une fois Plausible résilié.

## 3. Risques

| # | Risque | Parade |
| --- | --- | --- |
| R1 | Métrique fausse sans que personne ne le voie | Scénarios aux valeurs calculées à la main ; collecte parallèle ; une définition écrite par métrique |
| R2 | Robots non filtrés qui gonflent les chiffres | Compteur de rejets ; règle d'anomalie de volume ; comparaison avec Plausible. Liste d'adresses de centres de données en réserve |
| R3 | Perte d'événements en pointe (pas de file d'attente) | Test de charge ; taux de perte suivi ; file à ajouter si le seuil de 0,5 % est dépassé |
| R4 | La collecte dégrade le cockpit (base partagée) | Seuils de l'ADR 0002 ; projet dédié prêt à être décidé |
| R5 | Facture Vercel gonflée par du trafic abusif | Limite de débit ; plafond de dépense avec alerte |
| R6 | Conformité : l'exemption de consentement est visée mais non confirmée par un juriste | Relecture juridique avant toute promesse commerciale ; conception au plus strict par défaut |
| R7 | Bloqueurs de contenu qui apprennent le domaine de collecte | Proxy par domaine client, plus tard |
| R8 | Historique Plausible incomplet (colonnes absentes, données importées exclues de l'export) | Lacunes déclarées, jamais comblées |
| R9 | Dépôt public : mécanismes du produit lisibles par tous | Décision de Mickaël sur un dépôt privé avant de commencer |
| R10 | Cockpit synchronisé avec Lovable | Commits simples, pas de réécriture d'historique |
| R11 | Dépendance involontaire sous licence contaminante | Contrôle automatique des licences au build |
| R12 | Trafic IA sous-compté pris pour une mesure exacte | Mention « plancher » permanente ; « direct » affiché à côté |

## 4. Ce qu'il faut de Mickaël avant de commencer

1. Validation de l'ADR 0002, dont le maintien dans la base OIA (0 $).
2. Dépôt : code d'OIA Analytics dans le dépôt public actuel, ou dans un dépôt privé ?
3. Branche : la session ne peut pousser que sur `claude/oia-analytics-visibility-flmw7u`.
4. Domaine du point de collecte (un sous-domaine d'un domaine déjà possédé : aucun achat).
5. Sites pilotes pour la collecte parallèle.
6. Confirmation de ce qui est utilisé aujourd'hui chez Plausible parmi les fonctions « non prévues » (liens publics, rapports par courriel).
7. Accord pour créer un second projet Vercel dans l'équipe existante (pas de frais fixe ; usage facturable estimé à moins de 1 $ par mois au premier palier).

# ADR 0002 · OIA Analytics Engine : moteur propriétaire, sans Umami

- Statut : **proposé**, en attente de validation de Mickaël
- Date : 27 novembre 2026, **révision 2** le même jour, après relecture externe (section 8)
- Remplace l'ADR 0001 (fork d'Umami), abandonné par décision de Mickaël du 27 novembre 2026

## 1. Contexte et décision

L'objectif est l'indépendance complète : ni Plausible, ni Umami, aucun moteur tiers à déployer ou à maintenir. OIA Analytics devient un produit propriétaire et commercialisable, intégré à Visibility, SEO Command et Shyrka. Umami et Plausible servent de références techniques ; aucun code n'en est repris (voir `07-references-et-licences.md`).

Priorités données par Mickaël : fiabilité des métriques, qualité de la collecte, maîtrise des coûts. Le tableau de bord vient après.

## 2. Ce qui est repris du premier cadrage

| Élément du cadrage initial | Sort |
| --- | --- |
| Inventaire du dépôt (`01-inventaire.md`) | **Repris tel quel** |
| Tenancy par `vis.client`, `vis.client_member`, `vis.site` ; vues de contrat en `security_invoker` | **Repris** |
| Table d'agrégats quotidiens avec provenance obligatoire | **Repris et étendu** (plus de dimensions, plus de mesures) |
| Table `ai_referrers` versionnée, classement en SQL à la lecture | **Repris** |
| Import CSV de Plausible, idempotent, écriture par jour entier | **Repris** |
| Règle « jamais d'addition entre sources », date de bascule posée par un humain | **Repris, simplifié** (deux provenances) |
| Écran croisé sans causalité ni score fusionné, mention « plancher » | **Repris** |
| Vérification de l'export et de l'API de Plausible | **Repris** |
| Déploiement d'Umami, adaptateur Umami, fonction Edge de création de site | **Abandonné** |
| Décision « projet Supabase dédié ou schéma partagé » pour la base d'Umami | **Sans objet** : il n'y a plus de base tierce (section 5) |
| Adaptateur API de Plausible | **Abandonné** : réservé à l'offre Business, et inutile si l'on résilie vite. L'export CSV suffit |
| Interface `AnalyticsSource` à trois adaptateurs | **Réduite** à un importateur CSV. La provenance reste sur chaque ligne |
| Règle « ne jamais sommer les visiteurs » | **Remplacée** par une définition nommée (voir `08-metriques-et-donnees.md`) |

## 3. Architecture

```
Site du client
  └─ script OIA (≈ 1 Ko, asynchrone, sans cookie ni stockage)
        │ 1 requête par page vue (fetch keepalive, text/plain), un renvoi en cas d'échec, même identifiant
        ▼
OIA Collector — une fonction Vercel, région fra1 (Francfort)
  valide · filtre les robots · vérifie le domaine · calcule l'identifiant du jour
  ne conserve ni l'adresse IP ni l'agent utilisateur
  ne répond qu'après écriture en base
        │ 1 appel de fonction SQL (rôle Postgres dédié, par le pooler)
        ▼
Base OIA (Supabase, Francfort) — schéma analytics
  evenement  (brut, partitionné par jour, purgé tôt)
      │  tâche pg_cron, toutes les 5 minutes : seuls les sites et jours ayant reçu des événements
      ▼
  session    (une ligne par visite)
      ▼
  daily      (agrégats quotidiens par dimension, avec provenance)  ◀── import CSV Plausible
        │ vues public.ana_*_v1 (security_invoker, RLS par client)
        ▼
Cockpit OIA : module Analytics · Visibility › Trafic IA · SEO Command · Shyrka
```

Cinq pièces, pas davantage :

1. **Le script** (`apps/collector/script`) : écrit à neuf, sans dépendance. Envoie la page, le référent, les paramètres de campagne et un identifiant d'événement aléatoire. Compatible SPA. N'écrit rien dans le navigateur.
2. **Le collecteur** (`apps/collector`) : une seule fonction, sans état. Hébergée sur Vercel parce que la plateforme fournit ce dont la collecte a besoin sans rien ajouter : région européenne, pays du visiteur par en-tête, adresse IP non falsifiable, pare-feu.
3. **Le moteur** : des fonctions SQL dans la base. Les sessions sont **calculées à partir des événements**, pas tenues en mémoire : pas de cache à opérer, résultat rejouable, et une erreur de calcul se corrige en relançant la fonction.
4. **Les données** : trois niveaux (événements, sessions, agrégats). Le tableau de bord lit les agrégats ; les filtres croisés sont calculés sur les sessions par une fonction qui ne rend que des agrégats ; les événements servent au calcul et au temps réel. **Aucune ligne de visite ne sort de la base.**
5. **La logique pure** (`packages/analytics`) : validation, détection des robots, lecture de l'agent utilisateur, attribution, import CSV. Testée sans réseau ni base, partagée entre le collecteur et les tests de parité avec le SQL.

### Protection de la vie privée, par construction

- Aucun cookie, aucun stockage local, aucun identifiant persistant dans le navigateur.
- L'adresse IP et l'agent utilisateur ne servent qu'au calcul, en mémoire, d'un identifiant `HMAC-SHA-256(sel du jour, site + IP + agent)`. **Ils ne sont pas écrits en base.**
- Le sel est aléatoire, change chaque jour à minuit, heure du site, et est **supprimé 48 heures après**. Passé ce délai, l'identifiant ne peut plus être relié à une adresse IP, même par nous.
- **Aucun lien d'un jour à l'autre** : une seule empreinte par événement. Les visites sont coupées à minuit plutôt que raccordées, car conserver l'empreinte de la veille aurait permis de chaîner les jours d'un même visiteur.
- **Règle des faibles effectifs** : un résultat filtré sous un seuil n'est pas rendu, ni au client, ni à Shyrka, ni aux agents.
- L'identifiant inclut le site : un visiteur ne peut pas être suivi d'un site à l'autre.
- Géographie limitée au pays. Agent utilisateur réduit à trois familles (navigateur, système, type d'appareil).
- Durées de conservation réglables : événements bruts 30 jours, sessions 25 mois au plus, agrégats sans limite.
- Opposition : un drapeau que le visiteur peut poser, respecté par le script.

### Conformité : ce qui est acquis et ce qui ne l'est pas

Les textes de la CNIL et du CEPD n'ont pas pu être lus depuis cette session (sites bloqués). Ce qui suit est à faire relire par un juriste avant toute promesse commerciale :

- L'absence de cookie **ne suffit pas** à sortir du champ de l'article 82 de la loi Informatique et Libertés : les lignes directrices de la CNIL visent aussi le calcul d'empreinte, et le CEPD (lignes directrices 2/2023) considère qu'un script qui fait émettre une requête par le terminal entre dans le champ. Position prudente retenue : **concevoir pour remplir les conditions de l'exemption « mesure d'audience »**, et non prétendre y échapper.
- Conditions de l'exemption, de mémoire : finalité limitée à la mesure d'audience pour le compte exclusif de l'éditeur ; pas de suivi entre sites ; statistiques anonymes seulement ; pas de recoupement avec d'autres traitements ni de transmission à des tiers ; durées limitées (13 mois pour un traceur, 25 mois pour les données). La conception ci-dessus les vise toutes.
- **Point à trancher par un juriste** : le croisement avec Visibility et l'usage par Shyrka. Ils portent sur des agrégats, pour le même éditeur, ce qui paraît rester de la mesure d'audience ; mais « pas de recoupement » est une condition explicite.
- Pour un produit vendu : contrat de sous-traitance avec chaque client, engagement de non-réutilisation, texte d'information type pour sa politique de confidentialité. La CNIL ne « valide » plus de solutions : aucune mention de ce type ne doit figurer dans la communication.

## 4. Alternatives écartées

| Alternative | Raison de l'écart |
| --- | --- |
| Fork d'Umami (ADR 0001) | Décision de Mickaël : dette programmée, dépendance à maintenir |
| Reprendre le script de Plausible (MIT) | Permis, mais 27 Ko de source pour des fonctions dont nous n'avons pas besoin ; le nôtre tient en une centaine de lignes |
| Reprendre du code du serveur de Plausible | Interdit de fait : AGPL |
| Collecte directe du navigateur vers l'API de Supabase (fonction SQL publique), sans collecteur | Coût nul, mais pas de pays, pas de limite de débit, et la base du cockpit exposée en première ligne au trafic public |
| Collecteur en fonction Edge de Supabase | 2 millions d'appels inclus, mais pas d'en-tête de pays documenté (il faudrait une base de géolocalisation à maintenir) et adresse IP réputée falsifiable |
| ClickHouse ou autre base analytique | Meilleure à grande échelle, mais un service de plus à payer et à opérer. À reconsidérer au-delà d'environ 10 millions de pages vues par mois |
| Raccorder les visites à minuit par l'empreinte de la veille (révision 1, et modèle Plausible) | Les paires d'empreintes relient les jours successifs d'un visiteur stable, même après suppression des sels |
| Accuser réception avant l'écriture en base (révision 1) | Un événement accepté pouvait être perdu, sans file durable pour le rattraper |
| Exposer les sessions sans l'identifiant, pour les filtres croisés (révision 1) | Une combinaison de filtres peut isoler une personne |
| Clé de service générale en repli pour le collecteur (révision 1) | Un collecteur public compromis aurait eu accès à toute la base |
| Sessions tenues en mémoire dans le collecteur (modèle Plausible) | Impose un serveur à état ; incompatible avec une fonction sans état, et non rejouable |
| Sel dérivé d'un secret fixe (modèle Umami) | Les identifiants resteraient recalculables indéfiniment par qui détient le secret |
| Liste d'adresses de centres de données pour filtrer les robots | Liste à acquérir et à tenir à jour. Remplacée par une règle d'anomalie de volume, à réévaluer sur données réelles |
| File d'attente entre collecteur et base | Protège des pics, mais ajoute un composant. À ajouter si le taux de perte mesuré le justifie |

## 5. Base de données : conserver la base OIA

Demande de Mickaël : garder la base OIA dans un premier temps, données isolées dans un schéma dédié, et ne créer une infrastructure supplémentaire que si la charge, la sécurité ou la performance le justifient.

**Proposition : schéma `analytics` dans la base OIA existante. Coût supplémentaire : 0 $.** C'est cohérent avec la règle du dépôt (« la base OIA est réservée à OIA ») : OIA Analytics est un module d'OIA, plus un service tiers.

Garde-fous :

- Schéma `analytics` non exposé à l'API ; le cockpit ne lit que des vues de contrat.
- Le collecteur n'a accès qu'à **une** fonction d'écriture et à la lecture du sel du jour, par un rôle Postgres dédié. **La clé de service générale ne lui est jamais donnée, sans repli** : si ce rôle ne peut pas être créé, le déploiement s'arrête. Même compromis, le collecteur ne peut ni lire ni modifier le reste de la base.
- La base garantit par clé étrangère composée qu'un site appartient au client inscrit sur la même ligne, dans chaque table.
- Le moteur ne recalcule que les sites et les jours ayant reçu des événements ; chaque passage inscrit sa durée et ses volumes.
- Événements bruts partitionnés par jour et purgés par suppression de partition : pas de gonflement des tables, purge instantanée.
- Mesurés en continu : durée des passages du moteur, durée des écritures du collecteur, **disque du projet entier** (et non du seul schéma), et **temps de réponse des vues de Visibility pendant la collecte**.

**Signaux qui déclenchent un arbitrage sur une infrastructure séparée.** Ce sont des mesures, pas un volume : une dégradation du cockpit à 300 000 pages vues justifie l'arbitrage autant qu'à 3 millions.

| Signal mesuré | Seuil |
| --- | --- |
| Cockpit | Temps de réponse des vues de Visibility dégradé de plus de 20 % pendant la collecte, par rapport à la mesure de référence prise avant |
| Moteur | Passage de plus de 30 secondes, ou passages qui se chevauchent |
| Collecteur | Écriture de plus de 200 ms au 95e centile |
| Disque | Projet entier au-delà de 6 Go (8 Go inclus ; le disque est facturé au provisionné et grandit par paliers) |
| Commercial | Premier client externe exigeant une isolation contractuelle |

Les « 3 millions de pages vues par mois » de la révision 1 restent une hypothèse de dimensionnement, non un seuil.

**Ce que coûterait le déplacement.** Ce n'est pas un simple changement d'adresse : `analytics.sites` dépend de `vis.site` et, par la RLS, de `vis.client_member`. Le découpage prévu si l'on déplace : les événements, les sessions, le sel et le moteur partent dans le projet dédié avec une copie de la configuration des sites ; les agrégats quotidiens, les vues de contrat et la RLS restent dans la base OIA, alimentés par une synchronisation. C'est pour rendre ce découpage possible que seule `analytics.sites` référence le schéma `vis`. Charge estimée : 1 à 2 jours, à ne dépenser que sur signal.

Chiffrage par palier dans `09-couts.md`.

## 6. Intégrations natives

| Module | Ce qu'Analytics apporte | Comment |
| --- | --- | --- |
| **Visibility** | Par site, moteur et période : mentions et citations à côté des visites venues de ce moteur, en distinguant référent observé et campagne déclarée | Vue `ana_trafic_ia_v1` jointe à `vis_reponses_v1` et `vis_citations_v1` ; sous-onglet « Trafic IA ». Aucun jour interpolé |
| **SEO Command** | Trafic réel des pages : priorisation des recommandations par pages d'entrée ; avant et après pour une recommandation exécutée (mission `post-deploy-analysis`), présenté comme contexte, jamais comme cause | Vue `ana_pages_v1` lue par les agents, rapprochée des clics Google et Bing déjà en base (`vis_efficacite_v3`) |
| **Shyrka** | Réponses chiffrées (« combien de visites hier, d'où ») et, en P2, signalement d'anomalies | Lecture seule des mêmes vues de contrat, sous une capacité accordée : des agrégats, soumis à la règle des faibles effectifs, jamais de ligne de visite. L'anomalie est **calculée de façon déterministe** en SQL (écart à la médiane du même jour de semaine) ; Shyrka la raconte, ne la calcule pas |

Principe commun : un seul contrat de lecture (les vues `ana_*_v1`), le même pour le cockpit, les agents et Shyrka. Personne ne lit les tables.

## 7. Conséquences

- Nous portons seuls la justesse des chiffres : d'où un jeu de tests de métriques par scénario rejoué, et 14 jours de collecte parallèle avant de résilier Plausible.
- Aucun abonnement ni service nouveau. Seuls coûts : l'usage Vercel de la collecte et, à terme, le disque (voir `09-couts.md`).
- Le dépôt OIA est **public**. Un produit propriétaire dont le code est lisible par tous reste protégé par le droit d'auteur (sans licence, aucun droit de réutilisation n'est accordé), mais ses mécanismes sont visibles des concurrents. **Question ouverte pour Mickaël : le code d'OIA Analytics doit-il vivre dans un dépôt privé ?**
- Le filtrage des robots sera moins complet que celui d'outils qui achètent des listes d'adresses. Le compteur de rejets par motif et la collecte parallèle diront si c'est suffisant.

## 8. Révision 2 : corrections issues de la relecture externe

Relecture transmise par Mickaël le 27 novembre 2026. Les cinq points sont fondés ; tous sont intégrés.

| # | Défaut de la révision 1 | Correction | Où |
| --- | --- | --- | --- |
| 1 | Double compte possible (clé `(recu_le, id)` : un renvoi a une autre heure de réception) et perte possible (réponse avant écriture, sans file) | Dédoublonnage sur `(site_id, id)` sous verrou, sur 48 heures, minuit compris ; accusé de réception **après** écriture ; un renvoi par le script | `08`, sections 2 et 5 |
| 2 | L'empreinte de la veille permettait de chaîner les jours ; les sessions exposées permettaient d'isoler une personne | Une seule empreinte ; visites coupées à minuit, heure du site ; aucune ligne de visite exposée ; règle des faibles effectifs | `08`, sections 1 et 2 |
| 3 | Parité revendiquée à tort sur les visiteurs d'une période ; référent observé et source déclarée fondus dans un champ | « Visiteurs quotidiens cumulés », métrique propre à OIA, sans parité ; `referent_hote` et `utm_source` séparés, classement IA assorti de sa preuve | `08`, section 1 ; `10`, section 1 |
| 4 | Recalcul complet de deux jours toutes les 5 minutes ; seuil exprimé en volume ; déplacement présenté comme un changement d'adresse | Recalcul ciblé ; signaux mesurés dont le temps de réponse de Visibility ; coût du déplacement décrit | Section 5 ci-dessus |
| 5 | Clé de service en repli ; cohérence site et client par déclencheur ; adresse IP supposée fiable | Aucun repli ; clé étrangère composée ; test du chemin réseau sur chaque pilote | Section 5 ; `08`, section 3 |

Tarifs Vercel corrigés et calendrier réordonné : `09-couts.md` et `10-parite-et-plan.md`.

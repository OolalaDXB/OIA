# OIA Analytics Engine · Parité avec Plausible et plan d'exécution

Date : 27 novembre 2026, **révision 2** (collecte parallèle avancée en tête, exports précisés, parité des visiteurs corrigée, écran croisé reporté après la résiliation). Remplace `06-plan.md`.

## 1. Matrice de parité fonctionnelle

Colonne « Plausible » : d'après ses sources et sa documentation (extraits). Colonne « OIA » : l'étape où la fonction arrive, ou le choix de ne pas la faire.

| Fonction | Plausible | OIA | Remarque |
| --- | --- | --- | --- |
| Sans cookie, script léger, SPA | Oui | **Moteur** | |
| Pages vues | Oui | **Moteur** | Parité visée, vérifiée pendant la collecte parallèle |
| Visites | Oui | **Moteur** | Écart attendu : OIA coupe les visites à minuit, Plausible les raccorde |
| Visiteurs uniques d'un jour | Oui | **Moteur** | Comparable |
| Visiteurs uniques d'une période | Oui (décompte approché sur la période) | **Pas de parité** | OIA affiche des « visiteurs quotidiens cumulés », métrique propre, qui peut dépasser le chiffre de Plausible |
| Taux de rebond, durée de visite | Oui | **Moteur** | Même convention de calcul |
| Référents | Oui | **Moteur** | Référent observé, distinct de la campagne déclarée |
| Campagnes UTM | Oui | **Moteur** | |
| Pages, pages d'entrée, pages de sortie | Oui | **Moteur** | |
| Pays | Oui | **Moteur** | |
| Région, ville | Oui | **Non, par choix** | Minimisation des données |
| Appareil, navigateur, système | Oui | **Moteur** | Familles seulement |
| Multisite, multi-tenant | Oui (équipes) | **Moteur** | Tenancy de Visibility |
| Qualité de collecte visible (rejets par motif) | Non | **Moteur** | |
| Import d'historique | Depuis Google Analytics et CSV | **Mise en service** | Depuis l'export de Plausible |
| Tableau de bord, périodes, comparaison de périodes | Oui | **Tableau de bord** | |
| Filtres croisés | Oui | **Tableau de bord** | Agrégats seulement, avec règle des faibles effectifs : un filtre trop fin répond « effectif trop faible » |
| Événements personnalisés, objectifs, conversions | Oui | **Tableau de bord** | |
| Temps réel | Oui | **Tableau de bord** | Fenêtre de 5 minutes |
| Liens sortants, téléchargements, pages 404 | Oui | **Tableau de bord** | Options du script |
| Trafic venant des assistants IA | Canal unique, depuis juin 2026 | **Tableau de bord** | Par moteur, avec la preuve : référent observé ou campagne déclarée |
| Export CSV | Oui | **Tableau de bord** | |
| Temps sur la page, profondeur de défilement | Oui | **Option par site** | Double le nombre de requêtes |
| Tunnels de conversion | Offre Business | **Après** | |
| Parcours des visiteurs | Non | **Après** | Contraint par la règle des faibles effectifs |
| Rapports par courriel, alertes de pic | Oui | **À décider** | Usage actuel inconnu : à confirmer avant résiliation |
| Lien de tableau de bord public ou partagé | Oui | **À décider** | Idem : un lien réellement partagé à un client demande une continuité |
| Intégration Google Search Console | Oui | **Déjà là** | Dans Visibility |
| Revenu par conversion | Offre Business | **Non prévu** | |
| API de statistiques | Offre Business | **Après** | |
| Relais par le domaine du client | Oui | **Après** | Demande un en-tête de confiance pour l'adresse IP |
| Filtrage par adresses de centres de données | Oui (service hébergé) | **Non en première version** | Règle d'anomalie de volume à la place |
| **Mentions et citations dans les réponses des IA** | Non | **Déjà là** (Visibility) | |
| **Trafic IA à côté de la visibilité IA, par moteur** | Non | **Après** | Classé P2 dans les priorités de Mickaël |
| **Trafic réel des pages pour prioriser les actions SEO et AEO** | Non | **Après** | SEO Command |
| **Agent qui répond sur les chiffres et signale les anomalies** | Non | **Après** | Shyrka, sur calcul déterministe et agrégats |

## 2. Plan d'exécution

Les jours sont des jours de travail d'agent : une estimation de réalisation, hors validations et hors application des migrations par Mickaël. **Ce plan ne fixe pas de date de résiliation** : elle dépendra de l'historique récupéré, des écarts expliqués et des fonctions réellement utilisées chez Plausible.

Principe d'ordonnancement : **la collecte parallèle démarre dès que le moteur est fiable**, et ses 14 jours courent pendant la construction du tableau de bord.

```
J0        J1 ──────── J4,5   J5 ─ J6      J6 ──────────────── J11
Préalables   Moteur          Mise en      Tableau de bord
(Mickaël)                    service      ├──────── 14 jours de collecte parallèle ────────┤ J20
                                                                          Export final, écarts, décision
```

### Étape 0 · Préalables (Mickaël)

| Geste | Pourquoi maintenant |
| --- | --- |
| Export complet Plausible d'un **site témoin** | Donne les colonnes réelles des fichiers : l'importateur est écrit sur un vrai export, pas sur des hypothèses |
| Choix de deux pilotes : un site déjà mesuré par Plausible et assez fréquenté pour comparer ; un site aujourd'hui non mesuré | Le premier valide les chiffres, le second valide l'ajout d'un site |
| Sous-domaine de collecte sur un domaine Oolala, sans proxy intermédiaire | Condition de fiabilité de l'adresse IP |
| Accord sur le second projet Vercel et son plafond de dépense | Aucune création sans accord |

### Étape 1 · Moteur (J1 à J4,5)

| # | Contenu | Charge |
| --- | --- | --- |
| 1.1 | Migration `analytics` : tables, partitions, `ingerer`, `calculer` ciblé, `recalculer`, tâches planifiées, rôle du collecteur, RLS, fonctions de lecture avec règle des faibles effectifs ; tests sur Postgres jetable | 2 j |
| 1.2 | `packages/analytics` : schéma d'événement, robots, agent utilisateur, référent et campagne séparés, classement avec preuve ; tests | 1 j |
| 1.3 | Script et collecteur : écriture confirmée, renvoi unique, région `fra1`, limite de débit, plafond de dépense, point de diagnostic du chemin réseau | 1 j |
| 1.4 | Scénarios de métriques, test de charge chronométrant le cockpit, contrôle des licences | 0,5 j |

Critères d'acceptation :

- **Réponse perdue puis renvoi : une seule page vue.** Renvoi après minuit : une seule. Vingt renvois simultanés : une seule ligne. Base indisponible : erreur renvoyée, aucune ligne, renvoi suivant réussi.
- Scénarios de métriques : valeurs exactes, dont deux visites pour une navigation à cheval sur minuit.
- Même adresse et même agent sur trois jours : trois identifiants que rien en base ne permet de rapprocher.
- Aucune vue ni fonction ne rend de ligne de visite, à aucun rôle ; un filtre sous le seuil répond « effectif trop faible ».
- Une visite sans référent portant `utm_source=chatgpt` n'apparaît jamais sous « référent IA observé ».
- Le rôle du collecteur ne lit que le sel et n'écrit que par `ingerer` ; aucune clé de service dans la configuration du collecteur ; une ligne dont le client n'est pas celui du site est refusée par la base.
- Script : 1,5 Ko compressé au plus ; aucun cookie ni écriture de stockage.
- Robots : 100 % de refus sur la liste de robots, 0 refus sur la liste de navigateurs réels.
- Charge : 10 000 événements en rafale, aucun événement accusé puis absent ; écriture sous 200 ms au 95e centile.
- **Cockpit sous charge** : temps de réponse des vues de Visibility mesuré avant, puis pendant l'injection ; dégradation inférieure à 20 %. Mesure de référence conservée.
- Aucune adresse IP en base ; aucun sel échu.

### Étape 2 · Mise en service de la collecte (J5 à J6)

| # | Contenu | Charge |
| --- | --- | --- |
| 2.1 | Importateur de l'export Plausible, écrit sur l'export du site témoin : aperçu, idempotence, lacunes déclarées | 1 j |
| 2.2 | Pose du script sur les deux pilotes ; vérification des conditions de mise en service | 0,5 j |

Conditions de mise en service, vérifiées sur **chaque** pilote avant de lancer le décompte des 14 jours :

- Chemin réseau : deux appareils sur deux réseaux donnent deux identifiants et le bon pays ; aucun en-tête de relais détecté.
- Le site non mesuré jusque-là reçoit son premier événement en moins de 10 minutes après ajout par configuration, sans toucher au code.
- Rejets par motif lisibles ; aucun rejet « domaine non déclaré » inexpliqué.
- Importer deux fois l'export témoin ne change aucune ligne ; toute mesure absente du fichier reste vide.
- Disque du projet et durée des passages du moteur relevés.

**Le décompte des 14 jours part ici**, et non à la fin du tableau de bord.

### Étape 3 · Tableau de bord (J6 à J11), pendant la collecte parallèle

| # | Contenu | Charge |
| --- | --- | --- |
| 3.1 | Module Analytics du cockpit : synthèse, courbe, référents, campagnes, pages, entrées et sorties, pays, appareils ; périodes et comparaison | 2,5 j |
| 3.2 | Filtres croisés (agrégats), réglages du site, export CSV, écran d'écart | 1 j |
| 3.3 | Événements personnalisés, objectifs, temps réel, options du script, trafic IA par moteur avec sa preuve | 1,5 j |

Critères d'acceptation :

- Chaque chiffre affiché se retrouve par une requête sur la vue ou la fonction de contrat correspondante.
- « Visiteurs quotidiens cumulés » porte ce nom partout ; l'historique importé porte sa provenance et son avertissement.
- Chargement d'une période de 30 jours sous 1 seconde au 95e centile.
- Aucune donnée fictive pour un compte connecté ; une mesure absente s'affiche « non mesurable » avec sa raison.
- Direction visuelle du cockpit respectée.

### Étape 4 · Rapprochement et décision (après 14 jours)

Le rapprochement n'est **pas** quotidien et automatique : la seule source Plausible retenue est l'export CSV. Déroulé :

| Qui | Quoi | Quand |
| --- | --- | --- |
| Mickaël | Export complet de chaque pilote | À la mise en service (historique), puis **à la fin des 14 jours** |
| Mickaël, facultatif | Export intermédiaire | À mi-parcours, pour détecter tôt un écart grossier |
| OIA | Import, puis calcul de l'écart **jour par jour, rétrospectivement**, sur toute la fenêtre | À chaque import |

L'export final couvre les 14 jours : chaque journée est comparée après coup.

| Mesure | Seuil au-delà duquel on enquête |
| --- | --- |
| Pages vues par jour | Écart de plus de 5 % |
| Visites par jour | Écart de plus de 10 %, hors effet attendu de la coupure à minuit |
| Visiteurs par jour | Écart de plus de 10 % |
| Dix premiers référents et dix premières pages | Différence d'ordre non expliquée |
| Taux de rebond | Écart de plus de 5 points |
| Jours sans donnée | Aucun |
| Cockpit | Dégradation de plus de 20 % du temps de réponse de Visibility |
| Coût Vercel réel par million de pages vues | Plus du double de l'estimation |

Ce sont des déclencheurs d'enquête, pas des cibles à atteindre en ajustant le calcul. Le livrable de cette étape est une **note d'écart par site** : combien de pages vues, combien de visites à référent IA observé, et pourquoi chaque chiffre diffère de Plausible.

**La résiliation est un geste de Mickaël**, quand trois conditions sont réunies : écarts expliqués ; dernier export importé, vérifié et conservé hors dépôt ; solution de continuité pour toute fonction Plausible réellement utilisée (liens partagés, rapports par courriel).

### Après la résiliation

Écran croisé Visibility et Analytics, vue des pages pour SEO Command, anomalies racontées par Shyrka, parcours, tunnels, API, relais par domaine client. Non chiffrés ici.

## 3. Risques

| # | Risque | Parade |
| --- | --- | --- |
| R1 | Métrique fausse sans que personne ne le voie | Scénarios aux valeurs calculées à la main ; collecte parallèle ; une définition écrite par métrique |
| R2 | Événement compté deux fois ou perdu | Écriture confirmée, dédoublonnage sous verrou, tests de réponse perdue |
| R3 | Ré-identification par chaînage des jours ou par filtres fins | Une seule empreinte, aucune ligne de visite exposée, règle des faibles effectifs |
| R4 | Robots non filtrés | Compteur de rejets ; règle d'anomalie de volume ; comparaison avec Plausible |
| R5 | La collecte dégrade le cockpit (base partagée) | Recalcul ciblé ; temps de réponse de Visibility mesuré ; arbitrage sur signal, quel que soit le volume |
| R6 | Écriture synchrone : une base lente ralentit ou fait échouer la collecte | Renvoi unique ; taux d'erreur suivi ; file durable à ajouter si le taux le justifie |
| R7 | Adresse IP d'un proxy au lieu de celle du visiteur | Sous-domaine sans proxy ; test du chemin réseau sur chaque pilote |
| R8 | Facture Vercel gonflée par du trafic abusif | Limite de débit ; plafond de dépense avec alerte |
| R9 | Conformité : exemption de consentement visée, non confirmée par un juriste ; seuil des faibles effectifs à caler sur la grille de la CNIL | Relecture juridique avant toute promesse commerciale |
| R10 | Historique Plausible incomplet | Lacunes déclarées, jamais comblées |
| R11 | Fonction Plausible utilisée sans qu'on le sache (lien partagé, rapport mensuel) | Inventaire par Mickaël avant résiliation |
| R12 | Dépôt public : mécanismes du produit lisibles | Décision de Mickaël sur un dépôt privé avant le premier commit de code |
| R13 | Cockpit synchronisé avec Lovable | Commits simples, pas de réécriture d'historique |
| R14 | Dépendance sous licence contaminante | Contrôle automatique des licences au build |
| R15 | Trafic IA sous-compté, ou source déclarée prise pour une preuve | Mention « plancher » ; référent observé et campagne déclarée séparés |

## 4. Décisions : état

| # | Sujet | État |
| --- | --- | --- |
| 1 | Moteur propriétaire, schéma `analytics` dans la base OIA pour le pilote | Accord de principe recommandé par la relecture ; **validation d'implémentation attendue de Mickaël** sur cette révision 2 |
| 2 | Dépôt | Recommandation de la relecture : dépôt privé pour le collecteur et le moteur, contrat des vues et intégration cockpit dans OIA. **À confirmer par Mickaël**, qui crée le dépôt |
| 3 | Branche | Branche de session pour la revue documentaire. Fusion vers `main` sur une révision approuvée |
| 4 | Sous-domaine et pilotes | **Noms à donner par Mickaël** |
| 5 | Liens partagés et rapports par courriel | **Usage à vérifier par Mickaël** |
| 6 | Second projet Vercel | Favorable ; **création et plafond soumis à l'accord explicite de Mickaël** |
| 7 | Écran croisé Visibility et Analytics | Reporté après la résiliation, conformément au classement P2 de Mickaël |

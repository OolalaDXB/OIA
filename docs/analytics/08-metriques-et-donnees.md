# OIA Analytics Engine · Métriques, modèle de données et reprise de l'historique

Date : 27 novembre 2026, **révision 2** (après relecture externe : dédoublonnage, accusé de réception, coupure à minuit, faibles effectifs, séparation du référent observé et de la campagne déclarée, recalcul ciblé, cohérence site et client). **Proposition, rien n'est appliqué ni codé.** Remplace `03-schema-et-connecteurs.md`.

## 1. Définitions des métriques

Chaque métrique a une seule définition, écrite ici, implémentée une fois en SQL, et vérifiée par un scénario rejoué (section 5). **Le jour est le jour civil du site** (`analytics.sites.fuseau`), pour le découpage des agrégats comme pour l'identifiant du visiteur.

| Métrique | Définition | Calcul |
| --- | --- | --- |
| **Page vue** | Un événement de type page, accepté par le collecteur, compté une seule fois quel que soit le nombre de renvois | `count(*)` des événements de type page |
| **Visiteur unique du jour** | Identifiant distinct ayant au moins une page vue ce jour-là. L'identifiant change à minuit, heure du site | `count(distinct visiteur)` par jour |
| **Visiteurs quotidiens cumulés** (sur une période) | **Somme des visiteurs uniques de chaque jour.** Une personne revenue trois jours compte trois fois. Métrique propre à OIA, affichée sous ce nom : ce n'est pas un nombre de personnes distinctes sur la période, que la conception interdit de calculer | `sum(visiteurs)` des lignes quotidiennes |
| **Visite** (session) | Suite d'événements d'un même identifiant sur un même site, sans interruption de plus de 30 minutes. **Une visite ne franchit jamais minuit** : une navigation à cheval sur minuit compte deux visites | Nouvelle visite quand l'écart avec l'événement précédent dépasse 30 minutes (`lag`) |
| **Référent observé** | Hôte de l'en-tête référent de la première page de la visite, s'il n'appartient pas aux domaines du site. C'est un fait transmis par le navigateur | Colonne `referent_hote` de la session |
| **Campagne déclarée** | Valeurs `utm_source` (à défaut `source`, puis `ref`), `utm_medium`, `utm_campaign`, `utm_content`, `utm_term` de l'adresse de la première page. C'est une déclaration contenue dans le lien, que n'importe qui peut écrire | Colonnes `utm_*` de la session, plus `parametre_source` (lequel des trois paramètres) |
| **Source affichée** | Libellé de présentation, calculé à la lecture : campagne déclarée si présente, sinon référent observé, sinon « direct ». Les deux champs d'origine restent consultables | Vue |
| **Moteur IA** | Classement à la lecture par la table `ai_referrers`, avec sa **preuve** : `referent_observe` ou `campagne_declaree`. Les deux ne sont jamais fondus dans un même compteur | Vue |
| **Page d'entrée, page de sortie** | Chemin de la première et de la dernière page vue de la visite | Colonnes de la session |
| **Rebond** | Visite d'une seule page vue et sans événement personnalisé | `pages_vues = 1 and evenements = 0` |
| **Taux de rebond** | Rebonds divisés par visites. Non mesurable sans visite | `sum(rebonds) / sum(visites)` |
| **Durée de visite** | Instant du dernier événement moins instant du premier. Zéro pour une visite d'un seul événement | `fin - debut` |
| **Durée moyenne** | Somme des durées divisée par le nombre de visites, rebonds compris | `sum(duree_s) / sum(visites)` |
| **Pays** | Pays de l'adresse IP vue par le collecteur. Jamais plus fin | Colonne de la session |
| **Appareil, navigateur, système** | Familles déduites de l'agent utilisateur ; l'agent n'est pas conservé | Colonnes de la session |

### Limites connues, à afficher et non à cacher

| Limite | Effet | Traitement |
| --- | --- | --- |
| Coupure des visites à minuit, heure du site | Une navigation à cheval sur minuit compte deux visites et deux visiteurs | Assumé et expliqué au client. C'est le prix d'un identifiant strictement quotidien, sans aucun lien d'un jour à l'autre |
| « Visiteurs quotidiens cumulés » n'est pas le « visiteurs uniques » d'un tableau de bord Plausible sur une période | La somme des jours peut dépasser le chiffre que Plausible affichait pour la même période | Libellé distinct ; avertissement sur l'historique importé ; pas de parité revendiquée |
| La durée ignore le temps passé sur la dernière page | Durées sous-estimées ; nulle pour un rebond | Affichée comme telle. Option par site d'un signal de départ de page, au prix d'une seconde requête |
| Même adresse IP et même navigateur (bureau, famille) | Plusieurs personnes comptées comme une | Inhérent à toute mesure sans cookie |
| Changement de réseau dans la journée (mobile) | Une personne comptée deux fois | Idem |
| Bloqueurs de contenu | Visites non comptées | Écart visible pendant la collecte parallèle |
| Référent absent (applications, certains assistants IA) | Trafic IA sous-compté, rangé en « direct » | Mention « plancher » permanente |
| Robots non reconnus | Sur-comptage | Compteur de rejets, règle d'anomalie de volume, comparaison avec Plausible |

## 2. Modèle de données (schéma `analytics`, base OIA)

Tenancy : `vis.client` et `vis.client_member`. Un site Analytics est un site Visibility. Seule la table `analytics.sites` référence le schéma `vis` : toutes les autres référencent `analytics.sites`, ce qui limite le couplage à un seul point.

```sql
create schema if not exists analytics;

-- Configuration. La clé composée garantit en base que le site appartient bien au client.
create table analytics.sites (
  site_id            text primary key,
  client_id          text not null,
  cle_publique       text not null unique,          -- figure dans le script ; n'est pas un secret
  domaines           text[] not null,               -- hôtes acceptés par le collecteur
  fuseau             text not null default 'Europe/Paris',
  actif              boolean not null default true,
  signal_depart      boolean not null default false,
  conservation_evenements_j  int not null default 30 check (conservation_evenements_j between 2 and 90),
  conservation_sessions_mois int not null default 25 check (conservation_sessions_mois between 1 and 25),
  script_verifie_le  timestamptz,
  dernier_evenement_le timestamptz,
  bascule_le         date,
  cree_le            timestamptz not null default now(),
  unique (site_id, client_id),
  foreign key (site_id, client_id) references vis.site (id, client_id) on delete restrict
);

-- Sel quotidien. Lu par le seul collecteur. Supprimé 48 heures après la fin du jour qu'il sert.
create table analytics.sel (
  jour date primary key,
  sel  bytea not null check (octet_length(sel) = 32)
);

-- Événements bruts. Partitionnés par jour de réception ; une partition se supprime d'un coup.
create table analytics.evenement (
  id            uuid not null,              -- tiré par le script, réutilisé à l'identique en cas de renvoi
  site_id       text not null,
  client_id     text not null,
  recu_le       timestamptz not null,
  jour_site     date not null,              -- jour civil du site : sert au calcul et à l'identifiant
  visiteur      bytea not null,             -- 16 octets, sel du jour du site. Aucune autre empreinte
  type          smallint not null,          -- 1 page, 2 événement personnalisé, 3 départ de page
  nom           text,
  hote          text not null,
  chemin        text not null,
  referent_hote text,                       -- observé (en-tête)
  parametre_source text,                    -- 'utm_source', 'source' ou 'ref'
  utm_source text, utm_medium text, utm_campaign text, utm_content text, utm_term text,   -- déclarés (adresse)
  pays          char(2),
  appareil      text, navigateur text, systeme text,
  proprietes    jsonb,
  primary key (recu_le, id),
  foreign key (site_id, client_id) references analytics.sites (site_id, client_id)
) partition by range (recu_le);
-- Sur chaque partition : index unique (site_id, id), créé avec la partition.

-- Une ligne par visite. Recalculée par le moteur ; jamais écrite par le collecteur ; jamais exposée ligne à ligne.
create table analytics.session (
  site_id      text not null,
  client_id    text not null,
  session_id   uuid not null,               -- dérivé du visiteur et du début : stable au recalcul
  jour         date not null,
  debut        timestamptz not null,
  fin          timestamptz not null,
  visiteur     bytea not null,
  pages_vues   int not null,
  evenements   int not null,
  rebond       boolean not null,
  duree_s      int not null,
  page_entree  text not null,
  page_sortie  text not null,
  referent_hote text,
  parametre_source text,
  utm_source text, utm_medium text, utm_campaign text, utm_content text, utm_term text,
  pays char(2), appareil text, navigateur text, systeme text,
  primary key (site_id, session_id),
  foreign key (site_id, client_id) references analytics.sites (site_id, client_id)
);
create index session_site_jour on analytics.session (site_id, jour);

-- Agrégats quotidiens. Cible commune du moteur et de l'import.
create table analytics.daily (
  site_id     text not null,
  client_id   text not null,
  jour        date not null,
  provenance  text not null check (provenance in ('oia_analytics', 'plausible_csv')),
  dimension   text not null check (dimension in
                ('total', 'referent', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
                 'source_plausible',      -- libellé de source déjà fusionné par Plausible, repris tel quel
                 'page', 'page_entree', 'page_sortie', 'pays', 'appareil', 'navigateur', 'systeme', 'evenement')),
  cle         text not null default '',
  visiteurs   int, visites int, pages_vues int, rebonds int, duree_s bigint,   -- null : mesure non fournie
  lot         text not null,
  ecrit_le    timestamptz not null default now(),
  primary key (site_id, jour, provenance, dimension, cle),
  check ((dimension = 'total') = (cle = '')),
  foreign key (site_id, client_id) references analytics.sites (site_id, client_id)
);

-- Ce qui reste à calculer : rempli par l'écriture d'un événement, vidé par le moteur.
create table analytics.a_calculer (
  site_id text not null, jour date not null, depuis timestamptz not null default now(),
  primary key (site_id, jour)
);

-- Qualité de la collecte : refus par motif, sans le contenu.
create table analytics.rejet (
  site_id text not null default '', jour date not null, motif text not null, nombre bigint not null,
  primary key (jour, motif, site_id)
);

-- Suivi de la charge imposée à la base : une ligne par passage du moteur.
create table analytics.passage (
  debute_le timestamptz primary key, duree_ms int not null, couples int not null,
  evenements_lus bigint not null, sessions_ecrites bigint not null
);

-- Correspondance → moteur IA, versionnée, globale (définition : 03-schema-et-connecteurs.md).
-- type_motif 'domaine' s'applique au référent observé ; 'libelle' à la campagne déclarée ou à source_plausible.
create table analytics.ai_referrers ( /* inchangée */ );
```

### Identifiant du visiteur

`visiteur = HMAC-SHA-256(sel du jour du site, site_id | adresse IP | agent utilisateur)`, tronqué à 16 octets.

- Le sel du jour J sert à un site tant que sa date locale est J. Il est supprimé 48 heures après la fin de ce jour.
- **Une seule empreinte par événement.** La révision 1 conservait aussi l'empreinte calculée avec le sel de la veille, pour raccorder les visites à minuit. Ces paires auraient permis de chaîner les jours d'un visiteur à l'adresse et au navigateur stables, même après suppression des sels. Supprimé : aucun lien d'un jour à l'autre n'existe en base.

### Écriture par le collecteur : une fois, et confirmée

Fonction `analytics.ingerer(evenement jsonb)`, seule porte d'écriture :

1. vérifie la clé publique, le site actif, l'hôte dans les domaines déclarés ;
2. prend un verrou consultatif sur `(site_id, id)` pour la durée de la transaction ;
3. cherche `(site_id, id)` dans les partitions des dernières 48 heures : s'il existe, ne fait rien et répond « déjà reçu » ;
4. sinon insère, inscrit `(site_id, jour_site)` dans `analytics.a_calculer`, met à jour `dernier_evenement_le` (et `script_verifie_le` au premier événement).

Le collecteur **ne répond au navigateur qu'après le retour de cette fonction** : un accusé de réception signifie que l'événement est écrit. En cas d'échec de la base, il répond par une erreur ; le script renvoie une fois, avec le même identifiant. Il n'y a donc ni événement accepté puis perdu, ni double compte : un renvoi une seconde plus tard, ou après minuit, retrouve l'identifiant et ne crée rien. La fenêtre de 48 heures couvre largement la durée de vie d'une page ouverte.

Accès du collecteur : un **rôle Postgres dédié**, connecté par le pooler, qui n'a que le droit d'exécuter `ingerer` et de lire le sel du jour. **La clé de service générale n'est jamais donnée au collecteur, sans repli possible** : si ce rôle ne peut pas être créé, le déploiement s'arrête.

### Le moteur : recalcul ciblé

`analytics.calculer()`, lancée par `pg_cron` toutes les 5 minutes :

1. lit `analytics.a_calculer` ; **ne traite que les couples (site, jour) qui ont reçu des événements** depuis le dernier passage. Un site sans trafic ne coûte rien ;
2. pour chaque couple : relit les événements de ce jour, écarte les identifiants au volume anormal (comptés dans `analytics.rejet`), découpe les visites, écrit les sessions par insertion ou mise à jour des seules lignes changées, puis réécrit les agrégats `oia_analytics` du jour ;
3. inscrit une ligne dans `analytics.passage` (durée, volumes).

`analytics.recalculer(site, du, au)` rejoue le même calcul à la demande, sur les jours encore présents en brut : c'est la voie de correction après un changement de règle.

Tâches annexes dans `pg_cron` : création des partitions à venir, suppression des partitions échues, tirage du sel du lendemain, suppression des sels échus, purge des sessions échues.

### Lecture : des agrégats, jamais des lignes de visite

| Vue ou fonction de contrat | Usage |
| --- | --- |
| `ana_sites_v1` | Sites, statut du script, extrait à coller, date de bascule |
| `ana_jour_v1` | Agrégats du jour retenu, avec provenance |
| `ana_filtrer_v1(site, du, au, filtres)` | Filtres croisés : **rend des agrégats**, calculés sur les sessions |
| `ana_temps_reel_v1` | Visiteurs et pages des 5 dernières minutes (P1), en nombres |
| `ana_trafic_ia_v1` | Visites par moteur IA et par jour, **par preuve** (référent observé, campagne déclarée) |
| `ana_pages_v1` | Trafic par page, pour SEO Command |
| `ana_qualite_v1` | Rejets par motif, taille du schéma et du projet, durée des passages |
| `ana_ecart_v1` | Plausible et OIA côte à côte sur les jours communs |

**Règle des faibles effectifs.** Retirer l'identifiant d'une ligne de visite ne suffit pas : une combinaison de filtres (page, pays, appareil, heure) peut isoler une personne. Donc :

- aucune vue de contrat ne rend de ligne de visite ; la table `analytics.session` n'est lisible ni par `authenticated` ni par Shyrka ;
- un résultat filtré dont l'effectif est inférieur à un seuil n'est pas rendu : la réponse dit « effectif trop faible », et les lignes de ventilation sous le seuil sont regroupées en « autres » ;
- le seuil est un paramètre (valeur de départ proposée : 5 visites), **à caler sur la grille d'auto-évaluation de la CNIL**, que cette session n'a pas pu lire ;
- la même règle s'applique à Shyrka et aux agents de SEO Command, qui passent par les mêmes fonctions.

RLS : lecture par les membres du client sur `sites` et `daily` ; aucune lecture de `evenement`, `session` ni `sel` par `authenticated` ; aucune écriture hors fonctions.

## 3. Collecte : règles du collecteur

Dans l'ordre, chaque refus incrémentant `analytics.rejet` avec son motif :

1. Corps de moins de 4 Ko, JSON valide, schéma strict (champs inconnus refusés, longueurs bornées : chemin 500, nom d'événement 64, 20 propriétés au plus).
2. Clé publique connue et site actif (configuration gardée en mémoire 60 secondes).
3. Hôte de la page dans les domaines déclarés du site.
4. Agent utilisateur absent, ou reconnu comme robot ou navigateur sans interface.
5. Calcul de l'identifiant, lecture du pays, réduction de l'agent à trois familles. L'adresse IP et l'agent sortent de la mémoire avec la requête.
6. Écriture par `ingerer`, puis réponse.

### Adresse IP réellement vue : à vérifier sur le chemin réseau des pilotes

L'identifiant, le pays et la limite de débit reposent sur l'adresse IP reçue par le collecteur. Si un proxy s'intercale (sous-domaine de collecte placé derrière un service de proxy, ou script relayé par le domaine d'un client), l'adresse reçue devient celle du proxy : tous les visiteurs se confondent, le pays est faux, la limite de débit frappe tout le monde.

- Le sous-domaine de collecte est configuré **sans proxy intermédiaire** (résolution DNS directe vers l'hébergeur).
- Test de mise en service, sur chaque site pilote : deux appareils sur deux réseaux différents doivent produire deux identifiants et le bon pays ; un point de diagnostic rend le pays vu et indique si un en-tête de relais est présent, sans jamais rendre l'adresse.
- Le relais par le domaine du client (parade aux bloqueurs) reste hors périmètre tant qu'un en-tête de confiance n'est pas conçu pour lui.

Les journaux d'accès de l'hébergeur contiennent des adresses IP : leur durée de conservation est à vérifier au déploiement, et aucun export de journaux ne doit être activé.

## 4. Reprise de l'historique Plausible, sans rien inventer

Source : l'export complet du site (Réglages › Imports & Exports), un fichier CSV par tableau, au grain quotidien.

| Fichier de l'export | Dimension dans `analytics.daily` | Mesures reprises |
| --- | --- | --- |
| `imported_visitors` | `total` | visiteurs, visites, pages vues, rebonds, durée |
| `imported_sources`, colonne `referrer` | `referent` (hôte) | celles que le fichier porte |
| `imported_sources`, colonnes `utm_*` | `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term` | idem |
| `imported_sources`, colonne `source` | `source_plausible` : libellé déjà fusionné par Plausible, **repris tel quel, sans le redistribuer** entre référent et campagne | idem |
| `imported_pages` | `page` | idem |
| `imported_entry_pages`, `imported_exit_pages` | `page_entree`, `page_sortie` | idem |
| `imported_locations` | `pays` (région et ville non reprises) | idem |
| `imported_devices`, `imported_browsers`, `imported_operating_systems` | `appareil`, `navigateur`, `systeme` | idem |
| `imported_custom_events` | `evenement` | idem |

Règles :

- Provenance `plausible_csv` sur chaque ligne ; `lot` = empreinte SHA-256 du fichier. Écriture par jour entier : réimporter le même export, ou un export plus long, ne crée aucun doublon.
- **Colonne absente = valeur `null`**, affichée « non disponible dans l'historique importé ». Jamais zéro, jamais une estimation.
- **Visiteurs** : l'historique porte des visiteurs par jour. Leur somme sur une période est affichée sous le nom « visiteurs quotidiens cumulés », avec l'avertissement qu'elle peut dépasser le chiffre du tableau de bord de Plausible pour la même période (indiqué par la documentation de Plausible selon la relecture ; non relu depuis cette session).
- **Trafic IA de l'historique** : une ligne `source_plausible` « ChatGPT » ne dit pas si le référent était observé ou si la source était déclarée. Elle est classée avec la preuve `source_plausible`, affichée à part ; seule la colonne `referrer` alimente « référent IA observé ».
- Ce que l'historique importé ne permettra pas, et que l'interface dira : filtres croisés, temps réel, parcours.
- L'export n'inclut pas les données que Plausible avait lui-même importées d'un autre outil.
- Colonnes exactes de plusieurs fichiers non confirmées : l'importateur lit l'en-tête, ignore une colonne inconnue, déclare une colonne attendue absente, et refuse en entier un fichier illisible en donnant le numéro de ligne. Un aperçu précède toute écriture.
- Priorité par site et par jour : `oia_analytics` à partir de `bascule_le`, `plausible_csv` avant. Jamais d'addition. La bascule est un geste humain.

## 5. Vérification de la justesse

| Test | Méthode | Attendu |
| --- | --- | --- |
| Scénarios de métriques | Jeu d'événements écrit à la main (visites simples, rebond, retour après 31 minutes, navigation à cheval sur minuit, deux sources) passé dans le moteur sur Postgres jetable | Valeurs exactes, calculées à la main et inscrites dans le test. À cheval sur minuit : deux visites |
| **Réponse perdue puis renvoi** | L'écriture réussit, la réponse est coupée avant le navigateur, le script renvoie le même identifiant | **Une seule page vue** |
| Renvoi après minuit | Même identifiant envoyé à 23 h 59 min 59 s puis à 0 h 0 min 1 s | Une seule page vue, comptée le premier jour |
| Renvois concurrents | Vingt envois simultanés du même identifiant | Une seule ligne |
| Base indisponible | L'écriture échoue | Réponse d'erreur, aucune ligne ; le renvoi suivant aboutit, une seule ligne |
| Aucun lien entre jours | Même adresse et même agent sur trois jours | Trois identifiants sans relation ; aucune colonne ne permet de les rapprocher |
| Faibles effectifs | Filtre isolant moins de visites que le seuil | « Effectif trop faible » ; aucune ligne de visite rendue par aucune vue, à aucun rôle |
| Référent et campagne | Visite sans référent avec `utm_source=chatgpt` ; visite avec référent `chatgpt.com` sans paramètre | La première n'apparaît jamais dans « référent IA observé » ; chacune sous sa preuve |
| Cohérence site et client | Insertion d'une ligne dont le client n'est pas celui du site | Refus par la base |
| Rôle du collecteur | Tentatives de lecture et d'écriture hors `ingerer` | Toutes refusées |
| Bout en bout | Navigateur piloté sur une page de test, navigation SPA comprise | Valeurs exactes ; aucun cookie, aucune écriture de stockage |
| Robots | Liste d'agents de robots connus et liste d'agents de navigateurs réels | 100 % de refus sur la première, 0 refus sur la seconde |
| Idempotence | Double import, double calcul | Aucune ligne en plus, aucune valeur changée |
| Vie privée | Recherche de toute valeur ressemblant à une adresse IP ; âge des sels | Aucune ; aucun sel échu |
| Charge sur le cockpit | Injection d'événements pendant que des requêtes de Visibility sont chronométrées | Voir les seuils du plan |

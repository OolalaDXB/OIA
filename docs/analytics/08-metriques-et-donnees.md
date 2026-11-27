# OIA Analytics Engine · Métriques, modèle de données et reprise de l'historique

Date : 27 novembre 2026. **Proposition, rien n'est appliqué ni codé.** Remplace `03-schema-et-connecteurs.md`.

## 1. Définitions des métriques

Chaque métrique a une seule définition, écrite ici, implémentée une fois en SQL, et vérifiée par un scénario rejoué (section 5). Le fuseau de découpage des jours est celui du site (`analytics.sites.fuseau`).

| Métrique | Définition | Calcul |
| --- | --- | --- |
| **Page vue** | Un événement de type page, accepté par le collecteur, dédoublonné par son identifiant | `count(*)` des événements de type page |
| **Visite** (session) | Suite d'événements d'un même identifiant de visiteur sur un même site, sans interruption de plus de 30 minutes | Nouvelle visite quand l'écart avec l'événement précédent dépasse 30 minutes (fonction de fenêtre `lag`) |
| **Visiteur unique du jour** | Identifiant distinct ayant au moins une page vue ce jour-là | `count(distinct visiteur)` par jour |
| **Visiteurs sur une période** | **Somme des visiteurs uniques de chaque jour.** Une personne revenue trois jours compte trois fois. Affiché sous le libellé « visiteurs uniques par jour, cumulés » | `sum(visiteurs)` des lignes quotidiennes |
| **Source** | Fixée à la première page de la visite. Ordre : `utm_source`, puis `source`, puis `ref`, puis l'hôte du référent. Référent ignoré s'il appartient aux domaines du site. Sinon « direct » | Colonne de la session |
| **Campagne** | `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term` de la première page de la visite | Colonnes de la session |
| **Page d'entrée, page de sortie** | Chemin de la première et de la dernière page vue de la visite | Colonnes de la session |
| **Rebond** | Visite d'une seule page vue et sans événement personnalisé | `pages_vues = 1 and evenements = 0` |
| **Taux de rebond** | Rebonds divisés par visites. Non mesurable sans visite | `sum(rebonds) / sum(visites)` |
| **Durée de visite** | Instant du dernier événement moins instant du premier. Vaut zéro pour une visite d'un seul événement | `fin - debut` |
| **Durée moyenne** | Somme des durées divisée par le nombre de visites, rebonds compris (même convention que Plausible, pour rester comparable) | `sum(duree_s) / sum(visites)` |
| **Pays** | Pays de l'adresse IP, donné par l'hébergeur du collecteur. Jamais plus fin | Colonne de la session |
| **Appareil, navigateur, système** | Familles déduites de l'agent utilisateur par des règles maison ; l'agent lui-même n'est pas conservé | Colonnes de la session |
| **Moteur IA** | Source classée par la table `ai_referrers`, à la lecture | Jointure dans la vue |

### Limites connues, à afficher et non à cacher

| Limite | Effet | Traitement |
| --- | --- | --- |
| La durée ignore le temps passé sur la dernière page | Durées sous-estimées ; nulle pour un rebond | Affichée comme telle. Option par site d'un signal de départ de page (P1), au prix d'une seconde requête |
| L'identifiant change à minuit UTC | Une visite à cheval sur minuit serait coupée | Le collecteur calcule aussi l'identifiant sous le sel de la veille ; le moteur raccorde la visite |
| Même adresse IP et même navigateur (bureau, famille) | Plusieurs personnes comptées comme une | Inhérent à toute mesure sans cookie |
| Changement de réseau dans la journée (mobile) | Une personne comptée deux fois | Idem |
| Bloqueurs de contenu | Visites non comptées | Écart visible pendant la collecte parallèle |
| Référent absent (applications, certains assistants IA) | Trafic IA sous-compté, rangé en « direct » | Mention « plancher » permanente |
| Robots non reconnus | Sur-comptage | Compteur de rejets, règle d'anomalie de volume, comparaison avec Plausible |

## 2. Modèle de données (schéma `analytics`, base OIA)

Tenancy : `vis.client` et `vis.client_member`. Un site Analytics est un site Visibility (`vis.site`).

```sql
create schema if not exists analytics;

-- Configuration. Rien n'est codé en dur : un site se déclare ici.
create table analytics.sites (
  site_id            text primary key references vis.site(id) on delete restrict,
  client_id          text not null references vis.client(id) on delete restrict,
  cle_publique       text not null unique,          -- figure dans le script ; n'est pas un secret
  domaines           text[] not null,               -- hôtes acceptés par le collecteur
  fuseau             text not null default 'Europe/Paris',
  actif              boolean not null default true,
  signal_depart      boolean not null default false, -- option P1 : durée de la dernière page
  conservation_evenements_j int not null default 30 check (conservation_evenements_j between 1 and 90),
  conservation_sessions_mois int not null default 25 check (conservation_sessions_mois between 1 and 25),
  script_verifie_le  timestamptz,                   -- posé par le premier événement accepté
  dernier_evenement_le timestamptz,
  bascule_le         date,                          -- premier jour où OIA Analytics fait foi
  cree_le            timestamptz not null default now()
);

-- Sel quotidien. Lu par le seul collecteur. Purgé après 48 heures.
create table analytics.sel (
  jour date primary key,
  sel  bytea not null check (octet_length(sel) = 32)
);

-- Événements bruts. Partitionnés par jour ; une partition se supprime d'un coup.
create table analytics.evenement (
  id            uuid not null,              -- tiré par le script : rend le renvoi sans effet
  site_id       text not null,
  recu_le       timestamptz not null,
  visiteur      bytea not null,             -- 16 octets, sel du jour
  visiteur_veille bytea,                    -- même calcul sous le sel de la veille (raccord à minuit)
  type          smallint not null,          -- 1 page, 2 événement personnalisé, 3 départ de page
  nom           text,                       -- événement personnalisé
  hote          text not null,
  chemin        text not null,
  referent_hote text,
  source_param  text,                       -- utm_source, source ou ref
  utm_medium text, utm_campaign text, utm_content text, utm_term text,
  pays          char(2),
  appareil      text, navigateur text, systeme text,
  proprietes    jsonb,                      -- événements personnalisés (P1), tailles bornées
  primary key (recu_le, id)
) partition by range (recu_le);

-- Une ligne par visite. Recalculée par le moteur ; jamais écrite par le collecteur.
create table analytics.session (
  site_id      text not null references analytics.sites(site_id),
  client_id    text not null,
  session_id   uuid not null,               -- dérivé du visiteur et du début : stable au recalcul
  jour         date not null,               -- jour du début, dans le fuseau du site
  debut        timestamptz not null,
  fin          timestamptz not null,
  visiteur     bytea not null,
  pages_vues   int not null,
  evenements   int not null,
  rebond       boolean not null,
  duree_s      int not null,
  page_entree  text not null,
  page_sortie  text not null,
  source       text not null,               -- hôte du référent, valeur du paramètre, ou 'direct'
  utm_medium text, utm_campaign text, utm_content text, utm_term text,
  pays char(2), appareil text, navigateur text, systeme text,
  primary key (site_id, session_id)
);
create index session_site_jour on analytics.session (site_id, jour);

-- Agrégats quotidiens. Cible commune du moteur et de l'import.
create table analytics.daily (
  site_id     text not null references analytics.sites(site_id),
  client_id   text not null,
  jour        date not null,
  provenance  text not null check (provenance in ('oia_analytics', 'plausible_csv')),
  dimension   text not null check (dimension in
                ('total', 'source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
                 'page', 'page_entree', 'page_sortie', 'pays', 'appareil', 'navigateur', 'systeme', 'evenement')),
  cle         text not null default '',
  visiteurs   int, visites int, pages_vues int, rebonds int, duree_s bigint,
              -- null : la provenance ne fournit pas cette mesure pour cette dimension. Jamais 0 par défaut
  lot         text not null,
  ecrit_le    timestamptz not null default now(),
  primary key (site_id, jour, provenance, dimension, cle),
  check ((dimension = 'total') = (cle = ''))
);

-- Qualité de la collecte : ce qui a été refusé, sans le contenu.
create table analytics.rejet (
  site_id text, jour date not null, motif text not null, nombre bigint not null,
  primary key (jour, motif, site_id)
);

-- Correspondance source → moteur IA : inchangée par rapport au premier cadrage (versionnée, globale).
create table analytics.ai_referrers ( /* voir 03-schema-et-connecteurs.md, section « Tables » */ );
```

### Le moteur : une fonction, rejouable

`analytics.calculer(jour)`, lancée par `pg_cron` toutes les 5 minutes pour aujourd'hui et hier :

1. relit les événements des deux jours ; raccorde les identifiants à cheval sur minuit ; écarte les identifiants au volume anormal (seuil configurable, compté dans `analytics.rejet`) ;
2. découpe les visites (30 minutes), calcule entrée, sortie, source, rebond, durée ; remplace les lignes de `analytics.session` de ces jours ;
3. recalcule les lignes `oia_analytics` de `analytics.daily` pour ces jours, par suppression puis insertion dans une transaction.

Recalcul complet de deux jours plutôt qu'incrémental : plus simple, sans état, et une correction de règle se propage en relançant la fonction sur les jours encore présents en brut. C'est le premier point à optimiser si le seuil de 60 secondes est franchi.

Tâches annexes, dans `pg_cron` aussi : création de la partition du lendemain, suppression des partitions échues, tirage du sel du jour, purge des sels de plus de 48 heures, purge des sessions échues.

### Écriture par le collecteur

Une seule fonction, `analytics.ingerer(evenement jsonb)`, exécutable par le seul rôle du collecteur : elle revérifie le site et le domaine, insère avec `on conflict do nothing` (renvoi sans effet), et pose `script_verifie_le` au premier événement. La vérification « le script remonte des données » est donc automatique.

### Lecture : vues de contrat

| Vue | Usage |
| --- | --- |
| `ana_sites_v1` | Sites, statut du script, extrait à coller, date de bascule |
| `ana_jour_v1` | Agrégats du jour retenu, avec provenance |
| `ana_sessions_v1` | Sessions (filtres croisés), sans l'identifiant de visiteur |
| `ana_temps_reel_v1` | Visiteurs et pages des 5 dernières minutes (P1) |
| `ana_trafic_ia_v1` | Visites par moteur IA, par jour |
| `ana_pages_v1` | Trafic par page, pour SEO Command |
| `ana_qualite_v1` | Rejets par motif, taille du schéma, durée du dernier calcul |
| `ana_ecart_v1` | Plausible et OIA côte à côte sur les jours communs |

RLS : lecture par les membres du client sur `sites`, `session`, `daily` ; aucune lecture de `evenement` ni de `sel` par `authenticated` ; aucune écriture hors fonctions. Mêmes tests de non-régression que dans le premier cadrage, complétés par : un membre ne lit jamais d'identifiant de visiteur ; le rôle du collecteur ne peut rien lire d'autre que le sel et rien écrire hors `ingerer`.

## 3. Collecte : règles du collecteur

Dans l'ordre, chaque refus incrémentant `analytics.rejet` avec son motif :

1. Corps de moins de 4 Ko, JSON valide, schéma strict (champs inconnus refusés, longueurs bornées : chemin 500, nom d'événement 64, 20 propriétés au plus).
2. Clé publique connue et site actif (configuration gardée en mémoire 60 secondes).
3. Hôte de la page dans les domaines déclarés du site : une clé recopiée sur un autre site ne pollue pas les chiffres.
4. Agent utilisateur absent, ou reconnu comme robot ou navigateur sans interface.
5. Calcul de l'identifiant, lecture du pays, réduction de l'agent à trois familles. L'adresse IP et l'agent sortent de la mémoire avec la requête.
6. Réponse immédiate (202), écriture en base après la réponse.

En amont, une règle de débit du pare-feu de l'hébergeur par adresse IP. Les journaux d'accès de l'hébergeur contiennent des adresses IP : leur durée de conservation est à vérifier au déploiement, et aucun export de journaux ne doit être activé.

## 4. Reprise de l'historique Plausible, sans rien inventer

Source : l'export complet du site (Réglages › Imports & Exports), un fichier CSV par tableau, au grain quotidien.

| Fichier de l'export | Dimension dans `analytics.daily` | Mesures reprises |
| --- | --- | --- |
| `imported_visitors` | `total` | visiteurs, visites, pages vues, rebonds, durée |
| `imported_sources` | `source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term` | celles que le fichier porte |
| `imported_pages` | `page` | celles que le fichier porte |
| `imported_entry_pages`, `imported_exit_pages` | `page_entree`, `page_sortie` | idem |
| `imported_locations` | `pays` (le détail région et ville n'est pas repris) | idem |
| `imported_devices`, `imported_browsers`, `imported_operating_systems` | `appareil`, `navigateur`, `systeme` | idem |
| `imported_custom_events` | `evenement` | idem |

Règles :

- Provenance `plausible_csv` sur chaque ligne ; `lot` = empreinte SHA-256 du fichier. Écriture par jour entier : réimporter le même export, ou un export plus long, ne crée aucun doublon.
- **Colonne absente = valeur `null`**, affichée « non disponible dans l'historique importé ». Jamais zéro, jamais une estimation.
- Ce que l'historique importé **ne permettra pas**, et que l'interface dira : filtres croisés (pas de sessions), temps réel, parcours. Les noms de sources de Plausible sont normalisés par lui (« ChatGPT » et non `chatgpt.com`) : `ai_referrers` porte donc des règles de type « libellé » à côté des règles de type « domaine ».
- Limite vérifiée par extrait : l'export **n'inclut pas** les données que Plausible avait lui-même importées d'un autre outil.
- Colonnes exactes de plusieurs fichiers non confirmées : l'importateur lit l'en-tête, ignore une colonne inconnue, déclare une colonne attendue absente, et refuse en entier un fichier illisible en donnant le numéro de ligne. Un aperçu précède toute écriture.
- Priorité par site et par jour : `oia_analytics` à partir de `bascule_le`, `plausible_csv` avant. Jamais d'addition. La bascule est un geste humain, après lecture de `ana_ecart_v1`.

Avant la résiliation : un dernier export, importé et vérifié, puis conservé hors dépôt.

## 5. Vérification de la justesse

| Test | Méthode | Attendu |
| --- | --- | --- |
| Scénarios de métriques | Jeu d'événements écrit à la main (visites simples, rebond, retour après 31 minutes, visite à cheval sur minuit, deux sources, renvoi du même événement) passé dans le moteur sur Postgres jetable | Valeurs exactes, calculées à la main et inscrites dans le test |
| Bout en bout | Navigateur piloté (Playwright) sur une page de test, y compris navigation SPA | Mêmes valeurs exactes ; aucun cookie, aucune écriture de stockage |
| Robots | Liste d'agents de robots connus et liste d'agents de navigateurs réels | 100 % de refus sur la première, 0 refus sur la seconde |
| Parité TypeScript et SQL | Mêmes exemples de sources et de référents des deux côtés | Classement identique |
| Idempotence | Double envoi, double import, double calcul | Aucune ligne en plus, aucune valeur changée |
| Vie privée | Recherche de toute colonne ou valeur ressemblant à une adresse IP ; âge des sels | Aucune ; aucun sel de plus de 48 heures |
| Charge | 10 000 événements injectés en rafale | Taux de perte et temps de réponse relevés (cibles dans le plan) |

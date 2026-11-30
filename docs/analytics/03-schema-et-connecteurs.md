# OIA Analytics · Livrables 3 et 4 : schéma côté OIA et interface des connecteurs

> **Remplacé le 27 novembre 2026.** Ce document décrit le premier cadrage (fork d'Umami), abandonné. Voir `adr/0002-moteur-proprietaire.md`, `08-metriques-et-donnees.md` et `10-parite-et-plan.md`. Conservé pour la définition de `ai_referrers` et l'historique des décisions.

Date : 27 novembre 2026. **Proposition, rien n'est appliqué ni codé.** Le SQL ci-dessous deviendra `packages/database/supabase/migrations/0025_analytics.sql` après validation, testé sur le Postgres jetable (`packages/database/test/pg/banc.ts`), puis appliqué par Mickaël selon la procédure de la 0008.

## Livrable 3 : schéma Supabase minimal (agrégats seulement)

### Conventions reprises de Visibility

- Tables dans un schéma non exposé (`analytics`), lecture du cockpit par des vues `public.*_v1` en `security_invoker`. Les noms du mandat sont ceux des vues : `analytics_sites_v1`, `analytics_daily_v1`, `ai_referrers_v1`.
- Tenancy : `vis.client` et `vis.client_member`, sans second modèle de comptes.
- Écriture : le service (worker) pour les agrégats ; des fonctions de contrat pour les gestes humains. Aucun `insert` accordé à `authenticated`.
- Les événements bruts restent dans la base d'Umami. Rien ici ne permet de reconstituer une visite : pas d'identifiant de session, pas d'adresse IP, pas d'agent utilisateur.

### Tables

```sql
create schema if not exists analytics;
revoke all on schema analytics from public;
grant usage on schema analytics to authenticated, service_role;

-- 1. Un site mesuré. Un site Analytics est un site Visibility.
create table analytics.sites (
  site_id            text primary key references vis.site(id) on delete restrict,
  client_id          text not null references vis.client(id) on delete restrict,   -- compte propriétaire
  domaine            text not null check (domaine ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  fuseau             text not null default 'Europe/Paris',                         -- découpage des jours
  source_active      text not null default 'aucune'
                       check (source_active in ('aucune', 'oia_analytics', 'plausible_api')),
  umami_website_id   uuid,            -- identifiant public (il figure dans le script du site), pas un secret
  plausible_site_id  text,            -- domaine déclaré chez Plausible, pendant la transition
  statut_script      text not null default 'non_installe'
                       check (statut_script in ('non_installe', 'en_attente', 'verifie', 'muet')),
  script_verifie_le  timestamptz,     -- premier événement reçu
  dernier_evenement_le timestamptz,   -- relu à chaque synchronisation ; « muet » après 48 h sans événement
  bascule_le         date,            -- premier jour complet où OIA Analytics fait foi (règle de priorité)
  cree_le            timestamptz not null default now()
);

-- 2. Agrégats quotidiens. Une ligne par site, jour, provenance, dimension et clé.
create table analytics.daily (
  site_id     text not null references analytics.sites(site_id) on delete restrict,
  client_id   text not null references vis.client(id) on delete restrict,
  jour        date not null,
  provenance  text not null check (provenance in ('oia_analytics', 'plausible_api', 'plausible_csv')),
  dimension   text not null check (dimension in ('total', 'referrer', 'entry_page')),
  cle         text not null default '',   -- '' pour total ; domaine du référent ; chemin de la page d'entrée
  visiteurs   integer check (visiteurs >= 0),   -- null si la source ne le donne pas pour cette dimension
  visites     integer check (visites >= 0),
  pages_vues  integer check (pages_vues >= 0),
  lot         text not null,              -- empreinte SHA-256 du fichier importé, ou identifiant du passage
  ecrit_le    timestamptz not null default now(),
  primary key (site_id, jour, provenance, dimension, cle),
  check ((dimension = 'total') = (cle = ''))
);
create index daily_client_idx on analytics.daily (client_id, jour);

-- 3. Correspondance référent → moteur IA. Globale (pas par client), versionnée.
create table analytics.ai_referrers (
  id          bigint generated always as identity primary key,
  type_motif  text not null check (type_motif in ('domaine', 'libelle')),
              -- domaine : hôte du référent, sous-domaines compris (vis_ui.dans_domaine)
              -- libelle : nom de source normalisé par l'outil (ex. « chatgpt » chez Plausible), en minuscules
  motif       text not null check (motif = lower(motif) and char_length(motif) >= 2),
  moteur      text not null check (moteur ~ '^[a-z0-9-]{2,32}$'),   -- mêmes identifiants que vis.evidence.engine
  version     integer not null check (version >= 1),
  actif_du    date not null default current_date,
  retire_le   date,                       -- null : règle en vigueur
  justification text not null,            -- d'où vient la règle (documentation de l'éditeur, observation)
  cree_par    text not null,
  cree_le     timestamptz not null default now(),
  unique (type_motif, motif, version)
);
create unique index ai_referrers_en_vigueur on analytics.ai_referrers (type_motif, motif) where retire_le is null;
```

Pourquoi une table « longue » pour `analytics.daily` : le mandat demande les chiffres « par référent et par page d'entrée ». Aucune des trois sources ne fournit le croisement référent × page d'entrée dans son export courant (l'export CSV de Plausible sépare `imported_sources` et `imported_entry_pages`). Trois dimensions indépendantes (`total`, `referrer`, `entry_page`) reflètent ce que les sources donnent réellement, sans inventer de croisement.

### Idempotence

La clé primaire `(site_id, jour, provenance, dimension, cle)` est la garantie. Tout import est un `insert … on conflict … do update` : réimporter le même fichier, ou resynchroniser le même jour, réécrit les mêmes lignes. Pour qu'une ligne disparue de la source ne survive pas, l'écriture se fait par jour entier : dans une transaction, suppression des lignes `(site, jour, provenance)` puis insertion. La colonne `lot` dit quel fichier ou quel passage a produit la ligne.

### Règle de priorité entre sources (jamais d'addition)

Toutes les lignes de toutes les provenances sont conservées : c'est ce qui permet le rapport d'écart de P2. Mais **pour un site et un jour, une seule provenance est retenue**, pour toutes les dimensions de ce jour :

1. `oia_analytics`, si `bascule_le` est renseignée et que le jour est égal ou postérieur à `bascule_le` ;
2. sinon `plausible_api` ;
3. sinon `plausible_csv` ;
4. sinon `oia_analytics` (jour antérieur à la bascule, sans aucune donnée Plausible).

`bascule_le` est posée par un geste humain (fonction de contrat), une fois le rapport d'écart lu. Avant ce geste, Plausible fait foi sur la période de recouvrement. L'API passe devant le CSV parce qu'elle est relue chaque jour, alors qu'un export est figé à sa date.

```sql
create view analytics.jour_retenu as
select distinct on (d.site_id, d.jour) d.site_id, d.jour, d.provenance
from (select distinct site_id, jour, provenance from analytics.daily where dimension = 'total') d
join analytics.sites s on s.site_id = d.site_id
order by d.site_id, d.jour,
  case when d.provenance = 'oia_analytics' and s.bascule_le is not null and d.jour >= s.bascule_le then 0
       when d.provenance = 'plausible_api' then 1
       when d.provenance = 'plausible_csv' then 2
       else 3 end;
```

### Classification des référents

- Déterministe, en SQL, **à la lecture** : `analytics.daily` stocke le référent tel que normalisé (hôte en minuscules, sans `www.`) ; la vue le rapproche des règles en vigueur. Corriger une règle reclasse tout l'historique sans réimport ni déploiement.
- Modification par la fonction de contrat `ana_classer_referent(type_motif, motif, moteur, justification)` : elle retire la règle en vigueur (`retire_le`) et insère la suivante (`version + 1`). Réservée aux propriétaires d'un client `internal`. Aucune ligne n'est modifiée ni supprimée autrement : l'historique des règles reste lisible.
- Un référent non reconnu n'est jamais deviné : il reste « autre ». La vue `ana_referents_non_classes_v1` liste les domaines non classés les plus fréquents, pour décider d'une nouvelle règle.
- Jeu de règles initial : voir le livrable 5 (chaque règle porte sa justification ; celles qui ne sont pas vérifiées sur documentation sont marquées comme hypothèses).

### Vues de contrat (lues par le cockpit)

| Vue | Contenu |
| --- | --- |
| `analytics_sites_v1` | Sites du client : source active, statut du script, date de vérification, date de bascule, extrait de script à coller |
| `analytics_daily_v1` | Lignes du **jour retenu** seulement, avec leur `provenance` |
| `ai_referrers_v1` | Règles en vigueur et numéro de version |
| `ana_trafic_ia_v1` | Par site, jour et moteur : visites et pages vues des référents classés, provenance, version des règles. Visiteurs non sommés (voir ci-dessous) |
| `ana_ecart_v1` | Par site et jour de recouvrement : valeurs Plausible, valeurs OIA Analytics, écart absolu et relatif. Sans jugement |
| `ana_referents_non_classes_v1` | Référents non classés, par fréquence |

Règle de calcul : les **visites** et les **pages vues** s'additionnent d'un jour à l'autre et d'un référent à l'autre. Les **visiteurs uniques** non (une même personne revient). Les vues n'exposent donc jamais une somme de visiteurs ; l'écran croisé compare les mentions aux **visites**.

### RLS

```sql
alter table analytics.sites enable row level security;
alter table analytics.daily enable row level security;
alter table analytics.ai_referrers enable row level security;

create policy membres_lisent on analytics.sites for select
  using (exists (select 1 from vis.client_member m where m.user_id = auth.uid()::text and m.client_id = analytics.sites.client_id));
create policy membres_lisent on analytics.daily for select
  using (exists (select 1 from vis.client_member m where m.user_id = auth.uid()::text and m.client_id = analytics.daily.client_id));
create policy tous_lisent on analytics.ai_referrers for select to authenticated using (true);

revoke all on all tables in schema analytics from public, anon, authenticated;
grant select on all tables in schema analytics to authenticated;
grant select, insert, update, delete on analytics.sites, analytics.daily to service_role;
grant select on analytics.ai_referrers to service_role;   -- écriture par la seule fonction de contrat
```

Un déclencheur refuse une ligne dont `client_id` diffère de celui du site (`vis.site.client_id`), pour qu'une erreur du worker ne puisse pas ranger les chiffres d'un client chez un autre.

### Tests de non-régression (Postgres jetable, Vitest)

1. Un membre du client A ne lit aucune ligne du client B, dans les trois tables à locataire et dans chaque vue.
2. `anon` ne lit rien.
3. `authenticated` ne peut ni insérer, ni modifier, ni supprimer dans les trois tables.
4. Une ligne dont le `client_id` contredit celui du site est refusée.
5. `ana_classer_referent` est refusée à un membre d'un client externe et à un simple `viewer`.
6. Réimport : deux écritures du même lot donnent le même nombre de lignes et les mêmes valeurs.
7. Priorité : avec les trois provenances sur un même jour, la vue ne rend qu'une provenance, avant comme après `bascule_le` ; aucun total n'est la somme de deux sources.
8. Reclassement : ajouter une règle fait apparaître le moteur sur l'historique ; la retirer le fait disparaître.
9. Les colonnes des vues sont identiques au contrat ; les vues `vis_*` existantes sont inchangées ; le retour arrière remet la base dans son état initial.

## Livrable 4 : interface `AnalyticsSource` et adaptateurs

Paquet proposé : `packages/analytics` (`@oia/analytics`). Aucun identifiant de site, aucun domaine de client, aucune adresse de service dans le code : tout vient de `analytics.sites` et des variables d'environnement.

```ts
export type Provenance = "oia_analytics" | "plausible_api" | "plausible_csv";
export type Dimension = "total" | "referrer" | "entry_page";

/** Un site tel que configuré dans analytics.sites. */
export interface SiteMesure {
  siteId: string;
  domaine: string;
  /** Fuseau IANA : les jours sont découpés dans ce fuseau, pour toutes les sources. */
  fuseau: string;
  /** Identifiant du site chez la source (website id Umami, site_id Plausible). */
  refExterne: string;
}

/** Période en jours civils du fuseau du site, bornes incluses (AAAA-MM-JJ). */
export interface Periode { du: string; au: string }

export interface LigneJour {
  jour: string;
  dimension: Dimension;
  /** "" pour total ; hôte normalisé pour referrer ; chemin pour entry_page. */
  cle: string;
  /** null quand la source ne fournit pas cette mesure pour cette dimension. Jamais 0 par défaut. */
  visiteurs: number | null;
  visites: number | null;
  pagesVues: number | null;
}

export interface LotJours {
  provenance: Provenance;
  siteId: string;
  /** Jours entièrement couverts par ce lot : eux seuls sont réécrits en base. */
  joursCouverts: string[];
  lignes: LigneJour[];
  /** Empreinte du fichier (CSV) ou identifiant du passage (API). */
  lot: string;
  /** Ce que la source n'a pas pu donner, en clair (ex. « visiteurs par page d'entrée »). */
  lacunes: string[];
}

export interface AnalyticsSource {
  readonly provenance: Provenance;
  /** Ce que la source sait fournir : sert au cockpit pour dire « non mesurable » plutôt que 0. */
  readonly capacites: { dimensions: Dimension[]; visiteursParDimension: boolean };
  lireJours(site: SiteMesure, periode: Periode): Promise<LotJours>;
}

/** Réservé à la source qu'OIA administre (Umami). */
export interface AnalyticsProvisioner {
  /** Crée le site chez la source et rend son identifiant et l'extrait de script à coller. */
  creerSite(domaine: string, nom: string): Promise<{ refExterne: string; script: string }>;
  /** Le script remonte-t-il des données ? Date du dernier événement, ou null. */
  dernierEvenement(site: SiteMesure): Promise<string | null>;
}

/** Client HTTP injecté : les tests ne touchent jamais le réseau (même modèle que hygiene/gsc.ts). */
export type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string })
  => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;
```

### Les trois adaptateurs

| Adaptateur | Entrée | Configuration (variables d'environnement, jamais dans le dépôt) | Particularités |
| --- | --- | --- | --- |
| `creerSourceUmami(config, fetch)` : `AnalyticsSource` et `AnalyticsProvisioner` | API d'Umami | `OIA_ANALYTICS_URL`, `OIA_ANALYTICS_API_KEY` (clé d'API d'un compte dédié) | Par site et par jour : `/stats` (total), `/metrics/expanded?type=domain` (référents), `/metrics/expanded?type=entry` (pages d'entrée), bornes du jour calculées dans le fuseau du site |
| `creerSourcePlausibleApi(config, fetch)` : `AnalyticsSource` | API Stats v2 de Plausible | `PLAUSIBLE_API_KEY` | Respect du plafond horaire (compteur local, arrêt propre avant la limite), pagination |
| `creerSourcePlausibleCsv(fichiers)` : `AnalyticsSource` | Fichiers de l'export (`imported_visitors`, `imported_sources`, `imported_entry_pages`) | Aucune | Aucun réseau. `lot` = SHA-256 des fichiers. Colonnes inconnues ignorées, colonne attendue absente = lacune déclarée, ligne illisible = import refusé en entier avec le numéro de ligne |

### Fonctions pures partagées (testées sans réseau ni base)

- `normaliserReferent(valeur)` : hôte en minuscules, sans schéma, sans `www.`, sans chemin. Même règle que `vis_ui.domaine()`.
- `classerReferent(cle, regles)` : rend le moteur ou `null`. Miroir TypeScript de la vue SQL, avec un test de parité sur un même jeu d'exemples.
- `retenirProvenance(jour, provenancesPresentes, basculeLe)` : la règle de priorité, miroir de `analytics.jour_retenu`.
- `ecrireLot(lot)` : produit les instructions d'écriture par jour entier (idempotence).

### Tests Vitest prévus

- Adaptateurs : réponses enregistrées en fixtures (formes relevées sur la documentation, puis remplacées par des réponses réelles capturées hors sandbox) ; erreurs 401, 429 et 5xx ; pagination ; fuseau (un jour civil à Paris ne déborde pas sur le lendemain UTC).
- Classification : chaque règle initiale, sous-domaines, casse, domaine voisin qui ne doit pas correspondre (`notchatgpt.com`), référent vide.
- Idempotence : importer deux fois le même export CSV, puis un export plus long qui recouvre le premier.
- Priorité : toutes les combinaisons de provenances, avant et après bascule.
- Garde : aucun domaine de site ni identifiant de client dans `packages/analytics/src` (extension de `no-hardcoded-subjects.test.ts`).

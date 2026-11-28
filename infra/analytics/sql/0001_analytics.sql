-- 0001 · OIA Analytics Engine : schéma, ingestion, moteur, lecture.
-- Mandat de nuit du 27 au 28 novembre 2026. PROPOSÉE, NON APPLIQUÉE : testée sur Postgres
-- jetable seulement. Application par Mickaël, selon la procédure de la 0008.
--
-- Prérequis : schéma `vis` (client, client_member, site avec unicité (id, client_id)), auth.uid().
-- Principes :
--  * une seule porte d'écriture pour le collecteur : analytics.ingerer ;
--  * aucune ligne de visite ni d'événement lisible par `authenticated` : lecture par des
--    fonctions qui ne rendent que des agrégats, arrondis ou soumis au seuil selon le mode ;
--  * un identifiant de visiteur par jour civil du site, sans aucun lien d'un jour à l'autre ;
--  * tout calcul est rejouable (analytics.recalculer).
-- Retour arrière : bloc en fin de fichier.

begin;

create schema analytics;
revoke all on schema analytics from public;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'ana_collecteur') then
    create role ana_collecteur nologin;   -- activation (login, mot de passe) : geste de Mickaël
  end if;
end $$;
grant usage on schema analytics to ana_collecteur, authenticated, service_role;

-- ------------------------------------------------------------------
-- 1. Paramètres de la plateforme (jamais de constante dispersée)
-- ------------------------------------------------------------------
create table analytics.parametre (
  cle    text primary key,
  valeur numeric not null,
  role   text not null
);
insert into analytics.parametre values
  ('pas_arrondi_essentiel', 10, 'Arrondi de toute valeur rendue pour un site en mode essentiel'),
  ('seuil_effectif', 5, 'En mode avancé : effectif minimal et pas d''arrondi des résultats filtrés'),
  ('conservation_evenements_j', 30, 'Durée de vie des événements bruts, pour toute la plateforme'),
  ('fenetre_dedoublonnage_h', 48, 'Fenêtre de recherche d''un événement déjà reçu'),
  ('inactivite_visite_min', 30, 'Inactivité qui termine une visite'),
  ('plafond_evenements_visiteur_jour', 2000, 'Au-delà, l''identifiant est écarté du calcul (volume anormal)'),
  ('passage_trop_long_ms', 30000, 'Alerte : durée d''un passage du moteur'),
  ('marque_en_retard_min', 30, 'Alerte : couple (site, jour) resté à calculer');

create function analytics.param(p_cle text) returns numeric
language sql stable set search_path = '' as $$
  select valeur from analytics.parametre where cle = p_cle
$$;

-- ------------------------------------------------------------------
-- 2. Tables
-- ------------------------------------------------------------------
create table analytics.sites (
  site_id            text primary key,
  client_id          text not null,
  cle_publique       text not null unique check (cle_publique ~ '^[a-z0-9]{16,40}$'),
  domaines           text[] not null check (cardinality(domaines) >= 1),
  fuseau             text not null default 'Europe/Paris',
  actif              boolean not null default true,
  mode               text not null default 'essentiel' check (mode in ('essentiel', 'avance')),
  consentement_requis boolean not null default true,     -- ne joue qu'en mode avancé
  tronquer_ip        boolean not null default true,
  signal_depart      boolean not null default false,
  conservation_sessions_mois int not null default 25 check (conservation_sessions_mois between 1 and 25),
  seuil_muet_h       int not null default 24 check (seuil_muet_h between 1 and 720),
  script_verifie_le  timestamptz,
  dernier_evenement_le timestamptz,
  bascule_le         date,
  cree_le            timestamptz not null default now(),
  unique (site_id, client_id),
  foreign key (site_id, client_id) references vis.site (id, client_id) on delete restrict,
  check (mode <> 'essentiel' or tronquer_ip)             -- mode essentiel : troncature toujours active
);

create table analytics.sel (
  jour date primary key,
  sel  bytea not null check (octet_length(sel) = 32)
);

create table analytics.evenement (
  id            uuid not null,
  site_id       text not null,
  client_id     text not null,
  recu_le       timestamptz not null,
  jour_site     date not null,
  visiteur      bytea not null check (octet_length(visiteur) = 16),
  type          smallint not null check (type in (1, 2, 3)),   -- 1 page, 2 événement, 3 départ de page
  nom           text check (nom is null or char_length(nom) between 1 and 64),
  hote          text not null,
  chemin        text not null check (char_length(chemin) <= 500),
  referent_hote text,
  parametre_source text check (parametre_source in ('utm_source', 'source', 'ref')),
  utm_source text, utm_medium text, utm_campaign text, utm_content text, utm_term text,
  pays          char(2),
  appareil      text, navigateur text, systeme text,
  proprietes    jsonb,
  primary key (recu_le, id),
  foreign key (site_id, client_id) references analytics.sites (site_id, client_id),
  check ((type = 2) = (nom is not null))
) partition by range (recu_le);

create table analytics.session (
  site_id      text not null,
  client_id    text not null,
  session_id   uuid not null,
  jour         date not null,
  debut        timestamptz not null,
  fin          timestamptz not null,
  visiteur     bytea not null,
  pages_vues   int not null check (pages_vues >= 1),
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

create table analytics.daily (
  site_id     text not null,
  client_id   text not null,
  jour        date not null,
  provenance  text not null check (provenance in ('oia_analytics', 'plausible_csv')),
  dimension   text not null check (dimension in
                ('total', 'referent', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
                 'source_plausible', 'page', 'page_entree', 'page_sortie', 'pays', 'appareil', 'navigateur',
                 'systeme', 'evenement')),
  cle         text not null default '',
  visiteurs   int check (visiteurs >= 0),
  visites     int check (visites >= 0),
  pages_vues  int check (pages_vues >= 0),
  rebonds     int check (rebonds >= 0),
  duree_s     bigint check (duree_s >= 0),
  occurrences int check (occurrences >= 0),      -- événements personnalisés
  lot         text not null,
  ecrit_le    timestamptz not null default now(),
  primary key (site_id, jour, provenance, dimension, cle),
  check ((dimension = 'total') = (cle = '')),
  foreign key (site_id, client_id) references analytics.sites (site_id, client_id)
);

create table analytics.a_calculer (
  site_id text not null,
  jour    date not null,
  marque_le timestamptz not null default now(),
  primary key (site_id, jour)
);

create table analytics.rejet (
  site_id text not null default '',
  jour    date not null,
  motif   text not null check (motif ~ '^[a-z_]{3,40}$'),
  nombre  bigint not null check (nombre >= 0),
  primary key (jour, motif, site_id)
);

create table analytics.passage (
  id          bigint generated always as identity primary key,
  debute_le   timestamptz not null,
  duree_ms    int not null,
  couples     int not null,
  evenements_lus bigint not null,
  sessions_ecrites bigint not null,
  erreur      text
);

create table analytics.alerte (
  id         bigint generated always as identity primary key,
  site_id    text,                              -- null : alerte de plateforme
  client_id  text,
  type       text not null check (type in ('site_muet', 'passage_long', 'passage_echec', 'rejets_en_hausse', 'calcul_en_retard')),
  detail     text not null,
  ouverte_le timestamptz not null default now(),
  fermee_le  timestamptz
);
create unique index alerte_ouverte on analytics.alerte (type, coalesce(site_id, '')) where fermee_le is null;

-- Objectifs (conversions) : mode avancé seulement. Un objectif est atteint par une visite qui déclenche
-- un événement nommé, ou qui voit une page donnée.
create table analytics.objectif (
  id        bigint generated always as identity primary key,
  site_id   text not null,
  client_id text not null,
  nom       text not null check (char_length(nom) between 2 and 80),
  type      text not null check (type in ('evenement', 'page')),
  cible     text not null check (char_length(cible) between 1 and 500),
  actif     boolean not null default true,
  cree_par  text not null,
  cree_le   timestamptz not null default now(),
  foreign key (site_id, client_id) references analytics.sites (site_id, client_id),
  check (type <> 'page' or cible like '/%')
);
create unique index objectif_unique on analytics.objectif (site_id, type, cible) where actif;

create table analytics.ai_referrers (
  id          bigint generated always as identity primary key,
  type_motif  text not null check (type_motif in ('domaine', 'libelle')),
  motif       text not null check (motif = lower(motif) and char_length(motif) >= 2),
  moteur      text not null check (moteur ~ '^[a-z0-9-]{2,32}$'),
  version     int not null check (version >= 1),
  actif_du    date not null default current_date,
  retire_le   date,
  justification text not null check (char_length(justification) >= 5),
  cree_par    text not null,
  cree_le     timestamptz not null default now(),
  unique (type_motif, motif, version)
);
create unique index ai_referrers_en_vigueur on analytics.ai_referrers (type_motif, motif) where retire_le is null;

-- Jeu initial : noms de domaine relevés dans les listes publiques d'Umami et de Plausible (des faits).
insert into analytics.ai_referrers (type_motif, motif, moteur, version, justification, cree_par)
select 'domaine', d, m, 1, 'Domaine d''assistant relevé dans les listes publiques d''Umami et de Plausible (27 novembre 2026)', 'migration 0001'
from (values ('chatgpt.com', 'chatgpt'), ('chat.openai.com', 'chatgpt'), ('claude.ai', 'claude'),
             ('gemini.google.com', 'gemini'), ('perplexity.ai', 'perplexity'), ('pplx.ai', 'perplexity'),
             ('copilot.microsoft.com', 'copilot'), ('copilot.com', 'copilot'), ('deepseek.com', 'deepseek'),
             ('grok.com', 'grok'), ('x.ai', 'grok'), ('phind.com', 'phind'), ('meta.ai', 'meta-ai')) as v(d, m);

-- Contrat : quelles fonctions de lecture une intégration (Visibility, SEO Command, Shyrka) peut
-- appeler pour un site en mode essentiel. Dans le doute : non.
create table analytics.contrat_fonction (
  nom text primary key,
  integration_essentiel boolean not null default false,
  role text not null
);
insert into analytics.contrat_fonction values
  ('ana_synthese_v1', true, 'Totaux d''une période'),
  ('ana_serie_v1', true, 'Totaux par jour'),
  ('ana_ventilation_v1', true, 'Ventilation simple par dimension'),
  ('ana_trafic_ia_v1', true, 'Visites par moteur IA et par preuve'),
  ('ana_filtrer_v1', false, 'Filtres croisés'),
  ('ana_qualite_v1', false, 'Rejets et suivi de la collecte'),
  ('ana_alertes_v1', false, 'Alertes ouvertes'),
  ('ana_objectifs_v1', false, 'Objectifs et conversions (finalité marketing)'),
  ('ana_temps_reel_v1', false, 'Activité des cinq dernières minutes');

-- ------------------------------------------------------------------
-- 3. Partitions des événements
-- ------------------------------------------------------------------
create function analytics.creer_partitions(p_depuis date, p_jours int) returns int
language plpgsql set search_path = '' as $$
declare j date; n int := 0; nom text;
begin
  for j in select generate_series(p_depuis, p_depuis + p_jours - 1, interval '1 day')::date loop
    nom := 'evenement_' || to_char(j, 'YYYYMMDD');
    if to_regclass('analytics.' || nom) is null then
      execute format('create table analytics.%I partition of analytics.evenement for values from (%L) to (%L)',
                     nom, j::timestamp at time zone 'UTC', (j + 1)::timestamp at time zone 'UTC');
      execute format('create unique index %I on analytics.%I (site_id, id)', nom || '_site_id_uk', nom);
      execute format('create index %I on analytics.%I (site_id, jour_site)', nom || '_site_jour', nom);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

create function analytics.purger_partitions() returns int
language plpgsql set search_path = '' as $$
declare r record; n int := 0; limite date := (now() at time zone 'UTC')::date - analytics.param('conservation_evenements_j')::int;
begin
  for r in select c.relname from pg_inherits i join pg_class c on c.oid = i.inhrelid
            where i.inhparent = 'analytics.evenement'::regclass and c.relname ~ '^evenement_\d{8}$'
              and to_date(substring(c.relname from '\d{8}$'), 'YYYYMMDD') < limite loop
    execute format('drop table analytics.%I', r.relname);
    n := n + 1;
  end loop;
  return n;
end $$;

select analytics.creer_partitions(((now() at time zone 'UTC')::date - 2), 6);

-- ------------------------------------------------------------------
-- 4. Sel quotidien
-- ------------------------------------------------------------------
-- Le sel du jour J sert à un site tant que sa date locale est J. Il est supprimé 48 heures après
-- la fin de ce jour dans le fuseau le plus tardif (UTC-12), soit J + 3 jours et 12 heures, UTC.
create function analytics.sel_du_jour(p_jour date) returns bytea
language plpgsql security definer set search_path = '' as $$
declare s bytea; aujourdhui date := (now() at time zone 'UTC')::date;
begin
  if p_jour is null or p_jour < aujourdhui - 1 or p_jour > aujourdhui + 1 then
    raise exception 'jour hors de la fenêtre du sel' using errcode = '22023';
  end if;
  insert into analytics.sel (jour, sel) values (p_jour, sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()))) on conflict do nothing;
  select sel into s from analytics.sel where jour = p_jour;
  return s;
end $$;

create function analytics.purger_sels() returns int
language plpgsql set search_path = '' as $$
declare n int;
begin
  delete from analytics.sel where (jour + 3)::timestamp + interval '12 hours' <= (now() at time zone 'UTC');
  get diagnostics n = row_count;
  return n;
end $$;

-- ------------------------------------------------------------------
-- 5. Ingestion : la seule porte d'écriture du collecteur
-- ------------------------------------------------------------------
create function analytics.compter_rejet(p_site text, p_motif text) returns void
language sql security definer set search_path = '' as $$
  insert into analytics.rejet (site_id, jour, motif, nombre)
  values (coalesce(p_site, ''), (now() at time zone 'UTC')::date, p_motif, 1)
  on conflict (jour, motif, site_id) do update set nombre = analytics.rejet.nombre + 1
$$;

-- Configuration lue par le collecteur (gardée en mémoire 60 secondes). Aucun secret.
create function analytics.config_site(p_cle text)
returns table (site_id text, domaines text[], fuseau text, actif boolean, mode text, consentement_requis boolean, tronquer_ip boolean, signal_depart boolean)
language sql stable security definer set search_path = '' as $$
  select s.site_id, s.domaines, s.fuseau, s.actif, s.mode, s.consentement_requis, s.tronquer_ip, s.signal_depart
  from analytics.sites s where s.cle_publique = p_cle
$$;

-- Rend 'ecrit', 'deja_recu', ou 'rejet:<motif>'. Ne lève une erreur que sur un défaut technique :
-- le collecteur répond alors par une erreur et le script renvoie le même identifiant.
create function analytics.ingerer(p jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  s analytics.sites%rowtype;
  v_id uuid; v_hote text; v_jour date; v_local date; v_type smallint; v_vis bytea;
  maintenant timestamptz := clock_timestamp();
  essais int := 0;
begin
  select * into s from analytics.sites where cle_publique = p ->> 'cle';
  if not found then perform analytics.compter_rejet(null, 'cle_inconnue'); return 'rejet:cle_inconnue'; end if;
  if not s.actif then perform analytics.compter_rejet(s.site_id, 'site_inactif'); return 'rejet:site_inactif'; end if;

  v_hote := lower(p ->> 'hote');
  if v_hote is null or not exists (select 1 from unnest(s.domaines) d where v_hote = d or v_hote like '%.' || d) then
    perform analytics.compter_rejet(s.site_id, 'domaine_non_declare'); return 'rejet:domaine_non_declare';
  end if;

  begin
    v_id := (p ->> 'id')::uuid;
    v_type := (p ->> 'type')::smallint;
    v_jour := (p ->> 'jour_site')::date;
    v_vis := decode(p ->> 'visiteur', 'hex');
  exception when others then
    perform analytics.compter_rejet(s.site_id, 'invalide'); return 'rejet:invalide';
  end;
  if v_id is null or v_type is null or v_type not in (1, 2, 3) or v_vis is null or octet_length(v_vis) <> 16
     or coalesce(p ->> 'chemin', '') = '' or char_length(p ->> 'chemin') > 500
     or ((v_type = 2) <> (p ->> 'nom' is not null)) or char_length(coalesce(p ->> 'nom', 'x')) > 64 then
    perform analytics.compter_rejet(s.site_id, 'invalide'); return 'rejet:invalide';
  end if;

  -- Le jour annoncé par le collecteur est le jour civil du site, ou la veille (requête à cheval sur minuit).
  v_local := (maintenant at time zone s.fuseau)::date;
  if v_jour is null or v_jour not in (v_local, v_local - 1) then
    perform analytics.compter_rejet(s.site_id, 'jour_incoherent'); return 'rejet:jour_incoherent';
  end if;

  -- Le mode s'applique ici aussi : une donnée interdite n'atteint jamais la table.
  if s.mode = 'essentiel' and (
       p ->> 'parametre_source' is not null or p ->> 'utm_source' is not null or p ->> 'utm_medium' is not null
       or p ->> 'utm_campaign' is not null or p ->> 'utm_content' is not null or p ->> 'utm_term' is not null
       or (p -> 'proprietes') is not null and jsonb_typeof(p -> 'proprietes') <> 'null') then
    perform analytics.compter_rejet(s.site_id, 'incompatible_mode'); return 'rejet:incompatible_mode';
  end if;
  if s.mode = 'avance' and s.consentement_requis and coalesce((p ->> 'consentement')::boolean, false) is not true then
    perform analytics.compter_rejet(s.site_id, 'sans_consentement'); return 'rejet:sans_consentement';
  end if;
  if v_type = 3 and not s.signal_depart then      -- signal de départ : seulement si le site l'a activé
    perform analytics.compter_rejet(s.site_id, 'incompatible_mode'); return 'rejet:incompatible_mode';
  end if;

  -- Une seule écriture par (site, identifiant), renvois simultanés et après minuit compris.
  perform pg_advisory_xact_lock(hashtextextended(s.site_id || ':' || v_id::text, 0));
  if exists (select 1 from analytics.evenement e
              where e.site_id = s.site_id and e.id = v_id
                and e.recu_le >= maintenant - make_interval(hours => analytics.param('fenetre_dedoublonnage_h')::int)) then
    return 'deja_recu';
  end if;

  insert into analytics.evenement (id, site_id, client_id, recu_le, jour_site, visiteur, type, nom, hote, chemin,
    referent_hote, parametre_source, utm_source, utm_medium, utm_campaign, utm_content, utm_term,
    pays, appareil, navigateur, systeme, proprietes)
  values (v_id, s.site_id, s.client_id, maintenant, v_jour, v_vis, v_type, p ->> 'nom', v_hote, p ->> 'chemin',
    nullif(lower(p ->> 'referent_hote'), ''), p ->> 'parametre_source', p ->> 'utm_source', p ->> 'utm_medium',
    p ->> 'utm_campaign', p ->> 'utm_content', p ->> 'utm_term',
    nullif(upper(p ->> 'pays'), ''), p ->> 'appareil', p ->> 'navigateur', p ->> 'systeme',
    case when jsonb_typeof(p -> 'proprietes') = 'object' then p -> 'proprietes' end);

  -- Marque « à calculer », tenue par un verrou partagé jusqu'à la fin de la transaction : le moteur,
  -- qui supprime la marque avant de lire les événements, attend donc que celui-ci soit validé.
  -- Si le moteur vient de la supprimer, on la repose : l'événement sera pris au passage suivant.
  loop
    insert into analytics.a_calculer (site_id, jour) values (s.site_id, v_jour) on conflict do nothing;
    perform 1 from analytics.a_calculer a where a.site_id = s.site_id and a.jour = v_jour for share;
    exit when found;
    essais := essais + 1;
    if essais > 20 then raise exception 'marque de calcul introuvable après 20 essais'; end if;
  end loop;

  update analytics.sites set dernier_evenement_le = maintenant, script_verifie_le = coalesce(script_verifie_le, maintenant)
   where site_id = s.site_id and (dernier_evenement_le is null or dernier_evenement_le < maintenant - interval '1 minute');
  return 'ecrit';
end $$;

-- ------------------------------------------------------------------
-- 6. Moteur : sessions et agrégats d'un site et d'un jour
-- ------------------------------------------------------------------
create function analytics.calculer_jour(p_site text, p_jour date)
returns table (evenements_lus bigint, sessions_ecrites bigint)
language plpgsql set search_path = '' as $$
declare
  v_client text; v_lus bigint; v_ecrites bigint; v_abus bigint;
  v_inact interval := make_interval(mins => analytics.param('inactivite_visite_min')::int);
  v_plafond bigint := analytics.param('plafond_evenements_visiteur_jour')::bigint;
  v_lot text := 'calcul:' || to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS');
begin
  select client_id into v_client from analytics.sites where site_id = p_site;
  if v_client is null then raise exception 'site inconnu : %', p_site using errcode = 'P0002'; end if;

  create temp table if not exists _ana_e (
    id uuid, recu_le timestamptz, visiteur bytea, type smallint, nom text, chemin text, referent_hote text,
    parametre_source text, utm_source text, utm_medium text, utm_campaign text, utm_content text, utm_term text,
    pays char(2), appareil text, navigateur text, systeme text, n_visite int) on commit drop;
  create temp table if not exists _ana_s (like analytics.session) on commit drop;
  truncate _ana_e; truncate _ana_s;

  -- Les événements du jour civil du site : au plus trois partitions (la veille, le jour, le lendemain UTC).
  with brut as (
    select e.* from analytics.evenement e
     where e.site_id = p_site and e.jour_site = p_jour
       and e.recu_le >= (p_jour - 1)::timestamp at time zone 'UTC' and e.recu_le < (p_jour + 2)::timestamp at time zone 'UTC'
  ), volume as (
    select visiteur, count(*) as n from brut group by visiteur
  ), garde as (
    select b.* from brut b join volume v on v.visiteur = b.visiteur and v.n <= v_plafond
  ), marque as (
    select g.*, case when lag(g.recu_le) over w is null or g.recu_le - lag(g.recu_le) over w > v_inact then 1 else 0 end as debut_visite
    from garde g window w as (partition by g.visiteur order by g.recu_le, g.id)
  )
  insert into _ana_e
  select m.id, m.recu_le, m.visiteur, m.type, m.nom, m.chemin, m.referent_hote, m.parametre_source, m.utm_source,
         m.utm_medium, m.utm_campaign, m.utm_content, m.utm_term, m.pays, m.appareil, m.navigateur, m.systeme,
         sum(m.debut_visite) over (partition by m.visiteur order by m.recu_le, m.id)::int
  from marque m;
  get diagnostics v_lus = row_count;

  -- Identifiants au volume anormal : écartés, et comptés (valeur recalculée, pas incrémentée).
  select count(*) into v_abus from (
    select 1 from analytics.evenement e
     where e.site_id = p_site and e.jour_site = p_jour
       and e.recu_le >= (p_jour - 1)::timestamp at time zone 'UTC' and e.recu_le < (p_jour + 2)::timestamp at time zone 'UTC'
     group by e.visiteur having count(*) > v_plafond) x;
  delete from analytics.rejet where site_id = p_site and jour = p_jour and motif = 'volume_anormal';
  if v_abus > 0 then
    insert into analytics.rejet (site_id, jour, motif, nombre) values (p_site, p_jour, 'volume_anormal', v_abus);
  end if;

  -- Une visite : au moins une page vue. Attribution fixée à la première page.
  -- Jointures par (visiteur, numéro de visite) : coût linéaire en nombre d'événements.
  insert into _ana_s
  with g as (
    select visiteur, n_visite, min(recu_le) as debut, max(recu_le) as fin,
           count(*) filter (where type = 1)::int as pages_vues, count(*) filter (where type = 2)::int as evenements
    from _ana_e group by visiteur, n_visite having count(*) filter (where type = 1) >= 1
  ), pe as (
    select distinct on (e.visiteur, e.n_visite) e.* from _ana_e e where e.type = 1 order by e.visiteur, e.n_visite, e.recu_le, e.id
  ), ps as (
    select distinct on (e.visiteur, e.n_visite) e.visiteur, e.n_visite, e.chemin from _ana_e e where e.type = 1
    order by e.visiteur, e.n_visite, e.recu_le desc, e.id desc
  )
  select p_site, v_client,
         md5(p_site || ':' || encode(g.visiteur, 'hex') || ':' || extract(epoch from g.debut)::text)::uuid,
         p_jour, g.debut, g.fin, g.visiteur, g.pages_vues, g.evenements,
         (g.pages_vues = 1 and g.evenements = 0), extract(epoch from g.fin - g.debut)::int,
         pe.chemin, ps.chemin, pe.referent_hote, pe.parametre_source, pe.utm_source, pe.utm_medium, pe.utm_campaign,
         pe.utm_content, pe.utm_term, pe.pays, pe.appareil, pe.navigateur, pe.systeme
  from g
  join pe on pe.visiteur = g.visiteur and pe.n_visite = g.n_visite
  join ps on ps.visiteur = g.visiteur and ps.n_visite = g.n_visite;

  -- Les événements hors visite (aucune page vue dans leur séquence) ne comptent dans aucun agrégat.
  delete from _ana_e e using (
    select visiteur, n_visite from _ana_e group by visiteur, n_visite having count(*) filter (where type = 1) = 0) x
  where e.visiteur = x.visiteur and e.n_visite = x.n_visite;

  -- Sessions : suppression des lignes devenues obsolètes, écriture des seules lignes nouvelles ou changées.
  delete from analytics.session s
   where s.site_id = p_site and s.jour = p_jour and not exists (select 1 from _ana_s n where n.session_id = s.session_id);
  with ecrit as (
    insert into analytics.session select * from _ana_s
    on conflict (site_id, session_id) do update set
      fin = excluded.fin, pages_vues = excluded.pages_vues, evenements = excluded.evenements, rebond = excluded.rebond,
      duree_s = excluded.duree_s, page_sortie = excluded.page_sortie
    where (analytics.session.fin, analytics.session.pages_vues, analytics.session.evenements, analytics.session.page_sortie)
          is distinct from (excluded.fin, excluded.pages_vues, excluded.evenements, excluded.page_sortie)
    returning 1)
  select count(*) into v_ecrites from ecrit;

  -- Agrégats du jour : réécrits en entier pour la provenance oia_analytics.
  delete from analytics.daily where site_id = p_site and jour = p_jour and provenance = 'oia_analytics';

  insert into analytics.daily (site_id, client_id, jour, provenance, dimension, cle, visiteurs, visites, pages_vues, rebonds, duree_s, lot)
  select p_site, v_client, p_jour, 'oia_analytics', 'total', '', count(distinct visiteur), count(*), sum(pages_vues),
         count(*) filter (where rebond), sum(duree_s), v_lot
  from _ana_s having count(*) > 0;

  insert into analytics.daily (site_id, client_id, jour, provenance, dimension, cle, visiteurs, visites, pages_vues, rebonds, duree_s, lot)
  select p_site, v_client, p_jour, 'oia_analytics', d.dimension, d.cle, count(distinct s.visiteur), count(*), sum(s.pages_vues),
         count(*) filter (where s.rebond), sum(s.duree_s), v_lot
  from _ana_s s
  cross join lateral (values
    ('referent', coalesce(s.referent_hote, '(aucun)')), ('utm_source', s.utm_source), ('utm_medium', s.utm_medium),
    ('utm_campaign', s.utm_campaign), ('utm_content', s.utm_content), ('utm_term', s.utm_term),
    ('page_entree', s.page_entree), ('page_sortie', s.page_sortie), ('pays', coalesce(s.pays::text, '(inconnu)')),
    ('appareil', coalesce(s.appareil, '(inconnu)')), ('navigateur', coalesce(s.navigateur, '(inconnu)')),
    ('systeme', coalesce(s.systeme, '(inconnu)'))) as d(dimension, cle)
  where d.cle is not null and d.cle <> ''
  group by d.dimension, d.cle;

  insert into analytics.daily (site_id, client_id, jour, provenance, dimension, cle, visiteurs, visites, pages_vues, lot)
  select p_site, v_client, p_jour, 'oia_analytics', 'page', e.chemin, count(distinct e.visiteur),
         count(distinct (e.visiteur, e.n_visite)), count(*), v_lot
  from _ana_e e
  where e.type = 1
  group by e.chemin;

  insert into analytics.daily (site_id, client_id, jour, provenance, dimension, cle, visiteurs, visites, occurrences, lot)
  select p_site, v_client, p_jour, 'oia_analytics', 'evenement', e.nom, count(distinct e.visiteur),
         count(distinct (e.visiteur, e.n_visite)), count(*), v_lot
  from _ana_e e where e.type = 2 group by e.nom;

  return query select v_lus, v_ecrites;
end $$;

-- Passage planifié : ne traite que les couples (site, jour) marqués. Une validation par couple, pour
-- ne retenir l'ingestion d'un site que le temps de son propre calcul. Sans chevauchement de passages.
create procedure analytics.calculer(p_max int default 500)
language plpgsql as $$
declare
  r record; v_debut timestamptz := clock_timestamp(); v_couples int := 0; v_lus bigint := 0; v_ecrites bigint := 0;
  x record; v_err text;
begin
  if not pg_try_advisory_lock(hashtext('analytics.calculer')) then return; end if;
  for r in select site_id, jour from analytics.a_calculer order by marque_le limit p_max loop
    begin
      -- La suppression attend les écritures en cours sur ce couple, puis précède la lecture des événements.
      delete from analytics.a_calculer a where a.site_id = r.site_id and a.jour = r.jour;
      if found then
        select * into x from analytics.calculer_jour(r.site_id, r.jour);
        v_couples := v_couples + 1; v_lus := v_lus + x.evenements_lus; v_ecrites := v_ecrites + x.sessions_ecrites;
      end if;
    exception when others then
      v_err := r.site_id || ' ' || r.jour || ' : ' || sqlerrm;   -- le couple en échec garde sa marque
    end;
    commit;                                                       -- une validation par couple
    exit when v_err is not null;
  end loop;
  insert into analytics.passage (debute_le, duree_ms, couples, evenements_lus, sessions_ecrites, erreur)
  values (v_debut, (extract(epoch from clock_timestamp() - v_debut) * 1000)::int, v_couples, v_lus, v_ecrites, v_err);
  commit;
  perform pg_advisory_unlock(hashtext('analytics.calculer'));
end $$;

-- Rejeu à la demande, sur les jours encore présents en brut (correction après changement de règle).
create function analytics.recalculer(p_site text, p_du date, p_au date) returns int
language plpgsql set search_path = '' as $$
declare j date; n int := 0;
begin
  for j in select generate_series(p_du, p_au, interval '1 day')::date loop
    perform analytics.calculer_jour(p_site, j); n := n + 1;
  end loop;
  return n;
end $$;

create function analytics.purger_sessions() returns bigint
language plpgsql set search_path = '' as $$
declare n bigint;
begin
  delete from analytics.session s using analytics.sites t
   where t.site_id = s.site_id and s.jour < ((now() at time zone t.fuseau)::date - make_interval(months => t.conservation_sessions_mois))::date;
  get diagnostics n = row_count;
  return n;
end $$;

-- ------------------------------------------------------------------
-- 7. Surveillance de la collecte
-- ------------------------------------------------------------------
create function analytics.surveiller() returns int
language plpgsql set search_path = '' as $$
declare n int := 0; m int; r record;
begin
  -- Site vérifié qui cesse d'émettre ; l'alerte se ferme au retour des données.
  insert into analytics.alerte (site_id, client_id, type, detail)
  select s.site_id, s.client_id, 'site_muet', 'Aucun événement depuis ' || to_char(s.dernier_evenement_le at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC'
  from analytics.sites s
  where s.actif and s.script_verifie_le is not null
    and s.dernier_evenement_le < now() - make_interval(hours => s.seuil_muet_h)
  on conflict do nothing;
  get diagnostics m = row_count; n := n + m;
  update analytics.alerte a set fermee_le = now()
   from analytics.sites s
   where a.type = 'site_muet' and a.fermee_le is null and s.site_id = a.site_id
     and (not s.actif or s.dernier_evenement_le >= now() - make_interval(hours => s.seuil_muet_h));

  -- Dernier passage du moteur : en échec, ou trop long.
  select * into r from analytics.passage order by id desc limit 1;
  if found and r.erreur is not null then
    insert into analytics.alerte (type, detail) values ('passage_echec', left(r.erreur, 300)) on conflict do nothing;
    get diagnostics m = row_count; n := n + m;
  else
    update analytics.alerte set fermee_le = now() where type = 'passage_echec' and fermee_le is null;
  end if;
  if found and r.duree_ms > analytics.param('passage_trop_long_ms') then
    insert into analytics.alerte (type, detail) values ('passage_long', r.duree_ms || ' ms') on conflict do nothing;
    get diagnostics m = row_count; n := n + m;
  else
    update analytics.alerte set fermee_le = now() where type = 'passage_long' and fermee_le is null;
  end if;

  -- Couple resté à calculer trop longtemps : le moteur ne passe plus.
  if exists (select 1 from analytics.a_calculer where marque_le < now() - make_interval(mins => analytics.param('marque_en_retard_min')::int)) then
    insert into analytics.alerte (type, detail) values ('calcul_en_retard', 'Des jours attendent leur calcul') on conflict do nothing;
    get diagnostics m = row_count; n := n + m;
  else
    update analytics.alerte set fermee_le = now() where type = 'calcul_en_retard' and fermee_le is null;
  end if;

  -- Rejets d'un site au moins trois fois supérieurs à la veille (et significatifs).
  insert into analytics.alerte (site_id, client_id, type, detail)
  select s.site_id, s.client_id, 'rejets_en_hausse', j.motif || ' : ' || j.nombre || ' (veille : ' || coalesce(h.nombre, 0) || ')'
  from analytics.rejet j join analytics.sites s on s.site_id = j.site_id
  left join analytics.rejet h on h.site_id = j.site_id and h.motif = j.motif and h.jour = j.jour - 1
  where j.jour = (now() at time zone 'UTC')::date and j.nombre >= 100 and j.nombre >= 3 * coalesce(h.nombre, 0)
  on conflict do nothing;
  get diagnostics m = row_count; n := n + m;
  return n;
end $$;

-- ------------------------------------------------------------------
-- 8. Lecture : des agrégats, jamais des lignes de visite
-- ------------------------------------------------------------------
-- Provenance retenue par site et par jour : jamais d'addition entre sources.
create view analytics.jour_retenu as
select distinct on (d.site_id, d.jour) d.site_id, d.jour, d.provenance
from (select distinct site_id, jour, provenance from analytics.daily) d
join analytics.sites s on s.site_id = d.site_id
order by d.site_id, d.jour,
  case when d.provenance = 'oia_analytics' and s.bascule_le is not null and d.jour >= s.bascule_le then 0
       when d.provenance = 'plausible_csv' then 1 else 2 end;

create function analytics.moteur_ia(p_type text, p_valeur text) returns text
language sql stable set search_path = '' as $$
  select r.moteur from analytics.ai_referrers r
   where r.retire_le is null and r.type_motif = p_type and p_valeur is not null
     and (lower(p_valeur) = r.motif or (p_type = 'domaine' and lower(p_valeur) like '%.' || r.motif))
   order by char_length(r.motif) desc limit 1
$$;

-- Changer une règle sans déploiement : la règle en vigueur est retirée, la suivante prend la version
-- d'après. Rien n'est modifié ni supprimé autrement : l'historique des règles reste lisible.
-- p_moteur null : simple retrait. Réservée au service (aucun droit accordé aux comptes connectés).
create function analytics.classer_referent(p_type text, p_motif text, p_moteur text, p_justification text, p_par text) returns int
language plpgsql set search_path = '' as $$
declare v int;
begin
  select coalesce(max(version), 0) into v from analytics.ai_referrers where type_motif = p_type and motif = lower(p_motif);
  update analytics.ai_referrers set retire_le = current_date where type_motif = p_type and motif = lower(p_motif) and retire_le is null;
  if p_moteur is not null then
    insert into analytics.ai_referrers (type_motif, motif, moteur, version, justification, cree_par)
    values (p_type, lower(p_motif), p_moteur, v + 1, p_justification, p_par);
  end if;
  return v + 1;
end $$;

-- Contrôle commun : appartenance de l'appelant au client du site, et droit de l'usage demandé.
-- Rend le mode du site. p_usage : 'cockpit' ou 'integration' (Visibility, SEO Command, Shyrka).
create function analytics.autoriser(p_site text, p_fonction text, p_usage text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_mode text; v_client text; v_ok boolean;
begin
  if p_usage not in ('cockpit', 'integration') then raise exception 'usage inconnu' using errcode = '22023'; end if;
  select mode, client_id into v_mode, v_client from analytics.sites where site_id = p_site;
  if v_mode is null or not exists (select 1 from vis.client_member m where m.client_id = v_client and m.user_id = auth.uid()::text) then
    raise exception 'site introuvable ou accès non accordé' using errcode = '42501';   -- même message dans les deux cas
  end if;
  if p_usage = 'integration' and v_mode = 'essentiel' then
    select integration_essentiel into v_ok from analytics.contrat_fonction where nom = p_fonction;
    if v_ok is not true then
      raise exception 'fonction % non ouverte aux intégrations pour un site en mode essentiel', p_fonction using errcode = '42501';
    end if;
  end if;
  return v_mode;
end $$;

-- Présentation d'un effectif selon le mode. Essentiel : arrondi à la dizaine. Avancé : exact pour
-- un résultat non filtré ; arrondi au seuil pour un résultat filtré (p_filtre).
create function analytics.presenter(p_n numeric, p_mode text, p_filtre boolean) returns bigint
language sql stable set search_path = '' as $$
  select case
    when p_n is null then null
    when p_mode = 'essentiel' then (round(p_n / analytics.param('pas_arrondi_essentiel')) * analytics.param('pas_arrondi_essentiel'))::bigint
    when p_filtre then (round(p_n / analytics.param('seuil_effectif')) * analytics.param('seuil_effectif'))::bigint
    else p_n::bigint end
$$;

create function analytics.seuil(p_mode text) returns numeric
language sql stable set search_path = '' as $$
  select case when p_mode = 'essentiel' then analytics.param('pas_arrondi_essentiel') else analytics.param('seuil_effectif') end
$$;

create function public.ana_synthese_v1(p_site text, p_du date, p_au date, p_usage text default 'cockpit')
returns table (visiteurs_quotidiens_cumules bigint, visites bigint, pages_vues bigint, taux_rebond numeric,
               duree_moyenne_s numeric, jours_mesures int, provenances text[], arrondi boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_mode text := analytics.autoriser(p_site, 'ana_synthese_v1', p_usage);
begin
  return query
  select analytics.presenter(sum(d.visiteurs), v_mode, false), analytics.presenter(sum(d.visites), v_mode, false),
         analytics.presenter(sum(d.pages_vues), v_mode, false),
         case when sum(d.visites) > 0 and bool_and(d.rebonds is not null)
              then round(analytics.presenter(sum(d.rebonds), v_mode, false)::numeric / nullif(analytics.presenter(sum(d.visites), v_mode, false), 0), 3) end,
         case when sum(d.visites) > 0 and bool_and(d.duree_s is not null)
              then round(sum(d.duree_s)::numeric / sum(d.visites), case when v_mode = 'essentiel' then -1 else 0 end) end,
         count(*)::int, array_agg(distinct d.provenance order by d.provenance), v_mode = 'essentiel'
  from analytics.daily d join analytics.jour_retenu r using (site_id, jour, provenance)
  where d.site_id = p_site and d.dimension = 'total' and d.jour between p_du and p_au;
end $$;

create function public.ana_serie_v1(p_site text, p_du date, p_au date, p_usage text default 'cockpit')
returns table (jour date, provenance text, visiteurs bigint, visites bigint, pages_vues bigint, rebonds bigint, duree_s bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_mode text := analytics.autoriser(p_site, 'ana_serie_v1', p_usage);
begin
  return query
  select d.jour, d.provenance, analytics.presenter(d.visiteurs, v_mode, false), analytics.presenter(d.visites, v_mode, false),
         analytics.presenter(d.pages_vues, v_mode, false), analytics.presenter(d.rebonds, v_mode, false),
         analytics.presenter(d.duree_s, v_mode, false)
  from analytics.daily d join analytics.jour_retenu r using (site_id, jour, provenance)
  where d.site_id = p_site and d.dimension = 'total' and d.jour between p_du and p_au
  order by d.jour;
end $$;

-- Ventilation simple. Les clés sous le seuil sont regroupées en « (autres) » ; le regroupement
-- lui-même n'est rendu que s'il atteint le seuil.
create function public.ana_ventilation_v1(p_site text, p_du date, p_au date, p_dimension text, p_limite int default 50, p_usage text default 'cockpit')
returns table (cle text, visiteurs bigint, visites bigint, pages_vues bigint, occurrences bigint, provenances text[])
language plpgsql stable security definer set search_path = '' as $$
declare v_mode text := analytics.autoriser(p_site, 'ana_ventilation_v1', p_usage); v_seuil numeric := analytics.seuil(v_mode);
begin
  if p_dimension is null or p_dimension not in ('referent','utm_source','utm_medium','utm_campaign','utm_content','utm_term','source_plausible','page','page_entree','page_sortie','pays','appareil','navigateur','systeme','evenement') then
    raise exception 'dimension inconnue' using errcode = '22023';
  end if;
  return query
  with brut as (
    select d.cle, sum(d.visiteurs) as visiteurs, sum(d.visites) as visites, sum(d.pages_vues) as pages_vues,
           sum(d.occurrences) as occurrences, array_agg(distinct d.provenance order by d.provenance) as prov
    from analytics.daily d join analytics.jour_retenu r using (site_id, jour, provenance)
    where d.site_id = p_site and d.dimension = p_dimension and d.jour between p_du and p_au
    group by d.cle
  ), classe as (
    select case when coalesce(b.visites, b.pages_vues, b.occurrences, 0) >= v_seuil then b.cle else '(autres)' end as cle,
           b.visiteurs, b.visites, b.pages_vues, b.occurrences, b.prov
    from brut b
  ), regroupe as (
    select c.cle, sum(c.visiteurs) as visiteurs, sum(c.visites) as visites, sum(c.pages_vues) as pages_vues,
           sum(c.occurrences) as occurrences, (select array_agg(distinct x order by x) from classe c2, unnest(c2.prov) x where c2.cle = c.cle) as prov
    from classe c group by c.cle
  )
  select g.cle, analytics.presenter(g.visiteurs, v_mode, true), analytics.presenter(g.visites, v_mode, true),
         analytics.presenter(g.pages_vues, v_mode, true), analytics.presenter(g.occurrences, v_mode, true), g.prov
  from regroupe g
  where coalesce(g.visites, g.pages_vues, g.occurrences, 0) >= v_seuil
  order by (g.cle = '(autres)'), coalesce(g.visites, g.pages_vues, g.occurrences, 0) desc, g.cle
  limit greatest(1, least(p_limite, 500));
end $$;

-- Filtres croisés, calculés sur les sessions. Rend un seul agrégat, jamais une ligne de visite.
-- p_filtres : objet JSON dont les clés sont parmi referent_hote, utm_source, utm_medium, utm_campaign,
-- pays, appareil, navigateur, systeme, page_entree, page_sortie.
-- Refuse de répondre si la population filtrée, ou son complément, est sous le seuil.
create function public.ana_filtrer_v1(p_site text, p_du date, p_au date, p_filtres jsonb, p_usage text default 'cockpit')
returns table (disponible boolean, raison text, visites bigint, pages_vues bigint, rebonds bigint, duree_s bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_mode text := analytics.autoriser(p_site, 'ana_filtrer_v1', p_usage); v_seuil numeric := analytics.seuil(v_mode);
  v_premier date; k text; v_n bigint; v_total bigint; v_pv bigint; v_reb bigint; v_dur bigint;
begin
  if p_filtres is null or jsonb_typeof(p_filtres) <> 'object' or p_filtres = '{}'::jsonb then
    raise exception 'au moins un filtre attendu' using errcode = '22023';
  end if;
  for k in select jsonb_object_keys(p_filtres) loop
    if k not in ('referent_hote','utm_source','utm_medium','utm_campaign','pays','appareil','navigateur','systeme','page_entree','page_sortie') then
      raise exception 'filtre inconnu : %', k using errcode = '22023';
    end if;
    if jsonb_typeof(p_filtres -> k) <> 'string' then raise exception 'valeur de filtre attendue en texte' using errcode = '22023'; end if;
  end loop;
  -- Les filtres croisés n'existent que là où il y a des sessions : pas sur l'historique importé,
  -- ni au-delà de la durée de conservation des sessions du site.
  select min(s.jour) into v_premier from analytics.session s where s.site_id = p_site;
  if v_premier is null or p_du < v_premier
     or exists (select 1 from analytics.jour_retenu r where r.site_id = p_site and r.jour between p_du and p_au and r.provenance <> 'oia_analytics') then
    return query select false, 'non disponible sur cette période : les filtres croisés demandent des sessions mesurées par OIA Analytics', null::bigint, null::bigint, null::bigint, null::bigint;
    return;
  end if;
  select count(*) filter (where x.ok), count(*), sum(x.pv) filter (where x.ok), count(*) filter (where x.ok and x.reb), sum(x.dur) filter (where x.ok)
    into v_n, v_total, v_pv, v_reb, v_dur
  from (select s.pages_vues as pv, s.rebond as reb, s.duree_s as dur,
               (to_jsonb(s) - 'visiteur' - 'session_id') @> p_filtres as ok
        from analytics.session s where s.site_id = p_site and s.jour between p_du and p_au) x;
  if v_n < v_seuil or (v_total - v_n > 0 and v_total - v_n < v_seuil) then
    return query select false, 'effectif trop faible', null::bigint, null::bigint, null::bigint, null::bigint;
    return;
  end if;
  return query select true, null::text, analytics.presenter(v_n, v_mode, true), analytics.presenter(v_pv, v_mode, true),
                      analytics.presenter(v_reb, v_mode, true), analytics.presenter(v_dur, v_mode, true);
end $$;

-- Trafic venant des assistants IA, par moteur et par preuve. Les preuves ne s'additionnent pas :
--  referent_observe  : hôte du référent transmis par le navigateur ;
--  campagne_declaree : paramètre de campagne du lien, sans référent IA observé ;
--  source_plausible  : libellé déjà fusionné par Plausible (historique importé), nature inconnue.
create function public.ana_trafic_ia_v1(p_site text, p_du date, p_au date, p_usage text default 'cockpit')
returns table (moteur text, preuve text, visites bigint, version_regles int)
language plpgsql stable security definer set search_path = '' as $$
declare v_mode text := analytics.autoriser(p_site, 'ana_trafic_ia_v1', p_usage); v_seuil numeric := analytics.seuil(v_mode);
        v_version int := (select coalesce(max(version), 0) from analytics.ai_referrers where retire_le is null);
begin
  return query
  with oia as (
    select coalesce(analytics.moteur_ia('domaine', s.referent_hote),
                    analytics.moteur_ia('libelle', s.utm_source), analytics.moteur_ia('domaine', s.utm_source)) as moteur,
           case when analytics.moteur_ia('domaine', s.referent_hote) is not null then 'referent_observe' else 'campagne_declaree' end as preuve
    from analytics.session s
    join analytics.jour_retenu r on r.site_id = s.site_id and r.jour = s.jour and r.provenance = 'oia_analytics'
    where s.site_id = p_site and s.jour between p_du and p_au
  ), importe as (
    select coalesce(case when d.dimension = 'referent' then analytics.moteur_ia('domaine', d.cle) end,
                    case when d.dimension = 'source_plausible' then coalesce(analytics.moteur_ia('libelle', d.cle), analytics.moteur_ia('domaine', d.cle)) end) as moteur,
           case when d.dimension = 'referent' then 'referent_observe' else 'source_plausible' end as preuve, d.visites
    from analytics.daily d join analytics.jour_retenu r using (site_id, jour, provenance)
    where d.site_id = p_site and d.jour between p_du and p_au and d.provenance = 'plausible_csv'
      and d.dimension in ('referent', 'source_plausible')
  ), tout as (
    select o.moteur, o.preuve, count(*)::numeric as n from oia o where o.moteur is not null group by 1, 2
    union all
    select i.moteur, i.preuve, sum(i.visites) from importe i where i.moteur is not null group by 1, 2
  )
  select t.moteur, t.preuve, analytics.presenter(sum(t.n), v_mode, true), v_version
  from tout t group by t.moteur, t.preuve having sum(t.n) >= v_seuil
  order by 3 desc, 1, 2;
end $$;

create function public.ana_qualite_v1(p_site text, p_du date, p_au date)
returns table (jour date, motif text, nombre bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform analytics.autoriser(p_site, 'ana_qualite_v1', 'cockpit');
  return query select j.jour, j.motif, j.nombre from analytics.rejet j
                where j.site_id = p_site and j.jour between p_du and p_au order by j.jour, j.motif;
end $$;

create function public.ana_alertes_v1()
returns table (site_id text, type text, detail text, ouverte_le timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.site_id, a.type, a.detail, a.ouverte_le
  from analytics.alerte a
  where a.fermee_le is null and a.site_id is not null
    and exists (select 1 from vis.client_member m where m.client_id = a.client_id and m.user_id = auth.uid()::text)
  order by a.ouverte_le
$$;

-- Activité des cinq dernières minutes : des nombres, jamais des lignes. Lit les événements bruts.
create function public.ana_temps_reel_v1(p_site text, p_usage text default 'cockpit')
returns table (visiteurs_actifs bigint, pages_vues bigint, depuis timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_mode text := analytics.autoriser(p_site, 'ana_temps_reel_v1', p_usage); v_depuis timestamptz := now() - interval '5 minutes';
begin
  return query
  select analytics.presenter(count(distinct e.visiteur), v_mode, false), analytics.presenter(count(*) filter (where e.type = 1), v_mode, false), v_depuis
  from analytics.evenement e where e.site_id = p_site and e.recu_le >= v_depuis;
end $$;

-- Rôle de l'appelant chez le client d'un site (null s'il n'en est pas membre).
create function analytics.role_sur_site(p_site text) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from analytics.sites s join vis.client_member m on m.client_id = s.client_id and m.user_id = auth.uid()::text
  where s.site_id = p_site
$$;

-- Objectifs : définis par un propriétaire ou un approbateur du client, pour un site en mode avancé.
create function public.ana_definir_objectif_v1(p_site text, p_nom text, p_type text, p_cible text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare s analytics.sites%rowtype; v_id bigint;
begin
  if coalesce(analytics.role_sur_site(p_site), '') not in ('owner', 'approver') then
    raise exception 'site introuvable ou accès non accordé' using errcode = '42501';
  end if;
  select * into s from analytics.sites where site_id = p_site;
  if s.mode <> 'avance' then raise exception 'les objectifs demandent le mode avancé' using errcode = '22023'; end if;
  if p_type not in ('evenement', 'page') then raise exception 'type d''objectif inconnu' using errcode = '22023'; end if;
  insert into analytics.objectif (site_id, client_id, nom, type, cible, cree_par)
  values (p_site, s.client_id, btrim(p_nom), p_type, btrim(p_cible), auth.uid()::text) returning id into v_id;
  return v_id;
end $$;

create function public.ana_retirer_objectif_v1(p_objectif bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_site text;
begin
  select site_id into v_site from analytics.objectif where id = p_objectif;
  if v_site is null or coalesce(analytics.role_sur_site(v_site), '') not in ('owner', 'approver') then
    raise exception 'objectif introuvable ou accès non accordé' using errcode = '42501';
  end if;
  update analytics.objectif set actif = false where id = p_objectif;
end $$;

-- Conversions : visites ayant atteint l'objectif, rapportées aux visites de la période. Résultat
-- filtré, donc arrondi au seuil ; sous le seuil, la conversion n'est pas rendue.
create function public.ana_objectifs_v1(p_site text, p_du date, p_au date, p_usage text default 'cockpit')
returns table (objectif_id bigint, nom text, type text, cible text, conversions bigint, visites bigint, taux numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_mode text := analytics.autoriser(p_site, 'ana_objectifs_v1', p_usage); v_seuil numeric := analytics.seuil(v_mode); v_total numeric;
begin
  select sum(d.visites) into v_total from analytics.daily d join analytics.jour_retenu r using (site_id, jour, provenance)
   where d.site_id = p_site and d.dimension = 'total' and d.jour between p_du and p_au;
  return query
  select o.id, o.nom, o.type, o.cible,
         case when c.n >= v_seuil then analytics.presenter(c.n, v_mode, true) end,
         analytics.presenter(v_total, v_mode, false),
         case when c.n >= v_seuil and v_total > 0 then round(analytics.presenter(c.n, v_mode, true)::numeric / v_total, 4) end
  from analytics.objectif o
  cross join lateral (
    select coalesce(sum(d.visites), 0) as n
    from analytics.daily d join analytics.jour_retenu r using (site_id, jour, provenance)
    where d.site_id = p_site and d.jour between p_du and p_au
      and d.dimension = case o.type when 'evenement' then 'evenement' else 'page' end and d.cle = o.cible) c
  where o.site_id = p_site and o.actif
  order by o.nom;
end $$;

-- Changer une règle de classement IA depuis le cockpit : réservé aux propriétaires d'un client interne.
create function public.ana_classer_referent_v1(p_type text, p_motif text, p_moteur text, p_justification text) returns int
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from vis.client_member m join vis.client c on c.id = m.client_id
                  where m.user_id = auth.uid()::text and m.role = 'owner' and c.ownership = 'internal') then
    raise exception 'réservé aux propriétaires d''un client interne' using errcode = '42501';
  end if;
  if p_type not in ('domaine', 'libelle') or char_length(coalesce(p_motif, '')) < 2 or char_length(coalesce(p_justification, '')) < 5 then
    raise exception 'règle incomplète' using errcode = '22023';
  end if;
  return analytics.classer_referent(p_type, p_motif, p_moteur, p_justification, auth.uid()::text);
end $$;

-- Écart entre Plausible et OIA Analytics, jour par jour, sur les jours que les deux couvrent. Valeurs
-- exactes : outil de validation du pilote, réservé au service, hors du contrat rendu aux clients.
create function analytics.ecart(p_site text, p_du date, p_au date)
returns table (jour date, plausible_visiteurs int, oia_visiteurs int, plausible_visites int, oia_visites int,
               plausible_pages_vues int, oia_pages_vues int, ecart_visiteurs_pct numeric, ecart_visites_pct numeric, ecart_pages_vues_pct numeric)
language sql stable set search_path = '' as $$
  select p.jour, p.visiteurs, o.visiteurs, p.visites, o.visites, p.pages_vues, o.pages_vues,
         round(100.0 * (o.visiteurs - p.visiteurs) / nullif(p.visiteurs, 0), 1),
         round(100.0 * (o.visites - p.visites) / nullif(p.visites, 0), 1),
         round(100.0 * (o.pages_vues - p.pages_vues) / nullif(p.pages_vues, 0), 1)
  from analytics.daily p
  join analytics.daily o on o.site_id = p.site_id and o.jour = p.jour and o.dimension = 'total' and o.provenance = 'oia_analytics'
  where p.site_id = p_site and p.dimension = 'total' and p.provenance = 'plausible_csv' and p.jour between p_du and p_au
  order by p.jour
$$;

-- Sites du client : lecture par la RLS de l'appelant.
create view public.ana_sites_v1 with (security_invoker = true) as
select s.site_id, s.client_id, s.domaines, s.fuseau, s.actif, s.mode, s.consentement_requis, s.signal_depart,
       s.cle_publique, s.script_verifie_le, s.dernier_evenement_le, s.bascule_le,
       case when s.script_verifie_le is null then 'en_attente'
            when exists (select 1 from analytics.alerte a where a.site_id = s.site_id and a.type = 'site_muet' and a.fermee_le is null) then 'muet'
            else 'verifie' end as statut_script
from analytics.sites s;

-- ------------------------------------------------------------------
-- 9. Droits. Rien n'est accordé par défaut ; chaque droit est écrit ici.
-- ------------------------------------------------------------------
alter table analytics.parametre enable row level security;
alter table analytics.sites enable row level security;
alter table analytics.sel enable row level security;
alter table analytics.evenement enable row level security;
alter table analytics.session enable row level security;
alter table analytics.daily enable row level security;
alter table analytics.a_calculer enable row level security;
alter table analytics.rejet enable row level security;
alter table analytics.passage enable row level security;
alter table analytics.alerte enable row level security;
alter table analytics.ai_referrers enable row level security;
alter table analytics.contrat_fonction enable row level security;
alter table analytics.objectif enable row level security;

-- Appartenance de l'appelant à un client. En fonction, pour ne dépendre d'aucun droit de lecture
-- accordé ailleurs sur vis.client_member.
create function analytics.est_membre(p_client text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vis.client_member m where m.client_id = p_client and m.user_id = auth.uid()::text)
$$;

create policy membres_lisent on analytics.sites for select to authenticated using (analytics.est_membre(client_id));
create policy membres_lisent on analytics.alerte for select to authenticated using (analytics.est_membre(client_id));

revoke all on all tables in schema analytics from public, anon, authenticated, service_role, ana_collecteur;
revoke all on all functions in schema analytics from public, anon, authenticated, service_role, ana_collecteur;
revoke all on procedure analytics.calculer(int) from public, anon, authenticated, service_role, ana_collecteur;
revoke all on function public.ana_synthese_v1(text, date, date, text), public.ana_serie_v1(text, date, date, text),
  public.ana_ventilation_v1(text, date, date, text, int, text), public.ana_filtrer_v1(text, date, date, jsonb, text),
  public.ana_trafic_ia_v1(text, date, date, text), public.ana_qualite_v1(text, date, date), public.ana_alertes_v1()
  from public, anon, authenticated, service_role, ana_collecteur;
revoke all on public.ana_sites_v1 from public, anon, authenticated, service_role, ana_collecteur;

-- Membres connectés : la configuration de leurs sites, leurs alertes, et les fonctions de lecture.
grant execute on function analytics.est_membre(text) to authenticated;
grant select on analytics.sites, analytics.alerte to authenticated;
grant select on public.ana_sites_v1 to authenticated;
grant execute on function public.ana_synthese_v1(text, date, date, text), public.ana_serie_v1(text, date, date, text),
  public.ana_ventilation_v1(text, date, date, text, int, text), public.ana_filtrer_v1(text, date, date, jsonb, text),
  public.ana_trafic_ia_v1(text, date, date, text), public.ana_qualite_v1(text, date, date), public.ana_alertes_v1()
  to authenticated;

revoke all on function public.ana_temps_reel_v1(text, text), public.ana_objectifs_v1(text, date, date, text),
  public.ana_definir_objectif_v1(text, text, text, text), public.ana_retirer_objectif_v1(bigint),
  public.ana_classer_referent_v1(text, text, text, text) from public, anon, authenticated, service_role, ana_collecteur;
grant execute on function public.ana_temps_reel_v1(text, text), public.ana_objectifs_v1(text, date, date, text),
  public.ana_definir_objectif_v1(text, text, text, text), public.ana_retirer_objectif_v1(bigint),
  public.ana_classer_referent_v1(text, text, text, text) to authenticated;
grant execute on function analytics.ecart(text, date, date) to service_role;
grant select on analytics.objectif to service_role;

-- Collecteur : quatre fonctions, rien d'autre. Aucune table.
grant execute on function analytics.config_site(text), analytics.sel_du_jour(date), analytics.ingerer(jsonb),
  analytics.compter_rejet(text, text) to ana_collecteur;

-- Service (import, administration) : tables d'agrégats et de configuration, pas les événements ni le sel.
grant select, insert, update, delete on analytics.sites, analytics.daily to service_role;
grant select on analytics.rejet, analytics.passage, analytics.alerte, analytics.ai_referrers, analytics.parametre to service_role;
grant select, insert, update on analytics.ai_referrers to service_role;
grant execute on function analytics.classer_referent(text, text, text, text, text) to service_role;

commit;

-- Planification (pg_cron, à poser à l'application ; non testée sur le Postgres jetable, qui n'a pas pg_cron) :
--   select cron.schedule('ana-calculer',   '*/5 * * * *', 'call analytics.calculer()');
--   select cron.schedule('ana-surveiller', '*/15 * * * *', 'select analytics.surveiller()');
--   select cron.schedule('ana-entretien',  '10 0 * * *',
--     'select analytics.creer_partitions((now() at time zone ''UTC'')::date, 4), analytics.purger_partitions(), analytics.purger_sels(), analytics.purger_sessions()');

-- Retour arrière :
--   begin;
--   drop view if exists public.ana_sites_v1;
--   drop function if exists public.ana_temps_reel_v1(text, text), public.ana_objectifs_v1(text, date, date, text),
--     public.ana_definir_objectif_v1(text, text, text, text), public.ana_retirer_objectif_v1(bigint),
--     public.ana_classer_referent_v1(text, text, text, text), public.ana_synthese_v1(text, date, date, text), public.ana_serie_v1(text, date, date, text),
--     public.ana_ventilation_v1(text, date, date, text, int, text), public.ana_filtrer_v1(text, date, date, jsonb, text),
--     public.ana_trafic_ia_v1(text, date, date, text), public.ana_qualite_v1(text, date, date), public.ana_alertes_v1();
--   drop schema analytics cascade;   -- supprime les données : exporter d'abord
--   drop role if exists ana_collecteur;
--   commit;

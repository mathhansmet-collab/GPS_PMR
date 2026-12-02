-- =====================================================================================
-- GPS PMR — France : base Supabase sécurisée (RLS)
-- À coller dans Supabase › SQL Editor › New query › Run. Peut être relancé sans risque.
--
-- Ce script crée exactement ce que l'application appelle :
--   • table  reported_obstacles          (signalements d'obstacles, partagés)
--   • table  place_accessibility_votes   (avis « accessible / partiel / non » sur un lieu)
--   • tables live_sessions + pmr_sync     (suivi en direct et synchro favoris) — JAMAIS lisibles directement
--   • fonctions : nearby_active_obstacles, confirm_obstacle, resolve_obstacle,
--                 pmr_live_put / pmr_live_get / pmr_live_stop, pmr_sync_put / pmr_sync_get, pmr_purge
--
-- Principes de sécurité :
--   1. Row Level Security activée partout. Le rôle « anon » (clé publique de l'appli) n'a AUCUN DELETE.
--   2. Obstacles : lecture seulement des signalements non expirés et non résolus ; insertion validée
--      (coordonnées GPS valides, texte ≤ 200 caractères, durée de vie ≤ 90 jours).
--   3. Suivi en direct et synchro : aucune lecture de table possible (pas de « SELECT * »). On ne peut
--      lire que si on connaît le jeton aléatoire (24 caractères ≈ 119 bits), via une fonction.
--      Le suivi expire automatiquement 4 h après la dernière position.
-- =====================================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- OBSTACLES
create table if not exists public.reported_obstacles (
  id                       uuid primary key default gen_random_uuid(),
  category                 text not null default 'Obstacle',
  severity                 text,
  latitude                 double precision not null,
  longitude                double precision not null,
  description              text not null default '',
  street_name              text,
  avoidance_radius_meters  integer not null default 25,
  confirmation_count       integer not null default 1,
  resolved                 boolean not null default false,
  created_at               timestamp with time zone not null default now(),
  expires_at               timestamp with time zone not null default (now() + interval '14 days')
);
-- Tables déjà existantes (anciennes versions) : on ajoute ce qui manque
alter table public.reported_obstacles add column if not exists confirmation_count integer not null default 1;
alter table public.reported_obstacles add column if not exists resolved boolean not null default false;
alter table public.reported_obstacles add column if not exists created_at timestamp with time zone not null default now();
alter table public.reported_obstacles add column if not exists expires_at timestamp with time zone not null default (now() + interval '14 days');
alter table public.reported_obstacles add column if not exists avoidance_radius_meters integer not null default 25;
alter table public.reported_obstacles add column if not exists street_name text;
alter table public.reported_obstacles add column if not exists severity text;

alter table public.reported_obstacles drop constraint if exists obstacles_valid;
alter table public.reported_obstacles add constraint obstacles_valid check (
  latitude between -90 and 90 and longitude between -180 and 180
  and char_length(category) between 1 and 60
  and char_length(description) <= 200
  and (street_name is null or char_length(street_name) <= 120)
  and (severity is null or char_length(severity) <= 40)
  and avoidance_radius_meters between 5 and 100
  and confirmation_count between 1 and 1000
) not valid;   -- « not valid » : n'examine pas les lignes déjà présentes, vérifie tout nouvel ajout

create index if not exists obstacles_active_idx on public.reported_obstacles (latitude, longitude) where resolved = false;
create index if not exists obstacles_expiry_idx on public.reported_obstacles (expires_at);

alter table public.reported_obstacles enable row level security;
drop policy if exists "obstacles lecture publique (non expirés)" on public.reported_obstacles;
drop policy if exists "obstacles insertion validée" on public.reported_obstacles;
create policy "obstacles lecture publique (non expirés)" on public.reported_obstacles
  for select to anon, authenticated using (expires_at > now() and resolved = false);
create policy "obstacles insertion validée" on public.reported_obstacles
  for insert to anon, authenticated with check (
    latitude between -90 and 90 and longitude between -180 and 180
    and char_length(description) <= 200
    and char_length(category) between 1 and 60
    and expires_at > now() and expires_at <= now() + interval '90 days'
    and confirmation_count = 1 and resolved = false
  );
-- Aucune politique update / delete : le client anonyme ne peut ni modifier ni supprimer directement.

-- ---------------------------------------------------------------- AVIS SUR LES LIEUX
create table if not exists public.place_accessibility_votes (
  place_key     text primary key check (char_length(place_key) between 3 and 120),
  place_name    text check (place_name is null or char_length(place_name) <= 160),
  category      text check (category is null or char_length(category) <= 60),
  latitude      double precision not null check (latitude between -90 and 90),
  longitude     double precision not null check (longitude between -180 and 180),
  access_status text not null check (access_status in ('yes', 'limited', 'no')),
  updated_at    timestamp with time zone not null default now()
);
alter table public.place_accessibility_votes enable row level security;
drop policy if exists "votes lecture" on public.place_accessibility_votes;
drop policy if exists "votes ajout" on public.place_accessibility_votes;
drop policy if exists "votes mise à jour" on public.place_accessibility_votes;
create policy "votes lecture" on public.place_accessibility_votes for select to anon, authenticated using (true);
create policy "votes ajout" on public.place_accessibility_votes for insert to anon, authenticated
  with check (access_status in ('yes', 'limited', 'no'));
create policy "votes mise à jour" on public.place_accessibility_votes for update to anon, authenticated
  using (true) with check (access_status in ('yes', 'limited', 'no'));   -- l'appli fait un « upsert »
create or replace function public.pmr_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists votes_touch on public.place_accessibility_votes;
create trigger votes_touch before update on public.place_accessibility_votes for each row execute function public.pmr_touch();

-- ---------------------------------------------------------------- SUIVI EN DIRECT (accès uniquement par jeton)
create table if not exists public.live_sessions (
  id         text primary key check (char_length(id) between 20 and 64),   -- jeton aléatoire généré côté client
  data       jsonb not null,
  updated_at timestamp with time zone not null default now()
);
alter table public.live_sessions enable row level security;      -- RLS sans aucune politique = aucun accès direct
revoke all on public.live_sessions from anon, authenticated;

create or replace function public.pmr_live_put(p_id text, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_id is null or char_length(p_id) < 20 or char_length(p_id) > 64 then raise exception 'jeton invalide'; end if;
  if p_data is null or pg_column_size(p_data) > 4096 then raise exception 'données invalides'; end if;
  insert into public.live_sessions (id, data, updated_at) values (p_id, p_data, now())
  on conflict (id) do update set data = excluded.data, updated_at = now();
end $$;

create or replace function public.pmr_live_get(p_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.live_sessions;
begin
  if p_id is null or char_length(p_id) < 20 then return null; end if;
  select * into r from public.live_sessions where id = p_id;
  if not found or r.updated_at < now() - interval '4 hours' then return null; end if;   -- expiration automatique
  return r.data || jsonb_build_object('age_s', round(extract(epoch from (now() - r.updated_at))));
end $$;

create or replace function public.pmr_live_stop(p_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_id is null or char_length(p_id) < 20 then return; end if;
  update public.live_sessions set data = jsonb_set(data, '{status}', '"stopped"'), updated_at = now() where id = p_id;
end $$;

-- ---------------------------------------------------------------- SYNCHRO FAVORIS / HISTORIQUE (accès uniquement par code)
create table if not exists public.pmr_sync (
  code       text primary key check (char_length(code) between 12 and 64),
  data       jsonb not null,
  updated_at timestamp with time zone not null default now()
);
alter table public.pmr_sync enable row level security;
revoke all on public.pmr_sync from anon, authenticated;

create or replace function public.pmr_sync_put(p_code text, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_code is null or char_length(p_code) < 12 or char_length(p_code) > 64 then raise exception 'code invalide'; end if;
  if p_data is null or pg_column_size(p_data) > 262144 then raise exception 'données trop volumineuses'; end if;
  insert into public.pmr_sync (code, data, updated_at) values (p_code, p_data, now())
  on conflict (code) do update set data = excluded.data, updated_at = now();
end $$;

create or replace function public.pmr_sync_get(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if p_code is null or char_length(p_code) < 12 then return null; end if;
  select data into r from public.pmr_sync where code = p_code;
  return r;
end $$;

-- ---------------------------------------------------------------- FONCTIONS D'OBSTACLES
create or replace function public.nearby_active_obstacles(lat double precision, lon double precision, radius_meters integer default 10000)
returns table (id uuid, category text, description text, latitude double precision, longitude double precision, confirmation_count integer)
language sql stable security definer set search_path = public as $$
  select o.id, o.category, o.description, o.latitude, o.longitude, o.confirmation_count
  from public.reported_obstacles o
  where o.resolved = false and o.expires_at > now()
    and o.latitude  between lat - (least(radius_meters, 50000) / 111320.0) and lat + (least(radius_meters, 50000) / 111320.0)
    and o.longitude between lon - (least(radius_meters, 50000) / (111320.0 * greatest(cos(radians(lat)), 0.01)))
                        and lon + (least(radius_meters, 50000) / (111320.0 * greatest(cos(radians(lat)), 0.01)))
  order by o.created_at desc
  limit 500;
$$;

create or replace function public.confirm_obstacle(target_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.reported_obstacles
     set confirmation_count = least(confirmation_count + 1, 1000),
         expires_at = least(greatest(expires_at, now() + interval '3 days'), created_at + interval '90 days')
   where id = target_id and resolved = false and expires_at > now();
$$;

create or replace function public.resolve_obstacle(target_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.reported_obstacles set resolved = true where id = target_id;   -- marque « libéré », ne supprime jamais
$$;

-- ---------------------------------------------------------------- DROITS
revoke all on function public.pmr_live_put(text, jsonb), public.pmr_live_get(text), public.pmr_live_stop(text),
  public.pmr_sync_put(text, jsonb), public.pmr_sync_get(text),
  public.nearby_active_obstacles(double precision, double precision, integer),
  public.confirm_obstacle(uuid), public.resolve_obstacle(uuid) from public;
grant execute on function public.pmr_live_put(text, jsonb), public.pmr_live_get(text), public.pmr_live_stop(text),
  public.pmr_sync_put(text, jsonb), public.pmr_sync_get(text),
  public.nearby_active_obstacles(double precision, double precision, integer),
  public.confirm_obstacle(uuid), public.resolve_obstacle(uuid) to anon, authenticated;
revoke delete, truncate on public.reported_obstacles, public.place_accessibility_votes from anon, authenticated;
revoke update on public.reported_obstacles from anon, authenticated;
grant select, insert on public.reported_obstacles to anon, authenticated;
grant select, insert, update on public.place_accessibility_votes to anon, authenticated;

-- ---------------------------------------------------------------- NETTOYAGE AUTOMATIQUE (facultatif mais conseillé)
create or replace function public.pmr_purge() returns void
language sql security definer set search_path = public as $$
  delete from public.reported_obstacles where expires_at < now() - interval '7 days';
  delete from public.live_sessions      where updated_at < now() - interval '4 hours';
  delete from public.pmr_sync           where updated_at < now() - interval '365 days';
$$;
revoke all on function public.pmr_purge() from public, anon, authenticated;
-- Pour l'exécuter chaque nuit : Database › Extensions › activer « pg_cron », puis décommentez :
-- select cron.schedule('pmr-purge', '15 3 * * *', 'select public.pmr_purge()');

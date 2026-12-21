-- The game is private. Keep this schema outside the Supabase Data API.
create schema if not exists championship;
revoke all on schema championship from public;

create table championship.guests (
  id uuid primary key,
  team text,
  season date,
  lang text not null default 'en' check (lang in ('en','hi')),
  match_id uuid,
  queued_at bigint,
  seen_at bigint not null,
  rating real not null default 0.5,
  recent text[] not null default '{}',
  abandoned smallint not null default 0,
  cooldown bigint not null default 0,
  check (queued_at is null or (match_id is null and team is not null))
);
create index waiting on championship.guests (queued_at,team) where queued_at is not null;
create index by_match on championship.guests (match_id) where match_id is not null;

create table championship.matches (
  id uuid primary key,
  state jsonb not null,
  deck jsonb not null,
  next_at bigint,
  finished_at timestamptz,
  void_reason text
);
create index due_matches on championship.matches (next_at) where next_at is not null;
create index recorded on championship.matches (finished_at desc)
  where finished_at is not null and state->>'reason'='ranked' and void_reason is null;

-- One row per participant. Locking the match serializes picks, including concurrent tabs.
create table championship.results (
  match_id uuid references championship.matches(id),
  player uuid not null,
  opponent uuid,
  team text not null,
  season date not null,
  day date not null,
  ranked boolean not null,
  outcome smallint not null check (outcome in (0,1,2)),
  maths smallint not null, gk smallint not null, logic smallint not null,
  primary key (match_id,player)
);
create index daily_cap on championship.results(player,day,opponent) where ranked;
create index season_ranking on championship.results(season,team,player) where ranked;
create table championship.reports(
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  guest uuid not null, match_id uuid references championship.matches(id),
  round smallint, comment text not null check(length(comment) between 1 and 500)
);
create table championship.events(
  id bigint generated always as identity primary key, at timestamptz default now(),
  kind text not null, guest uuid not null, team text, lang text, mode text
);
create index by_guest on championship.events(guest);

revoke all on all tables in schema championship from public;
revoke all on all sequences in schema championship from public;

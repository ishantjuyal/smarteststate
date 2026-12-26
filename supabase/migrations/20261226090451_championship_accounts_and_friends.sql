-- Keep the original player key and its ledger when a guest claims a name.
set local lock_timeout='5s';
alter table championship.guests add column username text
  check (username ~ '^[A-Za-z][A-Za-z0-9_]{2,17}$');
create unique index guest_username on championship.guests (lower(username)) where username is not null;

create table championship.accounts (
  player uuid primary key references championship.guests(id) on delete cascade,
  password_hash text not null,
  recovery_hash text not null
);
create table championship.account_sessions (
  id uuid primary key,
  player uuid not null references championship.accounts(player) on delete cascade,
  expires_at timestamptz not null default now() + interval '30 days'
);
create index account_device on championship.account_sessions(player);
create index account_expiry on championship.account_sessions(expires_at);

create table championship.friend_rooms (
  token text primary key,
  host uuid unique not null references championship.guests(id) on delete cascade,
  guest uuid unique references championship.guests(id) on delete cascade,
  quiz text not null check (quiz in ('gk','maths','sprint','bollywood')),
  host_lang text not null check(host_lang in ('en','hi')),
  guest_lang text check(guest_lang in ('en','hi')),
  expires_at bigint not null,
  host_seen bigint not null,
  guest_seen bigint,
  revision integer not null default 0,
  match_id uuid references championship.matches(id),
  check (host <> guest)
);
create index friend_expiry on championship.friend_rooms(expires_at);
revoke all on championship.accounts, championship.account_sessions, championship.friend_rooms from public;
do $$
begin
  if exists(select from pg_roles where rolname='state_game') then
    grant select,insert,update on championship.accounts to state_game;
    grant select,insert,delete on championship.account_sessions to state_game;
    grant select,insert,update,delete on championship.friend_rooms to state_game;
  end if;
end;
$$;

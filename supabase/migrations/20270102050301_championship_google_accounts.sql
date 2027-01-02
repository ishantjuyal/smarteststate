-- Deploy with Google disabled until all workers use account ownership for authorization.
set local lock_timeout = '5s';

alter table championship.guests add column guest_alias text;
create unique index guest_alias_unique on championship.guests(guest_alias) where guest_alias is not null;

alter table championship.accounts
  alter column password_hash drop not null,
  alter column recovery_hash drop not null,
  add column google_sub text unique,
  add column email text,
  add column google_name text,
  add column display_name text check (char_length(display_name) between 1 and 36),
  add column linked_at timestamptz,
  add column eligible_from_week date,
  add constraint account_signin_method check (
    (google_sub is null and email is null and google_name is null and linked_at is null
      and password_hash is not null and recovery_hash is not null)
    or (google_sub is not null and char_length(google_sub) between 1 and 255
      and email is not null and char_length(email) between 3 and 320 and linked_at is not null
      and password_hash is null and recovery_hash is null)
  );

-- A null eligibility week grandfathers members who predate the new board.
update championship.accounts a set display_name=g.username from championship.guests g where a.player=g.id;

-- Original results, daily attempts and private data keep their storage owner.
create table championship.guest_imports (
  source uuid primary key references championship.guests(id) on delete cascade,
  player uuid not null references championship.accounts(player) on delete cascade,
  imported_at timestamptz not null default clock_timestamp(),
  check (source <> player)
);
create index guest_imports_player on championship.guest_imports(player,imported_at);

-- One short-lived operation per browser attempt. No raw passwords, recovery codes,
-- cookies or Google credentials are stored in this table.
create table championship.google_attempts (
  nonce uuid primary key,
  initiator uuid not null references championship.guests(id) on delete cascade,
  session_digest text not null,
  purpose text not null check (purpose in ('signin','link','delete')),
  target uuid references championship.guests(id) on delete cascade,
  proof_digest text,
  operation uuid unique,
  identity_claims jsonb,
  preview_digest text,
  expires_at timestamptz not null default now() + interval '5 minutes'
);
create index google_attempts_expiry on championship.google_attempts(expires_at);
create index google_attempts_initiator on championship.google_attempts(initiator);
create index google_attempts_target on championship.google_attempts(target);

revoke all on championship.guest_imports, championship.google_attempts from public;
do $$
begin
  if exists(select from pg_roles where rolname='state_game') then
    grant select,insert on championship.guest_imports to state_game;
    grant select,insert,update,delete on championship.google_attempts to state_game;
  end if;
end;
$$;

-- The first start in India each day fixes the complete question and option order.
set local lock_timeout = '5s';
create table championship.daily_editions (
  day date primary key,
  deck jsonb not null check (jsonb_array_length(deck) = 10)
);
revoke all on championship.daily_editions from public;
do $$
begin
  if exists(select from pg_roles where rolname='state_game') then
    grant select, insert on championship.daily_editions to state_game;
  end if;
end;
$$;

-- Untimed daily attempts never enter the live queue or the deadline worker.
alter table championship.matches
  add column daily_player uuid,
  add column daily_day date references championship.daily_editions(day),
  add constraint daily_identity check (
    (daily_day is null and daily_player is null and state->>'mode' <> 'daily') or
    (daily_day is not null and daily_player is not null and state->>'mode' = 'daily' and next_at is null)
  );
create unique index daily_once on championship.matches (daily_player, daily_day)
  where daily_player is not null;

-- Daily results count as games and player finishes, without inventing a team.
alter table championship.results
  alter column team drop not null,
  add constraint team_or_daily check (
    team is not null or (not ranked and quiz = 'gk' and attempts = 10 and opponent is null)
  );

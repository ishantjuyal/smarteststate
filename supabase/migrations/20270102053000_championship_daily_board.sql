-- Signing up can publish today's attempt. Later signups and Google links
-- must not change a closed edition. Existing members predate timed play.
set local lock_timeout = '5s';
alter table championship.accounts
  add column eligible_from_day date not null
    default (statement_timestamp() at time zone 'Asia/Kolkata')::date;

-- Include unfinished attempts: a member's own attempt always takes precedence
-- over a guest import, even when only the guest has finished.
create index daily_standings on championship.matches (daily_day) where daily_day is not null;

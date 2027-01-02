-- Local, disposable test environments only. The hosted permissions are applied
-- by the matching game_server_access migration.
grant usage on schema championship to state_game;
grant select, insert, update, delete on championship.guests to state_game;
grant select, insert, update on championship.matches to state_game;
grant select, insert on championship.daily_editions to state_game;
grant select, insert on championship.results to state_game;
grant select, insert, delete on championship.reports, championship.events to state_game;
grant usage on all sequences in schema championship to state_game;
grant select, insert, update on championship.accounts to state_game;
grant select, insert, delete on championship.account_sessions to state_game;
grant select, insert, update, delete on championship.friend_rooms to state_game;
grant select, insert on championship.guest_imports to state_game;
grant select, insert, update, delete on championship.google_attempts to state_game;

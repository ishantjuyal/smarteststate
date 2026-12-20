-- Run as the migration owner after creating a dedicated login called state_game.
-- Configure its password separately. The API does not need schema ownership.
grant usage on schema championship to state_game;
grant select, insert, update, delete on championship.guests to state_game;
grant select, insert, update on championship.matches to state_game;
grant select, insert on championship.results to state_game;
grant select, insert, delete on championship.reports, championship.events to state_game;
grant usage on all sequences in schema championship to state_game;

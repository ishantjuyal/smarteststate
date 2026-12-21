-- Remove only the marker created by the connection check. If anyone has since
-- put data in this table, abort instead of deleting their data.
do $$
begin
  lock table public.todos in access exclusive mode;
  if (select count(*) from public.todos) <> 1
    or not exists (select 1 from public.todos where id = 1 and title = 'Smartest State is connected')
  then
    raise exception 'Connection marker has changed. Inspect public.todos before proceeding.';
  end if;
  drop table public.todos;
end;
$$;

-- A separate credential for the game service. Passwords are provisioned outside
-- migration history so source control and replays never contain a live credential.
create role state_game login noinherit;
grant usage on schema championship to state_game;
grant select, insert, update, delete on championship.guests to state_game;
grant select, insert, update on championship.matches to state_game;
grant select, insert on championship.results to state_game;
grant select, insert, delete on championship.reports, championship.events to state_game;
grant usage on all sequences in schema championship to state_game;

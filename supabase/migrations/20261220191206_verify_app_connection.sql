-- A single public, read-only marker for the initial app connection check.
create table public.todos (
  id integer primary key,
  title text not null
);
alter table public.todos enable row level security;
revoke all on public.todos from public, anon, authenticated;
grant select on public.todos to anon, authenticated;
create policy "Read the connection check" on public.todos
  for select to anon, authenticated using (true);
insert into public.todos (id, title) values (1, 'Smartest State is connected');

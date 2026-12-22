-- A rolling deploy can still receive joins and results from the mixed-only server.
alter table championship.guests
  add column quiz text not null default 'mixed' check (quiz in ('mixed','maths','gk'));
alter table championship.results
  add column quiz text not null default 'mixed' check (quiz in ('mixed','maths','gk'));

create index waiting_by_quiz on championship.guests (quiz,season,queued_at,team)
  where queued_at is not null;
create index rankings_by_quiz on championship.results (season,quiz,team,player)
  where ranked;
create index recorded_by_quiz on championship.matches (coalesce(state->>'quiz','mixed'),finished_at desc)
  where finished_at is not null and state->>'reason'='ranked' and void_reason is null;

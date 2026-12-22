-- Keep earlier results and clients valid during the rollout.
set local lock_timeout = '5s';
alter table championship.guests
  drop constraint guests_quiz_check,
  add constraint guests_quiz_check check (quiz in ('mixed','maths','gk','sprint')),
  add column switched_week date;

alter table championship.results
  drop constraint results_quiz_check,
  add constraint results_quiz_check check (quiz in ('mixed','maths','gk','sprint')),
  add column attempts smallint not null default 5 check (attempts >= 0),
  add column speed_bonus smallint not null default 0 check (speed_bonus >= 0);

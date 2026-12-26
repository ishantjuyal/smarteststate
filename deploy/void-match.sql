-- Run via psql as the migration owner with -v match_id=... -v reason=...
-- Remove both contributions from profiles, weekly standings and daily caps.
with invalidated as (
    update championship.matches
       set void_reason = :'reason', state = jsonb_set(state - 'earnedPoints', '{reason}', '"void"')
     where id = :'match_id'::uuid and finished_at is not null
       and state->>'reason' = 'ranked' and void_reason is null
     returning id
)
update championship.results set ranked=false, earned_points=null
 where match_id in (select id from invalidated) returning player;

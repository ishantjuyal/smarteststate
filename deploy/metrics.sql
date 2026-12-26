-- Run on a read replica or manually off the hot path. Client events can be missing or duplicated.
select kind, count(*) as events, count(distinct guest) as guests
from championship.events where at >= now() - interval '7 days' group by kind;

-- Authoritative match volume and completion by mode. The stored timestamp is server time.
select state->>'mode' as mode, count(*) as ended,
    count(*) filter (where state->>'phase'='done') as completed,
    count(*) filter (where state->>'reason'='ranked' and state ? 'earnedPoints') as ranked,
    count(*) filter (where state->>'phase'='aborted') as abandoned
from championship.matches where finished_at >= now() - interval '7 days'
group by state->>'mode';

select season, count(distinct player) as weekly_ranked_guests, count(distinct match_id) as ranked_matches,
        sum(earned_points) as personal_points
from championship.results where ranked and earned_points is not null
group by season order by season desc limit 8;

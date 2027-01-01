-- Open challenges went live late on 1 Jan 2027 IST. Keep the rollout day
-- and today in the daily rows only, outside the comparison totals.
with settings as (
  select date '2026-12-26' as baseline_start, date '2027-01-02' as first_full_day,
         true as mixed_rollout, (now() at time zone 'Asia/Kolkata')::date as today
), days as (
  select baseline_start + i as day_ist,
         case when baseline_start + i = today then 'today_partial'
              when mixed_rollout and baseline_start + i = first_full_day - 1 then 'rollout'
              when baseline_start + i >= first_full_day then 'after'
              else 'baseline' end as period
  from settings cross join lateral generate_series(0, today - baseline_start) as series(i)
), games as (
  select (finished_at at time zone 'Asia/Kolkata')::date as day_ist,
         case when state->>'phase' = 'aborted' then 'aborted'
              when state->>'reason' = 'incomplete' then 'incomplete'
              when state->>'mode' = 'bot' then 'bot'
              when state ? 'friend' then 'friend'
              else 'public' end as outcome
  from championship.matches cross join settings
  where finished_at >= (baseline_start::timestamp at time zone 'Asia/Kolkata')
    and finished_at < now() and void_reason is null
    and state->>'mode' in ('live', 'bot')
    -- The individual era added earnedPoints on finish and player aliases at pairing.
    and ((state->>'phase' = 'done' and state ? 'earnedPoints')
      or (state->>'phase' = 'aborted' and (state#>'{players,0}') ? 'name'))
), counts as (
  select period, day_ist, count(distinct day_ist) as days_counted,
         count(*) filter (where outcome = 'public') as public_live,
         count(*) filter (where outcome = 'friend') as friend_live,
         count(*) filter (where outcome = 'bot') as bots,
         count(*) filter (where outcome = 'incomplete') as incomplete,
         count(*) filter (where outcome = 'aborted') as aborted
  from days left join games using (day_ist)
  group by grouping sets ((period, day_ist), (period))
  having grouping(day_ist) = 0 or period in ('baseline', 'after')
), rates as (
  select *, 100.0 * public_live / nullif(public_live + bots, 0) as live_pct
  from counts
)
select period, day_ist, public_live, friend_live, bots,
       public_live + friend_live + bots as active_total,
       round(live_pct, 2) as public_live_pct,
       case when period = 'after' then round(live_pct -
         (select live_pct from rates where period = 'baseline' and day_ist is null), 2)
       end as public_change_pp,
       round(public_live::numeric / days_counted, 2) as public_live_per_day,
       round(100.0 * (public_live + friend_live) /
             nullif(public_live + friend_live + bots, 0), 2) as human_pct,
       incomplete, aborted
from rates order by day_ist nulls first, period desc;

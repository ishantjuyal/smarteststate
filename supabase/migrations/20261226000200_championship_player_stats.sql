-- Keep the existing private view's grants and references on hosted databases.
-- Standalone local databases skip the original Supabase-only reporting migration.
set local lock_timeout = '5s';
alter view if exists championship.game_stats rename column "Teams" to "Bots";

create or replace view championship.game_stats with (security_invoker = true) as
with periods as (
  select n, label, first_day at time zone 'Asia/Kolkata' as since
  from (values
    (1, 'Today', date_trunc('day', now() at time zone 'Asia/Kolkata')),
    (2, 'Last 7 days', date_trunc('day', now() at time zone 'Asia/Kolkata') - interval '6 days'),
    (3, 'All time', timestamp '-infinity')
  ) as dates(n,label, first_day)
), games as (
  select p.n, m.id, m.state->>'mode' as mode, m.state->>'phase' as phase,
         m.state->>'reason' as reason, m.void_reason is not null as voided
  from periods p join championship.matches m on m.finished_at >= p.since
), totals as (
  select n, count(*) filter (where phase = 'done') as completed,
         count(*) filter (where phase = 'done' and mode = 'live') as live,
         count(*) filter (where phase = 'done' and mode = 'bot') as bots,
         count(*) filter (where phase = 'done' and mode = 'daily') as daily,
         count(*) filter (where phase = 'done' and mode = 'practice') as solo,
         count(*) filter (where phase = 'done' and mode = 'recorded') as recorded,
         count(*) filter (where phase = 'done' and reason = 'incomplete') as incomplete,
         count(*) filter (where phase = 'aborted') as abandoned
  from games group by n
), scores as (
  select g.n, count(*) as results, count(distinct r.player) as players,
         sum(r.earned_points) filter (where not g.voided) as points,
         count(distinct g.id) filter (where r.ranked and r.earned_points is not null and not g.voided) as ranked
  from games g join championship.results r on r.match_id = g.id
  where g.phase = 'done' group by g.n
), activity as (
  select p.n, count(distinct e.guest) filter (where e.kind = 'landing_view') as visitors,
         count(*) filter (where e.kind = 'queue_started') as searches,
         count(*) filter (where e.kind = 'share_clicked') as shares
  from periods p join championship.events e on e.at >= p.since group by p.n
)
select p.label as "Period (IST)", coalesce(a.visitors,0) as "Visitor browsers",
       coalesce(s.players,0) as "Players", coalesce(t.completed,0) as "Games finished",
       coalesce(t.live,0) as "Live", coalesce(s.ranked,0) as "Ranked",
       coalesce(t.solo,0) as "Solo", coalesce(t.recorded,0) as "Recorded",
       coalesce(t.incomplete,0) as "Missing answers", coalesce(s.results,0) as "Player results", coalesce(t.bots,0) as "Bots",
       coalesce(t.abandoned,0) as "Abandoned", coalesce(a.searches,0) as "Live searches",
       coalesce(a.shares,0) as "Share taps", coalesce(t.daily,0) as "The Big Ten",
       coalesce(s.points,0) as "Personal points"
from periods p left join totals t using (n)
left join scores s using (n) left join activity a using (n)
order by p.n;

revoke all on championship.game_stats from public;
comment on view championship.game_stats is
  'Private totals in India time. Ranked counts eligible head-to-head games under the individual rules. Visitor browsers count recorded landing events by guest.';

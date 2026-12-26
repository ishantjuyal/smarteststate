# Traffic validation

## How the test works

The [load runner](../scripts/load.ts) creates an isolated database, starts two local game processes, obtains guest cookies over HTTP and opens one persistent socket per simulated guest. All sockets are open before matchmaking starts. Connections alternate between servers. Languages alternate between English and Hindi. Pairs rotate through India Trivia, Bollywood, Mental Maths and Maths Sprint. Each plays five rounds or submits answers independently for a 60-second Sprint. The runner checks acknowledgments, each player's first points award and the completed ledger before removing the test database.

Each API process has an eight-connection query pool and a dedicated notification listener. The runner, Postgres 17.10 and both Node 23.11 processes ran on the same Apple Silicon Mac. The single-address session limit was raised in this test fixture because all clients use loopback. Per-session action limits remained in place. The clients sent heartbeats in synchronized bursts every six seconds.

| Simulated sockets | Queue entry schedule | Simulated time to answer |
| ---: | --- | --- |
| 1,000 | 50 players every 100 ms | 0.6–2.3 seconds |
| 10,000 | 50 players every 200 ms | 2–8 seconds |

A socket stays connected after a game until teardown. The 10,000-client case measures connected capacity with staggered game starts. It does not simulate 10,000 simultaneous answer clicks. There is no WAN, TLS, CDN, managed database, real browser rendering or production telemetry traffic in this benchmark.

## Historical baselines before Big Head Club

These measurements predate individual profiles and Bollywood. Run `npm run load -- 1000` against the isolated local database for a current comparison.

### Four-quiz test with Maths Sprint

With 1,000 local sockets spread across Maths, India Trivia, Mixed and Sprint, all 1,000 players completed 500 ranked matches. The server acknowledged all 7,660 picks. In this run, answer acknowledgment took 6 ms at p95 and 15 ms at p99. Pairing took 110 ms at p95. These numbers measure the local setup. Repeat on staging to estimate mobile latency and capacity with hosted services.

### Three-quiz test

The earlier runner rotated pairs between Maths, India GK and Mixed and checked every round against the requested category. Both runs used two processes, a disposable local database, staggered joins and persistent sockets.

| Connections | Ranked matches | Failed players | Acknowledged picks | Answer p95 / p99 | Pairing p95 |
|---:|---:|---:|---:|---:|---:|
| 1,000 | 500 | 0 | 5,000 | 9 / 20 ms | 109 ms |
| 10,000 | 5,000 | 0 | 50,000 | 15 / 43 ms | 206 ms |

These runs measure live WebSocket play. The browser and integration tests separately exercise HTTPS fallback and bot games. The local timings do not establish a production capacity limit. Include a representative proportion of fallback connections in a hosted staging test since polling adds HTTP and database work.

### Earlier mixed-only baseline

Final local runs after grouping presence writes

| Open sockets | Completed players | Ranked matches | Failed players | Answer p50 / p95 / p99 | Pairing p95 | Next-round delay p95 / p99 |
|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 1,000 | 500 | 0 | 2 / 425 / 518 ms | 203 ms | 608 / 879 ms |
| 10,000 | 10,000 | 5,000 | 0 | 1 / 43 / 478 ms | 64 ms | 114 / 1,994 ms |

The 10,000-socket run took 100.8 seconds and acknowledged all 50,000 picks. The worst observed answer delay was 1,014 ms and the worst next-round delay was 2,557 ms. The 1,000-socket run immediately afterward took 26.6 seconds, with 5,000 acknowledgments. It used a faster join rate and shorter answer intervals. Its answer p95 was much higher than the 3–11 ms seen in two earlier small runs. These samples are too variable to predict production latency or attribute the difference to a single change.

**Recommendation** — run a closed pilot. Investigate tail latency on separate load-generator and application hosts before promoting a large event. Validate that slower connections have enough time to answer fairly. The 500 ms tie margin makes large delays especially relevant.

Answer latency runs from sending a pick to seeing that pick acknowledged or revealed. Queue latency runs from join to pairing. Next-round delay measures how long after the scheduled reveal ends the next round reaches a client. The server also gives players a 400 ms lead before answers open.

Early 10,000-client trials had variable latency. The first reached 56 ms p95 and 401 ms p99 on answers. After grouping state changes a repeat reached 204 ms p95 and 652 ms p99. In that version every pulse still submitted a separate database update. The final version coalesces pulses by guest and updates at most 500 rows per statement every half second, skipping rows locked for higher-priority work. Live state and ledger writes remain transactional. Separate runs on a shared workstation vary, so repeat on production-equivalent hardware.

## Staging plan

1. Create a separate staging project and a deployment with production-equivalent Supabase compute, HTTPS, CDN rules, database TLS, ingress limits and two API replicas. Measure latency from each replica to the database. Verify the game role has only the [runtime grants](../deploy/grants.sql) on the private schema.
2. Verify that sessions and leaderboard responses bypass shared caches. Test two independent browsers and check each guest sees only their own personal rank under `me`, including outside the top 100. Verify the round, answer order, correct answer and score match across languages. Terminate one replica mid-match and check reconnect behavior, then repeat during database maintenance.
3. Use an approved staging traffic generator to reproduce the protocol in [load.ts](../scripts/load.ts) through the public staging hostname with real origin checks. Start at 100 sockets, then 1,000. Increase in stages only after checking error rates and the pool. The bundled runner uses local cookie authentication. On staging, fetch the Vercel session, POST to `/api/ticket` with that cookie and the staging Origin, then open the returned `x-game-socket` URL with the subprotocols `smartest-state-v1` and `ticket.<credential>`. Request a fresh ticket on every reconnect. Keep synthetic results out of public rankings.
4. Include a campaign dominated by one quiz, a first-minute join surge, slow mobile connections, clustered last-second answers, reconnects, idle users, repeated matches and a warm database with several weeks of data. Measure at least one sustained peak window.
5. Compare p95 and p99 answer latency, late answers, lost sockets, pairing wait, completion, unique ledger rows per player, API event-loop delay, Postgres locks and CPU, pool wait and WAL growth. Separate client network time from receipt-to-commit time. Check whether delays disproportionately affect a language or region.
6. Hold a wider rollout on inconsistent scoring, duplicate results, excessive connection wait or widespread missed deadlines. Reduce new admissions at the edge before closing active games. Roll back the API to a schema-compatible image, restart one replica at a time and verify current games resume.

## Where to scale

- Add API replicas when connections or event-loop delay saturate a process and Postgres has headroom. Budget `replicas × (DB_POOL_SIZE + 1)` plus surge replicas and administration. Avoid a pool per player.
- PostgreSQL notifications currently reach all API replicas. If delivery fan-out or writes are the limiting factor, move transient notifications, presence and queue work to a shared broker such as Redis and retain durable ranked results in Postgres.
- Leaderboard responses include a personal row. Keep them private and uncached. If weekly scans become expensive, maintain a summary from the indexed ledger. Test that voided matches and deleted profiles disappear from standings.
- Enable resource and spend alerts before publicity. Collect the [pilot metrics](../deploy/metrics.sql), monitor reports and test backups. Guest caps alone do not establish that a browser belongs to a unique person.

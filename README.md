# Big Head Quiz

Pick **Trivia** or **Maths**, face another player or challenge Chip, and earn points under your own name. Each browser gets a public alias and a personal record. The leaderboard starts fresh every Monday. Your all-time points stay on your profile.

**The Big Ten** is a separate daily Bollywood quiz. Everyone gets the same ten questions in the same order. Play once a day, take as long as you like and finish by midnight in India to keep your streak. Each answer is saved, so you can close the quiz and resume that day's edition. Share your score to invite friends to play the same questions. The daily quiz keeps its own streak and has no effect on match points.

## Save a profile

You can play everything as a guest. Choose **Save profile or log in** on your player card to register with a username and password. A new account keeps your guest record, streak and daily answers. Save the single-use recovery code somewhere private. If you lose both password and code, there is no email recovery. Signing in to an existing account replaces the current guest session without merging records. Use **Manage account** to sign out, change your password or delete your account.

## Challenge a friend

Choose a quiz, then **Challenge a friend**. Share on WhatsApp or copy the private link. The link expires after ten minutes. Keep the page open and return from WhatsApp so your friend can accept. Either player can be a guest. The host sees who accepted and taps **Start match**. Friend matches use the usual live scores and daily limits. No public pairing or automatic bot can take the invited place. To keep a room private, send the link only to the intended player.

For two minutes after the game ends, either player can tap **Rematch** on the result. When the other player taps **Accept rematch**, the same two players get a fresh game in the same quiz. **Find a new opponent** starts a public search.

## Play a match

Bollywood is the default for new players. The picker remembers your last selection. From a daily result, choose **Play Bollywood** or **Try India Trivia**, then pick a live opponent, a bot or a friend. The five-question match leaves your daily score and streak intact.

| Category | Quiz | Format | Link for local play |
| --- | --- | --- | --- |
| Trivia | Bollywood | 5 questions, 20 seconds each | [Play Bollywood](http://127.0.0.1:5173/?quiz=bollywood) |
| Trivia | India Trivia | 5 questions, 20 seconds each | [Play India Trivia](http://127.0.0.1:5173/?quiz=gk) |
| Maths | Mental Maths | 5 problems of increasing difficulty, 25 seconds each | [Play Mental Maths](http://127.0.0.1:5173/?quiz=maths) |
| Maths | Maths Sprint | As many problems as you can solve in 60 seconds | [Play Maths Sprint](http://127.0.0.1:5173/?quiz=sprint) |

Use **Play live** to find another player or **Play a bot** to start immediately. When someone is waiting, the home page, public quiz pages and leaderboard show open matches across both categories. Tap **Join** beside a quiz to play the longest-waiting eligible opponent. You keep your usual quiz selection.

Each quiz has its own queue. After four seconds the search widens to other skill levels and shows all available alternatives. If someone else takes a spot first, your original search continues. You can cancel while searching. If nobody joins within 15 seconds, Chip steps in for a bot match.

Tap an answer or press **1–4**. In five-question matches both players see the same question and choices. Once both answers are locked or the clock runs out, a two-second explanation appears. Against Chip the reveal starts as soon as you answer. In Sprint both players follow the same sequence at their own pace, with a shared deadline and a three-second pause after a wrong answer. The menus support English and Hindi. Questions, choices and explanations are in English.

### Match scores and personal points

A correct answer scores 100 in the match. Add 10 for answering within five seconds or 5 for answering within ten. Wrong or missed answers score zero. The player with more correct answers wins. Speed bonuses break ties, then the shorter total time on correct answers. A gap of half a second or less at that final step gives a draw.

The result determines how many **personal points** you earn. You need at least one correct answer. For example, if you win a live game with three correct answers and a score of 325, you earn 30 points. They count toward your profile, the weekly quiz board and the Overall board.

| Opponent | Win | Draw | Loss |
| --- | ---: | ---: | ---: |
| Live player | +30 | +15 | +5 |
| Chip | +15 | +8 | +3 |

- Each human participant must submit at least one answer and finish. Leaving early awards no points. Repeated early exits can pause live play for a minute.
- Up to 25 ranked matches count per player per day across all quizzes and both modes, including at most five against the same live opponent. When either player reaches a limit, further affected matches are unranked. Limits reset at midnight IST.
- Your profile shows all-time points and tracks wins, draws and losses across completed live and bot matches, including games after the limits. Chip has no profile or ranking.
- **Leaderboard** shows this week or last week, for one quiz or Overall. Higher personal points rank first. Ties go to more wins, then fewer losses, then the earlier profile. The top 100 appear along with your own position if you rank below them. Weeks begin Monday at 00:00 IST.

## Run locally

Use Node.js 24, npm and PostgreSQL 17. The package requires Node.js 22.12 or later. The local helper uses a private Unix socket on macOS or Linux. Put `initdb` and `pg_ctl` on your `PATH`, or set `PG_BIN` to the PostgreSQL binary directory including its trailing slash. The helper detects Homebrew's `/opt/homebrew/opt/postgresql@17/bin/` automatically.

**Leave `DATABASE_URL` and `MIGRATION_URL` empty for local development.** A configured `DATABASE_URL` bypasses automatic database setup and sends gameplay to that database. See [.env.example](.env.example) for optional overrides.

```sh
npm ci
npm run dev
```

Open [Big Head Quiz](http://127.0.0.1:5173). To try live play, open a second browser or private window, choose the same quiz and start both searches within 15 seconds. Two tabs in the same browser profile share a guest identity.

The dev script creates a private cluster in `.local/pg`, starts it on the project socket, runs local migrations, then starts Vite on port 5173 and the game server on port 8080. Ctrl+C stops the two app servers. Run `npm run db:stop` to stop the cluster and `npm run db:start` to restart it. Run `npm run db:migrate` to apply new local migrations separately.

### Verify changes

```sh
npm test
npm run build
npm run db:start
npm run test:integration
npx playwright install chromium
npm run test:ui
```

Integration, browser and load tests create disposable databases on this project's socket even when `DATABASE_URL` is set. Run the suites sequentially because they share ports 19471 and 19472. The UI suite also uses port 5193. It exercises the split-host gateway and intercepts analytics traffic.

For an optional load test, run `npm run load -- 1000` or `npm run load -- 10000`. The larger run requires substantial memory and file-descriptor headroom. The [traffic guide](docs/traffic.md) distinguishes historical benchmarks from checks to repeat on the new product.

## How it works

- **Web app.** React, TypeScript and Vite power the [match screens](web/src/main.tsx), [quiz picker and leaderboard](web/src/Competition.tsx) and [daily challenge](web/src/DailyChallenge.tsx). A signed, HTTP-only guest cookie lasts 30 days and renews on a session visit. Members can log in again after clearing cookies, changing devices or reaching the 30-day account session expiry.
- **Gateway.** Vercel hosts the web app and [HTTP handlers](api/). The [gateway](gateway/proxy.ts) forwards only the game cookie and approved request fields to Railway. For real-time play, the browser uses a 30-second ticket to open a WebSocket directly to Railway. The cookie stays on the site. If the socket stalls, [useGame](web/src/useGame.ts) resumes through `POST /api/action` and reads back uncertain answers.
- **Game service.** The [Node server](server/src/main.ts) owns match state and deadlines. [Matchmaking](server/src/matchmaking.ts) batches availability reads for `POST /api/open` separately from game heartbeats. At 15 seconds the server checks for a recent heartbeat and locks the guest row before assigning Chip. A cancelled search or completed pairing clears that row's queue entry. A disconnected search expires after 25 seconds without a heartbeat.
- **Persistence.** Supabase Postgres stores player profiles, optional accounts, revocable sessions, private invitations, matches, results, daily editions, reports and events in the private `championship` schema. Row locks and `SKIP LOCKED` coordinate workers. Each server has a bounded pool and a dedicated `LISTEN` connection. Committed notifications supply each player with a separate view. Reconnects on any replica use the saved questions and answer order.
- **Scoring.** The [engine](server/src/engine.ts) decides each match. [Rankings](server/src/rankings.ts) writes one result per human in the same transaction as the finish. The profile and board read from that ledger. Historical team results, practice games and recordings earn no personal points. `GET /api/rankings` includes a private `me` row when available, so keep it out of shared caches.

### Question banks and Chip

[India Trivia](server/src/india.ts) and the [starter bank](server/content/questions.json) supply 530 India questions. [Bollywood](server/src/bollywood.ts) adds 120 film questions. [Mental Maths](server/src/problems.ts) and the starter bank supply 11,459 maths problems. [Maths Sprint](server/src/sprint.ts) generates 74,624 variants and extends a shared sequence in blocks of 12. Counts exclude shuffled answer choices.

[Question selection](server/src/questions.ts) considers up to 500 recently played prompts per guest when starting a match. Trivia draws reuse the least recently seen questions when a difficulty runs out. [The Big Ten](server/src/daily.ts) saves a shared Bollywood edition on the first start each day. Each edition has six easy and four medium questions. Unused [approved daily questions](server/content/daily-bollywood.json) come first, followed by the Bollywood match bank and then older questions outside the most recent seven editions. Saved India editions remain playable until midnight IST. See the [weekly review workflow](docs/bollywood-review.md) to check and approve new questions.

Finishing the daily adds any questions drawn from the match bank to the player's recent history. That keeps those questions out of the next match without using history slots for daily-only questions.

Chip picks an answer and simulated response time before seeing your choice. Its chance of a correct answer is 70% on easy questions, 50% on medium and 30% on hard. In Sprint it advances on its own clock.

## Operations and privacy

Follow the [deployment guide](deploy/README.md) for schema updates, runtime grants, Vercel and Railway settings and the deployment check. Budget eight pooled database connections plus a listener per replica by default. The server allows 120 session requests per IP per ten seconds by default. Rehearse on staging, monitor capacity and configure edge limits before a public event.

The site activity counter uses `POST /api/online` every 15 seconds while the tab is visible. Short-lived keys deduplicate browsers across tabs and replicas over a 35-second window. Browsing cannot keep a game alive. Each completed game counts once, including daily and bot games. The server refreshes the aggregate at startup and within 15 seconds of a completion notification. The browser picks it up on its next check-in.

The [Mixpanel guide](docs/mixpanel.md) covers acquisition, quiz selection, searches and completed matches. Configure `VITE_MIXPANEL_TOKEN` only in Vercel Production. The anonymous browser SDK respects Do Not Track and Global Privacy Control. Google Tag Manager and [private game metrics](deploy/metrics.sql) stay separate.

Deleting a profile removes the cookie, player row, login credentials, sessions, invitations, reports, private client events and public ranking. Account deletion requires the current password. It rotates the analytics identity. Historical match records (including names at match time), results and prior Mixpanel events remain. Operators can [void a reviewed ranked match](deploy/void-match.sql) to remove its contributions from profiles, leaderboards and caps.

See the [launch plan](docs/launch.md), [organic search guide](docs/seo.md) and [artwork notes](docs/artwork.md) for the rollout and brand materials.

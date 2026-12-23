# Smartest State

Play for one of 36 Indian states and union territories. Choose Maths (the default), Maths Sprint · 60s, India Trivia or Mixed. Each quiz has its own matchmaking queue and weekly standings. The homepage and Rankings default to Overall, which combines all four quizzes. Browsing results never changes the selected quiz for play. Earlier GK results stay in India Trivia under the existing `gk` key. After your first live search, you can confirm one team change per week across all quizzes. The allowance resets Monday at 00:00 IST. Previous results stay with the team you represented in that match.

## Run locally

Use Node.js 24 and npm. For automatic local setup, install PostgreSQL 17 command-line tools with `initdb` and `pg_ctl` on PATH. macOS Homebrew's `/opt/homebrew/opt/postgresql@17/bin/` is detected automatically. The local helper uses Unix sockets on macOS or Linux. Use the default local database for development. A configured DATABASE_URL bypasses local setup and uses that database for real matches.

```sh
npm ci
npm run dev
```

Open [the game](http://127.0.0.1:5173). Choose **Play solo** for an immediate unranked match against a bot. To try live play, open a separate private window, pick two different teams and choose **Play live** in both. Two tabs in the same profile share a guest identity. Starting solo from home leaves your team choice open. The first live search reserves a team, with one change available that week.

With no `DATABASE_URL`, the dev script initializes a private cluster under `.local/pg`, starts it, migrates it and starts both servers. It does not change another Postgres installation. Ctrl+C stops the web and API servers. Run `npm run db:stop` to also stop the cluster. Use `npm run db:start` to start it again. A developer can override the Postgres binary directory with `PG_BIN` including its trailing slash.

### Open matches

Once you choose a team, each quiz shows its eligible opponents. Select a quiz to preview it, then use **Join** to take an opening or **Play live** to start a search. After four seconds, an active search can suggest the oldest compatible opening in a different quiz. A successful switch lasts for that game. **Play again** uses the quiz just played, while **Back home** restores your preference.

If no live opponent joins within 15 seconds, the server starts an unranked bot match in the selected quiz. A missed opening or a refresh keeps the original deadline. You can cancel while searching. The game labels the match **Unranked match** and the opponent **Bot**.

The private `POST /api/open?team=KA` route returns quiz names and counts in wait order. Browsers refresh while the picker or queue is visible. Reads are batched separately from game heartbeats. A claim checks the original search and locks both guest rows before assigning the match. Switching to another quiz starts with its normal skill limits. An opponent who has waited four seconds can face any skill level.

At 15 seconds, a search stops accepting live opponents. The server checks for a game heartbeat in the last 15 seconds and locks the guest row before assigning a bot. An earlier cancellation or live pairing clears the queue entry. Disconnected players can resume their search until the entry expires after 25 seconds without a heartbeat.

## Hosting Smartest State

See the [dashboard setup and connection checks](deploy/README.md) for the existing Supabase project, Railway service and Vercel site.

- **Vercel** builds React with Vite. The files under `api/` are short-lived HTTP handlers. The location function can suggest a state even during a game server outage. The other handlers send requests to Railway. Only public rankings can be cached.
- **Railway** runs the Node server in `server/`. It holds WebSockets, selects questions in [the game server](server/src/questions.ts), enforces deadlines and records both results together. The signed guest cookie stays on the site. A 30-second ticket connects the browser directly to Railway without third-party cookies.
- **Supabase** stores guests, matches, results, reports and usage events in the private `championship` schema. The Railway login has access to those tables. The public key used for browser checks has no access to the schema.

Postgres row locks and `SKIP LOCKED` coordinate pairing and deadlines. Each game server has a bounded pool plus one [LISTEN session](https://www.postgresql.org/docs/current/sql-listen.html). Committed notifications deliver separate views to each player. A reconnect can load the current round on any healthy replica. If a WebSocket stalls or fails, the browser can finish the game over HTTPS via /api/action. It reads back uncertain answers and uses the same server deadlines. Matches in progress keep their original questions when the bank changes.

### Site activity

The [Mixpanel reporting guide](docs/mixpanel.md) covers visitor sources, location, quiz preference, live searches, cancellations, solo selection, match completion and drop-off. The browser SDK uses the Vercel Production variable `VITE_MIXPANEL_TOKEN`. Railway needs no Mixpanel configuration. Run local games and previews without this variable.

The header shows the number of guest browsers online and the all-time number of completed games. A visible tab checks in through `POST /api/online` every 15 seconds. Each browser profile counts once across tabs, reconnects and game servers for 35 seconds after its last check-in. Browsing never keeps a match or queue alive. Game servers share short-lived pseudonymous keys over their existing Postgres listener. The endpoint returns aggregate counts only.

The game total follows **Games finished** in the private activity report. Each completed match counts once, including unranked and solo games. Each replica refreshes its cached count at startup and within 15 seconds of completion notifications or a listener reconnect. The browser picks up updates on its next check-in.

### State detection

Vercel supplies [country and region hints](https://vercel.com/docs/headers/request-headers#x-vercel-ip-country-region) to `/api/geo`. A saved weekly team takes priority over a manual choice, followed by the suggestion. A player can correct an estimate before starting their first live search. Mobile networks and VPNs can give inaccurate results. Localhost, unrecognized regions and non-Indian addresses fall back to the picker. The app never requests GPS.

### Traffic

Start with one Railway instance for testing. For a pilot, measure two replicas with one Node process each, 2 vCPU and 2 GiB each if available. Budget up to eight pooled connections plus one listener per replica, along with migration, monitoring and rollout headroom. The per-process default is 120 session requests per IP per 10 seconds. Add edge rate limits, monitoring and spend alerts before a public event. Rehearse on staging with real network distances first. See [load results and launch checks](docs/traffic.md).

## Verify

```sh
npm run build
npm test
npm run db:start
npm run test:integration
npx playwright install chromium
npm run test:ui
npm run load -- 1000
npm run load -- 10000
```

Integration, browser and load tests create disposable databases only on this project's local socket, regardless of `DATABASE_URL`. Run them sequentially. They reuse ports 19471 and 19472. The browser test also uses 5193 and saves screenshots in `.local`. The large run needs significant memory and file-descriptor headroom.

## Pilot limits

Follow the [launch checklist](docs/launch.md) for playtesting, measurement and rollout.

Questions, choices and explanations are in English for both menu languages. There are 530 India Trivia prompts and 17,194 maths and logic prompts, including 17,158 variations from 25 problem templates. [Maths Sprint](server/src/sprint.ts) has a separate generator with 74,624 prompt variants. Counts exclude shuffled choices and translations. The [India facts](server/src/india.ts) and [starter questions](server/content/questions.json) include source links. Review wording and difficulty with real players before launch.

Maths offers five problems that increase in difficulty. India Trivia alternates three easier questions with two challenges. Mixed has two maths questions, one logic question and two India trivia questions with at least one other question between them. The harder trivia question comes first. Some regional questions include a capital city clue. Players have up to 20 seconds for each trivia question, 25 for maths and 30 for logic. The answer appears when everyone locks in, followed by a two-second explanation. Orange marks your own submitted choice while you wait.

Maths Sprint gives both players the same generated sequence and one shared 60-second clock. Players advance independently. A wrong answer pauses that player for three seconds. The server extends the sequence in blocks of 12. Sprint accuracy counts submitted answers only.

In all quizzes a correct answer earns 100 points plus 10 within five seconds or 5 within ten seconds. A wrong answer earns zero. The player with more correct answers wins, then the higher speed bonus, then the lower total time on correct answers. Times within half a second are a draw when both other measures tie. Points appear during play and in match results.

The weekly Overall board pools ranked match results by state. It applies the same adjusted score once to the combined win, draw and match counts. Each profile counts once per state across categories. Qualified teams rank ahead of provisional teams. Open **How rankings work** on the homepage or Rankings to see the thresholds and a worked example.

Fresh live, bot and solo games use up to 500 recently played prompts per guest to reduce repeats at the start of a match. When a trivia difficulty runs out of fresh questions, the least recently seen ones return first. History follows the browser profile and resets with profile deletion. Similar formats can appear sooner. Older clients can finish recorded games, which replay an earlier ranked opponent’s picks and timing on the same questions.

**Play solo** starts a bot match immediately from home. The same bot mode runs after a 15-second live search. The bot represents another random team. It chooses its answer and simulated response time before seeing the human player’s pick, with 70%, 50% or 30% accuracy on easy, medium or hard questions. In a five-question quiz the answer appears immediately when the player locks in or runs out of time. In Sprint the bot follows its own clock. Only the human’s unranked result is stored. Solo games, older practice games and recorded games have no effect on standings, ratings or ranked limits.

Google Tag Manager loads once from the shared HTML entry point. The browser tests intercept its request to avoid reporting artificial traffic. Verify the deployed configuration and enabled tags using [Google’s container guide](https://support.google.com/tagmanager/answer/14847097).

Guest sessions identify browsers. A new profile can create a new guest. Before a public launch, review fraud controls, content, privacy, age eligibility, data retention, backups and the incident process. Deleting a profile removes its cookie, guest row, reports and client event records. Historical matches and results retain random IDs. Use [metrics.sql](deploy/metrics.sql) for pilot counts. Use [void-match.sql](deploy/void-match.sql) as an operator to remove both sides of an invalid result from rankings after review.

The [artwork note](docs/artwork.md) records the pilot image and generation prompt.

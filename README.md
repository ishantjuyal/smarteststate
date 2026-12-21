# Smartest State

A five-question India championship for the browser. Pick one of 36 teams or use a suggested team, play another state live, or practise solo. This is a playable pilot. The rankings measure participating guests' results only.

## Run locally

Use Node.js 24 and npm. For automatic local setup, install PostgreSQL 17 command-line tools with `initdb` and `pg_ctl` on PATH. macOS Homebrew's `/opt/homebrew/opt/postgresql@17/bin/` is detected automatically. The local helper uses Unix sockets on macOS or Linux. Use the default local database for development. A configured DATABASE_URL bypasses local setup and uses that database for real matches.

```sh
npm ci
npm run dev
```

Open [the game](http://127.0.0.1:5173). Try **Solo practice** or open a separate private window, pick two different teams and choose **Play now** in both. Two tabs in the same profile share a guest identity. A first live search reserves that team until Monday at midnight IST. Practice alone leaves the choice open.

With no `DATABASE_URL`, the dev script initializes a private cluster under `.local/pg`, starts it, migrates it and starts both servers. It does not change another Postgres installation. Ctrl+C stops the web and API servers. Run `npm run db:stop` to also stop the cluster. Use `npm run db:start` to start it again. A developer can override the Postgres binary directory with `PG_BIN` including its trailing slash.

## Hosting Smartest State

See the [dashboard setup and connection checks](deploy/README.md) for the existing Supabase project, Railway service and Vercel site.

- **Vercel** builds React with Vite. The seven files under `api/` are short-lived HTTP handlers. The location function can suggest a state even during a game server outage. The other handlers send requests to Railway. Only public rankings can be cached.
- **Railway** runs the Node server in `server/`. It holds WebSockets, picks cards from `server/content`, enforces deadlines and records both results together. The signed guest cookie stays on the site. A 30-second ticket connects the browser directly to Railway without third-party cookies.
- **Supabase** stores guests, matches, results, reports and usage events in the private `championship` schema. The Railway login has access to those tables. The public key used for browser checks has no access to the schema.

Postgres row locks and `SKIP LOCKED` coordinate pairing and deadlines. Each game server has a bounded pool plus one [LISTEN session](https://www.postgresql.org/docs/current/sql-listen.html). Committed notifications deliver separate views to each player. A reconnect can load the current round on any healthy replica. Matches in progress keep their original questions when the bank changes.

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

The 60 starter items and Hindi wording need human editorial review before publication. One alphabet item is English practice only. The larger bank, generated variants, direct friend duels and a moderation dashboard remain future work. Result sharing links to the public game. Recorded challenges use a real earlier ranked match where available and never affect standings. A new database initially offers solo practice without a recorded opponent.

Guest sessions identify browsers. A new profile can create a new guest. Before a public launch, review fraud controls, content, privacy, age eligibility, data retention, backups and the incident process. Deleting a profile removes its cookie, guest row, reports and client event records. Historical matches and results retain random IDs. Use [metrics.sql](deploy/metrics.sql) for pilot counts. Use [void-match.sql](deploy/void-match.sql) as an operator to remove both sides of an invalid result from rankings after review.

The [artwork note](docs/artwork.md) records the pilot image and generation prompt.

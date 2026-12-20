# Smartest State

A five-question India championship for the browser. Pick one of 36 teams or use a suggested team, play another state live, or practise solo. This is a playable pilot. The rankings measure participating guests' results only.

## Run locally

Use Node.js 24 and npm. For automatic local setup, install PostgreSQL 17 command-line tools with `initdb` and `pg_ctl` on PATH. macOS Homebrew's `/opt/homebrew/opt/postgresql@17/bin/` is detected automatically. The local helper uses Unix sockets on macOS or Linux. A hosted database also works without local Postgres.

```sh
npm ci
npm run dev
```

Open [the game](http://127.0.0.1:5173). Try **Solo practice** or open a separate private window, pick two different teams and choose **Play now** in both. Two tabs in the same profile share a guest identity. A first live search reserves that team until Monday at midnight IST. Practice alone leaves the choice open.

With no `DATABASE_URL`, the dev script initializes a private cluster under `.local/pg`, starts it, migrates it and starts both servers. It does not change another Postgres installation. Ctrl+C stops the web and API servers. Run `npm run db:stop` to also stop the cluster. Use `npm run db:start` to start it again. A developer can override the Postgres binary directory with `PG_BIN` including its trailing slash.

## One repo, two deployments

- **Web** — React and TypeScript compiled with Vite. Serve only `web/dist` through a CDN. It contains the game client and team labels. A first-time visitor on the homepage does not open a game socket.
- **API** — a long-running Node service with HTTP and WebSockets. It chooses and shuffles the question set, locks one answer per side per round, owns deadlines, calculates scores and commits both results together.
- **Supabase Postgres** — the private `championship` schema holds team choices, the queue, active matches, immutable question snapshots, the ranked ledger, feedback and basic usage events. The starter bank lives in `api/content`. The API uses SQL directly. This build needs no Supabase browser key, Auth or Realtime channel.
- **Routing** — keep a single public origin. Forward `/api/*` to the API load balancer, including WebSocket upgrades at `/api/play`. Cache hashed assets at the CDN. Only `/api/rankings` is public cacheable API data. Bypass caching of all other API routes, especially session cookies and region hints. Never publish the repository root.

Postgres row locks and `SKIP LOCKED` coordinate pairing and round deadlines. Each API process holds one dedicated [LISTEN session](https://www.postgresql.org/docs/current/sql-listen.html) and a bounded query pool. Committed notifications deliver a separate public view to each player. A reconnect loads the current round from Postgres on any replica. The browser cannot award points or read the solution before reveal. Matches in progress keep their original questions when the bank changes.

## Connect Supabase

1. Create an isolated project near the API servers. For an India pilot, choose the same Indian region for both when available. In the project's **Connect** panel, copy the direct Postgres URI on port 5432. For IPv4-only hosts, use the shared **Session pooler** URI on 5432. Transaction pooling on 6543 loses session state required by LISTEN. See [Supabase connection modes and SSL](https://supabase.com/docs/guides/database/connecting-to-postgres).
2. Copy `.env.example` to `.env` locally, or use your host's secret manager. Put the URI in `DATABASE_URL`. URL-encode special characters in passwords. This service verifies remote TLS certificates. If the issuer is not in the system trust store, download the project database CA and set `DATABASE_CA_PATH` to its mounted file path. Keep secrets out of every `VITE_*` variable, logs and source control.
3. For an isolated development project you can use the owner URL for the initial migration. Run `npm run db:migrate` from the repository root. The runner applies ordered files from `supabase/migrations` once and records them in `championship.migrations`. Use this runner consistently. It maintains a separate migration history from the Supabase CLI. Local match rows are not copied to the new project.
4. For production, create a login named `state_game` with a unique password, then apply [the runtime grants](deploy/grants.sql) as the migration owner. Set `DATABASE_URL` to the runtime user's URI on API replicas. Supply the owner URI as `MIGRATION_URL` only to the migration job. Keep `championship` outside the [Data API's exposed schemas](https://supabase.com/docs/guides/api/securing-your-api). Reapply grants as needed for additional tables.
5. Set a random `SESSION_SECRET` shared by all replicas, for example from `openssl rand -hex 32`. Set `APP_ORIGIN` to the exact HTTPS origin without trailing slash. For local dev keep `APP_ORIGIN=http://127.0.0.1:5173`. Restart after changing settings. Confirm `GET /api/health` returns HTTP 200 and play a match using two browsers.

For a session pooler, preserve the project-ref suffix on the username from the dashboard. Use the host and port copied from your project. The direct connection example below uses placeholders.

```dotenv
DATABASE_URL=postgresql://state_game:ENCODED_PASSWORD@db.PROJECT_REF.supabase.co:5432/postgres
DATABASE_CA_PATH=/run/secrets/supabase-ca.crt
DB_POOL_SIZE=8
NODE_ENV=production
HOST=0.0.0.0
PORT=8080
APP_ORIGIN=https://play.example.com
SESSION_SECRET=REPLACE_WITH_A_RANDOM_SECRET
GEO_PROVIDER=cloudflare
TRUST_PROXY=cloudflare
```

## Automatic team suggestion

The initial session response includes an optional team hint. The browser uses a saved season team first, then a manual selection, then the hint. A player can tap **Auto-detected** to correct it before the first live search. The IP region never decides match eligibility. Only the selected team persists in gameplay records. A VPN or a mobile carrier may locate its gateway in another state.

- **Cloudflare** — proxy the API hostname through Cloudflare, enable [Add visitor location headers](https://developers.cloudflare.com/rules/transform/managed-transforms/reference/#add-visitor-location-headers) and set `GEO_PROVIDER=cloudflare`. Basic country geolocation alone is insufficient. Pass `CF-IPCountry`, `CF-Region-Code` and optionally `CF-Region` through the ingress. Use `TRUST_PROXY=cloudflare` for rate limiting only when the ingress accepts traffic exclusively from your trusted Cloudflare edge and forwards the genuine `CF-Connecting-IP`.
- **Vercel** — if the session endpoint passes through a trusted Vercel edge that supplies the [country and region headers](https://vercel.com/docs/headers/request-headers#x-vercel-ip-country-region), set `GEO_PROVIDER=vercel`. Keep the WebSocket route on a capable persistent backend. Verify that the headers reach the session route.
- **Other setups** — leave `GEO_PROVIDER` empty. Localhost, missing regions, unsupported codes and non-Indian IPs fall back to the searchable picker. The client never requests GPS or calls an IP lookup service. Do not trust location headers supplied directly by the public internet.

To verify the Cloudflare mapping locally, set `GEO_PROVIDER=cloudflare` in a development environment and restart. This check simulates the edge. The response should include `"suggestion":"KA"` and no team lock.

```sh
curl -H 'CF-IPCountry: IN' -H 'CF-Region-Code: KA' http://127.0.0.1:5173/api/session
```

## Deploy and size the pilot

Run `npm ci`, `npm run build`, then one migration job with `npm run db:migrate`. Run `npm start` on each persistent API instance with the production environment set above. Deploy `web/dist` separately. No sticky routing is required. Alternatively build the [container targets](Dockerfile).

```sh
docker build --target api -t smartest-state-api .
docker build --target web -t smartest-state-web .
```

The API image includes the compiled migrations. Run `node api/dist/api/src/migrate.js` once in a release job supplied with database credentials. The optional web image uses [nginx](deploy/default.conf.template). Put it behind HTTPS termination with `API_UPSTREAM` set to an internal load balancer such as `api:8080`. Set a file descriptor limit of 65536 or higher per nginx worker and API process for the large test. The sample nginx config supplies the immediate peer as X-Real-IP. If another proxy fronts it, configure trusted source addresses before using this for client throttling.

| Component | Pilot starting configuration |
| --- | --- |
| Frontend | Static CDN, HTTPS, immutable hashed assets. Serve the index with revalidation. |
| Backend | 2 replicas, initially 2 vCPU and 2 GiB each. Run one process per container. Synchronize host clocks. Probe `/api/health`. |
| Postgres | Same region as the API. Start with 8 pooled connections plus 1 listener per replica. Two replicas can use 18 total. Leave headroom for migrations, monitoring and rolling deploys. |
| Ingress | Support WebSocket upgrades, at least 90 seconds idle timeout, capacity for both ends of proxied connections, and rate limits on new sessions, reports and socket upgrades. |
| Abuse controls | `SESSION_LIMIT` defaults to 120 requests per address per 10 seconds per process. With a trusted ingress that overwrites X-Real-IP, set `TRUST_PROXY=1`. Otherwise one gateway may consume the entire session allowance. Add shared edge rate limits before public traffic. |

These are starting settings for measurement. See [load results and launch checks](docs/traffic.md). Scale on connection count, queue wait, answer acknowledgement latency, event loop delay, database pool wait, CPU and deadline drift. Keep total pool demand inside the database connection budget. Add Redis for cross-process events or queue work if measured database or fan-out pressure warrants it.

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

The last four test commands create disposable databases only on this project's local socket, regardless of `DATABASE_URL`. Run them sequentially. They reuse ports 19471 and 19472. The browser test also uses 5193 and saves screenshots in `.local`. The large run needs significant memory and file-descriptor headroom.

## Pilot limits

The 60 starter items and Hindi wording need human editorial review before publication. One alphabet item is English practice only. The larger bank, generated variants, direct friend duels and a moderation dashboard remain future work. Result sharing links to the public game. Recorded challenges use a real earlier ranked match where available and never affect standings. A new database initially offers solo practice without a recorded opponent.

Guest sessions identify browsers. A new profile can create a new guest. Before a public launch, review fraud controls, content, privacy, age eligibility, data retention, backups and the incident process. Deleting a profile removes its cookie, guest row, reports and client event records. Historical matches and results retain random IDs. Use [metrics.sql](deploy/metrics.sql) for pilot counts. Use [void-match.sql](deploy/void-match.sql) as an operator to remove both sides of an invalid result from rankings after review.

The [artwork note](docs/artwork.md) records the pilot image and generation prompt.

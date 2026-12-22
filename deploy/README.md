# Connect Smartest State

The browser loads the game from Vercel. Vercel checks the visitor's region and forwards normal game requests to Railway. Live matches connect directly to Railway. Railway reads and writes game data in Supabase.

## What is already on Supabase

The [Smartest State project](https://supabase.com/dashboard/project/guhkbielwfobuotwqrih) is in Frankfurt. The private `championship` schema contains guests, matches, results, reports and events. The setup test created a public, read-only marker, checked it with the browser and removed it. The `state_game` login can use the five game tables without administering the database.

Keep the schema out of the exposed Data API schemas. The private server connection uses the [shared session pooler](https://supabase.com/docs/guides/database/connecting-to-postgres) on port **5432** so each game server can listen for new match events. The transaction pooler on port 6543 breaks this listener. This is the format for this specific project, with a placeholder for the dedicated login's password.

```text
postgresql://state_game.guhkbielwfobuotwqrih:PASSWORD@aws-0-eu-central-1.pooler.supabase.com:5432/postgres
```

The migration creates a dedicated login with no password. Set a separate password for `state_game` before using it. The password for the project owner is a different credential. Store the full connection as `DATABASE_URL` in Railway. A local server can use the same connection if you put it in the ignored root `.env`, which will direct real matches to the hosted database. Leave that entry blank to keep local play separate. Remote TLS certificates are verified. If your host needs an extra trusted issuer, use the project database CA in `DATABASE_CA_PEM` and keep verification on.

## Check game activity

Open the [Supabase Table Editor](https://supabase.com/dashboard/project/guhkbielwfobuotwqrih/editor?schema=championship). Choose **championship** from the schema list and open **game_stats** under views. Refresh to recalculate today, the last seven calendar days including today, and all time in India time.

Each live game contributes up to two player results. A game that runs to the end still saves both scores if someone answers nothing. It counts under **Missing answers** and stays out of **Ranked**. **Abandoned** counts games that stopped early. **Players** counts distinct guest profiles with results. **Visitor browsers** and **Live searches** use activity events, which can disappear if someone deletes a profile.

The weekly Overall board combines all four quizzes. Per-quiz boards count ranked matches only in their category. For Overall, count a profile once for each team it represented during the week, even if the profile played in multiple categories. Points appear in the game and its results. Teams get a provisional rank after their first ranked match and qualify with at least 5 distinct guest profiles and 10 ranked matches in the same week. Qualified teams appear first. Within each group, teams sort by adjusted score, then player count and English team name. Win percentage is wins divided by matches. The adjusted score gives draws half credit and starts each team with the equivalent of 10 wins in 20 matches.

To check the public **games played** counter, compare it with **Games finished** in the **All time** row. Allow about 30 seconds for the server and browser to refresh. **Online** counts guest browsers active in the past 35 seconds across the site, including the viewer. Bots have no guest sessions.

The report is private to the database administrator and reads existing records on demand. Leave the schema off the public Data API.

The report totals include bot games and the human player’s result. Live and Ranked exclude them. See [metrics.sql](metrics.sql) for a breakdown by mode. Apply the category and [Sprint migrations](../supabase/migrations/20261222073454_championship_maths_sprint.sql) before deploying the server. The first puts games from before categories in Mixed. The second adds a private weekly switch marker and per-result attempts and speed bonuses. Older five-question results default to five attempts and zero bonus. India Trivia keeps the `gk` key. Changing teams never transfers earlier scores.

## 1. Make the code available

Publish the updated repository to the GitHub branch used by both hosts when you are ready. The default branch here is `main`. Keep the repository root as the project root on both services. Local changes only take effect on those services after deployment. Nothing from `.env`, `web/.env.local`, `.local/` or `supabase/.temp/` should be committed.

## 2. Railway

1. In [Railway](https://railway.com/dashboard), create a project from the GitHub repository. Select **EU West Metal (Amsterdam)** under [regions](https://docs.railway.com/deployments/regions), near this Supabase database. Start with one regular, always-on instance. Leave sleeping disabled for live matches.
2. Keep the root directory at the repository root. The [Railway configuration](../railway.json) selects the [Dockerfile](../Dockerfile) and `/api/health`. Railway supplies the port. Leave build, start and pre-deploy command overrides empty. A separate Railway Postgres service is unnecessary.
3. Add the four service variables below. In a password manager, generate two different 64-character random strings and store them. Alternatively run `openssl rand -hex 32` twice in your own terminal. Keep both strings private.

| Railway variable | Value |
| --- | --- |
| `DATABASE_URL` | The full private connection for `state_game` |
| `APP_ORIGIN` | `https://smartest-state-navy.vercel.app` with no trailing slash |
| `SESSION_SECRET` | First random string, used only on Railway |
| `GATEWAY_SECRET` | Second random string, also used on Vercel |

4. Apply the changes. Under **Settings → Networking → Public Networking**, generate an HTTPS domain for the service. Copy the origin, such as `https://example.up.railway.app`. Open its `/api/health` path. A ready service returns `{"ready":true}`. Public calls directly to Railway's other HTTP routes should return 403.
5. Start with the default eight database connections plus one persistent listener per replica. Check available session pool capacity before adding replicas. Leave room for restarts and administration.

## 3. Vercel

Open the existing [Vercel project](https://vercel.com/dashboard). Select Vite, keep the repository root, and clear any obsolete overrides. [vercel.json](../vercel.json) runs `npm run build:web`, serves `web/dist` and places the functions in [Frankfurt](https://vercel.com/docs/regions). Set these two variables for **Production**, then redeploy the updated code.

| Vercel variable | Value |
| --- | --- |
| `GAME_SERVER_URL` | The Railway HTTPS origin, with no path, port override or `/api` suffix |
| `GATEWAY_SECRET` | The same second string as on Railway |

Keep both variables server-side. Never use a `VITE_` prefix for a secret. Vercel needs neither the database password nor a Supabase service key. The browser's public Supabase client is used for the optional permission check. The app uses its own guest sessions, so no Supabase Auth providers, Storage buckets, Realtime subscriptions or Edge Functions are needed.

For [Mixpanel](../docs/mixpanel.md), the public browser token is configured separately as `VITE_MIXPANEL_TOKEN` in Production only. Keep Vercel's framework environment variables enabled. The next production build reads the token and checks `VITE_VERCEL_ENV`. Never put a Mixpanel service credential in the frontend. No Railway changes are needed for analytics.

## 4. Check the live site

From the project folder run `npm run check:deployment`. It checks the live production hostname, including public rankings, the guest cookie, a short-lived ticket and a WebSocket sync. It never joins a match. For a different deployment, pass the site origin after `--`.

- [Health](https://smartest-state-navy.vercel.app/api/health) should return `{"ready":true}`.
- [Region hint](https://smartest-state-navy.vercel.app/api/geo) should return a team code or `null` when Vercel has no supported Indian region. A VPN or carrier gateway can affect the result.
- [Overall standings](https://smartest-state-navy.vercel.app/api/rankings?quiz=overall) should return a season and rows. A new database can have zero ranked results.
- Use a regular and private window, choose two different teams and play a match. Refresh mid-round to confirm the selected answer is still present.

If the site says the game server is unavailable, compare the gateway secret across the two production environments and check the Railway URL. If only live play fails, check the exact browser domain against `APP_ORIGIN`. Preview URLs need their own matching staging service. If Railway is unhealthy, check service logs, the session pooler address, database permissions and available connections. Never post credentials or full connection URLs in a support message.

## Future schema changes

Database releases are independent of app restarts. Create a versioned migration with `npx supabase migration new <name>`. Use the `championship_` prefix for game table migrations that the standalone local Postgres runner should also apply. Check the target and preview the release with `npx supabase db push --dry-run --remote --skip-vault`. Review the SQL, then apply only the approved files with `npx supabase db push --yes --remote --skip-vault`. This installation already has its migration history. Running the individual SQL files by hand could duplicate changes.

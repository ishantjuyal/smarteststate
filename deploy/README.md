# Deploy Big Head Quiz

The browser loads the game from Vercel. Vercel forwards game requests to Railway over HTTPS. Live matches connect directly to Railway. Railway reads and writes game data in Supabase.

## Supabase and the private schema

The [existing Supabase project](https://supabase.com/dashboard/project/guhkbielwfobuotwqrih) is in Frankfurt. The private `championship` schema stores guest profiles, matches, results, daily editions, reports and events. The setup test created a public, read-only marker, checked it with the browser and removed it. The `state_game` login can access game data without administering the database.

Keep the schema out of the exposed Data API schemas. The private server connection uses the [shared session pooler](https://supabase.com/docs/guides/database/connecting-to-postgres) on port **5432** so each game server can listen for new match events. The transaction pooler on port 6543 breaks this listener. This is the format for this specific project, with a placeholder for the dedicated login's password.

```text
postgresql://state_game.guhkbielwfobuotwqrih:PASSWORD@aws-0-eu-central-1.pooler.supabase.com:5432/postgres
```

The migration creates a dedicated login with no password. Set a separate password for `state_game` before using it. The password for the project owner is a different credential. Store the full connection as `DATABASE_URL` in Railway. A local server can use the same connection if you put it in the ignored root `.env`, which will direct real matches to the hosted database. Leave that entry blank to keep local play separate. Remote TLS certificates are verified. If your host needs an extra trusted issuer, use the project database CA in `DATABASE_CA_PEM` and keep verification on.

## Check game activity

Open the [Supabase Table Editor](https://supabase.com/dashboard/project/guhkbielwfobuotwqrih/editor?schema=championship). Choose **championship** from the schema list and open **game_stats** under views. Refresh to recalculate today, the last seven calendar days including today, and all time in India time.

A completed live game contributes two player results. Matches against Chip and daily games contribute one. **Missing answers** counts completed matches where a human submitted no answers. They stay out of **Ranked**. **Abandoned** counts games that stopped early. **Players** counts distinct guest profiles with results. **Visitor browsers** and **Live searches** use activity events, which can disappear if someone deletes a profile.

**Ranked** counts individual live and bot matches eligible for weekly standings. **Personal points** sums the awards to human players. **Bots** and **The Big Ten** separate those modes from **Live**. **Solo** and **Recorded** refer to the older practice and replay modes. The daily challenge contributes to game and streak totals only.

The Overall board combines India Trivia, Bollywood, Mental Maths and Maths Sprint. Each quiz also has its own board. The weekly ranking uses personal points, then more wins, fewer losses and earlier profile creation to break ties. Each leaderboard response includes the public top 100 and, where available, the guest browser’s own row under `me`. Keep all responses private and uncached. A profile’s lifetime record includes completed live and bot games even after award limits are reached.

To check the public **games completed** counter, compare it with **Games finished** in the **All time** row. Allow about 30 seconds for the server and browser to refresh. **Online** counts guest browsers active in the past 35 seconds across the site, including the viewer. Bots have no guest sessions.

The report is private to the database administrator and reads existing records on demand. Leave the schema off the public Data API.

See [metrics.sql](metrics.sql) for a breakdown by mode. To void a reviewed ranked match, run [void-match.sql](void-match.sql) as the migration owner. The update removes both awards from profiles, weekly standings and daily limits. Historical game counts remain intact.

### Live match share

Run [live-match-share.sql](live-match-share.sql) with `npx supabase db query --remote --read-only --file deploy/live-match-share.sql`. The report counts each non-voided head-to-head game once by its finish date in India. Active games require a finish and at least one answer from every human. Games with missing participation and early exits appear separately.

Use **public_live_pct** to compare public live games against all bot games, including both chosen and automatic bots. **human_pct** also includes private friend games and rematches in both the numerator and denominator. A null percentage means there were no qualifying games.

Open challenges launched on January 1, 2027 at approximately 10:46 pm IST. The report uses January 2 as `first_full_day` and sets `mixed_rollout` to true. Rows with a null `day_ist` give pooled baseline and post-launch totals. Today's partial results and the mixed rollout day appear only in the daily rows.

Read `public_change_pp` as the percentage-point change from the pooled baseline. Compare `public_live_per_day` across the two totals as well. It includes zero-game days. Check the [waiting player funnel](../docs/mixpanel.md#open-challenges) to distinguish better matchmaking from changes in the number of players choosing bots.

## 1. Apply migrations and release the code

Use the migration procedure below before deploying the new server. Include the [daily editions](../supabase/migrations/20261224195312_championship_daily_trivia.sql), [individual players](../supabase/migrations/20261226000100_championship_players.sql) and [activity view](../supabase/migrations/20261226000200_championship_player_stats.sql) migrations in that order. Existing guest rows receive public aliases. Older team results remain in the private ledger and contribute no personal points. Retired Mixed searches close. Drain active matches and release the server and frontend together because the new client and older match workers use different player fields.

Publish the updated repository to the GitHub branch used by both hosts when you are ready. The default branch here is `main`. Keep the repository root as the project root on both services. Local changes only take effect on those services after deployment. Nothing from `.env`, `web/.env.local`, `.local/` or `supabase/.temp/` should be committed.

### Accounts and private invitations

Apply the [account and invitation migration](../supabase/migrations/20261226090451_championship_accounts_and_friends.sql) after the player migrations. It preserves guest IDs and results. Verify that the private `accounts`, `account_sessions` and `friend_rooms` tables remain inaccessible to the browser roles. The server stores salted scrypt password hashes and digests of random single-use recovery codes. Account credentials, room tokens and request bodies must stay out of logs. Production does not require an SMTP provider or WhatsApp API keys.

A guest claim rotates the signed cookie. The new cookie references a database session with a 30-day expiry. Password changes and recovery revoke all older sessions. Existing browser tabs reload on local account changes. Releasing the earlier guest-only server after accepting signups would allow old guest cookies to bypass the session check. Keep that check in any rollback. A private room expires in ten minutes and is cleared periodically. Its URL uses a fragment removed before GTM loads.

### Google sign-in

1. Review the [migration rules](../docs/google-account-migration.md) and the [public privacy page](../web/public/privacy.html), including the contact mailbox and the all-ages audience. Back up the database and rehearse on staging. Apply [Google accounts](../supabase/migrations/20270102050301_championship_google_accounts.sql) after the original accounts migration, then all later migrations in order, including [player usernames](../supabase/migrations/20270102055523_championship_player_usernames.sql). The latter allows two-character usernames and clears redundant guest aliases for players who already have usernames. Both migrations preserve player IDs and results.
2. Deploy the compatible Railway workers, gateway and web app before setting `GOOGLE_CLIENT_ID`. Drain older workers. Check the canonical HTTPS origin, the [privacy URL](https://www.bigheadquiz.com/privacy), account deletion instructions and the contact mailbox. Confirm that the private tables have no browser role access. Retain the existing session and gateway secrets.
3. In [Google Auth Platform](https://console.cloud.google.com/auth/overview), configure Big Head Quiz, an external audience, an available support address and a monitored developer contact. Set the homepage to `https://www.bigheadquiz.com/`, privacy URL to `https://www.bigheadquiz.com/privacy` and authorized domain to `bigheadquiz.com`. Verify domain ownership and complete any Google review required for public access. Use test users and a separate web client on staging. See [Google's branding guide](https://support.google.com/cloud/answer/15549049).
4. Create a [Web application client](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid). Add `https://www.bigheadquiz.com` as an authorized JavaScript origin, with no path. For a separate local client, use the exact development origin, such as `http://localhost:5173`. The Google Identity Services popup returns a credential to JavaScript. No redirect route, client secret, People API, offline access, Supabase Auth provider or Vercel environment change is needed. Limit access to basic identity, email and profile.
5. Set the Railway variables below consistently across all replicas. Smoke-test on staging with two devices, existing credentials, a wrong Google account, a cancelled popup, an imported guest, duplicate leaderboard names, a username conflict, sign-out and deletion. Verify that new signups require a username and earlier Google players can replace their alias from **Manage account**. Check guest play if the Google script is blocked. Check anonymous analytics separately as described in [Mixpanel](../docs/mixpanel.md). Then enable the production client after approval.

| Railway variable | Meaning |
| --- | --- |
| `GOOGLE_CLIENT_ID` | Public web client ID ending in `.apps.googleusercontent.com`. Setting this enables Google and closes new password registration. |
| `LEGACY_LOGIN_UNTIL` | Last IST date for direct password login, recovery and password changes, in `YYYY-MM-DD`. Set a date around 90 days from launch. If unset, direct login continues. Migration and deletion remain available after the date. |
| `MEMBERS_BOARD_FROM` | First Monday in IST for member-only match rankings. The [production start command](../railway.json) sets `2027-01-04` and takes precedence over the dashboard variable. Earlier weeks keep their original eligibility rules. Other environments can set their own Monday in `YYYY-MM-DD` format or leave this unset for mixed rankings. |
| `GOOGLE_LINKS_PAUSED` | Set to `true` to pause new links, account creation and imports while allowing existing members to sign in and keep their guests separate. |

**Owner access.** In the Supabase dashboard, open the private `championship.accounts` table as an authorized database administrator. The `email` field contains the latest verified Google email at successful sign-in. Legacy accounts and guests have no Google email. Use only the fields needed for support. Never expose the schema, export credentials or send account details to analytics. This release records no marketing permission. [Google's user data policy](https://developers.google.com/terms/api-services-user-data-policy) requires disclosure and consent before changing how you use Google data. Review age and consent requirements before offering a separate mailing list.

**Rollback.** Compare account counts, result counts, points and pending claims before and after rehearsal. For unexpected ownership conflicts or score drift, pause new links, keep the configured client for existing sign-ins and use only versions that understand account and import ownership. A worker relying on a missing username for guest authorization would allow a stale cookie to access a Google profile.

## 2. Railway

1. In [Railway](https://railway.com/dashboard), create a project from the GitHub repository. Select **EU West Metal (Amsterdam)** under [regions](https://docs.railway.com/deployments/regions), near this Supabase database. Start with one regular, always-on instance. Leave sleeping disabled for live matches.
2. Keep the root directory at the repository root. The [Railway configuration](../railway.json) selects the [Dockerfile](../Dockerfile) and `/api/health`. Railway supplies the port. Leave build, start and pre-deploy command overrides empty. A separate Railway Postgres service is unnecessary.
3. Add the four service variables below. In a password manager, generate two different 64-character random strings and store them. Alternatively run `openssl rand -hex 32` twice in your own terminal. Keep both strings private.

| Railway variable | Value |
| --- | --- |
| `DATABASE_URL` | The full private connection for `state_game` |
| `APP_ORIGIN` | The canonical game origin `https://www.bigheadquiz.com`, with no trailing slash. The production start command supplies this value. |
| `SESSION_SECRET` | First random string, used only on Railway |
| `GATEWAY_SECRET` | Second random string, also used on Vercel |

4. Apply the changes. Under **Settings → Networking → Public Networking**, generate an HTTPS domain for the service. Copy the origin, such as `https://example.up.railway.app`. Open its `/api/health` path. A ready service returns `{"ready":true,"origin":"https://www.bigheadquiz.com"}`. Public calls directly to Railway's other HTTP routes should return 403.

The [production command](../railway.json) sets the single allowed browser origin at startup. The [server](../server/src/auth.ts) also resolves the old Vercel and bare-domain settings to www for older deployments. Only the canonical browser origin is accepted. For a future domain change, edit the command together with Vercel redirects and page metadata. Other environments continue to use their own service variables.
5. Start with the default eight database connections plus one persistent listener per replica. Check available session pool capacity before adding replicas. Leave room for restarts and administration.

## 3. Vercel

Open the existing [Vercel project](https://vercel.com/dashboard). Select Vite, keep the repository root, and clear any obsolete overrides. [vercel.json](../vercel.json) runs `npm run build:web`, serves `web/dist` and places the functions in [Frankfurt](https://vercel.com/docs/regions). Set these two variables for **Production**, then redeploy the updated code.

| Vercel variable | Value |
| --- | --- |
| `GAME_SERVER_URL` | The Railway HTTPS origin, with no path, port override or `/api` suffix |
| `GATEWAY_SECRET` | The same second string as on Railway |

Keep both variables server-side. Never use a `VITE_` prefix for a secret. Vercel needs neither the database password nor a Supabase service key. The browser's public Supabase client is used for the optional permission check. The app uses its own guest sessions, so no Supabase Auth providers, Storage buckets, Realtime subscriptions or Edge Functions are needed.

Add `bigheadquiz.com` to the Vercel project and apply the DNS records it supplies at the registrar. Keep existing mail and verification records. Confirm HTTPS before switching Railway’s `APP_ORIGIN` to `https://www.bigheadquiz.com`. Keep the Vercel project redirect from `bigheadquiz.com` to `www.bigheadquiz.com`. The [Vercel configuration](../vercel.json) redirects the original public Vercel host to the same destination, preserving quiz, daily and campaign parameters. The [page generator](../web/publicPages.tsx) uses the www domain for canonical URLs and the sitemap. The [template](../web/index.html) uses it for social images. Verify the [public pages and sitemap](../docs/seo.md) after release. Guest cookies belong to their original host. Existing guest profiles do not transfer automatically to a new domain.

For [Mixpanel](../docs/mixpanel.md), the public browser token is configured separately as `VITE_MIXPANEL_TOKEN` in Production only. Keep Vercel's framework environment variables enabled. The next production build reads the token and checks `VITE_VERCEL_ENV`. Never put a Mixpanel service credential in the frontend. No Railway changes are needed for analytics.

## 4. Check the live site

Run `npm run check:deployment -- https://www.bigheadquiz.com` with the deployed site origin, or export `APP_ORIGIN` in the shell and run `npm run check:deployment`. The check verifies all five leaderboard scopes, creates a temporary guest profile, reads the daily status, tries the HTTPS fallback and WebSocket sync, then removes the guest. It never joins a match.

- `GET /api/health` should return `{"ready":true}`.
- `GET /api/rankings?quiz=overall` should return a season and rows. An empty board is valid on a new database.
- Use a regular and private window to play the same quiz against one another. Refresh mid-round to confirm the selected answer is still present. Check both point awards against the resulting leaderboard and each player’s profile.
- Play Chip directly and verify the bot has no leaderboard entry. Complete The Big Ten and confirm the streak updates without affecting personal points.

If the site says the game server is unavailable, compare the gateway secret across the two production environments and check the Railway URL. If only live play fails, check the exact browser domain against `APP_ORIGIN`. Preview URLs need their own matching staging service. If Railway is unhealthy, check service logs, the session pooler address, database permissions and available connections. Never post credentials or full connection URLs in a support message.

## Future schema changes

Database releases are independent of app restarts. Create a versioned migration with `npx supabase migration new <name>`. Use the `championship_` prefix for game table migrations that the standalone local Postgres runner should also apply. Check the target and preview the release with `npx supabase db push --dry-run --remote --skip-vault`. Review the SQL, then apply only the approved files with `npx supabase db push --yes --remote --skip-vault`. This installation already has its migration history. Running the individual SQL files by hand could duplicate changes.

# Smartest State in Mixpanel

Use **match completion** as the main outcome. Each event represents one player's browser. A live game can produce two completions and a solo game can produce one. The private [game statistics](../deploy/README.md#check-game-activity) count each match once.

## Where players came from

Start with unique browsers that fired `site_visited`. Break down by `referring_domain` to see individual websites, or by `source` to group campaigns, result shares and referrals. `source` uses the first available value in this order.

1. `utm_source` on a tagged link.
2. `match_share` for the game's `ref=match` links.
3. The external referring hostname.
4. `direct_or_unknown` when the browser provides no external referrer. Apps, private browsing and copied links can hide the source.

For links you distribute, append campaign labels such as `?utm_source=whatsapp&utm_medium=group&utm_campaign=winter_quiz`. Never put personal information in these labels. The app accepts up to 80 letters, combining marks, digits, spaces, dots, dashes and underscores per label. It ignores unrecognized URL parameters.

The same fields accompany play and result events for that page load. Use `initial_source` and `initial_referring_domain` for the first visit from that browser. `is_match_link` flags shared-result links even if a campaign takes precedence. A reload produces another visit. Use unique counts to compare audiences.

For Indian traffic, filter **Country** to **India**, then break down by **Region** for the state or union territory and **City** for the city. These are [Mixpanel's IP-based estimates](https://docs.mixpanel.com/docs/data-structure/property-reference/default-properties). Mobile carriers and VPNs can make them inaccurate or unavailable. The `team` on `team_selected` records a player choice and can differ from their physical location.

## Reports to build

For a visitor funnel use **Uniques** and follow `site_visited` → `play_clicked` → `match_started` → `match_completed`. Leave quiz and team selection optional because the game offers defaults. Break down the first step by source or geography.

For repeated plays use **Totals** in [Funnels](https://docs.mixpanel.com/docs/reports/funnels/funnels-advanced) and hold `attempt_id` constant across steps. This random ID follows a play attempt through a queue switch and a same-tab refresh. A replay gets a new ID. Use a 10-minute conversion window as a starting point and exclude the last 10 minutes when comparing rates.

| Question | Measurement |
| --- | --- |
| Which games are most popular? | Compare totals and unique players for `match_started` by `quiz` and `mode`. Compare `starting_quiz` with `quiz` for switches. `gk` means India Trivia. `quiz_selected` counts manual changes only. |
| Which controls attract clicks? | Break down `play_clicked` by `entry_point`, `mode`, `is_open_match` and `needs_team`. Compare header and home preview for `rankings_viewed`, and header and footer for `rules_viewed`. |
| How often do people choose a bot? | On `play_clicked` filtered to `entry_point = home`, divide bot clicks by all clicks. For the share of actual bot games, divide bot starts by all `match_started` events. |
| Do more people finish a game after searching? | Compare `search_started` → `match_completed` before and after the 15-second fallback. Hold `attempt_id` constant and break down completions by `mode`. Check live starts separately to spot any loss of live pairings. |
| Do players finish automatic bot matches? | Follow `search_started` with `is_queued = true` → `match_started` with `mode = bot` and `entry_point = queue` → `match_completed`. The automatic switch keeps the same attempt and adds no click. Before the change, players could manually select solo in the queue. |
| How many live searches are cancelled? | Measure `search_started` → `search_cancelled`. For cancellations among people who saw the queue, filter step one to `is_queued = true`. Back home, switching quizzes and automatic bot matches do not count as cancellations. |
| How many searches lead to live games? | Measure `search_started` → `match_started` with `mode = live`. Instant pairings have zero queue time. A rejected Join click can have no search start. |
| How many players drop out? | Use the drop-off from `match_started` → `match_completed` by quiz and mode. For confirmed early endings, measure `match_started` → `match_aborted` with `had_started = true`. Filter on `leave_requested = true` for players who requested an exit themselves. |
| Do players come back for another game? | Follow `match_completed` → `play_clicked` with `entry_point = replay` using the same browser, allowing a new attempt ID. `share_clicked` measures intent to share. |

Drop-off is an estimate. Closing a tab, losing connectivity or blocking analytics can all prevent a finish event. A server-confirmed abort can reflect an opponent leaving. A pairing timeout has `had_started = false`. Use [server counts](../deploy/metrics.sql) to cross-check early endings. See the [event list](../AGENTS.md#tracking-plan) for the exact triggers.

## Configuration and verification

- The [browser SDK](https://docs.mixpanel.com/docs/tracking-methods/sdks/javascript) uses the US endpoint. The project token is public and belongs only in Vercel Production as `VITE_MIXPANEL_TOKEN`. Keep [Vercel's framework environment variables](https://vercel.com/docs/environment-variables/framework-environment-variables) enabled so `VITE_VERCEL_ENV` resolves to `production`. No Railway secret, database change or GTM forwarding is required.
- This guest-only implementation uses a random browser identity, with no account identification or People profile. It honors Do Not Track and Global Privacy Control. Deleting a guest profile rotates the analytics identity. Past Mixpanel events remain in the project.
- `npm run test:ui` checks the bundled SDK with a fake token and intercepted requests. Keep local and preview traffic out of the production project.
- Before launch, confirm the project region, time zone and identity settings. After deployment, inspect an ordinary visit and completed match in Mixpanel Events. Check the acquisition fields and the same `attempt_id` from Play through completion. Confirm a refresh during play does not create another start. Check the same date range in Insights.

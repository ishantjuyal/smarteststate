# Big Head Quiz in Mixpanel

Use **match completion** as the main outcome. Each event represents one player's browser. A live game can produce two completions and a daily or bot game can produce one. The private [game statistics](../deploy/README.md#check-game-activity) count each match once.

## Switching from Smartest State

Keep the existing project and compare periods on either side of the launch. The change of website domain starts a fresh anonymous browser identity. Use a post-launch cohort for retention. Old events and profiles remain in their original history.

The new picker offers India Trivia (`gk`), Bollywood (`bollywood`), Mental Maths (`maths`) and Maths Sprint (`sprint`). Group these four values into Trivia and Maths in reports. There is no separate `category` property. Filter on both `quiz` and `mode` to distinguish the Bollywood daily edition from Bollywood matches. Older India editions remain under `quiz=gk` with `mode=daily`. Keep `mixed`, `practice` and `recorded` for historical reports. Remove `team_selected`, `team`, `is_switch` and `needs_team` from new funnels.

### Event parameters

Every play includes `attempt_id`, `quiz`, `language`, `mode`, `entry_point` and `is_open_match`. The attempt ID connects one play across events. A search or match also includes `starting_quiz`, the original choice even if the player switches. The English-only app starts plays with `language=en`. Earlier clients and matches can still report `hi`. The page acquisition fields below accompany each event.

| Event | Parameters and interpretation |
| --- | --- |
| `site_visited` | `quiz`, `language`. The daily homepage reports `bollywood`. A match link, topic page or friend setup page reports the selected match quiz. |
| `quiz_selected` | `previous_quiz`, `quiz`, `language`. Counts manual changes in the picker or from a daily result. Choosing the already selected quiz sends no event. The player still chooses how to play before a match attempt starts. |
| `play_clicked` | Play fields. `entry_point` is `home`, `open_matches`, `queue`, `friend` or `replay`. The Big Ten starts at home with `mode=daily`, `quiz=bollywood` and `is_open_match=false`. An India edition saved before rollout keeps `quiz=gk` through its last completion and share. |
| `search_started` | Search fields plus `is_queued`. Only public live searches. |
| `search_cancelled` | Search fields plus `wait_ms`. |
| `match_started` | Match fields. A live search adds `wait_ms`, including the automatic switch to `mode=bot` and `entry_point=queue`. |
| `match_completed` | Same as start plus `duration_ms` and, where available, `verdict` (`win`, `loss`, `draw`). Daily completions omit the verdict. |
| `match_aborted` | Match fields plus `had_started`, `leave_requested` and `round` starting at 1. Closing the daily allows resuming and sends no abort. |
| `share_clicked` | `quiz`, `mode`, `language`. Counts the tap, independent of whether someone sent the result. |
| `rankings_viewed` | `language` and `entry_point`. The header (`header`), daily card (`daily_home`) and daily result (`daily_result`) open Daily Quiz. The weekly preview (`home_preview`) and match result (`match_result`) open Matches. Count each opening once. Changing tabs, filtering or refreshing adds no events. |

### Open challenges

Use the private [live match share report](../deploy/live-match-share.sql) to compare public live games as a percentage of active public live and bot games. Check the number of public games per day alongside the percentage. A fall in deliberate bot play alone can raise the percentage.

For the waiting player's experience, start with `search_started` where `is_queued=true`. Measure the fraction reaching `match_completed` with `mode=live` within ten minutes, holding `attempt_id` constant. Compare against automatic bot starts (`match_started` with `mode=bot`, `entry_point=queue`) and cancellations. Keep instant joiners out of this denominator.

For the joining player, follow `play_clicked` → `search_started` → `match_started` → `match_completed` with `entry_point=open_matches` and the same attempt ID. This covers the open challenges list on the home page, public quiz pages and leaderboard. The existing picker uses `home`. Switching from a search uses `queue` and keeps the first attempt. A filled spot can leave just a click. Seeing the list or refreshing it sends no event, so these counts cannot tell how often another eligible player saw a challenge.

### Friend matches

Filter for `entry_point=friend` and `mode=live`. An invitee tapping Accept challenge or the host tapping Start match sends `play_clicked`. Rematch and Accept rematch also send `play_clicked` with a fresh attempt ID. Waiting and cancelling add no events. Both players count their own `match_started` and `match_completed` when confirmed. Neither enters the public queue, so exclude `search_started` and `wait_ms` from this funnel. Find a new opponent starts a public search with `entry_point=replay`. Invite creation and WhatsApp delivery are untracked. `share_clicked` continues to mean sharing a score. Never send invite tokens, usernames or credentials to analytics.

## Where players came from

Start with unique browsers that fired `site_visited`. Break down by `referring_domain` to see individual websites, or by `source` to group campaigns, result shares and referrals. `source` uses the first available value in this order.

1. `utm_source` on a tagged link.
2. `match_share` for the game's `ref=match` links.
3. The external referring hostname.
4. `direct_or_unknown` when the browser provides no external referrer. Apps, private browsing and copied links can hide the source.

For links you distribute, append campaign labels such as `?utm_source=whatsapp&utm_medium=group&utm_campaign=winter_quiz`. Never put personal information in these labels. The app accepts up to 80 letters, combining marks, digits, spaces, dots, dashes and underscores per label. It ignores unrecognized URL parameters.

The same fields accompany play and result events for that page load. Use `initial_source` and `initial_referring_domain` for the first visit from that browser. `is_match_link` flags shared-result links even if a campaign takes precedence. A reload produces another visit. Use unique counts to compare audiences.

Each public quiz page loads its own document. Following an internal link can record a new visit with `direct_or_unknown` as the current source. Filter the **first step** of the visitor funnel for the search referral. The practice questions have no analytics events. See the [organic search guide](seo.md) for how to compare search and play.

For Indian traffic, filter **Country** to **India**, then break down by **Region** for the state or union territory and **City** for the city. These are [Mixpanel's IP-based estimates](https://docs.mixpanel.com/docs/data-structure/property-reference/default-properties). Mobile carriers and VPNs can make them inaccurate or unavailable.

## Reports to build

For a visitor funnel use **Uniques** and follow `site_visited` → `play_clicked` → `match_started` → `match_completed`. Leave quiz selection optional because the game offers defaults. Break down the first step by source or geography.

For repeated plays use **Totals** in [Funnels](https://docs.mixpanel.com/docs/reports/funnels/funnels-advanced) and hold `attempt_id` constant across steps. This random ID follows a play attempt through a queue switch and a same-tab refresh. A replay gets a new ID. Use a 10-minute conversion window as a starting point and exclude the last 10 minutes when comparing rates.

| Question | Measurement |
| --- | --- |
| Which games are most popular? | Compare totals and unique players for `match_started` by `quiz` and `mode`. Compare `starting_quiz` with `quiz` for switches. `gk` means India Trivia. Filter `quiz=bollywood` and `mode=daily` for the new Big Ten. Use `mode=live` or `mode=bot` for head-to-head games. `quiz_selected` counts manual changes only. |
| Which controls attract clicks? | Break down `play_clicked` by `entry_point`, `mode` and `is_open_match`. Compare `rankings_viewed` by `entry_point` to see how players reach the leaderboard. Before the tabs launched, `header` opened weekly match rankings. |
| How often do people choose a bot? | On `play_clicked` filtered to `entry_point = home` and `mode` in live or bot, divide bot clicks by all clicks. For the share of actual bot games, divide bot starts by all `match_started` events. |
| Do more people finish a game after searching? | Compare `search_started` → `match_completed` before and after the 15-second fallback. Hold `attempt_id` constant and break down completions by `mode`. Check live starts separately to spot any loss of live pairings. |
| Do players finish automatic bot matches? | Follow `search_started` with `is_queued = true` → `match_started` with `mode = bot` and `entry_point = queue` → `match_completed`. The automatic switch keeps the same attempt and adds no click.  |
| How many live searches are cancelled? | Measure `search_started` → `search_cancelled`. For cancellations among people who saw the queue, filter step one to `is_queued = true`. Back home, switching quizzes and automatic bot matches do not count as cancellations. |
| How many searches lead to live games? | Measure `search_started` → `match_started` with `mode = live`. Instant pairings have zero queue time. A rejected Join click can have no search start. |
| How many players drop out? | Use the drop-off from `match_started` → `match_completed` by quiz and mode. For confirmed early endings, measure `match_started` → `match_aborted` with `had_started = true`. Filter on `leave_requested = true` for players who requested an exit themselves. |
| Do players come back for another game? | Follow `match_completed` → `play_clicked` with `entry_point = replay` for public or bot replays. For private games, `entry_point = friend` includes both new challenges and rematches. Use the same browser and allow a new attempt ID. |

For **The Big Ten**, filter for `mode = daily`. The server confirms one start and one completion per guest per edition. A same-tab reload keeps the daily attempt ID, but a new tab may get a different ID. Use unique browsers and an IST day boundary to measure next-day returns. Use a separate funnel from a daily finish to the next live or bot start with a new attempt ID. A result share click measures intent. Count visits and completions with `is_match_link` to measure how shared links perform.

The previous team selection event and team requirement flag were retired at the individual launch. The `rules_viewed` event was retired when the How to play dialog was removed. Historical events record whether the player opened it from the header or footer. Keep public aliases, points, result tiles and report contents out of Mixpanel.

Drop-off is an estimate. Closing a tab, losing connectivity or blocking analytics can all prevent a finish event. A server-confirmed abort can reflect an opponent leaving. A pairing timeout has `had_started = false`. Use [server counts](../deploy/metrics.sql) to cross-check early endings. See the [event list](../AGENTS.md#tracking-plan) for the exact triggers.

## Configuration and verification

- The [browser SDK](https://docs.mixpanel.com/docs/tracking-methods/sdks/javascript) uses the US endpoint. The project token is public and belongs only in Vercel Production as `VITE_MIXPANEL_TOKEN`. Keep [Vercel's framework environment variables](https://vercel.com/docs/environment-variables/framework-environment-variables) enabled so `VITE_VERCEL_ENV` resolves to `production`. No Railway secret, database change or GTM forwarding is required.
- Both guests and signed-in players use anonymous browser identities. Signing in never identifies anyone to Mixpanel or creates a People profile. The same player using two browsers will count twice. It honors Do Not Track and Global Privacy Control. Deleting a guest profile rotates the analytics identity. Past Mixpanel events remain in the project.
- `npm run test:ui` checks the bundled SDK with a fake token and intercepted requests. Keep local and preview traffic out of the production project.
- Before launch, confirm the project region, time zone and identity settings. After deployment, inspect an ordinary visit and completed match in Mixpanel Events. Check the acquisition fields and the same `attempt_id` from Play through completion. Confirm a refresh during play does not create another start. Check the same date range in Insights.

# Mixpanel tracking

## Before changing tracking

Read the event list below and [the reporting guide](docs/mixpanel.md). Tell the project owner which events you plan to add before implementing them. Reuse existing events for the same action. Check whether the site still uses the direct SDK and whether its audience or consent policy has changed.

## Platform and initialization

Big Head Quiz uses React, TypeScript and Vite. The browser loads the core build of `mixpanel-browser` 2.88.0 in [analytics.ts](web/src/analytics.ts). Use that single client through `trackEvent`. No CDP is configured. Keep the existing private game metrics and Google Tag Manager separate. Do not also forward the same events through GTM.

The US project's public `VITE_MIXPANEL_TOKEN` is set in Vercel Production. Keep local runs, previews and tests off the real project. The game is open to all ages. The owner chose to keep the current Mixpanel and Google Tag Manager settings for now. Review consent requirements for the wider audience when revisiting tracking. Respect Do Not Track and Global Privacy Control. If consent becomes necessary, gate initialization and storage on consent.

## Identity and privacy

Both guests and players who choose to register use Mixpanel's anonymous browser identity. Never identify a player or create a People profile, even after sign-in. [main.tsx](web/src/main.tsx) clears the active attempt and calls `resetAnalytics()` after successful profile deletion. A reset rotates the browser ID and leaves historical events intact.

Send only the typed fields in `analytics.ts`. Keep usernames, passwords, recovery codes, private invitation links and tokens, guest and server match IDs, cookies, tickets, raw IPs, full URLs, answer data and report contents out of Mixpanel properties. Keep automatic click collection and session recording disabled.

## Tracking plan

UI events originate in [main.tsx](web/src/main.tsx), [DailyChallenge.tsx](web/src/DailyChallenge.tsx) and [FriendChallenge.tsx](web/src/FriendChallenge.tsx). [gameAnalytics.ts](web/src/gameAnalytics.ts) handles attempts and confirmed outcomes using [useGame.ts](web/src/useGame.ts) for both WebSocket and HTTP responses.

| Event | Trigger | Key properties |
| --- | --- | --- |
| `site_visited` | App mounts once per document, including public quiz pages | `quiz` (selected match quiz on a quiz page or match link, otherwise `bollywood`), `language`, acquisition fields |
| `quiz_selected` | Player changes the match quiz in the picker or on the daily result screen | `quiz`, `previous_quiz`, `language` |
| `rankings_viewed` | Count each leaderboard opening once. Tab changes, filters and refreshes are silent. | `entry_point` (header, daily_home, daily_result, home_preview or match_result), `language` |
| `play_clicked` | New daily quiz, live play, bot, Join, Accept challenge, Start match, Rematch, Accept rematch or replay tapped. Automatic bot matches add no click. | `attempt_id`, `entry_point`, `quiz`, `mode`, `is_open_match` |
| `search_started` | Server accepts a new public live attempt | `attempt_id`, `starting_quiz`, `is_queued` |
| `search_cancelled` | Cancel search returns the player home | `attempt_id`, `wait_ms` |
| `match_started` | First playable round or reveal seen, or a new daily start confirmed. The 15-second fallback keeps the search attempt with `mode = bot` and `entry_point = queue`. | `attempt_id`, `starting_quiz`, `quiz`, `mode`, `entry_point`, `wait_ms` if live search |
| `match_completed` | Server returns the result | Match fields, `duration_ms`, `verdict` when available |
| `match_aborted` | Server reports early termination | Match fields, `had_started`, `leave_requested`, `round` |
| `share_clicked` | Share result tapped | `quiz`, `mode`, `language` |

Joining from the open challenges list on the home page, a public quiz page or the leaderboard uses `entry_point = open_matches` through the confirmed outcome. The picker's Join button keeps `home` and an alternate during a search keeps `queue`. All three taps use `is_open_match = true`. Displaying or refreshing openings emits no event. Joining never changes the preferred quiz.

Private matches use `mode = live`, `entry_point = friend` and `is_open_match = false`. The invitee taps Accept challenge and the host taps Start match. Rematch and Accept rematch each start a fresh private attempt for the player who tapped. Both players go directly from `play_clicked` to confirmed match events, without search events or `wait_ms`. Opening an invitation, sharing it, waiting, cancelling a rematch, registering and authenticating add no events. Visiting a public topic page or revealing a warm-up answer never counts as a quiz selection or play.

The Big Ten uses `quiz = bollywood` with `mode = daily` and keeps its attempt separate from matches. For an India edition saved before the switch, preserve `quiz = gk` on daily play, start, finish and share. Count only the server's first start and finish for an edition. Reopening a result or resuming the daily never counts as a fresh play. Trivia offers `gk` and `bollywood`. Maths offers `maths` and `sprint`.

## Adding or modifying an event

1. Use stable `snake_case` event and property names, with past-tense verbs for actions. Use numeric or boolean types for measures and flags. Omit inapplicable fields.
2. Add the event to the typed map and call the shared helper in the relevant handler. For example, `trackEvent('rankings_viewed', { entry_point: 'header', language: lang })`.
3. Count outcomes after confirmation. Avoid repeating events on polls, timers, rerenders, reloads or reconnections. Update this list and the tests.
4. Run `npm test`, `npm run build` and `npm run test:ui` with the local database available. Intercept all analytics requests in tests. Verify real traffic in Mixpanel Events after an authorized production deployment.

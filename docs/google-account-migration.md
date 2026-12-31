# Google sign-in and player migration

**Proposed rollout for Big Head Quiz.** Anyone can play immediately. Google becomes the only way to create a permanent account. Existing members connect Google once and keep their record across devices.

**Keep the player ID.** The database already gives every browser a player in `championship.guests`. A first-time signup or an existing member linking Google changes how that player signs in. Neither operation needs to copy a single score. Combining two players with separate histories requires a preview and confirmation.

The main product decisions are [who appears on the leaderboard](#ranking-and-name-policy), [what counts when two records exist](#when-two-records-already-exist) and [how long the old login stays available](#release-gates-and-rollback). The defaults below are recommendations.

## What players see

- **First visit.** Assign a random alias once and let the guest play every mode. A signed, HTTP-only cookie remembers the player on this site for 30 days and renews on a session visit or daily finish. Keep existing names such as **SwiftFox** stable. Avoid browser fingerprinting.
- **After a result.** Keep **Save my streak** and **Save my points**. The profile also offers **Sign in with Google**. Explain the benefit with the actual progress, for example “Keep your 7-day streak and 120 points on any device.” Keep **Continue as guest** and **I already have a username** visible. Closing the dialog changes nothing.
- **First Google signup.** Preview the record and the proposed leaderboard name before saving. Offer the Google full name, the current alias or an edited display name. Preserve a legacy player's username by default. If Google supplies no name, use the existing name. Email stays private. A changed Google name never silently changes a public name.
- **On a scorecard.** Add an unchecked **Show my name** option with a preview, for example “Asha Rao · 10/10”. A guest can use their alias or enter a name for this card only. A member starts with their chosen display name. Reset the choice each time the share dialog opens. This can ship independently of sign-in.
- **On another device.** Google restores the same account. Signing out clears access on this device and returns to a separate guest. The member's account, standings and streak remain. Explain that a guest can lose access by clearing cookies, changing browser or waiting for expiry.

Today the prompts lead to optional username/password registration and a single-use recovery code. Registration already preserves the guest ID. Logging into an existing account replaces the browser session without combining progress. See [account UI](../web/src/Account.tsx), [session handling](../server/src/main.ts), [account actions](../server/src/accounts.ts) and [alias generation](../server/src/rankings.ts).

## Who moves where

| Starting point | Proof and choice | Result |
| --- | --- | --- |
| New browser, or returning guest with a valid cookie, Google account new to the game | Confirm “Save this player” after Google verification. Offer “Start fresh” for a shared device. | Attach Google to the current player, keeping points, wins/draws/losses, rating, recent questions, daily answers, streak and original tie-break order. Starting fresh creates a different player and leaves the guest separate. |
| Already signed in with a username | Show **Connect Google** with the existing username and progress. Verify the current password or latest recovery code, then verify Google. | Link the existing player in place. Revoke previous sessions, disable both old credentials and issue a new session. Cancel or failure leaves the old login usable. |
| Signed out, has an old username | Choose **I already have a username** before creating a profile. Prove the username with its password or latest code, then confirm Google. | Use the old player as the destination. Keep the browser guest available for the separate import decision below. Never call today's session-replacing login midway through this flow. |
| Returning Google member on an empty guest | Verify Google and resolve its existing link. | Resume that member's profile immediately. Avoid creating another account. |
| Returning member on a browser with guest progress | Show both records and the effect on each score and streak. Offer **Bring my guest history**, **Keep separate**, or **Cancel**. | Import once, sign in while preserving a separate browser guest, or leave both untouched. Default to keeping records separate on shared devices. |
| Google already belongs to another member when linking a legacy account | Stop linking. Offer a different Google account or a separately authenticated switch. | Preserve both accounts. No automated member-to-member transfer. Escalate a disputed link only with proof of both accounts. |
| Lost cookie, guest from an old hostname, or previously overwritten guest session | Recover a registered player through Google or legacy proof. An unclaimed guest needs access to the original valid browser session. | Without proof, start a fresh guest. Never match by IP, name, device characteristics, analytics ID or a screenshot. A legacy player missing both password and code can continue an active session, but cannot safely transfer ownership on that alone. |

No bulk matching is possible. Existing [account rows](../supabase/migrations/20261226090451_championship_accounts_and_friends.sql) contain password and recovery hashes with no Google identifier or verified email. Link each player when they return. A recovery code proves a claim once, without requiring a new password. Consume it only when the link commits.

## Ranking and name policy

**Launch one public leaderboard for members.** Guests can still see their points and record privately. A second public guest board would split the competition and let one person enter under many disposable aliases. Existing registered members keep their eligibility during the transition. Signing out never removes a member from the board.

1. Switch at Monday 00:00 IST. Leave the preceding week under the old eligibility rule. For subsequent weeks, include a member beginning with their signup week. A first signup on Friday brings in that player's eligible matches since Monday. Linking Google to an existing member never changes their eligibility date. A later signup cannot alter a closed week's eligibility.
2. Filter eligible players **before** assigning ranks in [rankings.ts](../server/src/rankings.ts). Keep Overall, all four quiz views, the top 100, the member's own row, points and tie-breaks. Use the same policy on the home preview. Keep The Big Ten separate from match points. Guests see their own totals and a prompt to join, without a public position.
3. Separate the private account view from public standings in [shared/game.ts](../shared/game.ts). Display names may repeat. In [Competition.tsx](../web/src/Competition.tsx), key rows by rank within a board and compare with `me.rank` for “You”. Support Unicode, limit length and block reserved terms and email-like names. Let members change their leaderboard name in **Manage account**. Use gameplay aliases or existing handles in [saved match snapshots](../server/src/service.ts) and [invitations](../server/src/friends.ts) so they never retain Google profile details.
4. In [ShareCard.tsx](../web/src/ShareCard.tsx) and [scorecard.ts](../web/src/scorecard.ts), apply the choice to the daily and match PNG, alt text, native share and clipboard text. Invalidate the old image immediately on change. Disable image sharing and download until the current preview is ready. Keep names out of URLs, filenames and analytics. A one-off name never edits the profile.

## When two records already exist

**Example.** Asha has 120 points on her account. On another phone, she finishes today's Big Ten and earns 30 match points as SwiftFox. The preview says “Bring today's quiz and 1 guest match into your history. Your account stays at 120 points.” If Asha already started today's quiz on her account, the preview explains that her account attempt wins, even if the guest scored higher.

| Data | Proposed rule for an additional guest record |
| --- | --- |
| Match history | Attach the source to the member once in a private `guest_imports` table. Keep original match and result rows intact. Show imported matches and points in a separate history section. Deduplicate by match ID, omit games between the two identities and respect voids. Keep the member's points, wins, draws, losses, rating and tie-break order unchanged. This prevents accumulating points from disposable browsers. |
| Daily history | Resolve one attempt per IST date. Prefer an existing account attempt, then the first previously imported attempt, then the new source. Keep the entire chosen attempt, including its edition, answer order and partial progress. Never select the better score or mix answers. Recalculate the active streak from consecutive completed dates. |
| Gameplay limits | Keep the stricter cooldown. For future eligibility, count distinct qualifying matches across owned IDs and resolve opponent IDs the same way. Keep the 25-per-player and five-per-pair daily limits. Preserve the member's settings and combine recent question IDs up to the existing limit. |
| Other data | Keep language and quiz preference on the device. Leave reports and private usage events with their original owner for deletion. Never import sessions, tickets, invites or analytics identities. |

Give `guest_imports` a unique source, an indexed destination referencing the account, a timestamp and a no-self-link constraint. Allow only unclaimed guests as sources. Disable their old cookies permanently. Authorize access through the destination account only. For [daily play](../server/src/daily.ts), resolve the chosen attempt before starting another. Resume it under its original storage owner. New days use the account ID. Use the resolved streak for display and subsequent finishes. Imports must never emit a second start, completion or result row.

For **Keep separate** or **Start fresh**, retain an independent, expiring, signed HTTP-only guest return cookie on that browser only. The gateway currently forwards one cookie. Allow the additional cookie only for account and session operations and return separate allowlisted `Set-Cookie` headers. Restore only a still-unclaimed guest on sign-out or session expiry. Clear it on import or guest deletion. Ship this protection before enabling any account switch that could strand a guest.

## Implementation order

### 1. Make the current service safe for Google accounts

- Add a versioned `championship_` migration. Keep `accounts.player` as the primary key. Add unique nullable `google_sub`, private `email` and `google_name`, approved `display_name`, `linked_at` and `eligible_from_week`. Backfill legacy display names and eligibility only. Require either the two legacy hashes together or a verified Google link with both hashes cleared. Retain the unique legacy handle separately in `guests.username`.
- Existing aliases come from `player_number` in a fixed order. For new players store a random `guest_alias` using the same word lists, a suffix reserved for new aliases and a unique index with collision retry. Fall back to the existing function for old rows. Keep `player_number` for ordering.
- Keep [the schema private](https://supabase.com/docs/guides/api/securing-your-api). Update runtime grants, [local grants](../deploy/grants.sql), expiry cleanup and the [startup checks](../server/src/main.ts). Keep result rows read/insert only for the game role.
- **Release this compatibility change everywhere first.** [playerFor and deletion](../server/src/accounts.ts) currently treat a missing username as guest access. Use account existence and import ownership for authorization, including logout, recovery, guest deletion, tickets and socket actions. Return an explicit guest, legacy or Google state only to the player. Remove username-based UI checks. Drain all old workers before enabling any Google links. Otherwise an old cookie could open a Google-only profile.

### 2. Verify Google, then commit the chosen action

Keep the existing game sessions and Supabase Postgres. Use Google's [web button and popup callback](https://developers.google.com/identity/gsi/web/reference/js-reference) on explicit user action. Register [authorized origins](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) for the canonical site and a separate staging client. Request only basic identity, email and profile. Disable automatic sign-in.

Test links opened from WhatsApp. Google [does not support sign-in inside Android or iOS webviews](https://developers.google.com/identity/gsi/web/guides/supported-browsers). In an unsupported view, keep play available and suggest opening the quiz in a supported browser **before** starting. If progress already exists, explain that another browser may have a separate cookie. Never pass the guest cookie or an account token in a shared link.

1. Extend [the account endpoint](../api/account.ts) with begin, verify and confirm actions. Issue a short-lived, single-use nonce bound to this session and operation. Store pending proof server-side across replicas. Post the Google credential from the callback over same-origin HTTPS with CSRF protection. Both [gateway](../gateway/proxy.ts) and server currently cap account bodies at 2,048 characters. Allow a bounded larger body only for Google verification and retain origin checks, rate limits and private, uncached responses.
2. Use Google's [Node verification library](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token) on Railway. Validate signature, issuer, intended client, expiry and nonce. Require a verified email for signup. Key the link by [Google's stable subject](https://developers.google.com/identity/openid-connect/openid-connect), `sub`. Email can change and the name can be absent. Never use email to merge, recover or authorize an account. Discard raw tokens after verification.
3. Show the preview before changing ownership. Verify external credentials outside the transaction. On confirmation, lock affected player rows in stable order, revalidate the proofs, session, credential versions, ownership and preview, then commit link/import and session rotation together. Reject stale previews. Use a one-time operation ID so retries cannot reapply an import. If the response is lost after commit, another Google sign-in finds the saved player. Block identity changes during a queue, live game or open invitation. Serialize daily writes with this same ownership check. Keep the account-switch action distinct from linking.
4. Invalidate superseded access across replicas via `championship_revoked`. Issue a fresh 30-day account session. Refresh other tabs using [the existing profile-change flow](../web/src/main.tsx). If Google is unavailable, keep the current player and allow guest play. Never save a partial link.

### 3. Update privacy and recovery

Require [fresh proof for sensitive changes](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#require-re-authentication-for-sensitive-features). Deleting a linked **Big Head Quiz profile** requires a new Google assertion matching the linked subject. Revoke sessions and remove private Google data, all owned player records (including imported sources), import links, pending claims, invitations, reports, private events and public standings together. Keep the existing historical match/result policy and analytics reset. Never reactivate an old claimed guest cookie. Explain these rules in English and Hindi before launch.

No new analytics events. Keep [Mixpanel](mixpanel.md) anonymous, with DNT and GPC respected. Keep credentials, identifiers, personal details and claim payloads out of logs, GTM and Mixpanel. Recheck the audience, privacy notice and consent requirements before enabling Google.

## Release gates and rollback

1. **Baseline.** In an authorized read-only environment, count guests with activity, registered players, active sessions, daily attempts, results and points. Check missing or inconsistent account rows and duplicate daily owners. Rehearse migration and restore with synthetic or sanitized data. Compare the same totals before and after linking. No production counts are assumed here.
2. **Pilot.** Ship the independent scorecard option and compatibility changes. Test Google on staging, then enable linking for a small cohort. Release import only after testing collisions. Keep the existing board until the Monday cutover. Update [deployment instructions](../deploy/README.md), in-game rules and the README with the release.
3. **Transition.** Disable new password registration on the server and in the UI. Keep existing sign-in and recovery available to unlinked users for a proposed 90 days. Show reminders on return. Then restrict legacy proof to migration and account deletion. Keep a path for dormant users. Review outstanding accounts and give notice before any final removal of legacy hashes.
4. **Stop or roll back.** Monitor aggregate verification failures, failed links, import conflicts and changes in ledger totals. Stop new links/imports on ownership errors, score drift or duplicate daily results. Keep Google login working for already linked members. Roll back to the compatible service only. Never restore cleared passwords or deploy a worker that grants access by username absence.

### Tests required before rollout

- Extend [two-server integration tests](../tests/live.integration.ts) for every row in the migration table, duplicate callbacks, simultaneous claims, invalid tokens, reused recovery codes, stale cookies/tickets, logout and deletion. Verify that a failed transaction leaves the original account accessible.
- Cover overlapping daily attempts, old India editions, IST midnight, Monday, voided games, shared opponents and unchanged global game counts. Check duplicate display names, “You” outside the top 100 and guest exclusion in every board view.
- Extend [gateway tests](../tests/gateway.test.ts), [account flows](../tests/accounts.flow.ts), [scorecards](../tests/scorecard.test.ts) and [analytics tests](../tests/analytics.browser.ts). Check shared phones, two tabs, popup cancellation, long Hindi names, toggle-off during image generation and text-only sharing. Mock Google and intercept analytics locally. Confirm the real Google flow on staging.
- Run `npm test`, `npm run build`, then `npm run test:integration` and `npm run test:ui` sequentially with the local database available.

# Smartest State launch checklist

The first milestone is a visitor who finds a rival, finishes a quiz or Sprint and chooses to play again. Start with scheduled sessions so people from different teams arrive together.

## Before sharing a link

- [ ] Review a sample of each question format with players from several regions. Flag confusing wording, facts with multiple defensible answers, obscure dates and problems that take too long on a phone. Check the reporting flow.
- [ ] Publish the reviewed frontend on Vercel and game service on Railway together. Keep the previous deployments ready for rollback. Apply the private Sprint migration first.
- [ ] Test the public site on mobile data and Wi-Fi. Try two different teams, a same-team wait, a dropped connection, an international visitor choosing a team, a solo start from home, and a replay. Verify that an unmatched search starts an unranked bot game after 15 seconds and cancelling stops it. Check speed bonuses, a wrong-answer pause in Sprint, and one confirmed team change across quizzes. Verify that earlier results stay with the original team.
- [ ] Check the container in [Google Tag Assistant](https://tagassistant.google.com/). Verify which tags are enabled, the destination, privacy notice and consent choices before inviting traffic. Confirm one page view per load in the intended analytics property if page views are enabled.
- [ ] Check [Mixpanel](mixpanel.md) against a production visit. Confirm the referring site and estimated location when available, a single start per attempt, and a single result per player. Keep GTM from duplicating the browser SDK's events.
- [ ] Check error logs, spending alerts, hosting limits, database connections, backups and rollback steps. Measure actual end-to-end delays from India.

## First playtest

Invite roughly 40 people each from three teams to the same 30-minute slot. Aim for four live matches per person. Teams receive a provisional rank after their first ranked match and qualify at 5 distinct players and 10 ranked matches in a week. Across all quizzes, up to 25 ranked matches per player count each day, including up to 5 against the same opponent. Both limits reset at midnight IST. A balanced turnout matters more than a large invitation list.

| What to measure | Suggested starting goal | If it misses |
|---|---|---|
| Time to a live opponent | 9 out of 10 find one within 8 seconds | Bring more teams online together and measure the busiest times |
| Matches completed | 9 out of 10 starts finish | Review connection losses, timeouts and mobile layout |
| Immediate replay | 1 in 3 finishers starts again | Test a faster rematch option or a clearer progress goal |
| Next-day return | Track a baseline for the first week | Try a daily challenge and compare the next group |
| Question quality | Review every disputed answer during the pilot | Fix or retire ambiguous prompts before widening access |

These are proposed targets. Measure live matches separately from unranked solo games (stored as `bot`). Keep historical `practice` and `recorded` results separate. Current [pilot metrics](../deploy/metrics.sql) cover usage, completions and rankings. Use `wait_ms` on live starts for queue times and returning anonymous browsers for repeat visits. Include searches without a match in the denominator for the eight-second target. Keep guest IDs, answer text and report contents out of third-party analytics.

## Once people come back

- [ ] Expand the least varied topics first. Add more sports, history, science and culture questions and new logic formats. Exact-repeat protection still allows similar problem types.
- [ ] Try one daily five-question challenge with an optional result share. Track whether an invitation leads to a completed game. Direct friend challenges can start as unranked games.
- [ ] Test larger traffic bursts in a separate environment with production-like hosting. Monitor match waits, answer delays, disconnects, database load and cost. Increase capacity only where the tests show a bottleneck.
- [ ] Review abuse reports, repeated pairings and unusual scores before promoting a season winner. Expand invitations in batches.

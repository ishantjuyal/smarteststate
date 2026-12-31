# Big Head Club

**Let it go to your head.**

Big Head Club is a daily Bollywood quiz for the friend who always says “I knew that.” Everybody gets the same ten questions. The group chat gets the receipts. When ten questions aren’t enough, play head-to-head in Trivia or Maths and earn a place on the weekly leaderboard.

## The pitch in three places

| Where | Copy |
| --- | --- |
| Instagram profile | 10 Bollywood questions. One shot a day. Drop your score in the group chat. Then take on a player or a bot. ↓ |
| Reel sign-off | Think you can get eight? Take The Big Ten at bigheadquiz.com. |
| First WhatsApp invite | I’m starting a daily quiz rivalry. Same 10 Bollywood questions for all of us. Scores here before midnight. No spoilers. Who’s in? |

Use **Big Head Club** as the name, **bigheadquiz.com** as the address and **The Big Ten** as the daily game. Pair the name with “Daily quiz” in social bios and app listings so players can tell it apart from the [existing digital entertainment studio](https://pitchbook.com/profiles/company/555726-16). Check naming rights and handles before a paid rollout. Purchasing a domain leaves those questions open.

## The ritual

1. **A reason to try.** Put one question in the feed. The first audience is the person who likes Indian geography, films, cricket or mental maths and already shares a daily score with friends.
2. **A reason to share.** Everyone gets the same daily edition until midnight IST. Eight or nine correct earns “Certified Big Head.” Ten earns “Perfect Ten.” Share cards reveal the result and streak without giving away answers. Aim the joke at the winner’s ego. Celebrate a 3/10 comeback.
3. **A reason to stay.** Offer a match after the daily. Chip is always available. Get a group online at the same time for live competition. Anyone can start fresh on Monday while keeping their all-time points.
4. **A reason to return.** Ask the group “Who’s defending yesterday’s score?” A streak rewards showing up and finishing, regardless of score.

## First Instagram carousel

Publish the [question](instagram-1.png) before the [reveal](instagram-2.png). Use it as a sample question. Keep the actual daily answers private. The airport code is confirmed by [Air India](https://www.airindia.com/in/en/travel-information/airport-information/chandigarh.html).

> Your boarding pass says IXC. Where are you landing? Pick a city before you swipe.
>
> Now send this to the friend who plans every trip. You both get the same ten Bollywood questions at bigheadquiz.com. Eight right earns you the title of Certified Big Head. Who gets to brag today?

Use [this tagged bio link](https://www.bigheadquiz.com/?utm_source=instagram&utm_medium=bio&utm_campaign=big_ten) after the site goes live. A story can use the same link with `utm_medium=story`. Keep the public copy short and the link text clean.

## Seven-day test

| When | Post or host | What to learn |
| --- | --- | --- |
| Day 1 | Publish the airport carousel. Share it with a small group of adult quiz fans. | Do visitors finish The Big Ten? |
| Day 2 | Post your actual score, including mistakes. Challenge a friend to beat it. | Do people who saw a shared card play the next edition? |
| Day 3 | Film a five-second maths race. Show 18 × 7, a countdown, then 126. Link to [Maths Sprint](https://www.bigheadquiz.com/?quiz=sprint&utm_source=instagram&utm_medium=story&utm_campaign=maths_race). | Does a fast prompt produce a completed match? |
| Day 4 | Ask “Which sport does Kabir Khan coach in Chak De! India?” Reveal hockey after a pause. Invite players to a [Bollywood](https://www.bigheadquiz.com/?quiz=bollywood&utm_source=instagram&utm_medium=story&utm_campaign=film_night) session at 8 pm IST. | Can a short scheduled session fill the live queue? |
| Day 5 | Show a comeback against Chip. Explain how live wins earn 30 and bot wins earn 15. | Do bot players try a live game? |
| Day 6 | Repeat the better-performing prompt with a new question. Use the same link placement and posting time. | Does the pattern hold? |
| Day 7 | Ask players to post their own weekly finish and pick the next live topic. | Who comes back for the next week? |

Read [Mixpanel](mixpanel.md) by campaign. Track daily completions per unique visitor, the share of daily finishers who play another edition the next day, and the share who go on to finish a match. Compare live searches that pair with another person against those that fall back to Chip. Inspect actual referred completions alongside share taps. Keep profile names and answers out of analytics.

## Before going public

- Apply the [deployment checklist](../deploy/README.md), including the migrations and a coordinated frontend and API release.
- Confirm HTTPS and redirects for the selected domain, the scorecard link, the [social preview](../web/public/big-head-club.png) and the production origin allowed by Railway. Test the guest cookie on a phone and two separate browsers. A new host starts a fresh browser identity.
- Play one daily, a live game, an automatic bot match and a Sprint. Check resume, points, profile deletion, the weekly board and question feedback. Review disputed questions before promising a prize or publicly naming winners.
- Confirm the privacy notice and audience assumptions. Verify GTM and the direct SDK separately after an authorized launch. Check costs, database limits, alerts, restart behavior and rollback before inviting more players.

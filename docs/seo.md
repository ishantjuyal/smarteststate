# Organic search for Big Head Quiz

Measure success by how many people arrive from search and finish a game. A visitor who wants a match can play on the page they found. Someone collecting quiz questions can reveal answers, see a source or a worked solution, then start the matching game.

## What players look for

Except for the new homepage target, these English phrases appeared in a sample of [Google autocomplete](https://support.google.com/websearch/answer/7368877?hl=en) for India (`gl=in`, `hl=en`). Suggestions vary by place and time. They give us language to test. They do not measure monthly volume, competition or this site's traffic.

| Search phrase | Public path | What the visitor gets |
| --- | --- | --- |
| daily Bollywood quiz (new target to test) | `/` | The Big Ten, ten Hindi film questions and a daily streak |
| India GK quiz online, India GK quiz with answers | `/india-gk-quiz` | A five-question match and ten independent questions with sources |
| Bollywood quiz online, Bollywood quiz questions with answers, Bollywood quiz for parties | `/bollywood-quiz` | A film match and ten read-aloud movie clues |
| play quiz online with friends, quiz with friends online | `/quiz-with-friends` | A two-player setup, private link and instructions |
| 60 second maths challenge, 60 second math test | `/60-second-maths-challenge` | A live one-minute race and eight speed shortcuts |
| mental maths quiz | `/mental-maths-quiz` | Five timed problems and eight worked everyday examples |

Start with **Bollywood** and **playing with friends** when sharing links. Both match the product closely. [Bollywood trivia results](https://playbraggit.com/quiz/bollywood/) combine film knowledge with social play. [Timed maths games](https://www.sagaxiq.in/iqgames/quick-math/) offer a specific challenge. [India GK results](https://spritesplit.com/india-gk-quiz/) include people looking for explanations. Many general maths suggestions were for school grades and daily GK results included [exam preparation](https://www.testsarthi.in/daily-quiz). Keep the 18+ audience clear. Questions are in English, even with Hindi menus. Avoid promises of school material, cash prizes, current affairs or Hindi-language questions.

## What to publish

Keep the daily game and match controls above the four homepage warm-ups. Use the practice sets as the first editorial content. Each one has a permanent URL, an immediate game and an answer readers can check. Do not publish daily answers, player names, invite links or copies of the server banks.

- If people find the Bollywood page through party searches, try a new round of film clues for two teams. Include instructions for the host, a tie-breaker and a link to start a private match.
- If geography terms recur, test a travel round about Indian cities with clues, sourced explanations and a route into India Trivia. Keep it on the existing page unless it provides a full, distinct activity.
- For maths, test a worked challenge such as splitting a restaurant bill with successive discounts. Track whether the people who arrive for maths finish a timed game.
- Offer a quiz-night host or film club a sample question they can actually use, plus the matching page URL. Use the public path for public posts and reserve generated invites for one opponent. Keep internal links free of campaign tags.

Choose the next round from real query patterns. Skip a generic blog feed, automatic daily posts and near-identical pages for keyword variants. Google's [content guidance](https://developers.google.com/search/docs/fundamentals/creating-helpful-content) favours original value for the intended audience.

## After an authorised release

1. Confirm `https://www.bigheadquiz.com/robots.txt` and `https://www.bigheadquiz.com/sitemap.xml` return 200 with text and XML respectively. Check each listed URL returns its own HTML and canonical. Confirm an unknown slug returns HTTP 404 and that the bare domain redirects to www. Keep production indexable and previews out of search.
2. In [Google Search Console](https://search.google.com/search-console), use a verified property covering www. If one does not exist, verify the domain with its owner. Submit `https://www.bigheadquiz.com/sitemap.xml` in Sitemaps. Inspect the homepage and one game page with the live URL test, confirm the rendered heading and links, and check Google's chosen canonical after indexing. [Sitemap submission](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) helps discovery and cannot guarantee indexing or rankings.
3. In the [Performance report](https://support.google.com/webmasters/answer/7576553?hl=en), filter to Web and India. Review queries and landing pages on mobile separately, excluding branded searches for Big Head Quiz and bigheadquiz.com. Once enough data accumulates, compare consecutive 28-day periods. Keep the release date and a short log of each change.
4. In [Mixpanel](mixpanel.md), compare unique browsers through `site_visited` → `play_clicked` → `match_started` → `match_completed`. Filter the first step to search referrers such as www.google.com and www.google.co.in, excluding tagged campaigns. Break down by quiz and distinguish daily from live and bot games by mode. Track the count of unique finishers as well as finishers divided by visitors. Referrers can be missing or include untagged ads. These figures are directional. The events cannot tie a keyword or exact page to a particular player's result.
5. If pages get few impressions, check indexing and relevant incoming links first. If impressions grow with few clicks, review titles and descriptions against the actual queries and positions. If clicks grow with few starts, test the first mobile screen and time until the game connects. If starts grow with few finishes, investigate game difficulty, queue times and disconnects before writing more content.

## Maintaining the pages

Edit [page paths and metadata](../web/src/pages.ts), [public content](../web/src/Explore.tsx), [trivia](../web/src/practiceTrivia.ts) and [maths](../web/src/practiceMaths.ts). The [Vite plugin](../web/publicPages.tsx) renders a fresh guest's view without making API calls. It generates every page, `robots.txt` and the XML sitemap during `npm run build:web`. [Vercel clean URLs](https://vercel.com/docs/project-configuration/vercel-json#cleanurls) serve the resulting HTML files at the paths above. Only public paths belong in the sitemap. Query links for quiz selection, result shares and campaigns retain their existing behaviour.

Run `npm test`, `npm run build` and `npm run test:ui` with the local database. The [build test](../tests/seo.test.ts) checks the actual HTML, links, metadata and sitemap. The browser suite checks practice without JavaScript and play with the local game service.

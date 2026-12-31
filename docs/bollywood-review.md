# The Big Ten · Weekly Bollywood review

Each Monday at 9 am India time, the local Codex automation **Draft 70 Bollywood questions for review** prepares seven days of questions. It runs on the device where it was created and reports here in the original chat. Keep the device awake and Codex running with access to this checkout and web research. Cloning the repository alone does not install the schedule.

The daily game keeps working during review. It uses the [approved bank](../server/content/daily-bollywood.json) first and the existing [Bollywood match questions](../server/src/bollywood.ts) for any gaps. Only server code loads these banks. No model or API key is needed on the game servers.

## Review a batch

1. Open the dated Markdown link from Codex. The private files live in `.local/bollywood-review/` and stay out of Git, Docker and Vercel. Keep past JSON batches so the next run can screen out repeats.
2. Read the question, correct answer, three other choices and explanation. Check the linked source. Mark each accepted question by changing `- [ ]` to `- [x]` in the Markdown and save. Leave rejects unchecked. You can also tell Codex which numbers to accept.
3. Run the following command with the batch date, or ask Codex to do it. This example uses the first batch.

   ```sh
   npm run questions:approve -- 2026-12-31
   ```

4. Review the diff in `server/content/daily-bollywood.json`, then run `npm test` and `npm run build`. Include the bank with the next [authorised server release](../deploy/README.md). Approval alone does not deploy. A saved edition stays fixed for everyone, including after a release. The first start on a new IST date draws the next ten questions. The order in the review file is for reading only.

Approval is repeatable. Already accepted questions are skipped. If any other text differs between the draft and the review sheet, approval stops. To correct a draft, save any outstanding decisions separately, clear the checks, edit the JSON, regenerate the sheet with `npm run questions:review -- YYYY-MM-DD` and review again. Edit accepted items in the approved bank via normal code review.

## Instructions for a new batch

Use the Monday of the current week in India for the date unless an explicit batch date was given. Check for an existing complete review before starting. Never overwrite decisions or change the approved bank while generating drafts. If interrupted, save candidates under a separate name such as `YYYY-MM-DD.partial.json`. On retry, continue with the same date.

1. Inspect earlier dated JSON in `.local/bollywood-review/`, the two server banks, the [public warm-ups](../web/src/practiceTrivia.ts) and any earlier `.local/growth/bollywood-originals.json` sample. Avoid near repeats and reworded facts. Look for variety in eras, stars, genres, professions and plot clues. Use a different film for each of the 70 questions within a batch. A film can return in a later week with a different fact.
2. Research from original film pages, credits, studios, distributors or reliable published sources. Open a direct, accessible page supporting the precise answer. Check release year and language where names overlap. Drop anything uncertain. Write original English text, no quoted dialogue or lyrics. Make questions short enough for a phone. Each has one unambiguous answer, three credible wrong choices of the same kind and a brief explanation. Avoid putting the answer in the question.
3. Save exactly **70** items as one JSON array in `.local/bollywood-review/YYYY-MM-DD.json`. Use the [Fact fields](../server/src/india.ts) below with no extra keys. Use 42 easy and 28 medium questions. Balance the topics and vary correct answers.

| Field | Format |
| --- | --- |
| `id` | Stable `bollywood.<film-slug>-<fact-slug>`, lowercase letters, digits and hyphens |
| `level` | `E` or `M` |
| `topic` | `cast`, `character`, `plot`, `title`, `location`, `director`, `credits`, `sport`, `adaptation` or `music` |
| `stem`, `correct`, `explanation` | One nonempty string each |
| `alternatives` | Three separate strings in an array |
| `source` | Direct HTTPS link supporting the answer |

4. Run `npm run questions:review -- YYYY-MM-DD` using the batch date. Fix validation errors in the new draft. The command checks the count, difficulty split, shape, IDs, normalised prompts, answer choices, topics and source URL format. It cannot verify facts or detect all paraphrases. Review the output before reporting the Markdown link and any concerns. If the batch is incomplete, report the shortfall instead of filling it with unverifiable facts.

To run early or recover a missed week, ask Codex to generate a batch for the intended date following this guide. The review command validates and formats the drafts that Codex writes. It does not call an AI provider.

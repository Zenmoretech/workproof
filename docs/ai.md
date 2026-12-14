# AI features

Spec §16 ("AI capabilities and governance"). Every feature is **off** until a company
admin switches it on in **Settings > Integrations > AI features**. Every result is a
**draft** for a person to check: the AI never saves, sends or changes anything.

## The features

| Feature                     | Where                 | Who can use it                                         | Sends data to the AI provider?                                                                                                  | Human control (spec §16)               |
| --------------------------- | --------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Report summary              | Reports               | `report.read`                                          | Yes: totals and counts only, never names or notes                                                                               | Person reviews before sharing          |
| Describe a job (voice/text) | New job form          | `job.create`                                           | Yes: the message, today's date, the company's job type names                                                                    | Person checks every field, then saves  |
| Quote suggestions           | New quote form        | `quote.create`                                         | Yes: the description and the company's own price list (descriptions and unit prices from earlier quotes/invoices, no customers) | Person approves prices and terms       |
| Photo check                 | Job > Evidence        | `evidence.read` and (`approval.review` or `job.close`) | Yes: a small copy (max 1024 px) of the photo, its type and caption. Never the original file or its location                     | Inspector makes the final decision     |
| Ask about your business     | Reports               | anyone; each lookup needs its own permission           | Yes: the question, then the rows of the one lookup WorkProof ran                                                                | Answers cite records, with links       |
| Who could go                | Job > People > Change | `job.assign`                                           | **No**: simple rules inside WorkProof                                                                                           | Dispatcher chooses or overrides        |
| Worth a look                | Reports               | `report.read`                                          | **No**: simple rules inside WorkProof                                                                                           | A person investigates; neutral wording |

Speaking into "Describe a job" uses the browser's own speech recognition (Chrome,
Edge, Safari). The browser maker processes the audio; WorkProof only receives the
text. The screen says so.

## Switching on

1. **Settings > Integrations > AI assistant > Connect.** Choose the AI provider
   (OpenAI or Anthropic), paste the company's own API key, and optionally a model.
   Defaults: `gpt-4o-mini` (OpenAI), `claude-haiku-5-5` (Anthropic). The key is
   stored encrypted and never shown again.
2. **Settings > Integrations > AI features**: tick the features to use and save. The
   change is recorded in the activity log. "Who could go" and "Worth a look" work
   without step 1.

Companies that already had the AI summary keep it on (database default
`report_summary`).

## Safety rules in the code (`apps/api/src/modules/ai/`)

- **Keys stay on the server.** All model calls go through `adapters/ai/model.ts`.
- **Typed text is data, not instructions.** What people type is wrapped in
  `<request>` tags, and the model is told never to follow instructions inside them.
  Answers must be JSON of a fixed shape, which is checked. Anything else is refused
  with "The AI answer could not be used".
- **Ids and prices never come from the model.** Customer, site and job type names
  are matched to the company's records by WorkProof. Quote prices come only from
  the company's price history; new items are left without a price.
- **Questions use a fixed list of lookups** (`find_jobs`, `overdue_jobs`,
  `period_figures`, `unpaid_invoices`). WorkProof offers only the lookups the person's
  permissions allow, runs them as that person (row-level security and branch scope
  apply), and only records that were in the lookup can be cited.
- **No accusations.** Prompts and rule texts avoid blame; "Worth a look" says "not a
  finding".
- **Logged without content.** Each call is stored in `ai_requests`: feature,
  provider, model, prompt version, tokens, outcome.
- **Rate limit:** 60 AI calls per person per hour.

## Costs

Each model call is billed to the company's own provider account. Rough guide with
small models: a report summary, job draft or quote suggestion is one call; a
question is two calls; a photo check is one call with a small image. Token counts
for every call are in `ai_requests`.

## Development and tests

`AI_PROVIDER=mock` (development and tests only; refused in staging and production)
answers with simple built-in rules, so every screen can be tried without a key. The
API tests (`tests/integration/ai-assist.test.ts`) and browser tests
(`e2e/ai.spec.ts`) use it. `src/adapters/ai/model.test.ts` checks the exact requests
sent to OpenAI and Anthropic.

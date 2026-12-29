# Pricing proposal (draft for the owner)

> **A suggestion, not a decision.** Final prices and limits are an open decision
> for the owner (spec §25). Nothing here changes the app: prices are set by
> platform staff in **/admin/plans**, and can change at any time.

## 1. What the app has today

These are the pilot values in `packages/db/prisma/seed.ts`, all in US dollars:

| Plan    | Price a month | People   | Jobs a month | Storage | Modules                                       |
| ------- | ------------- | -------- | ------------ | ------- | --------------------------------------------- |
| Trial   | Free          | 10       | 200          | 5 GB    | All                                           |
| Starter | USD 29        | 5        | 300          | 10 GB   | Evidence, approvals                           |
| Growth  | USD 79        | 25       | 2,000        | 100 GB  | + dispatch, finance, reports                  |
| Pro     | USD 199       | No limit | No limit     | 500 GB  | All (+ projects, customer portal, automation) |

## 2. The market

- The first market is Sri Lanka: small cleaning, maintenance and construction
  companies that are used to paying in rupees and are price-sensitive.
- International field-service tools price per plan with a few included users. For
  example, Jobber's monthly plans are reported at about USD 49 (1 user), 139
  (5 users), 199 (10 users) and 499 (15 users), with cheaper yearly billing. Prices
  change often; check the live pricing pages before deciding.
- WorkProof's selling point is proof of work: photos, location, customer sign-off
  and a tamper-evident history. That supports a price above a plain job list, but
  local buyers will compare it with WhatsApp and spreadsheets, which are free.

## 3. Suggested plans

Two price lists, using the same plans and limits. Rupee prices assume about
LKR 300 to USD 1; round them to the market.

| Plan    | Sri Lanka (LKR a month) | International (USD a month) | People   | Jobs a month | Storage | Modules                      |
| ------- | ----------------------- | --------------------------- | -------- | ------------ | ------- | ---------------------------- |
| Trial   | Free for 30 days        | Free for 30 days            | 10       | 200          | 5 GB    | All                          |
| Starter | 4,900                   | 29                          | 5        | 300          | 10 GB   | Evidence, approvals          |
| Growth  | 12,900                  | 79                          | 25       | 2,000        | 100 GB  | + dispatch, finance, reports |
| Pro     | 29,900                  | 199                         | No limit | No limit     | 500 GB  | All                          |

Why these numbers:

- **Starter at LKR 4,900** is low enough for a small company to try without a long
  sales talk, and evidence plus customer approval is the core value.
- **Growth at LKR 12,900** is where most paying companies should land: dispatch and
  invoicing are where a company saves office time every day.
- **Pro at LKR 29,900** is for larger firms that want the customer portal and
  automation. It is still below the cost of one office assistant.
- **International prices stay as they are.** They are already below the big tools
  above.

Extras to consider:

- **Yearly billing:** pay for 10 months, get 12.
- **Pilot companies:** free for 3 months, then 50% off for 6 months, in return for
  feedback and a case study (see legal/pilot-success-metrics.md).
- **Extra people** above the limit: about LKR 990 (USD 5) a person a month, so a
  company does not have to jump a whole plan for one more person.

To use rupee prices, platform staff add LKR versions of the plans in /admin/plans
(each plan has its own currency) and put each company on the plan for its country.

## 4. What it costs to run

The pilot runs on free plans. Before charging customers, budget for paid hosting.
Check current prices on each provider's site.

| Item                                    | Why it must be paid for                                                                                                              |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Vercel Pro** (website)                | Vercel's free Hobby plan is for personal, non-commercial use only, so a paid service needs Pro, or the website moved to another host |
| **Render paid instance** (API)          | The free server sleeps, has 512 MB of memory and is not meant for production                                                         |
| **Neon paid plan** (database and files) | Free limits on storage and compute will be passed as evidence photos grow                                                            |
| **ClamAV server**                       | Virus scanning of uploads needs about 2 GB of memory                                                                                 |
| **Email (Brevo)**                       | The free plan sends 300 emails a day; enough for the pilot, not for many companies                                                   |
| **Penetration test**                    | A one-off cost before the public launch                                                                                              |

Once the providers and plans are chosen, add up the monthly total and check how many
paying companies cover it.

## 5. Decisions needed from the owner

1. Prices in LKR, USD, or both.
2. The limits for each plan (people, jobs, storage).
3. The trial length, and whether a card is needed to start it.
4. Pilot discounts.
5. Whether to sell extra people, and extra storage.

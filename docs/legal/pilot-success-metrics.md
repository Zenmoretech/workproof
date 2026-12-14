# Pilot plan and success metrics

> **DRAFT for the owner to agree with the pilot companies.** The launch checklist
> (spec §25) asks for "Initial pilot tenants and success metrics agreed". The targets
> below are the spec's own starting hypotheses (§2, "Product success metrics"). The
> spec says: "Targets are hypotheses, not guarantees. Review after pilot customers
> have used the system for at least 4–8 weeks."

## 1. The pilot

| Item               | Proposal                                                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Companies          | **3–5** service companies in Sri Lanka, ideally different trades (cleaning, maintenance/repairs, construction) and sizes (3 to 30 staff). **[OWNER TO NAME THEM]** |
| Length             | **8 weeks** of real use, after a 1-week setup                                                                                                                      |
| Price              | **[OWNER TO DECIDE, e.g. free during the pilot, then 50% off for 6 months]**                                                                                       |
| What they agree to | Use WorkProof for **all** jobs of at least one team; a 30-minute check-in every 2 weeks; a short survey at weeks 4 and 8                                           |
| What we agree to   | Setup help (import customers, job types, checklists); support response targets from `docs/runbooks/support.md`; fixes for blocking problems within 2 working days  |
| Paperwork          | Terms of Service, Privacy Policy and DPA (reviewed versions) accepted at sign-up                                                                                   |
| Exit               | They can stop at any time and get a full export of their data (see the Terms, section 11)                                                                          |

## 2. The metrics

Run the report every two weeks, and at the end of the pilot:

```bash
DATABASE_URL=<production, app role> pnpm --filter @workproof/db pilot-metrics -- \
  --from 2027-01-04 --to 2027-02-28 --exclude demo-services
```

It reads each company under its own row-level security and changes nothing. Add
`--json` to paste the numbers into a spreadsheet.

| Metric                        | Definition (how the report counts it)                                                                                                                              | Target                          | Source                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- | --------------------------------------------------------------------------------------------------- |
| **Activation**                | Within 7 days of sign-up, the company has created a job and assigned someone to a job. Companies younger than 7 days show "pending".                               | **70%+**                        | `pilot-metrics`                                                                                     |
| **Weekly active usage**       | Share of finished 7-day weeks in which an activated company had at least **5 job events by a person** (created, scheduled, assigned, started, completed and so on) | **60%+**                        | `pilot-metrics`                                                                                     |
| **Job completion visibility** | Completed jobs that have at least one received evidence file **and** every required checklist item answered                                                        | **90%+**                        | `pilot-metrics`                                                                                     |
| **Customer approval rate**    | Approvals requested (not cancelled) that got a decision: approved, rejected, or decided by a manager                                                               | Baseline, then improve monthly  | `pilot-metrics`                                                                                     |
| **Invoice linkage**           | Billable completed jobs that have an invoice (not void) linked to them                                                                                             | **85%+**                        | `pilot-metrics`                                                                                     |
| **Time to create a job**      | Median time from opening the new-job form to saving it, for a standard job                                                                                         | **Under 2 minutes**             | Timed in the week-1 and week-4 sessions (watch 5 job creations per company). Not stored by the app. |
| **Reliability**               | Monthly availability of the app (the `GET /api/v1/health` check)                                                                                                   | **99.5%**                       | Uptime monitor checking every minute (alerts: `docs/runbooks/incident-response.md`)                 |
| **Support burden**            | Support requests per active company per week, by category (bug, how-to, idea, confusing, data fix)                                                                 | Track; should fall after week 2 | Support inbox tags (`docs/runbooks/support.md`)                                                     |

### Things we will also ask (surveys at weeks 4 and 8)

1. "How much time does WorkProof save your office each week?" (minutes)
2. "Have you had fewer customer disputes about work done?" (yes / no / too early)
3. "How likely are you to recommend WorkProof to another company?" (0–10)
4. "What is the one thing that would make you use it more?"
5. "Would you pay **[PRICE]** per month for it?" (yes / maybe / no)

## 3. What "the pilot worked" means

At the end of week 8, the pilot is a **success** if:

- at least **3 companies** are activated and active in 6 of the 8 weeks;
- job completion visibility and invoice linkage are at or near target (no more than 10
  points under);
- no data from one company was ever seen by another, and there were no data-loss
  incidents;
- at least **2 companies** say they would pay.

If a target is missed, the review asks **why** before changing the product. For
example, low invoice linkage may mean the company invoices from another system, which
the accounting export may solve. Low approval decisions may mean customers do not
open SMS links, so try WhatsApp.

## 4. Review meeting (every 2 weeks)

1. Run the report and compare with last time.
2. Go through the support log and the "idea" / "confusing" list.
3. Agree the top 3 fixes or changes for the next two weeks.
4. Note any change to the targets, and the reason, at the bottom of this file.

## Changes to targets

| Date | Change | Why |
| ---- | ------ | --- |
|      |        |     |

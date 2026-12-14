# Support process

How WorkProof helps the companies that use it during the pilot. For the support
team and the platform admins. (A company's own customers ask the company, not
WorkProof: the customer portal's Support page shows the company's contact details.)

## Who asks, and where

| Who                            | Channel                                                                                                  | Hours                                        |
| ------------------------------ | -------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Company owners and admins      | Support email and a WhatsApp Business number (publish both in the app's help link and the welcome email) | Mon-Fri 08:30-17:30 Sri Lanka time           |
| Field staff                    | Ask their own office first; the office contacts WorkProof                                                |                                              |
| Anyone, for a security problem | SECURITY.md (private report)                                                                             | any time; acknowledged within 3 working days |

During the pilot, also keep one shared chat group per pilot company with its owner,
for quick questions and feedback.

## Response targets (pilot)

| Priority | Meaning                                                           | First answer                      | Fix or work-around                                      |
| -------- | ----------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------- |
| P1       | Company cannot work (cannot sign in, cannot upload, data missing) | 1 working hour                    | same day; it is also an incident (incident-response.md) |
| P2       | A feature is broken, with a work-around                           | 4 working hours                   | within 3 working days                                   |
| P3       | Question, how-to, small fault                                     | 1 working day                     | next release                                            |
| Idea     | Feature request                                                   | 2 working days (thank and log it) | reviewed monthly                                        |

## Handling a request

1. **Log it** in the support tracker: company, person, channel, priority, what they
   saw, and any **request id** from the error message (every error in WorkProof shows
   one; ask for a screenshot).
2. **Check who is asking.** Only act on account changes (new owner, email change,
   data export, deletion) when the request comes from the company owner's email on
   file, or is confirmed by them. Never confirm whether an email has an account.
3. **Answer from what you can see without opening company data first**: the help
   pages, the status of the service, the company's plan and settings in `/admin`,
   and the logs by request id (they hold ids, not content).
4. **If you must look inside the company's records**, ask for support access in
   `/admin` > Support access: give the reason and how long (at most 4 hours). A
   second platform admin approves it. It ends by itself, and it shows in the
   company's own activity log. Tell the company you are doing it.
5. **Fix, or explain the work-around**, in plain words. Never ask for passwords or
   two-step codes. Never send data to anyone but the company's own admins.
6. **Close it** when the person confirms, or after 3 working days with no reply
   (say so in the last message).

## Common requests

| Request                                      | What to do                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "I forgot my password"                       | They use "Forgot password?" on the sign-in page. Support cannot see or set passwords.                                                                                                                                                                                                                                           |
| "Lost my phone with the code app"            | Confirm identity with the company owner, then follow the two-step sign-in reset procedure (to be written with the platform admin tools before launch).                                                                                                                                                                          |
| "A staff member left"                        | The company's admin deactivates them in Settings > Users; their sessions end at once. Their past work stays.                                                                                                                                                                                                                    |
| "Photos are not uploading"                   | Ask if the phone shows photos waiting to upload. They upload when the phone is back online; do not clear the app's data. If many people see it, it is an incident.                                                                                                                                                              |
| "Customer did not get the approval link"     | Check the customer's email on the job; resend from the job page. With SMS/WhatsApp connected, check the Integrations page for "Problem".                                                                                                                                                                                        |
| "Online payment not showing"                 | Check Integrations > Stripe/PayHere for a problem and the webhook address. The payment shows once the provider confirms it.                                                                                                                                                                                                     |
| "Export all our data" / "Delete our account" | Owner only, in writing. In the app: each customer's data (customer page > "Export their data"), reports as CSV, invoices for Xero/QuickBooks. A full company export has no button yet: an engineer makes it from a database copy. Deletion follows the retention rules in the Privacy Policy and the data processing agreement. |
| "Remove a customer's personal data"          | The company uses the customer's "Remove personal details" action; the job history stays without the personal details.                                                                                                                                                                                                           |

## Feedback from the pilot

Every request tagged "idea" or "confusing" goes into the pilot feedback list. Review
it every two weeks with the owner, together with the pilot success measures
(see docs/legal/pilot-success-metrics.md when written).

## Escalation

Support → on-call engineer (P1, or anything that looks like a bug affecting several
companies) → incident lead (anything SEV1/SEV2 or any possible data exposure) → owner
(refunds, contract questions, regulator or press contact).

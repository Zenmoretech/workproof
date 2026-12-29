# WorkProof Privacy Policy

> **DRAFT for lawyer and owner review. Not yet in force.**
> Version: `[PRIVACY_VERSION, e.g. 2027-01-15]` · Last updated: `[DATE]`

This policy explains what personal data WorkProof collects, why, how long it is kept,
who else sees it, and what rights you have.

WorkProof is operated by **[OPERATOR LEGAL NAME]**, [registered address], company
registration number [NUMBER] ("we", "us").
Contact: **[privacy@DOMAIN]**. Data protection officer: **[NAME, contact]** **[LAWYER
TO CONFIRM whether the PDPA requires a DPO for us]**.

## 1. Two different roles

WorkProof is software that service companies (cleaning, maintenance, construction and
similar) use to run their jobs. That means we hold personal data in two roles:

| Role                                                 | Whose data                                                                                                                         | Who decides what happens to it                                                                                                  |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **Controller** (under the PDPA and GDPR)             | People who sign up for or log in to WorkProof: company owners, staff, platform support staff; visitors to our website              | We do. This policy covers it.                                                                                                   |
| **Processor** (we act on the company's instructions) | The company's own customers and their contacts, job details, evidence photos, invoices, and the records the company keeps on staff | The company that uses WorkProof. Its own privacy notice applies. Our duties to it are set out in the Data Processing Agreement. |

If you are a customer of a company that uses WorkProof (for example you approved a
job or paid an invoice through a WorkProof link), please contact that company first.
We will help them answer your request.

## 2. What we collect and why

| What                                                                                                                                                      | When                                                                             | Why (purpose)                                                     | Legal basis **[LAWYER TO CONFIRM]**                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------- |
| Name, email address, password (stored only as a one-way hash), phone (optional), language                                                                 | When you register or accept an invitation                                        | To create your account and let you log in                         | Contract                                                             |
| Company details: name, country, time zone, currency, business category                                                                                    | When a company is registered                                                     | To set up the company workspace                                   | Contract                                                             |
| Which version of the Terms and Privacy Policy you accepted, when, and the IP address it was accepted from                                                 | At registration                                                                  | To prove what was agreed                                          | Legal obligation / legitimate interest                               |
| Login sessions: a random session id (stored as a hash), browser type (user agent), IP address, expiry time                                                | Each time you log in                                                             | To keep you logged in securely and let you sign out other devices | Contract / legitimate interest (security)                            |
| Two-step login secret and backup codes (encrypted), if you turn on two-step login                                                                         | When you turn it on                                                              | Account security                                                  | Contract                                                             |
| Password-safety check: the first 5 characters of a hash of a new password are sent to the "Have I Been Pwned" service. The password itself is never sent. | When you choose a new password                                                   | To stop the use of passwords that are known to have leaked        | Legitimate interest (security)                                       |
| Job records: what was done, by whom, when, status changes, checklists, notes, sign-offs                                                                   | While you use the app                                                            | The service the company subscribed to                             | Contract (with the company)                                          |
| Evidence photos and files, their fingerprint (hash), the time the server received them, the time your device says they were taken                         | When staff upload evidence                                                       | Proof of work, which is what WorkProof is for                     | Contract (with the company)                                          |
| **Precise location** (latitude, longitude, accuracy) attached to evidence                                                                                 | **Only** when the job type asks for it **and** you allow location on your device | To show where the evidence was captured                           | Consent / legitimate interest of the company **[LAWYER TO CONFIRM]** |
| Address coordinates of customer sites (from Google Maps), when the company turns on maps                                                                  | When a customer site is saved                                                    | To place sites on a map and plan routes                           | Contract (with the company)                                          |
| Phone-alert registration (a push "subscription" address issued by your browser)                                                                           | When you turn on phone alerts                                                    | To send you job alerts                                            | Consent (you can turn alerts off at any time)                        |
| Calendar link (a secret address for your own jobs calendar)                                                                                               | When you create one                                                              | So your calendar app can show your jobs                           | Consent                                                              |
| Messages sent to customers by SMS, WhatsApp or email, and whether they were delivered                                                                     | When the company sends quotes, approvals, invoices                               | To deliver the company's messages                                 | Contract (with the company)                                          |
| Payment status from the card payment provider (we never see or store full card numbers)                                                                   | When a customer pays online                                                      | To mark invoices paid                                             | Contract                                                             |
| Audit history: who did what and when (an append-only record)                                                                                              | While you use the app                                                            | Security, dispute resolution, and the proof-of-work promise       | Legitimate interest / legal obligation                               |
| Technical logs: request path, status code, time taken, IP address. Secret tokens in links are masked.                                                     | On every request                                                                 | To keep the service running and investigate problems              | Legitimate interest                                                  |
| Support conversations                                                                                                                                     | When you contact us                                                              | To help you                                                       | Contract / legitimate interest                                       |

We do **not**:

- track your location continuously or in the background. Location is captured only
  at the moment a photo is taken, and only when the job type asks for it.
- sell personal data, or use it for advertising.
- show one company's data to another company.

### AI features

AI features are **off by default**. A company can switch each one on, and connect its
own AI provider (OpenAI or Anthropic). When they are on, the text, question or photo
you ask an AI feature about goes to that provider to produce a suggestion. What is
sent for each feature is listed in docs/ai.md. If you speak instead of typing, your
browser's own speech service turns your voice into text. AI suggestions are always shown as
suggestions for a person to check, never as fact.
**[LAWYER TO CONFIRM wording, and whether AI providers may keep the data; most
business APIs do not train on it by default.]**

## 3. Who we share data with

- **The company you work for or with.** Company owners and managers see what their
  role allows.
- **The company's customers** see only what the company marks as customer-visible
  (for example approval pages, invoices and chosen evidence).
- **Service providers (subprocessors)** who run parts of the service for us, under
  contracts that require them to protect the data. The full list, and when each one
  is used, is in [subprocessors.md](subprocessors.md) and at **[URL]**.
- **Authorities**, when the law requires it. We will tell the company first unless the
  law forbids it.
- **A buyer of our business**, if that happens, under the same protections.

## 4. Where data is stored

Our main database and file storage are in **Singapore** (Neon, AWS
ap-southeast-1). The API server runs on Render **[Singapore, as set in render.yaml;
OWNER TO CONFIRM in the Render dashboard]**. The website is served by Vercel, and
requests from the browser to the API pass through Vercel's network; Vercel's page
server runs in the **United States** (Washington, D.C. region). Some subprocessors
(for example email, SMS and payment providers) may process data in other countries. Where data leaves Sri Lanka or the
EU/UK, we rely on **[the PDPA cross-border transfer rules / adequacy decisions /
standard contractual clauses] [LAWYER TO CONFIRM]**.

## 5. How long we keep it

The full table is in [retention-schedule.md](retention-schedule.md). In short:

- Account and company data: while the subscription is active, then deleted within
  **90 days** of the company closing its account (after a 30-day export window).
- Precise evidence locations: removed automatically after the company's setting,
  **90 days by default** (the company can choose from 1 day to 10 years).
- Invoices and payment records: **[7] years**, because tax law may require it
  **[LAWYER/ACCOUNTANT TO CONFIRM]**.
- Login sessions end **14 days** after you log in, or sooner when you log out.
- **Backups** are kept for up to **12 months** (30 daily copies and 12 monthly
  copies). Data deleted from the live system stays in older backups until those
  backups expire. Backups are only used to restore the service, never to bring back
  data that was deleted on request.

## 6. Your rights

Under the PDPA and, where it applies, the GDPR, you can ask to:

- **see** the personal data we hold about you, and get a copy;
- **correct** it if it is wrong (most of it you can edit yourself under Profile);
- **delete** it, or have it anonymised, unless we must keep it by law or to settle a
  dispute;
- **withdraw consent** where we rely on it (for example turn off phone alerts or
  location);
- **object** to processing based on legitimate interest;
- **move** your data to another service (export).

Send requests to **[privacy@DOMAIN]**. We will reply within **one month**. If a
request is complex we may extend this by up to two more months, and we will tell you
why before the first month ends. **[LAWYER TO CONFIRM: the PDPA Amendment Act No. 22
of 2025 is reported to replace the original 21 working days with one month plus up to
two months; the GDPR also allows one month plus two.]** We may need to check who you
are first.

People whose jobs or evidence are held by a company that uses WorkProof should ask
that company. The app gives companies tools to export a customer's records and to
anonymise a customer.

You can also complain to the **Data Protection Authority of Sri Lanka**, or to the
data protection authority in your country.

## 7. Security

In short: data is encrypted in transit (HTTPS) and at rest. Every company's data is
kept apart by database rules, not only by the app. Passwords are stored as one-way
hashes. Two-step login is available. Staff access to company data for support is
logged, needs the company's permission, and expires. Evidence files are stored
privately and shown only through short-lived links. Details are in the security
documentation available on request.

If a breach affects your personal data, we will tell the affected companies and
people, and the authorities, as the law requires.

## 8. Children

WorkProof is a business tool and is not meant for anyone under **[16/18]**.

## 9. Changes

We will post the new version here and record its date. For important changes we
will email account owners at least **30 days** before the change takes effect. Where
the law requires it, we will ask you to accept the new version.

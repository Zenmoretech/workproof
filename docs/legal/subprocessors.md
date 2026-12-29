# Subprocessors

> **DRAFT for lawyer and owner review.** The hosting rows show the pilot set-up
> (Vercel, Render, Neon) as of 29 December 2026. Rows in square brackets are services
> not connected yet (spec §25: "Hosting region, data residency and disaster recovery
> target").
> Last updated: `[DATE]`

WorkProof uses two kinds of outside service.

## A. Services the operator uses to run WorkProof (our subprocessors)

These process data for **every** company on WorkProof. We have contracts with them
and we will give at least **30 days' notice** before adding or replacing one (see
the DPA, section 7).

| Service                                                          | What it does                                                         | Data involved                                                                                                               | Where                                                    |
| ---------------------------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| **Vercel**                                                       | Serves the website, and passes browser requests on to the API        | All data shown in or sent from the browser passes through it                                                                | United States (Washington, D.C.); edge network worldwide |
| **Render**                                                       | Runs the WorkProof API and background tasks                          | All data passes through it                                                                                                  | [Singapore per render.yaml; OWNER TO CONFIRM]            |
| **Neon (Postgres)**                                              | Main database, and its backups                                       | All records: accounts, companies, customers, jobs, invoices, audit history                                                  | Singapore (AWS ap-southeast-1)                           |
| **Neon (S3-compatible storage)**                                 | Stores evidence photos, documents, thumbnails, generated PDFs        | Evidence files and anything visible in them                                                                                 | Singapore (AWS ap-southeast-1)                           |
| **[Email delivery, e.g. Brevo] (not yet connected)**             | Sends invitations, password resets, approval links, quotes, invoices | Recipient name and email, message content                                                                                   | [REGION]                                                 |
| **[Redis host] (only if a separate background worker is added)** | Short-lived job queue                                                | Record ids and task details; no files                                                                                       | [REGION]                                                 |
| **[Error tracking, e.g. Sentry] (optional, not yet connected)**  | Error reports so we can fix bugs                                     | Technical details of an error; may include a user id and IP address. Secret tokens in links are masked.                     | [REGION]                                                 |
| **Have I Been Pwned (Pwned Passwords)**                          | Checks whether a new password has appeared in known leaks            | Only the first 5 characters of a SHA-1 hash of the password. Neither the password nor the person can be identified from it. | Global (Cloudflare)                                      |

## B. Services a company chooses to connect

These are **off** until a company's admin connects them, with **the company's own
account and keys** (Settings → Integrations). The company has its own contract with
each provider, and the provider processes the data under that contract. WorkProof
only sends the data needed for the feature.

| Service                                                            | Used for                                                 | Data sent                                                                                                 |
| ------------------------------------------------------------------ | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **Notify.lk** or **Twilio** (SMS)                                  | Texting approval links, quotes and invoices to customers | Customer phone number, message text with a secure link                                                    |
| **Meta WhatsApp Business (Cloud API)**                             | The same, by WhatsApp                                    | Customer phone number, message text with a secure link                                                    |
| **Stripe**                                                         | Online invoice payment                                   | Invoice number, amount, currency, customer email; card details go straight to Stripe                      |
| **PayHere**                                                        | Online invoice payment (Sri Lanka)                       | Invoice number, amount, currency, customer name, email, phone, billing address                            |
| **Google Maps Platform (Geocoding API)**                           | Putting customer sites on the map                        | Site address                                                                                              |
| **OpenAI** or **Anthropic** (the AI provider the company connects) | Optional AI suggestions (off by default)                 | The text or photo the user asks the AI feature to look at                                                 |
| **Calendar apps** (Google, Outlook, Apple)                         | Showing a person's own jobs in their calendar            | Job title, time, site address (never site access notes); fetched by the calendar app using a private link |
| **Xero / QuickBooks** (file export only)                           | Importing invoices into accounting                       | Nothing is sent; the company downloads a file and imports it itself                                       |

**[LAWYER TO CONFIRM]** whether the services in table B should be treated as the
company's own processors (as drafted above) or as our subprocessors.

## Changes

| Date     | Change           |
| -------- | ---------------- |
| `[DATE]` | First published. |

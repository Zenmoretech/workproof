# WorkProof Data Processing Agreement (DPA)

> **DRAFT for lawyer and owner review. Not yet in force.**
> Version: `[DATE]`. Written against the Sri Lanka Personal Data Protection Act,
> No. 9 of 2022 (PDPA) and, where it applies, the EU/UK GDPR (Article 28).
> **[LAWYER TO CONFIRM the PDPA terms used: "controller" and "processor", and the
> processor duties under the Act.]**

This DPA is part of the WorkProof [Terms of Service](terms-of-service.md) between
**[OPERATOR LEGAL NAME]** ("Processor", "we") and the Company that subscribes to
WorkProof ("Controller", "you"). If this DPA and the Terms disagree about personal
data, this DPA wins.

## 1. Roles

For Company Data, you are the **controller**: you decide why and how the personal
data is used. We are the **processor**: we process it only to provide WorkProof to
you.

For our own account, billing and security data about your users, we are the
controller, and our [Privacy Policy](privacy-policy.md) applies.

## 2. What we process (Annex 1)

| Item                    | Details                                                                                                                                                                                                                                                                                 |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Purpose                 | Providing WorkProof: job management, scheduling, evidence capture, inspection, customer approval, invoicing, payments, reports, notifications, and the support you ask for                                                                                                              |
| Duration                | The subscription, plus the deletion periods in section 9                                                                                                                                                                                                                                |
| People whose data it is | Your staff and contractors; your customers and their contact people; people at service sites who may appear in evidence photos                                                                                                                                                          |
| Kinds of data           | Names, emails, phone numbers, addresses and site coordinates, job details and notes, checklist answers and signatures, photos and files, device-reported time and location on evidence, invoices and payment status, messages sent to customers, audit history, extra fields you define |
| Special categories      | None expected. **Do not** put health, biometric, religious, financial-account or similar sensitive data in notes, extra fields or photos unless you have a legal basis and have told us.                                                                                                |
| Processing operations   | Storing, organising, displaying, sending (email, SMS, WhatsApp, push alerts), making thumbnails and PDFs, backing up, deleting                                                                                                                                                          |

## 3. Our duties

We will:

1. **Follow your documented instructions.** These Terms, this DPA and your settings
   and actions in the app are your instructions. If we think an instruction breaks
   the law, we will tell you.
2. **Keep it confidential.** Everyone at our company who can access Company Data is
   bound by confidentiality.
3. **Keep it secure** (Annex 2).
4. **Use subprocessors only as section 7 allows.**
5. **Help you answer requests from individuals** (access, correction, deletion,
   objection, export). The app's tools do most of this: customer export and
   anonymise, editing records, and deleting evidence. We will help with anything the
   tools cannot do, at no extra charge for reasonable requests.
6. **Help you** with security, breach notification, data protection impact
   assessments and consultations with authorities, as far as they concern WorkProof.
7. **Delete or return the data** when the subscription ends (section 9).
8. **Show that we comply**: give you the information you reasonably need, and allow
   audits as section 8 describes.

## 4. Your duties

You confirm that:

- you have a lawful basis for the personal data you put in WorkProof, and you have
  given people the privacy notices the law requires;
- where you turn on **location capture** for a job type, your staff have been told
  when and why it is captured. WorkProof asks the device for permission each time
  and never tracks location in the background;
- you set the **location retention** period (Company settings) to what you need;
  the default is 90 days;
- you give staff only the roles they need.

## 5. Keeping companies apart

Each company's data is separated in the database by row-level security rules,
enforced by the database itself and not only by the app. Our automated tests check
that one company can never read or change another's data. Evidence files are stored
privately and shared only through links that expire within minutes.

## 6. Personal data breaches

- We will tell you **without undue delay**, and in any case within **[48] hours**
  of confirming a breach that affects your Company Data **[LAWYER TO CONFIRM; the
  GDPR gives controllers 72 hours to notify the authority]**.
- We will tell you what happened, what data and how many people are likely
  affected, what we are doing about it, and who to contact. We will add details as
  we learn them.
- We will not notify your customers or staff directly unless you ask us to or the
  law requires it.
- Our incident process is in `docs/runbooks/incident-response.md`.

## 7. Subprocessors

- You agree that we may use the subprocessors in [subprocessors.md](subprocessors.md),
  part A.
- We will tell you by email at least **30 days** before adding or replacing one. If
  you object on reasonable data protection grounds and we cannot fix the problem,
  you may end the subscription and get a pro-rata refund of prepaid fees.
- Each subprocessor is bound by a written contract with data protection duties at
  least as strict as this DPA. We remain responsible to you for what they do.
- Services **you** connect in Settings → Integrations (SMS, WhatsApp, Stripe, PayHere,
  Google Maps, AI providers: part B of the list) run under **your own** account and
  contract with the provider. WorkProof sends them only what the feature needs.
  **[LAWYER TO CONFIRM this treatment.]**

## 8. Audits

We will answer reasonable security questionnaires once a year, and share our
security review summary and test results. If the law or an authority requires an
on-site audit, you may carry one out with 30 days' notice, during business hours,
at your cost, under a confidentiality agreement, and without access to other
companies' data.

## 9. When the subscription ends

- The account stays open for **30 days** so the Company can export its data (one file,
  Settings → Company), then closes.
- Company Data is then deleted from the live system **60 days** after closing (all
  records and stored files), unless the Company is on legal hold.
- Backups expire on their normal cycle (at most about **12 months**). Until then
  they are kept secure and used only for disaster recovery. Data is never restored
  from them for any other purpose.
- We keep data longer only where the law requires it (for example invoice records),
  and only for that purpose.
- We will confirm the deletion in writing on request.

## 10. International transfers

Company Data is hosted in **[REGION]**. Where a subprocessor processes it in another
country, we will make sure the transfer is allowed under the PDPA **[LAWYER TO
CONFIRM the PDPA's cross-border transfer conditions]** and, for EU/UK data, use
an adequacy decision or the standard contractual clauses.

---

## Annex 2: Security measures

These measures are in place in the software today (see `docs/security-review.md`):

- **Encryption**: HTTPS (TLS) for all traffic, with strict transport security.
  Database and file storage encrypted at rest by the hosting providers
  **[confirm on the chosen hosts]**. Integration secrets and two-step login secrets
  are encrypted (AES-256-GCM) in the database.
- **Company separation**: database row-level security on every company table; the
  app connects with a database role that cannot bypass it. Checked automatically in
  tests and after every backup restore.
- **Access control**: role-based permissions; two-step login (authenticator app with
  backup codes); passwords hashed with Argon2id and checked against known leaked
  passwords; sessions stored server-side, ended on suspension and on password
  change; failed logins rate-limited.
- **Support access**: our staff need a time-limited grant approved by the company,
  and every grant and use is logged.
- **Evidence integrity**: each file is fingerprinted (SHA-256) on receipt; originals
  are never overwritten; corrections are new records; there is an append-only
  activity history.
- **Web security**: protection against cross-site request forgery, a strict content
  security policy, checks on uploaded file types, size limits, and an optional virus
  scan. Secret tokens are masked in logs. Outgoing alert addresses are limited to
  known push services.
- **Operations**: daily backups with restore checks; monitoring and alerting; an
  incident response runbook; dependency vulnerability checks in CI; production
  secrets kept out of source control.
- **People**: confidentiality agreements for staff and contractors; access to
  production limited to named people **[OWNER TO CONFIRM]**.

# Legal drafts

> **DRAFT — not legal advice.** These documents are first drafts written from what
> the WorkProof software actually does today. A qualified lawyer must review them
> before any real customer signs up (spec §25, "Open decisions before production",
> and the launch checklist: "Privacy notices, Terms, retention and data processing
> documents reviewed").

| File                                                         | What it is                                                                     | Who it is for                           |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------ | --------------------------------------- |
| [privacy-policy.md](privacy-policy.md)                       | What personal data WorkProof collects, why, how long it is kept, and rights    | Everyone who uses WorkProof             |
| [terms-of-service.md](terms-of-service.md)                   | The agreement between the operator and each company that subscribes            | Company owners                          |
| [data-processing-agreement.md](data-processing-agreement.md) | How the operator handles the company's customer and staff data on its behalf   | Company owners (business customers)     |
| [subprocessors.md](subprocessors.md)                         | Outside services that may process data, and when each one is used              | Company owners; published on a web page |
| [retention-schedule.md](retention-schedule.md)               | How long each kind of record is kept, and what the software does automatically | Operator, lawyer, company owners        |
| [pilot-success-metrics.md](pilot-success-metrics.md)         | What "the pilot worked" means and how each number is measured                  | Operator and pilot companies            |
| [pdpa-check.md](pdpa-check.md)                               | Gaps against the PDPA (as amended in 2025) and questions for the lawyer        | Lawyer, owner                           |

## Words in square brackets

Anything in `[SQUARE BRACKETS]` must be filled in by the owner or the lawyer:
the legal name of the operating company, its address, the contact email, the
hosting region, prices, and the governing law. Items marked **[LAWYER TO CONFIRM]**
are points where the draft makes a reasonable guess that needs checking against the
law.

## Laws these drafts were written against

- Sri Lanka **Personal Data Protection Act, No. 9 of 2022** (PDPA), the main law for
  the first market.
- The EU/UK **General Data Protection Regulation** (GDPR), which applies when a
  company using WorkProof serves people in the EU or UK.

Other markets need their own review before launch there.

## Publishing a new version

The app records which version of the Terms and the Privacy Policy each person
accepted, and when (table `legal_acceptances`). When a reviewed version is published:

1. Put the final text on the `/legal/terms` and `/legal/privacy` pages (they show a
   "draft" notice today: `apps/web/src/app/(public)/legal/`).
2. Set `TERMS_VERSION` and `PRIVACY_VERSION` in the API settings to the new date, for
   example `2027-01-15`. New sign-ups will then record that version, and everyone else
   sees a notice in the app asking them to accept it (recorded the same way).
3. For a material change, tell existing users by email at least 30 days before it
   takes effect **[LAWYER TO CONFIRM notice period]**.
4. Update the subprocessor list and email company owners before adding a new
   subprocessor (see the DPA, section 7).

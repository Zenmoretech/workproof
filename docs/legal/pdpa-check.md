# PDPA check, 29 December 2026

> **Not legal advice.** This check was done by the developer to save the lawyer
> time. It compares what WorkProof does today with Sri Lanka's **Personal Data
> Protection Act, No. 9 of 2022** (PDPA), as changed by the **Personal Data
> Protection (Amendment) Act, No. 22 of 2025**. A qualified lawyer must confirm every
> point before real customers sign up.

## 1. The date that matters

According to the Data Protection Authority, Gazette No. 2498/16 (22 July 2026) brings
**sections 2 and 3 and Parts I and III of the PDPA into operation on 1 January
2027**. The amendment removed the old fixed start dates, so the other parts start on
dates the Minister sets by Gazette. **[LAWYER TO CONFIRM which duties apply to
WorkProof from 1 January 2027, and which come later.]**

## 2. What the software already does

| PDPA idea                           | How WorkProof does it today                                                                                                                                      |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lawful processing, proof of consent | Each person's acceptance of the Terms and Privacy Policy is recorded with the version, time and IP address (`legal_acceptances`); new versions are asked again   |
| Purpose limitation                  | Data is used only to run the service; no advertising, no sale of data; AI features are off until a company switches them on                                      |
| Data minimisation                   | Location is captured only when a photo is taken and only when the job type asks for it; no background tracking                                                   |
| Accuracy                            | People edit their own details under Profile; companies edit customer records                                                                                     |
| Storage limitation                  | Automatic clean-up: precise locations after 90 days by default, deleted evidence after 30 days, closed companies after the export window (retention-schedule.md) |
| Security                            | Database-level separation of companies, encryption in transit and at rest, hashed passwords, two-step sign-in, audit history (security-review.md)                |
| Rights of the person                | Company export, customer export, customer anonymisation, account closure with an export window                                                                   |
| Processor duties                    | A Data Processing Agreement for companies (data-processing-agreement.md) and a list of outside services (subprocessors.md)                                       |
| Breach response                     | Steps in docs/runbooks/incident-response.md                                                                                                                      |

## 3. Gaps to close

| #   | Gap                                                                                                                                                                                                                                                                                                                                                                                                                                 | Who                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| 1   | **The live Terms and Privacy pages are empty.** `/legal/terms` and `/legal/privacy` only say the final text will be published, yet sign-up records that the person accepted version `2026-11-01`. People must be told how their data is used before it is collected. Publish the reviewed text (README.md, "Publishing a new version") before real customers sign up.                                                               | Lawyer, then developer |
| 2   | **Who the operator is.** The legal name, registered address, registration number and privacy contact email are still blank.                                                                                                                                                                                                                                                                                                         | Owner                  |
| 3   | **Data Protection Officer.** The amendment reportedly changed section 20: the duty is risk-based, following categories the Authority sets in guidelines, and the officer may be an outside party. Decide whether WorkProof needs one and name them.                                                                                                                                                                                 | Lawyer, owner          |
| 4   | **Reply time for requests.** The amendment reportedly replaces 21 working days with one month, extendable by up to two months with notice. The privacy draft now says this, marked for confirmation.                                                                                                                                                                                                                                | Lawyer                 |
| 5   | **Data stored outside Sri Lanka.** The database and files are in Singapore, and the website is served from the United States. The amended section 26 reportedly requires overseas transfers to meet set conditions and to use an instrument the Authority specifies by directive. Vercel, Render and Neon each offer a data processing agreement; the owner should accept them, and the lawyer should say which instrument applies. | Lawyer, owner          |
| 6   | **Breach notices.** Rules on notifying the Authority were published as drafts. Update incident-response.md with the final time limit and form once the rules are in force.                                                                                                                                                                                                                                                          | Lawyer, developer      |
| 7   | **Minimum age.** The drafts say "[16/18]". Choose one.                                                                                                                                                                                                                                                                                                                                                                              | Lawyer                 |
| 8   | **How long invoices are kept.** The draft says "[7] years" for tax records. Confirm against Sri Lankan tax law.                                                                                                                                                                                                                                                                                                                     | Accountant             |
| 9   | **Email is not connected yet.** Until email sending is set up, WorkProof cannot email people about a data request or a policy change (README.md asks for 30 days' email notice).                                                                                                                                                                                                                                                    | Owner (Brevo account)  |

## 4. Questions for the lawyer

1. Which PDPA duties apply to WorkProof from 1 January 2027, and which later?
2. For company customers' data, is WorkProof a processor (as the drafts assume), with
   the company as controller?
3. Does WorkProof need a Data Protection Officer? Can it be an outside party?
4. What does the amended section 26 require for data held in Singapore and passing
   through the United States? Which transfer instrument should we use?
5. Is one month, plus up to two months, the right reply time for requests?
6. What legal basis fits evidence locations: consent, or the company's legitimate
   interest?
7. Minimum age: 16 or 18?
8. How long must invoices and payment records be kept?
9. Notice period for changes to the Terms (the draft says 30 days).
10. Should services a company connects itself (SMS, WhatsApp, PayHere, AI) count as
    our subprocessors or the company's own?

## Sources

- Data Protection Authority of Sri Lanka, background and commencement:
  https://www.dpa.gov.lk/Background
- ReadMe digital policy tracker, "Personal Data Protection (Amendment) Act No. 22 of
  2025" (a summary, not the Act text):
  https://readme.lk/digital-policy-watch/personal-data-protection-amendment-act-no-22-of-2025/
- The Act and the amendment: parliament.lk (Acts) and dpa.gov.lk. The lawyer should
  work from these official texts, not from the summaries above.

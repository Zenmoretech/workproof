# Integrations: how to switch each one on

Every connection is **off** until a company admin connects it in
**Settings > Integrations**. Secret keys are stored encrypted and never shown
again. If a provider starts failing, the card shows "Problem" with the last
error, and the company's admins get a notification.

Use **Try it / Send test** on the card after connecting.

| Connection         | What it does in WorkProof                                                              | What the company needs                                           |
| ------------------ | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| SMS                | Texts approval links, quotes and invoices to customers whose preferred contact is SMS  | A Notify.lk or Twilio account                                    |
| WhatsApp           | Same, for customers who prefer WhatsApp                                                | A WhatsApp Business (Cloud API) number and one approved template |
| Stripe             | "Pay online" for invoices by card; payments are recorded automatically                 | A Stripe account                                                 |
| PayHere            | "Pay online" for invoices by card or bank (Sri Lanka); recorded automatically          | A PayHere merchant account                                       |
| Payments (generic) | Records payments from any provider that signs messages the WorkProof way               | The provider's signing secret                                    |
| Maps               | Puts new customer sites on the map from their address                                  | A Google Maps API key with the Geocoding API enabled             |
| Calendar           | Lets each person subscribe to their jobs in Google, Outlook or Apple Calendar          | Nothing                                                          |
| AI assistant       | Optional AI drafts and checks; each feature is switched on separately (see docs/ai.md) | An OpenAI or Anthropic API key                                   |
| Accounting         | Downloads issued invoices in the Xero or QuickBooks import layout                      | Nothing (choose Xero or QuickBooks)                              |

Customer texts are sent **in addition to** email, and only when the customer's
record says "Preferred contact: SMS" or "WhatsApp" and has a phone number.
Local numbers (077 123 4567) get the company's country code.

## SMS

- **Notify.lk**: Service = Notify.lk, Account id = your User ID, Sender name =
  your approved sender ID, API key = your API key (Notify.lk dashboard > Settings > API Keys).
- **Twilio**: Service = Twilio, Account id = Account SID (AC...), Sender name =
  your Twilio number in +94... form or a Messaging Service SID (MG...), API key = Auth token.

## WhatsApp (Meta Cloud API)

1. In Meta Business Manager, add a WhatsApp number and create a **permanent
   access token** (System user).
2. Create a message template, category **Utility**, whose body is just `{{1}}`,
   and wait for approval. WorkProof puts its message in `{{1}}`.
3. Connect with: Phone number id, Template name, Template language code (for example `en`), Access token.

## Stripe

1. Stripe Dashboard > Developers > API keys: copy the **Secret key** (`sk_live_...`, or `sk_test_...` to try).
2. Developers > Webhooks > Add endpoint. Use the address shown on the Stripe card in
   WorkProof (`https://<your site>/api/v1/integrations/webhooks/stripe/<company id>`) and select the events
   `checkout.session.completed` and `checkout.session.async_payment_succeeded`.
3. Copy that endpoint's **Signing secret** (`whsec_...`) and connect.

Customers pay on Stripe's own page; card details never reach WorkProof.

## PayHere

1. PayHere > Settings > Domains & Credentials: add your site's domain and copy the
   **Merchant ID** and **Merchant Secret** for it.
2. Connect with Mode = Sandbox to try (sandbox merchant account), then Live.

The notify address is sent with each payment; nothing to set in PayHere.

## Maps

Google Cloud Console: create an API key, enable the **Geocoding API**, and
restrict the key to that API. New sites without a map point get one from their
address; points typed in by hand are kept.

## Calendar

Switch it on. Each person then opens their profile (staff) or
Settings > Notifications (office) and presses **Make my calendar link**.
The link is private and shown once; making a new one stops the old one.
Gate codes and access notes are never put in calendar entries.

## Accounting

Choose Xero or QuickBooks, and optionally the sales account code and tax type
to put on every line (defaults: Xero `200` with "Tax on Sales"/"Tax Exempt";
QuickBooks "Sales" with TAX/NON). Then use **Download file** on the card.

- Xero: Business > Invoices > Import.
- QuickBooks Online: New > Import invoices.

Dates are day/month/year. Void invoices and drafts are left out.

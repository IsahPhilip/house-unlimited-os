# WhatsApp outbound messaging · Phase 7E.1

The inbox supports staff-written, free-form replies for controlled tests. Mock mode simulates provider acceptance locally. Test mode uses the configured Meta test phone number and permits only explicitly allowlisted recipients. Outbound messaging starts disabled. Each enabled mode still enforces staff access, communication preferences, and the 24-hour customer service window.

## Configuration

Keep deployment values in the API environment. The repository’s `.env.example` documents defaults and empty placeholders.

| API variable | Default and purpose |
| --- | --- |
| `WHATSAPP_OUTBOUND_ENABLED` | `false`. Set to `true` for the intended controlled test environment. |
| `WHATSAPP_OUTBOUND_MODE` | `mock`. The other supported value is `test`. |
| `WHATSAPP_AUTOMATION_ENABLED` | `false`. Phase 7E.1 rejects any other setting. |
| `WHATSAPP_GRAPH_API_VERSION` | `v24.0`, the version supported by this integration. |
| `WHATSAPP_TEST_PHONE_NUMBER_ID` | Required for enabled test mode. Use the Meta-provided test phone number ID. It must match `WHATSAPP_PHONE_NUMBER_ID` for the signed inbound webhook. |
| `WHATSAPP_TEST_RECIPIENTS` | Required for enabled test mode. Use a comma-separated list of Meta-approved test recipients in canonical E.164 format. |
| `WHATSAPP_ACCESS_TOKEN` | Required for enabled test mode. Store the Meta test credential in the API environment. |

An enabled outbound configuration requires the existing signed webhook, WABA allowlist, and phone-number allowlist. Use the webhook processor to associate test inbound messages with CRM leads. Verify the test sender ID and recipients in Meta’s dashboard before entering test mode. The application checks the configured IDs and allowlist locally. [Meta Cloud API](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview)

## Schema and migration

Migration `0008_whatsapp_outbound` adds the durable outbox, deduplicated delivery events, append-only communication preference events, and automation pause/handover audit fields. The outbox uses a unique client key and a scoped unique provider ID. Partial indexes serve queued jobs, expired claims, and incremental history. Phase 7D.4’s conversation clock advances when an outbound message is created or its delivery state changes.

With the development database configured for Drizzle, run from the repository root.

```sh
npm run db:migrate --workspace @house-unlimited/database
npm run build:database
npm run start:dev --workspace api
```

Start the web app in a separate shell.

```sh
npm run dev --workspace house-unlimited-crm
```

## Authenticated API

The endpoints use the staff session, the existing CRM lead permissions, and the workspace origin guard for mutations.

| Method and route | Contract |
| --- | --- |
| `GET /whatsapp/conversations/:id/messaging-eligibility?leadId=…` | Returns `eligible`, `reason`, `mode`, and `windowExpiresAt`. |
| `POST /whatsapp/conversations/:id/messages` | Takes `{ leadId, text, idempotencyKey }` and returns HTTP 202 with `{ id, status, mode }`. Send one UUID for each logical reply and reuse it when retrying the same request. |
| `GET /whatsapp/outbound-messages/:id` | Returns the current staff-visible delivery status, attempt count, status timestamps, and safe diagnostics for an authorized lead. |
| `POST /whatsapp/conversations/:id/opt-out` | Takes `{ leadId }` and records an audited opt-out for that customer’s WhatsApp conversation. Returns `{ optedOut, optedOutAt }`. |
| `PATCH /whatsapp/conversations/:id/automation` | Management only. Takes `{ leadId, state, reason }` with state `paused` or `human_handover`. Records the actor, time, and reason. |

The queued response identifies the original record on an identical replay. A conflicting key returns HTTP 409. The same reply with a new key is blocked while an identical reply on the lead is queued, sending, or has uncertain delivery within the last 24 hours. An out-of-scope conversation or lead returns HTTP 404. Recipient, sender, origin, and message type derive from server state. Text is limited to 4,096 characters.

History and its sync feed include `direction`; outbound entries include `origin`, `mode`, and `deliveryStatus`. The history timestamp for a reply is its queue time, so status changes do not move the entry. Unread counts and staff receipts still use inbound messages only. Provider message IDs and webhook event data stay server-side.

## Eligibility and communication preferences

Queueing and dispatch require the existing CRM lead read and update scopes. The selected lead must be attached to the conversation, non-archived, eligible for customer service, and tied to a CRM contact whose phone matches the verified WhatsApp identity. A BSUID-only conversation stays ineligible for sending. In test mode the verified phone must also be on the allowlist.

The service window is based on the most recent genuine inbound customer message visible to the employee for that verified identity and business number. Future timestamps and messages with substantial timestamp skew cannot open a window. Customer-initiated support in this window permits a related service reply. CRM lead existence and past contact provide no marketing consent. Templates and out-of-window replies are reserved for a later phase. [Meta service messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages)

Communication preferences record the action, purpose, source, timestamp, and staff or inbound reference where available. The opt-in schema supports explicit future consent capture. Staff can record an opt-out through the API. Recognized English commands such as **STOP**, **UNSUBSCRIBE**, and **STOP MESSAGING ME** record an opt-out when the inbound sender identity is verified. Ambiguous requests recognized by the parser go to the existing review queue and block sending until reviewed. Ordinary inbound activity leaves existing opt-outs intact. The worker cancels queued replies it finds ineligible.

The global automation flag and per-conversation pause and human handover states are in place. The processor accepts manual staff replies in this phase. Opt-outs are enforced in the shared eligibility checks.

## Dispatch and delivery

- Cron checks the PostgreSQL outbox every 10 seconds. It claims one due job transactionally with `FOR UPDATE SKIP LOCKED`. The claim has a 60-second lease. Provider I/O runs after the transaction closes.
- The worker rechecks the current sender, associated lead, verified recipient, mode, opt-out and service window immediately before calling the provider. A reply that becomes ineligible is marked `cancelled`.
- The provider request has a 10-second timeout. Explicit provider rate-limit rejections can return the row to `queued`, with exponential delay and any longer `Retry-After` value. The limit is three attempts, all within the currently eligible service window. A definitive rejection becomes `failed`. [Meta WhatsApp error codes](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes)
- A valid provider response becomes `accepted`. The signed webhook records `sent`, `delivered`, `read`, or `failed`. A stale event cannot undo a confirmed delivery or read. A timeout, malformed response, or expired claim can become `unknown_delivery`. Such a row stays out of the retry queue.
- Duplicate callbacks are deduplicated by account, phone number, provider ID, status, and event timestamp. Early unmatched events are preserved and reconciled when the provider ID is recorded. When Meta echoes the optional correlation field, its scoped internal UUID can also identify an uncertain test send. This field is correlation data. PostgreSQL coordinates local claims and reconciliation. [Meta send-message reference](https://developers.facebook.com/documentation/business-messaging/whatsapp/reference/whatsapp-business-phone-number/message-api)

## Local verification

Use a loopback PostgreSQL instance with database creation permissions. Set `TEST_DATABASE_URL` in the current shell. The integration tests create and drop disposable databases.

```sh
npm test
npm run test:e2e
npm test --workspace house-unlimited-crm
npm run test:browser --workspace house-unlimited-crm
npm run lint --workspace api
npm run lint --workspace house-unlimited-crm
npm run build
```

1. **Mock mode.** Enable outbound in mock mode and post a signed synthetic inbound message with a current timestamp to the local webhook. Let the processor attach it to a CRM lead. Open the conversation with a user who can edit the lead. Submit a text reply and verify it appears as simulated, first queued and then accepted. Confirm the inbound unread count is unchanged. An automated Chromium workflow covers this path.
2. **Meta test mode.** In a test environment, use your Meta test WABA, its test phone number ID, and a recipient approved in Meta and in the API allowlist. Have that recipient manually initiate the conversation through WhatsApp. Inside the service window, open the associated lead and queue a labelled test reply. Confirm that the test device and signed webhook agree with the inbox status.
3. **Safeguards.** Verify an unlisted recipient, a closed window, and an opted-out customer are ineligible. Queue a mock reply and reassign the lead before the worker claims it to verify cancellation. Check duplicate staff submissions return the existing internal ID.

## Production activation requirements

A future production rollout requires a separate implementation decision, approved production identity and credentials, verified consent and template policies, and operational review of rate limits, status monitoring, retention, and uncertain-delivery handling. The controlled sender in Phase 7E.1 accepts only mock and explicit Meta test configurations.

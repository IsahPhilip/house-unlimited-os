# House Unlimited OS

The npm workspaces contain the Next.js staff CRM, NestJS API, and shared PostgreSQL schema. Install from the repository root with Node.js 24 and `npm ci`. The root lockfile covers all three workspaces.

## Build and verify

- `npm run build` builds the database package before the API, then builds the web app.
- `npm test` runs the API unit tests.
- `npm run test:e2e` builds the API and runs end-to-end tests. Set `TEST_DATABASE_URL` to a local PostgreSQL instance with permission to create databases. The suite creates and drops its own database and applies the checked-in migrations.

For local development, configure the API from the root `.env.example`. Run `npm run build:database`, then start the API with `npm run start:dev --workspace api` and the web app with `npm run dev --workspace house-unlimited-crm` in separate terminals. The API defaults to port 4000 and the web app defaults to port 3000.

## Deployment

Configure the API through the deployment environment and provide the API origin to the web app at build time for its rewrites. Apply migrations with `npm run db:migrate --workspace @house-unlimited/database` before starting the API. Migration `0004_whatsapp_review` adds reviewer metadata and the dismissed status.

Administrators and sales managers can open **WhatsApp Review** to retry, link, or dismiss messages and jump to the unassigned lead list.

Migration `0005_business_operations` adds payment records, construction projects and site reports, and employee records. Staff Access uses the existing Better Auth accounts and roles. Finance records and verifies incoming NGN payments. Construction managers assign supervisors, who can submit reports for their assigned projects. HR manages employee records independently of sign-in accounts, and Reports shows aggregate data for the modules the signed-in user can access.

## WhatsApp conversation rollout

Apply migration `0006_whatsapp_conversations` before starting the updated API. Run these commands from the repository root with the intended database configured for migrations and backfill.

```sh
npm run db:migrate --workspace @house-unlimited/database
npm run build:database
npm run build --workspace api
npm run whatsapp:backfill --workspace api
```

The backfill uses the same direct connection setting as migrations. It prints counts for linked, skipped, and unresolved rows. The `processed` count includes newly linked unresolved rows. Previously processed and dismissed messages retain their status and lead references. Pending messages with an unresolved identity enter the management review queue. Rerunning the command skips linked messages and does not run lead creation.

Each conversation is scoped to the WhatsApp business account and the receiving phone number. When the webhook provides a valid number in the message's `from` field, the message uses the phone conversation. When the number is missing, an explicit Meta business-scoped user ID can identify a separate conversation. Usernames are display metadata. Messages without a reliable sender key are isolated by provider message ID for review.

When building inbox APIs, filter messages through their CRM lead links and the existing lead read scope. An assigned representative sees only messages linked to a non-archived lead they can read, even if the conversation has other messages. Compute previews, last-message timestamps, and unread counts from the same authorized message set. Restrict unlinked messages and the review queue to staff with `whatsapp:review`. Read receipts are keyed to the signed-in staff user and the visible message. CRM lead assignment remains authoritative.

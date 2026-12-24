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

# Web Login Rendering

## Intent

Render the existing login page at `/login` rather than a blank or failed route.

## Findings

The web build cannot resolve the already-declared `better-auth/react` and `lucide-react` packages. The root `layout.tsx` also only exports metadata: it does not import the `Metadata` type, provide the required default root layout, or load `globals.css`.

## Approaches

- **Use the monorepo dependency root and complete the root layout (chosen):** Configure Turbopack to use the monorepo root so it can resolve dependencies hoisted by npm workspaces. Register the existing Tailwind Turbopack CSS loader, import the global stylesheet and `Metadata` type, and add the required `<html>`/`<body>` wrapper. Preserve the current login page and auth flow.
- **Install duplicate web-local dependencies:** This would make the packages visible under `apps/web`, but duplicates the workspace dependency tree and its lockfile.
- **Change or simplify the login page:** This would not supply the required root layout and could remove existing UI or authentication behavior, so it does not fit.

## Scope and constraints

Configure `turbopack.root` and the CSS loader in `apps/web/next.config.ts`, restore the web workspace's already-declared dependencies, and update `apps/web/src/app/layout.tsx`. Do not change auth behavior, login content, or API configuration.

## Acceptance

The web production build succeeds, emits Tailwind utility styles, and `/login` renders with the existing styles and sign-in form.

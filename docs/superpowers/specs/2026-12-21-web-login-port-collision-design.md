# Web Login Port Collision

## Intent

Opening `http://localhost:3000/` should reach the Next.js app and its login flow, not the API's protected root route.

## Current behavior

The root `.env` configures the API to listen on port 3000 and sets `BETTER_AUTH_URL` to that same port. The web app already expects the API on port 4000. The API's global access guard returns `401 Authentication required` for its unmarked root route.

## Approaches

- **Run the API on port 4000 (recommended):** Align the root `.env` and `.env.example` API port and auth base URL with the web app's existing API address. Keep `WEB_ORIGIN` at port 3000. This preserves the intended web/API split.
- **Make the API root public:** This removes the 401 only on the API root; it does not make the login UI appear there.
- **Move the web app to another port:** This works around the collision but contradicts the web app's existing port-3000 origin and needs more configuration changes.

## Scope and constraints

Update only the root `.env` and `.env.example` values for `PORT` and `BETTER_AUTH_URL`. Do not change auth guards, expose the API root, or alter secrets. The API must be restarted after applying the config because environment changes do not affect a running process.

## Acceptance

With the API restarted on port 4000 and the web app on port 3000, opening `http://localhost:3000/` reaches the web login flow; the API remains reachable at port 4000.

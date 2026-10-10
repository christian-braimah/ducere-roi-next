# Ducere ROI dashboard

A marketing performance dashboard for Ducere Wealth, run by Grayjoy Digital. It pulls leads, website, advertising, email, social and webinar numbers into one place and shows them per month, quarter or year.

Everyone who signs in works in **one shared workspace** (a single Firestore project document, chosen with `DEFAULT_PROJECT_ID`). Users don't create their own projects.

## Pages

All pages except `/login` require sign-in (`src/components/RequireAuth.tsx` sends signed-out users to `/login`).

| Page | Path | What it shows |
| --- | --- | --- |
| Overview | `/` | Month, quarter, year or all-time view. Enter a month's costs (investment, LinkedIn and Google Ads spend), then close, unlock or restate the month. Also shows the lead funnel ("From lead to client"), an AI-written overview (Gemini, with a plain template when Gemini isn't available), a quarter-on-quarter comparison of all metrics, and GA4/HubSpot source badges. |
| Leads | `/leads` | The month's leads from HubSpot. Mark each lead's outcome (saved in Firestore). Add a lead, which creates the contact in HubSpot. Shows earlier leads still in progress, the month's costs, and a read-only Ducere Portal ("Warehouse") status. |
| Alerts | `/alerts` | Things that need attention: leads awaiting review or needing an update, a month ready to close or overdue, missing costs, incomplete Google Ads data, an out-of-date LinkedIn import, a failing connection. Worked out on each request; nothing is stored. |
| Website | `/website` | GA4: user growth, traffic by channel, top pages, blog performance, users by city. HubSpot: contact form submissions. Hover cards for ducerewealth.com links (`/api/link-preview`, limited to that domain). |
| Social | `/social` | LinkedIn Page Analytics, from `.xls`/`.xlsx` exports you upload. There is no LinkedIn API connection. |
| Email | `/email` | HubSpot email performance, from the email dashboard `.csv` export you upload. |
| Webinars | `/webinars` | Webinar videos from the Webflow CMS, with Zoom attendance counts. No attendee names or emails are returned. |
| Advertising | `/ads` | Google Ads from the BigQuery Data Transfer export (performance, trends, campaigns, search terms), plus GA4 sessions by campaign. |

## Tech stack

- Next.js 16 (App Router, Turbopack), React 19, TypeScript
- TanStack Query v5 for data fetching and caching in the browser
- Tailwind CSS 4, shadcn/ui on Base UI, Recharts, Sonner (toasts), next-themes
- Firebase Auth (email and password) in the browser; Firebase Admin SDK on the server
- Firestore as the database
- `@google-analytics/data` (GA4), `@google-cloud/bigquery` (Google Ads), axios (HubSpot, Zoom, Webflow), Gemini over REST
- zod for input validation, SheetJS `xlsx` for the LinkedIn imports, date-fns
- Tests use Node's built-in test runner (`node --test`) on TypeScript files directly

## Architecture

- **Pages** live in `src/app/(protected)/…` and render client components from `src/screens/`. They fetch data with TanStack Query hooks (`src/hooks/`, `src/services/`). Query defaults are in `src/app/providers.tsx`: data is fresh for 60 seconds, kept for 10 minutes, refetched on window focus, retried once.
- **API routes** live in `src/app/api/` and run on the server. Each is wrapped in `withApi` (`src/lib/server/withApi.ts`).
- **Auth.** The browser signs in with Firebase Auth and sends the Firebase ID token as `Authorization: Bearer <token>` (`src/lib/authFetch.ts`; on a 401 it refreshes the token once and retries). The server checks it with the Admin SDK (`src/lib/server/auth.ts`). Only `/api/health` is open.
- **Workspace access.** `requireProjectAccess` (`src/lib/server/projectOwnership.ts`) lets every signed-in user into the shared workspace. Any other project is limited to its owner.
- **The browser never talks to Firestore directly.** It only uses Firebase Auth. All reads and writes go through the API with the Admin SDK.
- Server code is under `src/lib/server/`, one folder per source (`hubspot/`, `google-analytics/`, `google-ads/`, `zoom/`, `webflow/`, `aiOverview/`, …). Environment variables are read in `src/lib/server/env.ts`.

```mermaid
flowchart LR
  B[Browser: Next.js pages + TanStack Query] -- Firebase ID token --> A[Next.js API routes /api]
  B -- sign in --> FA[Firebase Auth]
  A -- verify token --> FA
  A --> FS[(Firestore)]
  A --> HS[HubSpot]
  A --> GA[GA4 Data API]
  A --> BQ[BigQuery: Google Ads export]
  A --> Z[Zoom]
  A --> W[Webflow CMS]
  A --> G[Gemini]
  U[LinkedIn .xls / HubSpot email .csv uploads] --> B
```

### Firestore layout

```
projects/{projectId}            name, description, ownerId   (the shared workspace is one of these)
  periods/{periodId}            month status (open or closed, unlock and restate history)
  costs/{costId}
  returns/{returnId}
  sourceMappings/{mappingId}
  aiOverviews/{id}              generated AI overviews
  overviewNotes/{year}          notes passed to the AI overview
  linkedinImports/{kind}        parsed LinkedIn uploads
  emailImports/hubspot          parsed HubSpot email upload
leadOutcomes/{hubspotContactId} lead status set on the Leads page
integrations/{uid}              a user's own GA4 property (only used when GA4_PROPERTY_ID is unset)
users/{uid}                     profile written by /api/auth/me (not called by the app today)
```

### External sources

| Source | How | Configured by |
| --- | --- | --- |
| HubSpot | Private app token, REST API | `HUBSPOT_SERVICE_KEY` |
| GA4 | Data API with the service account | `GA4_PROPERTY_ID` (the service account needs Viewer on the property) |
| Google Ads | BigQuery tables from the Google Ads Data Transfer | `GOOGLE_ADS_BIGQUERY_DATASET_ID`, `GOOGLE_ADS_BIGQUERY_PROJECT_ID` |
| Zoom | Server-to-Server OAuth app | `ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET` |
| Webflow | CMS API token (Videos collection) | `WEBFLOW_API_TOKEN` |
| Gemini | `generativelanguage.googleapis.com` REST | `GEMINI_API_KEY`, `GEMINI_MODEL` |
| LinkedIn | Manual `.xls`/`.xlsx` upload on the Social page | — |
| HubSpot email | Manual `.csv` upload on the Email page | — |

## Local setup

1. Use Node 22 (`.nvmrc`; `package.json` requires `>=22.6`, which the test runner needs). With nvm: `nvm use`.
2. Install: `npm ci`
3. Copy the example env file and fill it in: `cp .env.example .env.local`. See [Environment variables](#environment-variables).
4. Server credentials. Either:
   - put a service account JSON key at `./secrets/service-account.json` and keep `GOOGLE_APPLICATION_CREDENTIALS=./secrets/service-account.json`, or
   - set `FIREBASE_SERVICE_ACCOUNT_KEY` to the base64 of the key (`base64 -w0 key.json`).

   The service account needs Firestore and Firebase Auth access, BigQuery read on the Google Ads dataset, and Viewer on the GA4 property. `secrets/` and `.env*.local` are gitignored. Never commit either.
5. Run `npm run dev` and open http://localhost:3000.

The build downloads the Google fonts (Commissioner, Geist Mono) through `next/font`, so `npm run build` needs internet access.

## Environment variables

`.env.example` lists them all. Server variables are read in `src/lib/server/env.ts` (plus `googleCredentials.ts` and the HubSpot form settings). `NEXT_PUBLIC_*` variables are built into the browser bundle, so changing them needs a new build.

### Browser (`NEXT_PUBLIC_*`)

| Variable | Required | What it does / what breaks without it |
| --- | --- | --- |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Yes | Firebase web config. If any of the four is missing, the app uses a placeholder config and **nobody can sign in**. |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Yes | As above. |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Yes | As above. Must be the same Firebase project as `FIREBASE_PROJECT_ID`. |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Yes | As above. |
| `NEXT_PUBLIC_API_BASE_URL` | No | Base URL for API calls. Leave empty to use the same origin (normal on Vercel and locally). |

### Server: required

| Variable | What it does / what breaks without it |
| --- | --- |
| `FIREBASE_PROJECT_ID` | Firebase/GCP project for the Admin SDK. `next build` fails without it ("Missing required environment variable: FIREBASE_PROJECT_ID"). |
| `FIREBASE_SERVICE_ACCOUNT_KEY` | Base64 service account JSON. Required on Vercel. Without it (and without `GOOGLE_APPLICATION_CREDENTIALS`) every API call that touches Firestore, Auth, GA4 or BigQuery fails. |
| `GOOGLE_APPLICATION_CREDENTIALS` | Local alternative: path to the key file. Ignored if the file doesn't exist. Don't set it on Vercel. |
| `DEFAULT_PROJECT_ID` | Firestore id of the shared workspace (`projects/{id}`). Not enforced by `env.ts`, but the shared-workspace setup depends on it. If unset, the app falls back to the old model where each user only sees projects they own. If set to an id with no document, users see "Create a project…" and creating one fails. |

### Server: optional (a feature is off or shows an error without them)

| Variable | What it does / what breaks without it |
| --- | --- |
| `GA4_PROPERTY_ID` | The shared GA4 property, **numbers only** (e.g. `123456789`, not `properties/123456789`). If unset, each user must connect their own property, and the Website page, GA parts of Overview and Advertising, alerts and AI overview report "Google Analytics is not connected". |
| `HUBSPOT_SERVICE_KEY` | HubSpot private app token. Without it, leads, the funnel, Add lead and contact form numbers fail with "HubSpot is not configured". |
| `HUBSPOT_CONTACT_FORM_GUID` | The website contact form, for the Website page's submissions chart. If unset, the form is found by name. |
| `HUBSPOT_CONTACT_FORM_NAME` | Form name used when the GUID is unset. Default "Website Contact Us Form". |
| `GOOGLE_ADS_BIGQUERY_DATASET_ID` | BigQuery dataset with the Google Ads export. Without it the Advertising page shows "Google Ads is not configured". |
| `GOOGLE_ADS_BIGQUERY_PROJECT_ID` | GCP project holding that dataset. Defaults to `FIREBASE_PROJECT_ID`. |
| `GEMINI_API_KEY` | Gemini key for the AI overview. Without it the overview uses the plain template. |
| `GEMINI_MODEL` | Gemini model. Default in code: `gemini-flash-latest`. |
| `ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET` | Zoom Server-to-Server OAuth. Without them Zoom attendance fails with "Zoom is not configured". |
| `WEBFLOW_API_TOKEN` | Webflow CMS token. Without it the Webinars list fails with "Webflow is not configured". |
| `CEO_EMAILS` | Comma-separated emails that get the `ceo` role in `users/{uid}`. Only `/api/auth/me` uses this, and the app doesn't call it; it has **no effect on access** today. |
| `NODE_ENV` | Set by Next.js. Outside `production`, API errors include stack traces and the CSP allows dev tooling. |
| `FRONTEND_URL` | Read by `env.ts` but not used anywhere. |
| `ZOOM_SECRET_TOKEN` | In `.env.example` but not read by the code. |

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 3000 |
| `npm run build` | Production build (needs `FIREBASE_PROJECT_ID` and internet access for fonts) |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit tests in `test/` with Node's test runner (`--experimental-strip-types`, no build step) |

There is no CI workflow yet. Run lint, typecheck, tests and build before merging. Dependabot opens weekly npm update PRs (`.github/dependabot.yml`).

## Deployment (Vercel)

- Vercel builds with `npm run build`. No `vercel.json` is needed.
- Set the env vars in **Project → Settings → Environment Variables**, for **Production** and for **Preview**. At minimum: the four `NEXT_PUBLIC_FIREBASE_*`, `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_KEY`, `DEFAULT_PROJECT_ID` and `GA4_PROPERTY_ID`, plus the keys for each source you use. Don't set `GOOGLE_APPLICATION_CREDENTIALS` there.
- **Redeploy after changing env vars.** Vercel only applies them to new deployments, and `NEXT_PUBLIC_*` values are built into the bundle.
- Preview deployments sit behind Vercel Authentication (a Vercel project setting, not in this repo), so only team members can open them.
- Add each deployment's domain to Firebase **Authentication → Settings → Authorized domains** if sign-in there fails.
- `GET /api/health` returns `{ status, uptime }` without auth, for uptime checks.

## Adding a user

There is no sign-up page and no password reset page. The login page tells users to ask Grayjoy Digital for a reset link.

1. Firebase console → **Authentication → Users → Add user**: enter their email and a temporary password.
2. Send them the URL and password, or send a password reset email from the console.
3. They see the shared workspace as soon as they sign in. Every signed-in user has the same access.

Make sure **email sign-up is disabled** in Firebase (Authentication → Settings → User actions). Otherwise anyone with the public Firebase API key could create an account through the Firebase API and see the workspace.

Planned: role-based access, limited to `ducerewealth.com` and `grayjoy` domain accounts.

## Security notes

- **Auth on every API route** except `/api/health`. Unknown `/api/*` paths return a JSON 404.
- **Error handling** (`withApi`): only messages from our own `AppError` reach the client. Unexpected errors return `Internal server error (ref abc12345)` and the server logs `[api error abc12345] METHOD /path` with the details, so a user's reference id can be matched to the log line. Stack traces are only included outside production.
- **Headers** (`next.config.ts`): `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security` (2 years, includeSubDomains), `X-Frame-Options: DENY`, a `Permissions-Policy` that turns off camera, microphone, geolocation, payment, USB and browsing topics, and no `X-Powered-By`.
- **CSP is report-only.** It's sent as `Content-Security-Policy-Report-Only`, so browsers log violations in the console but block nothing. It allows `'self'`, inline scripts and styles, Firebase Auth endpoints, the API origin, and images from the Ducere website and its Webflow CDN; frames and plugins are blocked. To enforce it, change the header key in `next.config.ts` to `Content-Security-Policy`, deploy to a preview, click through every page with the console open, and fix any violations before production.
- Secrets are server-only. Only `NEXT_PUBLIC_*` values reach the browser, and the Firebase web config is meant to be public.

## Known limitations and roadmap

- **Access control**: any account in the Firebase project can use the workspace. Role-based access with ducerewealth/grayjoy domain checks is planned.
- **GA connect endpoint**: `POST /api/integrations/google-analytics/connect` still lets a signed-in user check any GA4 property against the shared service account. It isn't needed once `GA4_PROPERTY_ID` is set and should be removed or restricted.
- **Leftovers from the multi-project model**: the "Create a project" UI still appears when the workspace isn't found, and `/api/dashboard/summary` and `/api/dashboard/trends` are owner-based and unused.
- **CI and tests**: no CI pipeline; add one that runs lint, typecheck, tests and build. Tests cover server logic, not pages.
- **Modularity**: some screens and services are large and should be split up.
- **CSP**: move from report-only to enforced (see above).
- **Caching**: the only server caches are in each instance's memory (e.g. link previews, Google Ads table discovery), so Vercel instances don't share them and most requests go to the upstream APIs. A shared cache (e.g. Redis/KV) would cut API calls and speed pages up.
- **Monitoring**: errors only go to Vercel logs. Add error monitoring (e.g. Sentry free tier).
- **Backups**: set up scheduled Firestore exports or point-in-time recovery.

## Troubleshooting

- **Pages say "Create a project…", or creating one fails with "Everyone works in the shared Ducere workspace…"**: the workspace wasn't found. `DEFAULT_PROJECT_ID` is wrong, or points to a different Firebase project than `FIREBASE_PROJECT_ID`. Check that `projects/{DEFAULT_PROJECT_ID}` exists in Firestore, fix the value and redeploy.
- **Build fails with "Missing required environment variable: FIREBASE_PROJECT_ID"**: set it (in Vercel, for that environment) and rebuild. Font download errors during build mean the build machine has no internet access.
- **"Google Analytics is not connected yet…"**: `GA4_PROPERTY_ID` is unset or not in that environment. If it's set but GA calls fail, check it's digits only and that the service account has Viewer on the property.
- **401 "Missing bearer token" / "Invalid or expired token"**: sign out and back in. If it keeps happening, the browser and server are on different Firebase projects (`NEXT_PUBLIC_FIREBASE_PROJECT_ID` vs `FIREBASE_PROJECT_ID`) or the service account key is wrong.
- **Sign-in fails everywhere**: one of the `NEXT_PUBLIC_FIREBASE_*` values is missing, or was added without a redeploy. On a new domain, add it to Firebase's authorized domains.
- **"X is not configured (missing …)"**: the named env var isn't set for that environment.
- **"Internal server error (ref …)"**: search the Vercel logs for `[api error <ref>]`.

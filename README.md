<p align="center">
  <img src="public/logo.png" alt="BriefReady logo" width="96">
</p>

<h1 align="center">BriefReady</h1>

<p align="center">
  <strong>Turn vague client requests into signed-off, build-ready specs.</strong>
</p>

<p align="center">
  <a href="https://briefreadygo.cv">Live app</a> ·
  <a href="#features">Features</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="android/README.md">Android app</a>
</p>

---

BriefReady is a workspace for freelancers, agencies and in-house teams. Paste what a client sent you and it sorts every requirement into **Confirmed**, **Unclear** or **Missing**, each linked to the client's exact words. A clarification agent then emails the client the open questions, reads the answers and updates the brief round after round until the client signs off. The confirmed brief becomes a priced proposal and an export your team can build from.

BriefReady never invents requirements: anything it cannot back with a quote from the client stays marked as unclear, and gaps in the brief read "To be confirmed".

The product is live at **[briefreadygo.cv](https://briefreadygo.cv)** on the web, with a native Android app on the same accounts and projects.

## Contents

- [How it works](#how-it-works)
- [Features](#features)
- [Screenshots](#screenshots)
- [Architecture](#architecture)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Testing](#testing)
- [Deployment](#deployment)
- [Security and privacy](#security-and-privacy)
- [Project structure](#project-structure)
- [Roadmap](#roadmap)
- [Team](#team)

## How it works

| Stage | What you do | What you get |
|---|---|---|
| **1. Request** | Paste a client message (up to 15,000 characters) or load the bakery sample | The source text, kept exactly as written |
| **2. Review** | Check each requirement | Confirmed, Unclear or Missing, each with the quote it came from |
| **3. Questions** | Send the gaps to the client | Questions ranked by their effect on scope, cost and timeline, drafted into an email |
| **4. Brief** | Edit and confirm the plan | An 11-section brief, a deliverables checklist, user stories, test cases and a priced proposal |
| **5. Share** | Hand it off | A client review link for answers and sign-off, plus Markdown, Word, PDF and SRS exports |

The clarification agent can run stages 3 to 5 for you, at the level of autonomy you choose.

## Features

### Evidence-linked analysis
- A requirement is Confirmed only when it quotes the client's text word for word. The server checks every quote and downgrades any it cannot find.
- Vague words such as "modern" or "quickly" and undecided items become questions, each with a short reason it matters.
- Works with Gemini or any OpenAI-compatible model. If no model is configured or the provider is down, a clearly labelled rule-based analyzer keeps the app usable.

### Clarification agent
- Runs the back-and-forth on the server: drafts the questions, emails the client the review link, watches for answers, proposes brief updates backed by the client's words and asks for sign-off.
- Four autonomy levels, from observe-only to a full loop. The first email, the sign-off request and brief changes wait for your approval unless you switch on full autonomy.
- Guardrails: allowed recipients, send hours, a daily email cap, per-run limits on steps, tokens and cost, and a server-wide kill switch.
- Every step is written to an append-only activity log, downloadable as CSV.

### Proposal engine
- Turns the confirmed brief into a branded proposal with your rate, currency, tax and payment terms.
- Explainable estimates: client wording maps to modules and hour ranges, which you can override.
- Only confirmed scope is priced. Nothing reaches the client until you approve it, and later scope changes become priced change orders.

### Client hand-off
- A review link where the client answers, comments and signs off without an account. Links expire after 14 days by default.
- Seven email templates with a choice of tone, sent from the app.
- Exports to Markdown, plain text, Word and PDF, including a 15-section SRS, user stories, test cases and a build checklist.

### Email on our own domain
- Every email goes out from the verified domain `briefreadygo.cv` through Resend: account emails (verification, password reset), client emails you send, and agent emails.
- Client emails are sent under your name, for example `"Dana Ray via BriefReady" <agent@briefreadygo.cv>`, with Reply-To set to your own address, so replies land in your inbox.
- An idempotency key blocks double sends, each email is capped at 10 recipients, and names and addresses are stripped of line breaks before they reach a header.

### Android app
- Native Kotlin and Jetpack Compose (Material 3), signed in to the same account as the web.
- Capture a request from the share sheet in Gmail, WhatsApp or Slack, review it, answer questions, email the client and follow the agent.
- Background checks notify you when a client answers, signs off or requests changes. See [android/README.md](android/README.md).

### Accounts and workspace
- Works signed out, with projects kept in the browser. Sign in with email and password, Google or a one-time code to sync across devices.
- Chat and voice assistant, command palette, project history with undo, and light and dark themes.
- Download all your data or delete your account at any time.

## Screenshots

All screenshots use the built-in bakery sample.

| Request | Review |
|---|---|
| ![Paste a client request](docs/screenshots/request.png) | ![Confirmed, unclear and missing counts](docs/screenshots/review.png) |
| **Requirements with evidence** | **Ranked questions** |
| ![Requirement linked to the client's exact words](docs/screenshots/requirements.png) | ![Questions ranked by impact](docs/screenshots/questions.png) |
| **Email to the client** | **Brief** |
| ![Email draft with templates and tone](docs/screenshots/email.png) | ![11-section brief](docs/screenshots/brief.png) |
| **Proposal** | **Share and export** |
| ![Priced proposal from the confirmed brief](docs/screenshots/proposal.png) | ![Review link and exports](docs/screenshots/share.png) |

<p align="center">
  <img src="docs/screenshots/android-new.png" alt="Android: new request" width="220">
  <img src="docs/screenshots/android-review.png" alt="Android: review" width="220">
  <img src="docs/screenshots/android-questions.png" alt="Android: questions" width="220">
</p>

## Architecture

```text
Web browser / Android app
        │
        ▼
Vercel (briefreadygo.cv): Next.js pages
        │  /api/* forwarded with a shared secret (single origin, no CORS)
        ▼
Render: the same Next.js build, serving the API only
        ├─ Analysis: Gemini or OpenAI-compatible model, rule-based fallback
        ├─ Verification: Zod schemas and exact-quote evidence checks
        ├─ Agent runner: state machine, approval gates, budgets
        ├─ MongoDB Atlas: accounts, projects, review links, agent runs
        ├─ Redis (Render Key Value): rate limits shared across instances
        └─ Resend: all outgoing email from briefreadygo.cv
```

One build plays both roles, chosen by environment: `BACKEND_URL` makes it the frontend and `FRONTEND_URL` makes it the backend. With neither set, a single server does everything, which is how local development works. The database runs in Mumbai and the backend and frontend in Singapore, close to users in India.

### Tech stack

| Area | Tools |
|---|---|
| Web | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, lucide-react |
| Validation | Zod |
| Data and auth | MongoDB, Better Auth, Supabase (one-time codes), Redis (ioredis) |
| Models | Gemini REST API with fallback and retries, or any OpenAI-compatible API; Gemini Live for voice |
| Email | Resend |
| Android | Kotlin, Jetpack Compose, Material 3, WorkManager, OkHttp, kotlinx.serialization |
| Quality | Vitest, ESLint, GitHub Actions |

## Getting started

### Prerequisites

- Node.js 22 and npm
- Optional: Docker, for MongoDB and Redis
- Optional: Android Studio and JDK 17 or newer, for the Android app

### Run the web app

```bash
git clone <repository-url>
cd BriefReady
npm install --legacy-peer-deps
cp .env.example .env.local   # every value is optional for local development
npm run dev                  # http://localhost:3000
```

Without a model key the rule-based analyzer runs, so the whole flow works offline.

### Run with Docker

```bash
cp .env.example .env   # set RATE_LIMIT_HMAC_SECRET and BETTER_AUTH_SECRET (openssl rand -hex 32)
docker compose up --build                                                  # app, Redis and MongoDB
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build  # with hot reload
```

### Production build

The app builds as a standalone server:

```bash
npm run build
cp -r public .next/standalone/ && cp -r .next/static .next/standalone/.next/
NODE_ENV=production node .next/standalone/server.js
```

### Android app

```bash
cd android
./gradlew assembleDebug    # app/build/outputs/apk/debug/app-debug.apk
./gradlew :core:test
```

The app talks to `https://briefreadygo.cv` by default. See [android/README.md](android/README.md) for pointing it at a local server and for release builds.

## Configuration

All settings are environment variables, documented in [`.env.example`](.env.example). The main groups:

| Feature | Variables |
|---|---|
| Analysis | `GEMINI_API_KEY` or `OPENAI_API_KEY` (plus optional base URL and model) |
| Accounts | `MONGODB_URI`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` |
| Google sign-in | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| Email | `RESEND_API_KEY`, `EMAIL_FROM` |
| Clarification agent | `AGENT_ENABLED` and the `AGENT_MAX_*` budget limits |
| Rate limits | `RATE_LIMIT_HMAC_SECRET`, `REDIS_URL` |
| Split deployment | `BACKEND_URL`, `FRONTEND_URL`, `PROXY_SHARED_SECRET` |

In production the server refuses to start without the secrets it needs: always `RATE_LIMIT_HMAC_SECRET`, and `BETTER_AUTH_SECRET` whenever `MONGODB_URI` is set.

## Testing

```bash
npm test            # Vitest unit and integration suites
npm run lint
npx tsc --noEmit
```

The suites cover the analysis validator and fallback, evidence checks, the agent state machine, policy and budgets (including an end-to-end run in dry-run mode), the proposal estimator and change orders, email sending, rate limits and the mobile API. GitHub Actions runs lint, type checks, tests and the production build on every push, and Render deploys only after they pass.

## Deployment

| Host | Role | Key variables |
|---|---|---|
| Vercel | Serves `briefreadygo.cv` and forwards `/api/*` to Render | `BACKEND_URL`, `PROXY_SHARED_SECRET`, `NEXT_PUBLIC_APP_URL` |
| Render | Answers `/api/*` only with the shared secret; `/api/health` is open | `FRONTEND_URL`, `PROXY_SHARED_SECRET`, database, model, Google and Resend values |

1. Create a MongoDB Atlas cluster and allow Render's outbound IP addresses.
2. In Render, choose **New > Blueprint** and select this repository. [`render.yaml`](render.yaml) defines the web service and the Key Value store.
3. Import the repository into Vercel, set `BACKEND_URL` to the Render URL and copy `PROXY_SHARED_SECRET` from Render.
4. Verify the sending domain in Resend with its DNS records and set `EMAIL_FROM`.
5. Follow the checklist in [docs/plans/deployment-render.md](docs/plans/deployment-render.md).

## Security and privacy

- **Signed out:** projects stay in the browser and the server keeps nothing after an analysis.
- **Signed in:** projects sync to MongoDB under your user ID. You can export everything or delete your account.
- **Secrets stay on the server**, and the backend cannot be reached without the proxy secret.
- **Rate limits:** sliding-window limits per endpoint, a cap on concurrent analyses, request size limits and a daily model budget with a kill switch. Client IP addresses are stored only as HMAC hashes and project text is never logged.
- **Email:** sent only from the verified domain, with duplicate-send protection and header sanitizing. Gmail sending (send-only scope, AES-256-GCM encrypted tokens) stays off until Google completes verification.
- **Headers:** CSP, HSTS and other security headers are set in [`next.config.ts`](next.config.ts).
- **Health:** `GET /api/health` returns `ok` or `degraded`; details need an `X-Health-Token` header.
- **Incident response:** see [docs/SECURITY_INCIDENT_RESPONSE.md](docs/SECURITY_INCIDENT_RESPONSE.md).

## Project structure

```text
.
├── src/
│   ├── app/            # Pages (landing, workspace, review, account, legal) and /api routes
│   ├── components/     # Workspace stages, agent panel, proposal, evidence, email, export
│   ├── lib/
│   │   ├── analysis/   # Model orchestration, prompts, validator, rule-based fallback
│   │   ├── agent/      # State machine, policy, budgets, runner and tools
│   │   ├── proposal/   # Estimator, proposal document, change orders
│   │   ├── email/      # Resend sending, templates, Gmail integration
│   │   ├── security/   # Rate limiting, token encryption
│   │   └── ...         # Accounts, projects, review links, mobile API, voice
│   └── proxy.ts        # Frontend to backend forwarding
├── android/            # Native Android app (app/ and a plain-Kotlin core/)
├── docs/               # Agent, proposal and deployment notes, screenshots
├── render.yaml         # Render blueprint
└── vercel.json         # Vercel settings
```

Further reading: [clarification agent](docs/agent-mvp.md) · [proposal engine](docs/proposal-engine.md).

## Roadmap

- Read client replies directly from email
- Import PDFs and chat exports
- Requests written in Indian languages
- Project templates and team reviews
- Play Store release of the Android app

## Team

Built by **Team ASTRANOVA** for CodeAstra India 2026.

| Name | Role |
|---|---|
| Souvik Dey | Team lead, full-stack |
| Sounak Sarkar | Analysis engine |
| Deepsikha Pani | Frontend and UX |

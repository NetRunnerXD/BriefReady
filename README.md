# BriefReady

**Turn vague client requests into build-ready specs.**

BriefReady is for freelancers, agencies and in-house teams. Paste what a client sent you, and it shows which requirements are confirmed, which are unclear and which are missing, each linked to the exact words in the client's text. It then helps you ask the right questions, get the client to sign off, and export a brief your team can build from. It never invents requirements or passes guesses off as facts.

**Live:** https://brief-ready-sooty.vercel.app

---

## How it works

| Stage | What you do | What you get |
|---|---|---|
| **1. Request** | Paste a client request (up to 15,000 characters) or load the built-in bakery sample | The source text, kept unchanged |
| **2. Review** | Check each requirement | Confirmed / Unclear / Missing, each with the exact quote it came from. Click one to highlight it in the source |
| **3. Questions** | Send the gaps to the client | Ranked questions (High / Medium / Low), each with why it matters. Recorded answers suggest requirement updates that you approve one by one |
| **4. Brief** | Edit the plan | An 11-section brief ("To be confirmed" where unknown), a deliverables checklist, user stories and test cases |
| **5. Share** | Hand it off | A client review link, an email draft, and Markdown, Word or PDF export, including a 15-section SRS |

Available on every stage: the chat and voice assistant, the command palette, and history with undo.

## Screenshots

All taken on the live site with the built-in bakery sample.

| Request | Review |
|---|---|
| ![Paste a client request](docs/screenshots/request.png) | ![Confirmed, unclear and missing counts](docs/screenshots/review.png) |
| **Requirements with evidence** | **Ranked questions** |
| ![Requirement linked to the client's exact words](docs/screenshots/requirements.png) | ![Questions ranked by impact](docs/screenshots/questions.png) |
| **Email to the client** | **Brief** |
| ![Email draft with templates and tone](docs/screenshots/email.png) | ![11-section brief](docs/screenshots/brief.png) |
| **Deliverables checklist** | **Share and export** |
| ![Confirmed vs needs-clarification deliverables](docs/screenshots/checklist.png) | ![Review link and Markdown, Word, PDF export](docs/screenshots/share.png) |

<p align="center"><img src="docs/screenshots/mobile-review.png" alt="Review stage on mobile" width="280"></p>

## Features

- **Evidence-linked requirements:** a requirement is marked Confirmed only if it quotes the client's text word for word. The server checks every quote and marks any it can't find as Unclear.
- **Ranked clarifying questions:** vague words ("modern", "quickly") and missing decisions become questions the client can answer, each ranked by its impact on scope, cost or timeline.
- **Client review links:** the client answers, comments and approves without an account. Links expire after 14 days by default, and only their creator can update or revoke them.
- **Email to the client:** 7 grounded templates with a choice of tone. Copy the draft, or send it through Gmail when signed in, after a confirmation step.
- **Brief with provenance:** every field shows whether it came from the AI, the rule-based analyzer or your own edit, so your edits are never shown as the client's words.
- **Exports:** Markdown, plain text, Word and PDF, including a 15-section SRS.
- **Optional accounts** (email and password, or Google): projects sync across devices, and you can download all your data or delete your account.
- **Works without an AI key:** a rule-based analyzer takes over, and the summary says which mode produced the result and why.
- **Android app:** capture a client request from the share sheet, answer questions and track replies and sign-off from your phone. See [android/README.md](android/README.md).

---

## Architecture

```text
Browser
  │
  ▼
Vercel: Next.js pages ── src/proxy.ts forwards /api/* with a shared secret ──┐
                                                                             ▼
                                               Render: the same Next.js build, API only
                                                 ├─ AI: Gemini or any OpenAI-compatible API
                                                 │      (rule-based fallback when unavailable)
                                                 ├─ Zod schema + exact-quote check on every result
                                                 ├─ MongoDB: Better Auth accounts, synced projects, review links
                                                 ├─ Redis (Render Key Value): shared rate limiting
                                                 └─ Gmail API (send-only scope), Resend for auth emails
```

One build plays both roles, chosen by env vars: `BACKEND_URL` makes it the frontend, `FRONTEND_URL` makes it the backend. With neither set, one server does everything, as in local development.

### Tech stack

- **App:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, `lucide-react`
- **Validation:** Zod
- **Data and accounts:** MongoDB, Better Auth, Redis (`ioredis`)
- **AI:** Gemini REST API (with a fallback model and retries) or any OpenAI-compatible Chat Completions API; Gemini Live for voice
- **Tests and CI:** Vitest; GitHub Actions runs lint, typecheck, tests and the build, and Render deploys only after these checks pass

### Source layout

```text
src/
├── app/            # Pages (landing, workspace, review, account, auth, legal) and /api routes
├── components/     # Workspace stages, evidence panel, email composer, export/share, assistant, history
├── lib/
│   ├── analysis/   # AI orchestration, prompts, validator (exact-quote check), rule-based fallback
│   ├── auth/ account/ projects/ share/   # Accounts, project sync, review links
│   ├── email/ voice/ assistant/          # Gmail, voice sessions, chat assistant
│   ├── security/   # Rate limiting, token encryption
│   └── __tests__/  # Vitest suites
└── proxy.ts        # Frontend → backend forwarding
```

---

## Run locally

```bash
npm install
cp .env.example .env.local   # every value is optional for local development
npm run dev                  # http://localhost:3000
npm test
```

- **AI:** set `GEMINI_API_KEY` or `OPENAI_API_KEY`. Without either, the rule-based analyzer runs.
- **Accounts:** start MongoDB with `docker compose -f docker-compose.dev.yml up mongo`, then set `MONGODB_URI=mongodb://localhost:27017` and `BETTER_AUTH_SECRET`.
- **Gmail:** set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `TOKEN_ENCRYPTION_SECRET`. You must be signed in to connect Gmail.

### Docker

```bash
cp .env.example .env   # set RATE_LIMIT_HMAC_SECRET and BETTER_AUTH_SECRET (openssl rand -hex 32)
docker compose up --build                                                  # app + Redis + MongoDB
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build  # hot reload
```

`NEXT_PUBLIC_APP_URL` and `CONTACT_EMAIL` are baked in at build time; with plain Docker, pass them as `--build-arg`.

### Production build

The app builds as a standalone server:

```bash
npm run build
cp -r public .next/standalone/ && cp -r .next/static .next/standalone/.next/
NODE_ENV=production node .next/standalone/server.js
```

In production the server refuses to start without the secrets it needs:
- always: `RATE_LIMIT_HMAC_SECRET`
- with `MONGODB_URI`: `BETTER_AUTH_SECRET`
- with Gmail configured: `TOKEN_ENCRYPTION_SECRET`

---

## Deploy (Vercel + Render)

| Host | Key env vars | Role |
|---|---|---|
| Vercel | `BACKEND_URL`, `PROXY_SHARED_SECRET`, `NEXT_PUBLIC_APP_URL`, `CONTACT_EMAIL` | Serves pages and forwards `/api/*` to Render |
| Render | `FRONTEND_URL`, `PROXY_SHARED_SECRET`, plus the database, AI, Google and Resend values | Answers `/api/*` only with the shared secret (`/api/health` is open). Page requests redirect to the frontend |

1. Create a MongoDB Atlas cluster and allow Render's outbound IPs.
2. In Render, choose **New → Blueprint** and select this repository; `render.yaml` defines the web service and the Key Value store. Set `NEXT_PUBLIC_APP_URL`, `BETTER_AUTH_URL` and `FRONTEND_URL` to the **Vercel** URL.
3. Import the repository into Vercel. Set `BACKEND_URL` to the Render URL and copy `PROXY_SHARED_SECRET` from Render.
4. Create a Google OAuth client with the redirect URI `https://<vercel-domain>/api/account/auth/callback/google`.
5. Run through the checklist in [docs/plans/deployment-render.md](docs/plans/deployment-render.md).

---

## Privacy and security

- **Signed out:** projects stay in your browser's localStorage, and the server keeps nothing after an analysis.
- **Signed in:** projects sync to MongoDB under your user ID. You can export them all or delete your account.
- **AI providers:** request text goes to the configured AI provider only for analysis.
- **Server-only secrets:** API keys stay on the server, and the backend can't be reached without the proxy secret.
- **Rate limits:** sliding-window limits per endpoint, a cap on concurrent analyses, a daily AI budget with a kill switch (`AI_ENABLED`), and request size limits. Client IPs are stored only as HMAC hashes, and project text is never logged.
- **Gmail:** uses only the `gmail.send` scope. Tokens are encrypted with AES-256-GCM and tied to your account, and duplicate sends are blocked.
- **Headers:** CSP, HSTS and other security headers are set in `next.config.ts`.
- **Health:** `GET /api/health` returns `ok` or `degraded`. Details are included only when the request has the right `X-Health-Token` header.
- **Incident response:** see [docs/SECURITY_INCIDENT_RESPONSE.md](docs/SECURITY_INCIDENT_RESPONSE.md).

---

## Known limitations

- **Gmail send is limited to approved test users** until Google verifies the app for the `gmail.send` scope. Everyone else can copy the email.
- **The rule-based fallback** matches patterns, so nuanced requests are analyzed better with an AI key.
- **The voice assistant needs a Gemini key.**
- **The CSP still allows inline scripts**, because Next.js inlines its hydration data.
- **Not built yet:** PDF and chat import, requests in Indian languages, project templates, effort estimates and team collaboration.

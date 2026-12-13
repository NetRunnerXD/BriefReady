# Clarification agent (MVP)

The agent runs the clarification loop for one project: it reads the request, drafts the
first round of client questions, sends the review link once the owner approves, watches the
link for answers on the server, proposes brief updates backed by the client's exact words,
re-checks the brief, and drafts the sign-off request. All four autonomy levels (L0 to L3) are available. The first email of a run, the sign-off
request and brief changes always wait for the owner's approval unless full autonomy is switched
on; reminders send on their own at L2 and L3, and question emails at L3.

## How it fits together

| Piece | Where |
| --- | --- |
| States and allowed moves | `src/lib/agent/state-machine.ts` |
| What needs approval, recipient and send rules | `src/lib/agent/policy.ts` |
| Budgets, kill switch, cost | `src/lib/agent/budget.ts` |
| Steps, approvals, sends, applying updates | `src/lib/agent/runner.ts` |
| Read-only tools the steps use | `src/lib/agent/tools/` |
| Storage ports, in-memory versions for tests | `src/lib/agent/ports.ts`, `src/lib/agent/memory.ts` |
| MongoDB store and wiring | `src/lib/db/agent.ts`, `src/lib/agent/server.ts` |
| Project sources and evidence checks | `src/lib/analysis/sources.ts` |
| API | `src/app/api/agent/*`, `src/app/api/internal/jobs/tick` |
| UI | `src/components/agent/*`, Share stage of `/workspace` |

States: `received → triaged → analyzed → questions_drafted (gate) → waiting_on_client →
reply_ingested → brief_updated → (another round, or) signoff_drafted (gate) → ready_for_signoff →
outputs_built → done`, plus `failed` and `cancelled` from any open state.

Side effects happen only in the approval executors (`executeSend`, `executeApply`), which run
when the owner approves. Tools are read-only. Every step appends an event to `agent_events`
(append-only, per-run sequence), with tokens, cost, latency and a hash of the prompt for model
calls. The log downloads as CSV from the activity timeline.

## Evidence

Each project now keeps `sources[]` (the request, client answers, uploads). Evidence on a
requirement can carry `evidenceRefs: [{ sourceId, start, end, quote }]`. `verifyEvidenceRef`
checks that `quote` is exactly `source.text.slice(start, end)`; updates whose quote doesn't
match are dropped before they reach the approval and checked again before they're applied.

## Moving runs along

Runs advance in three ways:

1. Right after the owner acts (start, approve, resume), the API runs the next few steps.
2. While the owner has the workspace open, the page refreshes the agent every 20 seconds and
   the server runs any step that is due. The browser stops its own 45-second review-link check
   for projects the agent watches, so the two never merge the same answers.
3. Optionally, a scheduler calls `POST /api/internal/jobs/tick` with
   `Authorization: Bearer $AGENT_TICK_SECRET`. On Render this is a Cron Job (a paid service),
   for example every minute: `curl -fsS -X POST -H "Authorization: Bearer $AGENT_TICK_SECRET" $API_URL/api/internal/jobs/tick`.
   `render.yaml` is not changed; adding the cron job is a deployment decision.

Without the tick, a client's answers are picked up the next time the owner opens the project.

## Settings

See the "Clarification agent" section of `.env.example`. The agent sends real email
whenever Resend is configured (`RESEND_API_KEY`, `EMAIL_FROM`). `AGENT_ENABLED=false` stops all runs.

## Tests

`src/lib/agent/__tests__/agent-core.test.ts` (state machine, policy, budgets, registry, sources,
queue, retries, audit export) and `northwind-e2e.test.ts` (the Northwind sample end to end in
dry-run mode with in-memory stores and the offline analyzer).

## Not in the MVP

Inbound email replies, an LLM planner choosing tools, Jira or Linear export,
merging an owner's local edit with an agent change to the same project (today the sync keeps
both, as with any two-device edit).

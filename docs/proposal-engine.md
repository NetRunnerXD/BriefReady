# Proposal and estimation engine

Turns a confirmed brief into a priced, branded proposal, and later turns scope changes into change orders.

## Where it lives

- Screen: Brief stage, **Proposal** tab (`src/components/proposal/ProposalPanel.tsx`).
- Engine: `src/lib/proposal/` (settings, scope, estimator, proposal, change-orders, document, ai-refine).
- Types: `src/types/proposal.ts`; stored on the project as `proposal` (synced like the rest of the project).
- Optional AI second opinion: `POST /api/proposal/refine`.

## Rules it keeps

1. **Evidence first.** Only confirmed requirements and applied client answers are priced. Each scope line keeps the client's
   quote it came from. Items the user added without a client quote are held back: not priced and not shown to the client.
2. **The user approves.** The client copy and change orders can only be exported after the user approves them. Approval is
   blocked while the brief isn't confirmed by the client (or ticked as confirmed another way), settings are placeholders,
   contradictions or client change requests are open, or the brief changed after the estimate.
3. **The user's numbers.** Rate, currency, branding, overheads, tax and payment terms are settings. Defaults are labelled
   placeholders (INR, a placeholder rate and business name) and block approval until changed.
4. **Explainable estimates.** A rule table in `estimator.ts` maps the client's words to modules and hours, with a range that
   widens for vague words. The user can override any module's hours. The AI check only suggests; suggestions are clamped to
   0.5x to 2x of the estimate and applied only when the user accepts them.

## Change orders

After a proposal is approved, the engine compares the current confirmed scope with the approved baseline (plus approved change
orders). Added, changed and removed items are priced at the baseline's rate, keeping the user's hour overrides. A draft can only
be approved while the brief still matches it.

## Tests

`src/lib/proposal/__tests__/` covers the estimator, change-order detection, readiness and settings, the AI merge with a recorded
reply, and an end-to-end run on the Northwind sample. `src/components/proposal/__tests__/` renders the panel.

# FYNX Pro improvements

Working notes for the scheduled Pro-improvement runs. Each run starts fresh, so this file and the open
`claude/pro-improvements*` pull request are the history. Paid-plan details live in `CONSUMER-PLANS.md`.

## Pro scope

Paid ("Pro") products are the three monthly memberships — Essential ($5.99, `starter`), Plus ($10.99, `plus`) and
Professional ($30.99, `pro`) — and what they unlock.

| Area | Files | Notes |
| --- | --- | --- |
| Membership page and Pro workbench | `pro.html`, `assets/js/pro-workspace.js`, `assets/js/pro-plans.js`, `assets/js/pro-catalog.js`, `assets/css/pro-workspace.css`, `assets/css/pro-plans.css` | Eight Pro tools (journal intelligence, position risk, scenarios, process review, Journal CSV export, research watchlists, portfolio stress [Plus], drawdown simulation [Professional]) and saved workspaces (25 / 100 / 500). |
| Daily allowances and paywall | `assets/js/fynx-plan.js`, `assets/js/terminal/membership.js` | Terminal analyses / backtests / AI runs per day by plan; upgrade dialog, locked card and allowance chip. Used on Terminal, Quant Analyst, Edge Radar, Macro Desk, Journal and more. |
| Pro tool guides | `tools/*` pages linked from `pro-catalog.js` | Public guides; the tool runs only in the paid workbench. |
| Membership status elsewhere | `assets/js/profile-membership.js`, `assets/js/news-membership.js`, `assets/js/account-menu.js` | Shows the verified plan. |
| Server (do not change without a clear bug) | `backend/consumer-live-*.cjs`, `backend/consumer-core.cjs` | Stripe checkout, entitlement, usage counting and saved work. The server is authoritative for every paid action. |

Free/public parts of the site are out of scope except where a Pro feature depends on them.

### Verifying a change

- `NODE_OPTIONS=--max-old-space-size=6144 npm run build` (the default heap runs out of memory). The build rewrites
  hundreds of generated pages; commit only source changes and restore the rest (`git checkout . && git clean -fd`
  after committing).
- `npm test`, plus the Pro scripts: `test-pro-*.cjs`, `test-consumer-live-ui.cjs`, `test-owner-membership-ui.cjs`,
  `test-terminal-pro-tools-e2e.cjs`, `node --test backend/consumer-*.test.cjs`.
- Cache-busting: add a file in `scripts/release-asset-overrides/` for a changed asset and update its `?v=` references.
- Known pre-existing issue (not Pro): after a full build, `scripts/test-basic-calculator.cjs` (in `npm run test:tools`)
  fails on the built `calculator.html`; it passes on the committed source.

## Ideas backlog

- Pro workbench: a "what changed since last save" diff when reopening a saved scenario or stress test.
- Paywall: show the next reset time on the allowance chip itself, not only in its tooltip.
- Plan switching: a server-supported upgrade path (Stripe subscription update with proration) so Essential and Plus
  members can move up without cancelling — needs a billing review, out of scope for UI-only runs.
- Terminal membership nudge (`membership.js`): a Plus-specific nudge when the Plus allowance is nearly gone.
- Saved workspaces: bulk delete and export of selected workspaces.
- Accessibility: give the upgrade dialog a visible focus ring on the dark theme and check it with a screen reader.

## Change log

### 2026-12-11 — Upgrade dialogs for paying members, UTC-aligned allowance meter

- **Paying members no longer get a checkout that can only fail.** Essential and Plus members who reached a daily limit
  saw "Unlock with Plus" / "Get Plus" buttons. The server refuses a second subscription ("A subscription is already
  active"), so the button failed — and Plus members were offered the plan they already pay for. The paywall now shows
  "Switch to …" for higher plans and explains how to change plan (Manage subscription or support); the locked card
  offers "How to switch to Plus/Professional". Free accounts and guests keep the direct checkout. No billing or server
  code changed.
- **Correct upsell copy for Plus members**: the dialog and locked card now say Professional removes every limit,
  instead of selling Plus to Plus members.
- **Dialog focus**: for a Plus member the highlighted Plus button is disabled, so focus stayed behind the modal. Focus
  now moves to the first plan they can choose, or the close button. Tab and Shift+Tab now stay inside the open dialog.
- **Allowance meter follows the server's day.** Signed-in allowances reset at 00:00 UTC on the server, but the browser
  cleared its synced copy at local midnight: east of UTC the meter showed a fresh allowance the server would refuse;
  west of UTC it kept showing a spent allowance after the server had reset. Synced counts now expire at the server's
  `resetAt`; the paywall meter shows that reset in local time instead of "resets at midnight".
- Tests: `scripts/test-fynx-plan-upgrade-ui.cjs` (added to `npm test`).

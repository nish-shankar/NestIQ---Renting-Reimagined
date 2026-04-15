# NestIQ

Property intelligence browser extension. Opens a sidebar on Zillow / Apartments.com / Redfin listings with a price-fairness verdict, lease red-flag scanner, and more.

This repo is the **Lean MVP skeleton** from the build plan at `~/.claude/plans/golden-crunching-snowglobe.md`. Current slice: Zillow adapter + Price Intelligence only. Lease scanner and the other two adapters are the next tasks.

## Structure

```
apps/
  api/          Fastify backend (price-check endpoint, mock pricing model)
  extension/    Chrome MV3 extension (content script, Shadow-DOM sidebar)
packages/
  shared-types/ Zod schemas shared between the extension and the API
```

## Prerequisites

- Node 20+
- pnpm 9+ (`npm install -g pnpm`)

## First-time setup

```bash
pnpm install
cp apps/api/.env.example apps/api/.env
```

The `.env` can stay empty for now — the pricing model is a deterministic stub until RentCast is wired up.

## Running it

Two terminals:

```bash
# Terminal 1 — API on http://localhost:8787
pnpm --filter @nestiq/api dev
```

```bash
# Terminal 2 — extension bundler (watches and rebuilds)
pnpm --filter @nestiq/extension dev
```

Then load the extension into Chrome:

1. Open `chrome://extensions`
2. Enable "Developer mode" (top right)
3. Click "Load unpacked"
4. Select `apps/extension/dist`
5. Navigate to a Zillow listing like `https://www.zillow.com/homedetails/.../`
6. The NestIQ sidebar should appear in the top-right within a few seconds

## What works right now

- Zillow listing detection via `__NEXT_DATA__` (stable) with a DOM fallback
- Background service worker that proxies API calls (no CORS headaches on listing sites)
- Shadow-DOM sidebar so listing-site CSS cannot leak in
- `/api/price-check` endpoint with a deterministic stub model that returns `fair` / `slightly_high` / `overpriced`
- End-to-end type safety via `@nestiq/shared-types` Zod schemas

## What's stubbed and needs real work

- **Pricing model**: replace `apps/api/src/pricing.ts` with real RentCast comps + HUD FMR cross-reference. The `RENTCAST_API_KEY` slot is already in `.env.example`.
- **Apartments.com + Redfin adapters**: only `zillowAdapter` exists. Add two more files in `apps/extension/src/content/adapters/` and register them in `adapters/index.ts`.
- **Lease red-flag scanner**: not started. Belongs in `packages/ai/` (to be created) with Claude prompts + a state-specific clause library.
- **Fixture tests for adapters**: critical before shipping. Save real HTML snapshots per site, run adapters against them in CI.
- **Auth, billing, dashboard**: deferred to after the core sidebar works end-to-end on all three sites.

## Notes

- `host_permissions` in `manifest.config.ts` is limited to the three launch sites, not `<all_urls>`. Keep it that way — it matters for Chrome Web Store review and for user trust.
- Never add analytics to the content script. It runs on listing pages and leaking browsing data would be a trust disaster. PostHog is fine on the dashboard.

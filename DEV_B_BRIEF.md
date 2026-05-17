# NestIQ — UI / Frontend Engineer Brief (Dev B)

Welcome. This document is everything you need to start contributing to NestIQ's UI surface — the in-browser sidebar today, and the Next.js dashboard later.

You can build everything in this brief without ever touching the backend code. The contracts are stable, mockable, and listed below.

---

## 1. What NestIQ is

A Chrome extension that overlays a sidebar on rental listings (Zillow, Apartments.com, Redfin) with two features:

1. **Price intelligence** — tells the user if a listing is fair / slightly high / overpriced based on real rental comps
2. **Lease red-flag scanner** — user uploads a lease PDF, gets back a list of problematic clauses flagged

The repo is a `pnpm` + Turborepo monorepo. You'll work entirely on the UI side; another engineer owns the backend, data extraction, and tests.

---

## 2. Your scope

| You own | You don't touch |
|---|---|
| `apps/extension/src/content/sidebar/**` | `apps/api/**` |
| `apps/dashboard/**` *(when it's created, v1.3)* | `apps/extension/src/content/adapters/**` |
| `packages/shared-types/src/index.ts` *(by PR only — coordinate first)* | `apps/extension/src/content/index.ts` |
| | `apps/extension/src/background.ts` |
| | `apps/extension/manifest.config.ts` |
| | DB schema / migrations |

---

## 3. What you'll build

### Phase 1 — Sidebar polish (v1.0)

- Refine the existing [Sidebar.tsx](apps/extension/src/content/sidebar/Sidebar.tsx)
- All UX states: `idle`, `loading`, `error`, `success`
- Verdict styling (`fair` / `slightly_high` / `overpriced` visual treatment)
- Accessibility: keyboard navigation, screen reader labels, color contrast
- Copy refinement

### Phase 2 — Lease scanner UX (v1.2)

- File picker for lease PDFs (drag-and-drop ideal)
- Upload progress + cancellation
- Results view: flagged clauses with severity, explanation, recommendation
- Empty state when no flags
- Error states (PDF too big, unreadable, API failure)

### Phase 3 — Dashboard (v1.3)

- New `apps/dashboard/` Next.js (App Router) app
- Signup / login (via Clerk drop-in components)
- Billing portal (via Stripe customer portal redirect)
- Lease-scan history (list of past scans)
- Account settings (delete data, etc.)

**That's it.** No marketing site. No blog. No admin tools. Anything else, ask first.

---

## 4. Tech stack

- **TypeScript** (strict mode, no `any` without justification)
- **React 18** for the sidebar
- **Next.js 14+ (App Router)** for the dashboard
- **Shadow DOM** for the sidebar (already set up; styles in [styles.ts](apps/extension/src/content/sidebar/styles.ts))
- **Zod schemas** from `@nestiq/shared-types` — the contract between you and the backend
- **Chrome message-passing API** (`chrome.runtime.sendMessage`) — how the sidebar talks to the backend
- **Vitest** for unit tests
- **Storybook** (optional) for component-driven development

---

## 5. How your code fits in

```
[ Listing page ]
        ↓
[ Content script ]  ── extracts listing data ──┐
        │                                       │
        │  mounts your sidebar in a Shadow DOM  │
        │  passes ListingData as a prop         │
        ↓                                       ↓
[ YOUR SIDEBAR ]  ── sendMessage ──── [ Background worker (not yours) ]
                                                │
                                                ↓
                                        [ Backend API ]
```

You receive `ListingData | null` as a prop. You call `chrome.runtime.sendMessage(...)` to request verdicts and lease scans. You render the response.

**You never call `fetch()` directly.** You never touch the listing page DOM outside your Shadow DOM. You never log sensitive data to the console.

---

## 6. The contract (Zod schemas)

These schemas live at [packages/shared-types/src/index.ts](packages/shared-types/src/index.ts). They are the contract between you and the backend. Don't change them without coordinating.

### `ListingData` — what you receive as a prop

```ts
{
  source: "zillow" | "apartments" | "redfin"
  url: string
  address: string
  city?: string
  state?: string        // 2-letter
  zip?: string
  price: number
  beds?: number
  baths?: number
  sqft?: number
  daysOnMarket?: number
  listingType: "rent" | "sale"
}
```

### `PriceCheckResponse` — what the API returns for price-check

```ts
{
  verdict: "fair" | "slightly_high" | "overpriced" | "unknown"
  listedPrice: number
  marketLow: number | null
  marketHigh: number | null
  marketMedian: number | null
  pctAboveMedian: number | null
  sampleSize: number
  explanation: string
}
```

### `LeaseScanResponse` — what the API returns for lease-scan (v1.2)

```ts
{
  flags: Array<{
    clauseTitle: string
    severity: "info" | "warn" | "critical"
    excerpt: string         // direct quote from the lease
    explanation: string
    recommendation: string
    confidence: number      // 0–1
  }>
  disclaimer: string
}
```

### Message-passing API (the surface you call)

```ts
// Price check (v1.0)
chrome.runtime.sendMessage(
  { type: "price-check", payload: ListingData },
  (response: { data?: PriceCheckResponse; error?: string }) => { ... }
);

// Lease scan (v1.2)
chrome.runtime.sendMessage(
  { type: "lease-scan", payload: { pdfBase64: string } },
  (response: { data?: LeaseScanResponse; error?: string }) => { ... }
);

// Subscription status (v1.3)
chrome.runtime.sendMessage(
  { type: "me" },
  (response: { data?: { tier: "free" | "pro" } }) => { ... }
);
```

---

## 7. Setup

```bash
# Prereqs
node --version  # need 20+
pnpm --version  # need 9+

# Clone + install
git clone <repo-url>
cd nestiq
pnpm install

# Start the dev environment
# Terminal 1 — API (someone else's surface, but needs to be running for end-to-end)
pnpm --filter @nestiq/api dev

# Terminal 2 — extension bundler (this is your surface)
pnpm --filter @nestiq/extension dev

# Load the extension in Chrome
# 1. chrome://extensions → enable "Developer mode"
# 2. Click "Load unpacked"
# 3. Select apps/extension/dist
# 4. Navigate to any Zillow listing — your sidebar should mount in the top-right
```

---

## 8. Working in isolation (parallel development)

You can build the sidebar without the backend running by mocking the message-passing layer.

Create a harness file `apps/extension/src/content/sidebar/__mocks__/chrome.ts`:

```ts
export const mockChrome = {
  runtime: {
    sendMessage: (msg: any, cb: any) => {
      if (msg.type === "price-check") {
        cb({
          data: {
            verdict: "slightly_high",
            listedPrice: msg.payload.price,
            marketLow: 1800,
            marketHigh: 2400,
            marketMedian: 2100,
            pctAboveMedian: 0.12,
            sampleSize: 23,
            explanation:
              "Mock data — 2BR rentals in this zip rent for $1,800–$2,400.",
          },
        });
      }
    },
    lastError: null,
  },
};
```

Use this in Storybook or a standalone harness to iterate on UI without booting the API.

---

## 9. Definition of "done" per sidebar feature

A sidebar feature is done when:

1. All UX states render correctly (`idle`, `loading`, `error`, `success`)
2. Keyboard-accessible (tab order, focus rings, ARIA labels)
3. Works with screen readers — verify with VoiceOver (Mac) or NVDA (Windows)
4. Color contrast meets WCAG AA
5. No console errors on listing pages
6. Vitest tests cover state transitions
7. Looks correct on Chrome (Mac + Windows) against both light and dark listing-site backgrounds

---

## 10. Brand & design guidance

- The sidebar lives in a Shadow DOM, so listing-site CSS can't leak in. You can pick any styling approach — inline CSS-in-JS (current), CSS Modules, or Tailwind via crxjs.
- Tone: **calm and authoritative**, not flashy. Users are making real decisions (signing leases, paying rent). Trust beats delight.
- Font stack: system fonts (already in [styles.ts](apps/extension/src/content/sidebar/styles.ts)).
- Color palette anchors: green for `fair`, amber for `slightly_high`, red for `overpriced`. Don't reinvent — these are universal traffic-light semantics.
- Width: 360px on desktop. Shrink gracefully on small windows.

---

## 11. Privacy & trust constraints (READ CAREFULLY)

Non-negotiable:

1. **No analytics SDK** loaded on listing pages — ever. Not PostHog, not Mixpanel, not GA. (PostHog is fine on the dashboard.)
2. **No `console.log` of user PII**. Listing data is fine; user emails / tokens / lease text are not.
3. **No third-party iframes** in the sidebar.
4. **No external resource loads** (fonts, images) from the sidebar — bundle everything.

If a design decision conflicts with this, the constraint wins.

---

## 12. Git workflow

- Branch per feature: `feat/sidebar-loading-state`, `fix/sidebar-mobile-clip`
- Conventional Commits: `feat:`, `fix:`, `chore:`, `docs:`
- Open a PR against `main`
- PRs require: green CI (typecheck + lint + tests), one approving review
- Squash on merge

---

## 13. Communication

- **Schema changes** to `@nestiq/shared-types`: open a GitHub issue first to discuss
- **Stuck on an API contract:** ping the backend engineer; don't invent your own shapes
- **Broken adapter behavior** on a specific listing: file a bug; that's an extraction-engineer problem, not yours
- **Anything ambiguous:** ask. It's faster than guessing wrong.

---

## 14. Resources

- [README.md](README.md) — project overview
- [DESIGN.md](DESIGN.md) — backend / extraction design (not your direct concern but useful context)
- [WHATS_LEFT.md](WHATS_LEFT.md) — full punch list for the launch

Welcome aboard.

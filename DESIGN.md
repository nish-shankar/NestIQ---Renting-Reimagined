# NestIQ — Engineering Design Document (Dev A + Dev C)

> **Scope:** Backend (API, database, integrations) and content extraction (adapters, content script, tests).
> **Owner:** Single engineer covering both Dev A (backend / data / integrations) and Dev C (adapters / extraction / testing infrastructure).
> **Out of scope:** Sidebar UI and Next.js dashboard — those are handed off to Dev B. See [DEV_B_BRIEF.md](DEV_B_BRIEF.md).

---

## 1. Overview

NestIQ is a Chrome MV3 browser extension that overlays a sidebar on Zillow / Apartments.com / Redfin listings with:

- **Price intelligence** — a verdict (`fair` / `slightly_high` / `overpriced`) computed from real rental comps
- **Lease red-flag scanner** — PDF upload → AI flag of problematic clauses

This document covers everything *behind* the sidebar UI: the Fastify backend, the Postgres database, the Redis cache, the third-party integrations, the content-extraction adapters, the content script lifecycle, and the test/CI infrastructure.

---

## 2. System architecture

```
[ Listing page DOM ]
        ↓
[ Content script (yours) ]  ── extracts → ListingData ──┐
        │                                               │
        │ mounts Shadow-DOM sidebar (Dev B's surface)   │
        ↓                                               ↓
[ Sidebar (Dev B) ] ─── sendMessage ─── [ Background SW (yours) ]
        ↑                                               │
        │                                               ↓
        │                                       [ Fastify API (yours) ]
        │                                               │
        │                       ┌───────────────────────┼───────────────────────┐
        │                       ↓                       ↓                       ↓
        │                  [ Postgres ]            [ Redis cache ]        [ External APIs ]
        │                                                                       │
        │                                                          RentCast, Anthropic,
        │                                                          Geocoding, HUD, Stripe
```

**Trust boundary** lives at the background worker: nothing on the listing page touches the network directly. CORS is enforced only between the extension origin and the API host.

---

## 3. Canonical request lifecycle (price check)

1. User loads a Zillow listing page.
2. Content script ([content/index.ts](apps/extension/src/content/index.ts)) waits for `document_idle`, calls `findAdapter(url)`.
3. Adapter ([adapters/zillow.ts](apps/extension/src/content/adapters/zillow.ts)) tries JSON-LD → `__NEXT_DATA__` deep-walk → DOM regex fallback, returns `ListingData`.
4. Content script mounts the sidebar and passes `ListingData` as a prop.
5. Sidebar calls `chrome.runtime.sendMessage({ type: "price-check", payload })`.
6. Background worker ([background.ts](apps/extension/src/background.ts)) POSTs to `${API}/api/price-check`.
7. API validates with Zod, normalizes address via Google Geocoding, checks Redis cache.
8. On cache miss: calls RentCast → computes verdict → writes to Postgres + Redis (24h TTL).
9. Returns `PriceCheckResponse`.
10. Background worker relays to sidebar; sidebar renders.

**Latency targets:** < 1.5s on cache miss, < 200ms on cache hit.

---

## 4. Backend ([apps/api](apps/api))

### 4.1 Route inventory

| Route | Method | Stage | Purpose |
|---|---|---|---|
| `/health` | GET | 0 | Liveness check |
| `/api/price-check` | POST | 0 (stub) → 2 (real) | Compute price verdict |
| `/api/lease-scan` | POST | 3 | Scan a lease PDF |
| `/api/flags` | GET | 4 | Server-driven feature flags |
| `/api/telemetry/adapter-failure` | POST | 4 | Anonymized adapter failures |
| `/api/me` | GET | 5 | Subscription status |
| `/api/stripe/webhook` | POST | 5 | Stripe webhook ingestion |

### 4.2 Pricing module — Stage 2 rewrite

Current state: deterministic stub in [pricing.ts](apps/api/src/pricing.ts) seeded off `address + beds`. Replace with:

```ts
async function computePriceVerdict(listing: ListingData): Promise<PriceCheckResponse> {
  const canonical = await normalizeAddress(listing);       // Google Geocoding
  const key = cacheKey(canonical, listing.beds);
  const cached = await redis.get(key);
  if (cached) return JSON.parse(cached);

  const comps = await rentcast.getComps({ ... });           // 20–30 active listings
  if (comps.length < 5) return unknownResponse(listing);

  const median = quantile(comps.map(c => c.price), 0.5);
  const verdict = labelOf(listing.price, median);
  const hudFmr = await getHudFmr(canonical.zip, listing.beds); // sanity floor

  const result: PriceCheckResponse = { verdict, marketMedian: median, /* ... */ };
  await redis.setex(key, 86400, JSON.stringify(result));
  await db.insert(priceSnapshots).values({ listingId: canonical.id, verdict, /* ... */ });
  return result;
}
```

**Verdict thresholds** (preserve current shape):
- `pctAboveMedian ≤ 0.05` → `fair`
- `pctAboveMedian ≤ 0.15` → `slightly_high`
- otherwise → `overpriced`
- `sampleSize < 5` → `unknown`

### 4.3 Lease scanner — Stage 3

```ts
async function scanLease(pdfBuf: Buffer, userId: string | null): Promise<LeaseScanResponse> {
  const text = await pdfParse(pdfBuf);
  const prompt = loadPromptVersion("lease-v1");

  const response = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 4096,
    system: prompt.system,
    messages: [{ role: "user", content: prompt.user(text) }],
    tools: [{ name: "flag_clauses", input_schema: clauseFlagJsonSchema }],
    tool_choice: { type: "tool", name: "flag_clauses" },
  });

  const flags = clauseFlagSchema.parse(response.content[0].input);
  await db.insert(leaseScans).values({
    userId, pdfHash: sha256(pdfBuf), promptVersion: "v1",
    modelId: response.model, response: flags,
  });
  return { flags, disclaimer: LEGAL_DISCLAIMER };
}
```

Prompts stored under `packages/ai/prompts/v1/...` — **never edit in place; always version up**.

### 4.4 API hardening (Stage 2)

- **CORS:** restrict to `chrome-extension://<published-id>` in production; allow `*` only when `NODE_ENV=development`
- **Rate limiting:** `@fastify/rate-limit` — 60 req/min per IP for `/api/price-check`, 5 req/min for `/api/lease-scan`
- **Validation:** all routes use `Zod.safeParse` (existing pattern in [server.ts](apps/api/src/server.ts))
- **Auth:** Clerk JWT middleware on protected routes (Stage 5)
- **Body limits:** 10MB for `/api/lease-scan`, 1MB elsewhere

---

## 5. Database design

### 5.1 ORM & migrations

- **Drizzle ORM** for schema definition + type-safe queries
- Schema lives at `apps/api/src/db/schema.ts`
- Migrations via `drizzle-kit generate` → applied via `drizzle-kit migrate` in CI before deploy
- **Policy:** one migration per PR, backwards-compatible (rolling-deploy safe), no destructive DDL without two-step (add → backfill → drop)

### 5.2 Tables (introduced by stage)

**Stage 2:**

```ts
listings = pgTable("listings", {
  id: uuid().primaryKey().defaultRandom(),
  canonicalAddress: text().notNull().unique(),
  source: text().notNull(),
  beds: smallint(),
  baths: numeric(),
  sqft: integer(),
  city: text(),
  state: char({ length: 2 }),
  zip: text(),
  createdAt: timestamp().defaultNow(),
  updatedAt: timestamp().defaultNow(),
});

priceSnapshots = pgTable("price_snapshots", {
  id: uuid().primaryKey().defaultRandom(),
  listingId: uuid().references(() => listings.id),
  verdict: text().notNull(),
  listedPrice: integer().notNull(),
  marketMedian: integer(),
  marketLow: integer(),
  marketHigh: integer(),
  sampleSize: integer(),
  source: text().notNull(),  // 'rentcast'
  createdAt: timestamp().defaultNow(),
});

geocodeCache = pgTable("geocode_cache", {
  rawAddress: text().primaryKey(),
  canonical: text().notNull(),
  lat: numeric(),
  lng: numeric(),
  zip: text(),
  createdAt: timestamp().defaultNow(),
});
```

**Stage 3:**

```ts
leaseScans = pgTable("lease_scans", {
  id: uuid().primaryKey().defaultRandom(),
  userId: text(),                // Clerk id; nullable in v1.0
  pdfHash: text().notNull(),
  promptVersion: text().notNull(),
  modelId: text().notNull(),
  response: jsonb().notNull(),   // ClauseFlag[]
  createdAt: timestamp().defaultNow(),
});
```

**Stage 4:**

```ts
telemetryEvents = pgTable("telemetry_events", {
  id: uuid().primaryKey().defaultRandom(),
  kind: text().notNull(),        // 'adapter_failure'
  source: text(),
  url: text(),
  errorReason: text(),
  userAgent: text(),
  createdAt: timestamp().defaultNow(),
});
```

**Stage 5:**

```ts
users = pgTable("users", {
  id: text().primaryKey(),        // Clerk id
  email: text().notNull().unique(),
  tier: text().notNull().default("free"),
  stripeCustomerId: text(),
  createdAt: timestamp().defaultNow(),
});

webhookEvents = pgTable("webhook_events", {
  id: text().primaryKey(),        // Stripe event id (idempotency)
  type: text().notNull(),
  payload: jsonb().notNull(),
  processedAt: timestamp(),
  createdAt: timestamp().defaultNow(),
});
```

---

## 6. Cache layer

### 6.1 Redis (Upstash)

```
KEY:   pricecheck:{normalizedAddress}:{beds}
TTL:   86400  (24h)
VALUE: serialized PriceCheckResponse
```

24h chosen because RentCast comps refresh slowly; longer TTL bounds API spend without significant staleness.

### 6.2 Key normalization

Address is geocoded → `formatted_address` → lowercased → punctuation stripped. Two equivalent inputs (`"133 Mathilda Dr Stockton IL"` and `"133 Mathilda Drive, Stockton, IL 61085"`) must produce identical cache keys.

### 6.3 Invalidation

TTL-only at v1.0. Optionally add `/api/cache/purge/:address` (admin-only) for support cases.

---

## 7. External integrations

### 7.1 RentCast (Stage 2)

- Endpoint: `https://api.rentcast.io/v1/avm/rent/long-term`
- Auth: `X-Api-Key` header
- **Resilience:** 1 retry with 1s backoff; circuit-break + return `unknown` on 429/5xx
- **Test mode:** `RENTCAST_MOCK=1` env flag returns deterministic fixture (lets you develop without burning budget)
- Free tier: 50 req/mo. Paid: $50/mo starter.

### 7.2 Google Maps Geocoding (Stage 2)

- Endpoint: `https://maps.googleapis.com/maps/api/geocode/json`
- **Cache geocode results in `geocode_cache`** (90-day TTL) — geocoding is the second-most-expensive call after RentCast
- Fallback: if geocoding fails, key cache off raw address (suboptimal but functional)
- $200/mo free credit covers MVP scale.

### 7.3 HUD FMR (Stage 2 — deferred to v1.1 in fast path)

- One-time ETL: `apps/api/scripts/hud-fmr-import.ts`
- Downloads annual CSV from `huduser.gov/portal/datasets/fmr.html`
- Loads into `hud_fmr` table keyed by `(year, zip, beds)`
- **Use:** sanity floor — if `rentcast.median < hud.fmr * 0.5`, flag as low-confidence

### 7.4 Anthropic (Stage 3)

- SDK: `@anthropic-ai/sdk`
- Model: `claude-sonnet-4-6` for cost; bump to `claude-opus-4-7` only if the eval set regresses
- **Prompt caching:** enable on the system prompt and the clause library (both large and static) — significant cost savings
- **Output:** tool use with strict JSON schema, validated by Zod before returning to caller
- **Streaming:** not needed at v1 (lease scan completes in one shot)

### 7.5 Clerk (Stage 5)

- SDK: `@clerk/fastify`
- JWT middleware on `/api/lease-scan`, `/api/me`
- **User sync:** Clerk `user.created` webhook → upsert into `users` table

### 7.6 Stripe (Stage 5)

- Single product: "NestIQ Pro" at $12/mo
- **Webhook handling:** log every event to `webhook_events` keyed by Stripe event id (idempotent); process asynchronously
- **Reconciliation:** daily cron compares `subscriptions.active` count to local `users.tier='pro'` count and alerts on drift

---

## 8. Content extraction (Dev C surface)

### 8.1 Adapter interface

The interface in [adapters/types.ts](apps/extension/src/content/adapters/types.ts) is already correct; do not change without a strong reason.

```ts
interface ListingAdapter {
  source: ListingData["source"];
  matches(url: string): boolean;
  extract(): ListingData | null;
  observeSelector?: string;
}
```

**Adapters are dumb data extractors.** They never call the network. They never know what a verdict is.

### 8.2 Strategy per site

| Site | Primary | Secondary | Fallback |
|---|---|---|---|
| Zillow | JSON-LD `script[type="application/ld+json"]` | `__NEXT_DATA__` deep-walk | DOM regex on `$xxx,xxx` |
| Apartments.com | inline page-data JSON | DOM | — |
| Redfin | inline semi-public JSON | DOM | — |

The Zillow adapter in [adapters/zillow.ts](apps/extension/src/content/adapters/zillow.ts) is the reference implementation. New adapters should mirror its shape.

### 8.3 Fixture testing (Stage 1)

```
apps/extension/src/content/adapters/__fixtures__/
  zillow/
    homedetails-2br-stockton.html
    homedetails-studio-sf.html
    rental-apartment-nyc.html
    ... (10 total per site)
  apartments/
  redfin/
```

**Test pattern:**

```ts
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { zillowAdapter } from "./zillow";

const fixtures = [
  {
    file: "homedetails-2br-stockton.html",
    url: "https://www.zillow.com/homedetails/...",
    expected: { beds: 2, price: 2100, listingType: "rent" },
  },
  // ...
];

describe("zillowAdapter", () => {
  for (const f of fixtures) {
    it(`extracts ${f.file}`, () => {
      const html = readFileSync(`__fixtures__/zillow/${f.file}`, "utf8");
      const dom = new JSDOM(html, { url: f.url });
      globalThis.document = dom.window.document;
      globalThis.window = dom.window as any;

      const result = zillowAdapter.extract();
      expect(result).toMatchObject(f.expected);
    });
  }
});
```

**Re-capture policy:** re-grab fixtures every quarter. If a fixture test fails after a re-capture, that's the signal a real adapter rework is needed.

### 8.4 Adapter-failure telemetry (Stage 4)

When `adapter.extract()` returns null on a URL that `matches()` accepts, the content script POSTs (via background worker):

```ts
{
  kind: "adapter_failure",
  source: "zillow",
  url: window.location.href,
  errorReason: "no_extraction_path_succeeded",
  userAgent: navigator.userAgent
}
```

**No PII.** Never include listing data, never include identifiers beyond what's already in the URL.

### 8.5 Content script lifecycle fixes (Stage 1)

Refactor [content/index.ts](apps/extension/src/content/index.ts):

- Replace the unconditional 10s `observer.disconnect()` ([line 76](apps/extension/src/content/index.ts#L76)) with: disconnect when *both* sidebar is mounted *and* extraction succeeded
- Add `AbortController` for in-flight `chrome.runtime.sendMessage` calls (cancel on URL change)
- Debounce `tryRender` so rapid mutations don't spam adapter calls (50ms is plenty)

---

## 9. Feature flag system (Stage 4)

```
GET /api/flags
→ { adapters: { zillow: true, apartments: true, redfin: false }, leaseScanner: true }
```

Extension reads on startup + every 5 minutes. Adapters check their flag before registering in [adapters/index.ts](apps/extension/src/content/adapters/index.ts).

**Why:** kill switch for a broken adapter without going through Chrome Web Store review. Hours instead of days.

---

## 10. Background worker

[background.ts](apps/extension/src/background.ts) already handles `price-check` and `ping`. Add:

- `lease-scan` (Stage 3)
- `telemetry` (Stage 4)
- `me` (Stage 5)

**Keep the worker dumb** — pure egress, no business logic, no caching, no retry. If a fetch fails, return `{ error }`; resilience is the API's job.

**MV3 caveat:** the service worker can be terminated. Don't store state in module scope. If a request is mid-flight when the worker is suspended, the response is lost — surface this as a generic error in the sidebar.

---

## 11. Deployment topology (Stage 6)

```
[ Chrome Web Store ]   →  distributes the extension
[ Vercel ]             →  apps/dashboard (Dev B)
[ Fly.io ]             →  apps/api (yours)
[ Supabase ]           →  Postgres
[ Upstash ]            →  Redis
[ Doppler ]            →  secrets
[ Sentry ]             →  API + dashboard errors (NOT extension)
```

Single Fly.io region (`iad`) until latency data demands multi-region. Warm one instance to avoid cold-start in the sidebar.

---

## 12. Security & privacy

Non-negotiable rules:

1. Content script never makes outbound requests except via background worker
2. Background worker never receives or transmits user identifiers in v1.0
3. No analytics SDK loaded on listing pages — ever
4. Adapter telemetry strictly anonymized (no listing data, no user id, no cookies)
5. API enforces CORS to extension origin only in production
6. All secrets via Doppler; nothing in committed `.env` files
7. Lease PDFs stored hashed (SHA-256) — original is *not* retained beyond the request; user can request deletion via `/api/me/data` (Stage 5)

---

## 13. Implementation checklist by stage

### Stage 1 — Foundation (Week 1)

- [ ] Vitest + jsdom set up at the workspace root
- [ ] 8 Zillow fixture HTML files captured
- [ ] `zillowAdapter` tests passing on all fixtures
- [ ] Biome configured + wired to `turbo.json`'s `lint` task
- [ ] [config.ts](apps/extension/src/config.ts) reads `import.meta.env.VITE_API_BASE_URL`
- [ ] `.env.development` / `.env.production` checked in (no secrets in either)
- [ ] MutationObserver disconnect condition fixed
- [ ] Sidebar request cancellation via `AbortController` (coordinate with Dev B on contract)
- [ ] GitHub Actions: typecheck + lint + test on every PR
- [ ] Commit hook enforcing Conventional Commits

### Stage 2 — Real pricing (Week 2)

- [ ] RentCast account + key in Doppler
- [ ] Google Cloud project + Geocoding API enabled + key in Doppler
- [ ] Supabase project provisioned + connection string in Doppler
- [ ] Upstash Redis provisioned + URL in Doppler
- [ ] Drizzle schema for `listings`, `price_snapshots`, `geocode_cache` committed + migrated
- [ ] `pricing.ts` rewritten to use RentCast + Geocoding + cache
- [ ] CORS tightened in [server.ts](apps/api/src/server.ts)
- [ ] `@fastify/rate-limit` added
- [ ] End-to-end: load a Zillow listing, see a real verdict in the sidebar

### Stage 3 — Lease scanner (Weeks 3–4)

- [ ] Anthropic key in Doppler
- [ ] `packages/ai/` workspace package created
- [ ] `packages/ai/prompts/v1/lease-scan.ts` with system + user prompts
- [ ] `packages/ai/clause-library/ca/v1.json` scaffold (10 clauses)
- [ ] `packages/ai/evals/lease-v1.json` (10 excerpts + expected flags)
- [ ] `/api/lease-scan` endpoint + `lease_scans` table
- [ ] Eval runner script + CI integration
- [ ] Background worker `lease-scan` message type

### Stage 4 — Multi-site coverage (Week 5)

- [ ] Apartments.com adapter + 10 fixtures + tests
- [ ] Redfin adapter + 10 fixtures + tests
- [ ] `telemetry_events` table
- [ ] `/api/telemetry/adapter-failure` endpoint
- [ ] `/api/flags` endpoint
- [ ] Extension reads flags on init + every 5 min
- [ ] Background worker `telemetry` message type

### Stage 5 — Account layer (Weeks 6–7)

- [ ] Clerk project + key in Doppler
- [ ] `users` table + `clerk.user.created` webhook handler
- [ ] Stripe product + price + webhook secret in Doppler
- [ ] `webhook_events` table + idempotent processor
- [ ] `/api/me` endpoint
- [ ] Daily reconciliation cron

### Stage 6 — Deploy (Week 8)

- [ ] Fly.io app provisioned for the API
- [ ] Production env vars wired via Doppler
- [ ] Sentry DSN in the API
- [ ] Privacy policy + ToS at public URLs (Termly template, then optional attorney review)
- [ ] CA tenants'-rights attorney engaged + clause library reviewed
- [ ] Production extension build env-targeted

### Stage 7 — Store submission (Week 9)

- [ ] Screenshots captured (multiple listings, multiple verdict states)
- [ ] Listing copy drafted
- [ ] Privacy disclosures match what the code actually does
- [ ] Submission + iterate on rejections

---

## 14. Open decisions

- **Single Fly region vs. multi-region** — defer until latency data exists
- **PDF storage policy** — currently hash-only; revisit if support cases need access to the original
- **Lease scanner free-tier limit** — N scans/mo for unauthenticated users, or strict login gate from day one?
- **Adapter staleness** — how do we know a passing fixture is still representative of live Zillow? Quarterly re-capture is the current plan; revisit if breakage outpaces it.

---

## 15. References

- Plan: `~/.claude/plans/so-what-are-your-valiant-pebble.md`
- Project overview: [README.md](README.md)
- Punch list: [WHATS_LEFT.md](WHATS_LEFT.md)
- UI handoff: [DEV_B_BRIEF.md](DEV_B_BRIEF.md)
- Shared schemas: [packages/shared-types/src/index.ts](packages/shared-types/src/index.ts)
- Stub pricing to replace in Stage 2: [apps/api/src/pricing.ts](apps/api/src/pricing.ts)
- Reference adapter: [apps/extension/src/content/adapters/zillow.ts](apps/extension/src/content/adapters/zillow.ts)

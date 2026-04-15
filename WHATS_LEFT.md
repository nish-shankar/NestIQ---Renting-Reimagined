# NestIQ — Why the Pricing Is Fake and What's Left to Finish

## Why it's fake right now

No deep reason — it just hadn't been wired up yet. Two blockers, both easy:

1. **A RentCast API key is required.** RentCast is the cheapest/best source for rental comps in the US. Sign up at rentcast.io/api — they have a free tier (50 requests/month) for development, paid plans start around $50/mo. The account needs an email + payment info, so it has to be created by the user.
2. **Replacing the stub is a small change.** ~40 lines of `apps/api/src/pricing.ts` need to become real `fetch()` calls. The stub exists to prove the extension → API → sidebar wiring worked end-to-end *before* burning time on a data integration that couldn't be tested without a key anyway. Deliberate sequencing, not a limitation.

Same story for the other "real" data sources — HUD FMR is a free government CSV (no account needed), Google Maps Geocoding needs a Google Cloud billing account, Anthropic needs an API key for the lease scanner. None of it is technically hard; it's all "sign up, get key, drop it in `.env`, write the integration."

**With a RentCast key and an Anthropic key, Price Intelligence and the Lease Scanner can become real in one work session.**

---

## What's left to finish the extension "properly" (Lean MVP → launchable)

Against the 4-month plan in `~/.claude/plans/golden-crunching-snowglobe.md` (§8), here's the gap list, roughly ordered:

### Must-have for launch

1. **Real RentCast integration** — replace the stub with actual comps + median + range. Cache results by normalized address (24h TTL) to keep provider costs manageable. *Needs: RentCast key. ~1 day.*
2. **HUD Fair Market Rents load** — one-time ETL job that downloads the annual CSV and loads it into Postgres as a cross-check floor. *Free. ~half a day.*
3. **Apartments.com adapter** — same pattern as the Zillow one. Apartments.com is a totally different DOM/JSON structure so it's a from-scratch adapter. *~1–2 days.*
4. **Redfin adapter** — Redfin has a semi-public JSON endpoint, which makes it the easiest of the three. *~1 day.*
5. **Fixture test harness** — save 10 real HTML snapshots per site, run adapters against them in CI. Without this, adapters break silently when sites redesign and you only find out from user complaints. *~1 day.*
6. **Lease Red Flag Scanner** — the second headline feature of the MVP. PDF upload → text extraction (`pdf-parse`) → Claude with a structured-output prompt → a list of flagged clauses with severity, explanation, and recommendation. Clause library for CA/TX/NY needs attorney review before launch but the engineering can happen in parallel. *Needs: Anthropic key. ~3–5 days for a working v1, longer with the clause library.*
7. **Postgres + database layer** — right now there's no DB at all. Need `users`, `listings`, `price_snapshots`, `lease_scans` tables via Drizzle migrations. Supabase or Neon for hosting. *~1 day.*
8. **Auth (Clerk)** — users need accounts before they can be charged. *~half a day.*
9. **Stripe billing** — Pro at $12/mo. Feature gates in the extension that check subscription status. *~1 day.*
10. **Next.js dashboard (minimal)** — signup, login, billing portal, lease upload history. Most of the product lives in the extension; the dashboard is just account management. *~2 days for a minimal version.*
11. **Address normalization + cache layer** — Google Maps Geocoding to turn "133 Mathilda Dr, Stockton, IL" into a canonical form so the cache actually hits. Without this, RentCast bills for every listing reload. *Needs: Google Maps key. ~half a day.*
12. **Production deployment** — API on Fly.io or Render, dashboard on Vercel, Postgres on Supabase, Redis on Upstash. Secrets via Doppler. *~1 day.*
13. **Privacy policy + terms of service** — required for Chrome Web Store submission. Copy a template and customize. *~half a day + legal review.*
14. **Chrome Web Store submission** — screenshots, description, privacy disclosures, $5 developer fee. First review usually takes 1–3 days; rejections are common so budget for a second pass. *~1 day of prep + review time.*

### Nice-to-have for launch but can ship after

15. **Firefox build** — the same codebase should work with minimal tweaks via `webextension-polyfill`.
16. **Observability** — Sentry for errors, basic PostHog on the dashboard (not the extension).
17. **Rate limiting + abuse protection** on the API so one user can't burn the RentCast budget.

### Explicitly deferred to v2 (not blocking launch)

Landlord reputation, neighborhood intelligence (Walk Score, GreatSchools, FEMA, 311, permits), true cost calculator, negotiation coach, buyer mode, investor mode + investment dashboard, community review layer, Realtor.com/Trulia/Craigslist/FB Marketplace/LoopNet adapters, admin console, referral partnerships.

---

## Realistic remaining effort

Probably **6–10 weeks** of focused one-person work to get items 1–14 done well, with the lease scanner and the three adapters being the biggest chunks. Roughly consistent with the 4-month plan, which assumed legal, design, and customer-development work in parallel.

---

## Current state of the pricing stub (for reference)

Today the "overpriced / slightly_high / fair" label comes from a deterministic stub in `apps/api/src/pricing.ts`. It:

1. Seeds a pseudo-random number from a hash of `address + beds`. Same listing always gets the same "market median."
2. Picks a base rent by bedroom count from a hard-coded table (`[1400, 1700, 2100, 2600, 3100]` for 0BR–4BR).
3. Jitters it by ±15% to produce a fake median.
4. Compares the listed price to that median:
   - Within +5% → `fair`
   - +5% to +15% → `slightly_high`
   - Above +15% → `overpriced`
5. Fabricates a range and sample size.

The response *shape* is real (matches the schema the sidebar consumes), but there is zero real market data behind it. The `RENTCAST_API_KEY` slot in `.env.example` is empty.

## What it's supposed to do

1. Take the listing address + beds/baths/sqft from the adapter.
2. Call **RentCast's comparable-rentals API** to compute a real median and range across ~20–30 actual active listings in the same zip code.
3. Cross-reference against **HUD Fair Market Rent** as a sanity-check floor.
4. Factor in **days-on-market** and **price history** from the listing adapter.
5. Return a verdict with citations: *"Based on 24 active 2BR rentals within 1 mi, median $2,095, this listing is 24% above median."*

import type {
  ListingData,
  PriceCheckResponse,
  PriceVerdictLabel,
} from "@nestiq/shared-types";

/**
 * Deterministic stub price model. Replace with RentCast comps + HUD FMR
 * cross-reference once the RentCast key is wired up. Seeded off address+beds
 * so the same listing always returns the same verdict during development.
 */
export function computePriceVerdict(listing: ListingData): PriceCheckResponse {
  const seed = hash(`${listing.address}|${listing.beds ?? 0}`);
  const rand = mulberry32(seed);

  const baseByBeds = [1400, 1700, 2100, 2600, 3100];
  const beds = Math.min(listing.beds ?? 1, 4);
  const base = baseByBeds[beds] * (0.9 + rand() * 0.3);

  const marketMedian = Math.round(base);
  const marketLow = Math.round(base * 0.9);
  const marketHigh = Math.round(base * 1.12);
  const pctAboveMedian = (listing.price - marketMedian) / marketMedian;

  let verdict: PriceVerdictLabel;
  if (pctAboveMedian <= 0.05) verdict = "fair";
  else if (pctAboveMedian <= 0.15) verdict = "slightly_high";
  else verdict = "overpriced";

  const explanation = buildExplanation({
    verdict,
    listing,
    marketLow,
    marketHigh,
    pctAboveMedian,
  });

  return {
    verdict,
    listedPrice: listing.price,
    marketLow,
    marketHigh,
    marketMedian,
    pctAboveMedian: Number(pctAboveMedian.toFixed(3)),
    sampleSize: 12 + Math.floor(rand() * 20),
    explanation,
  };
}

function buildExplanation(args: {
  verdict: PriceVerdictLabel;
  listing: ListingData;
  marketLow: number;
  marketHigh: number;
  pctAboveMedian: number;
}): string {
  const { verdict, listing, marketLow, marketHigh, pctAboveMedian } = args;
  const bedLabel = listing.beds ? `${listing.beds}BR` : "units";
  const zip = listing.zip ?? "this area";
  const range = `$${marketLow.toLocaleString()}–$${marketHigh.toLocaleString()}`;
  const asking = `$${listing.price.toLocaleString()}`;
  const pct = Math.round(pctAboveMedian * 100);

  switch (verdict) {
    case "fair":
      return `${bedLabel} in ${zip} are currently renting for ${range}. This listing at ${asking} is within market.`;
    case "slightly_high":
      return `${bedLabel} in ${zip} are currently renting for ${range}. This listing at ${asking} is about ${pct}% above the median — some negotiation room.`;
    case "overpriced":
      return `${bedLabel} in ${zip} are currently renting for ${range}. This listing at ${asking} is ${pct}% above the median. Strong negotiating position.`;
    default:
      return "Not enough comparable data yet.";
  }
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a: number) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

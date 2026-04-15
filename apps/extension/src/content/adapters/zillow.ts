import type { ListingData } from "@nestiq/shared-types";
import type { ListingAdapter } from "./types";

/**
 * Zillow adapter.
 *
 * Strategy: prefer JSON-LD (schema.org markup) because it is the most
 * stable surface Zillow exposes. Fall back to deep-walking __NEXT_DATA__
 * (Zillow reshapes this blob every few months), then to DOM scraping.
 */
export const zillowAdapter: ListingAdapter = {
  source: "zillow",

  matches(url) {
    return (
      url.includes("zillow.com/homedetails/") ||
      url.includes("zillow.com/b/") ||
      /zillow\.com\/apartments\//.test(url) ||
      /zillow\.com\/community\//.test(url)
    );
  },

  extract() {
    const fromJsonLd = extractFromJsonLd();
    if (fromJsonLd) {
      console.log("[NestIQ] extracted via JSON-LD", fromJsonLd);
      return fromJsonLd;
    }
    const fromNextData = extractFromNextData();
    if (fromNextData) {
      console.log("[NestIQ] extracted via __NEXT_DATA__", fromNextData);
      return fromNextData;
    }
    const fromDom = extractFromDom();
    if (fromDom) {
      console.log("[NestIQ] extracted via DOM", fromDom);
      return fromDom;
    }
    console.log("[NestIQ] no extraction path succeeded on this page");
    return null;
  },
};

// deno-lint-ignore no-explicit-any
type AnyObj = Record<string, any>;

function extractFromJsonLd(): ListingData | null {
  const scripts = document.querySelectorAll<HTMLScriptElement>(
    'script[type="application/ld+json"]'
  );
  for (const s of scripts) {
    if (!s.textContent) continue;
    try {
      const parsed = JSON.parse(s.textContent);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      for (const entry of arr) {
        const listing = listingFromJsonLd(entry);
        if (listing) return listing;
      }
    } catch {
      /* ignore malformed ld+json */
    }
  }
  return null;
}

function listingFromJsonLd(node: AnyObj): ListingData | null {
  if (!node || typeof node !== "object") return null;
  const types = ([] as string[]).concat(node["@type"] ?? []);
  const isPlace = types.some((t) =>
    /Residence|House|Apartment|Product|SingleFamilyResidence|Place/i.test(t)
  );
  if (!isPlace) return null;

  const addrNode = node.address ?? node.itemOffered?.address;
  if (!addrNode) return null;
  const streetAddress = addrNode.streetAddress ?? "";
  const city = addrNode.addressLocality ?? undefined;
  const state = addrNode.addressRegion ?? undefined;
  const zip = addrNode.postalCode ?? undefined;

  const offer = node.offers ?? node.itemOffered?.offers;
  const priceRaw =
    offer?.price ?? node.price ?? node.offers?.[0]?.price ?? null;
  const price = Number(String(priceRaw ?? "").replace(/[^\d.]/g, ""));
  if (!price) return null;

  return {
    source: "zillow",
    url: window.location.href,
    address: [streetAddress, city, state].filter(Boolean).join(", "),
    city,
    state,
    zip,
    price,
    beds: numOrUndef(node.numberOfRooms ?? node.numberOfBedrooms),
    baths: numOrUndef(node.numberOfBathroomsTotal),
    sqft: numOrUndef(node.floorSize?.value),
    listingType: isRentalUrl() ? "rent" : "sale",
  };
}

function extractFromNextData(): ListingData | null {
  const script = document.getElementById("__NEXT_DATA__");
  if (!script?.textContent) return null;
  let json: AnyObj;
  try {
    json = JSON.parse(script.textContent);
  } catch {
    return null;
  }

  const property = deepFindProperty(json);
  if (!property) return null;

  const addr = property.address ?? {};
  const address =
    typeof addr === "string"
      ? addr
      : [addr.streetAddress, addr.city, addr.state]
          .filter(Boolean)
          .join(", ");
  if (!address) return null;

  const price = Number(
    property.price ??
      property.unformattedPrice ??
      property.listPrice ??
      property.rentZestimate ??
      0
  );
  if (!price) return null;

  const listingType: ListingData["listingType"] =
    property.homeStatus === "FOR_RENT" ||
    property.hdpTypes?.includes?.("FOR_RENT") ||
    isRentalUrl()
      ? "rent"
      : "sale";

  return {
    source: "zillow",
    url: window.location.href,
    address,
    city: typeof addr === "object" ? addr.city : undefined,
    state: typeof addr === "object" ? addr.state : undefined,
    zip: typeof addr === "object" ? addr.zipcode : undefined,
    price,
    beds: numOrUndef(property.bedrooms),
    baths: numOrUndef(property.bathrooms),
    sqft: numOrUndef(property.livingArea),
    daysOnMarket: numOrUndef(property.daysOnZillow),
    listingType,
  };
}

/**
 * Deep-walk the Next.js data tree looking for an object that looks like a
 * property record. Zillow keeps moving this around; rather than hard-code
 * a path, find any node with both an address and a price.
 */
function deepFindProperty(root: AnyObj): AnyObj | null {
  const seen = new WeakSet<object>();
  const stack: unknown[] = [root];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;
    if (seen.has(node as object)) continue;
    seen.add(node as object);

    const obj = node as AnyObj;
    const hasAddress =
      obj.address &&
      (typeof obj.address === "string" ||
        obj.address.streetAddress ||
        obj.address.city);
    const hasPrice =
      obj.price != null ||
      obj.unformattedPrice != null ||
      obj.listPrice != null;
    if (hasAddress && hasPrice) return obj;

    for (const key of Object.keys(obj)) stack.push(obj[key]);
  }
  return null;
}

function extractFromDom(): ListingData | null {
  // Price: try several known selectors, then any element whose text looks
  // like "$123,456".
  const priceText =
    document.querySelector('[data-testid="price"]')?.textContent ??
    document.querySelector('span[data-testid="home-details-summary-price"]')
      ?.textContent ??
    findPriceByRegex();
  const price = Number((priceText ?? "").replace(/[^\d]/g, ""));
  if (!price) return null;

  const addressText =
    document.querySelector('h1[data-testid="home-details-summary-address"]')
      ?.textContent ??
    document.querySelector("h1")?.textContent ??
    "";
  const address = addressText.trim();
  if (!address) return null;

  return {
    source: "zillow",
    url: window.location.href,
    address,
    price,
    listingType: isRentalUrl() || /\/mo/i.test(priceText ?? "") ? "rent" : "sale",
  };
}

function findPriceByRegex(): string | null {
  // Walk visible h1/h2/h3/span nodes looking for a $xxx,xxx pattern.
  const candidates = document.querySelectorAll("h1, h2, h3, span, div");
  for (const el of candidates) {
    const text = el.textContent?.trim() ?? "";
    if (/^\$\s?\d{1,3}(,\d{3})+/.test(text)) return text;
  }
  return null;
}

function isRentalUrl(): boolean {
  return /rental|apartments|for[-_]rent/i.test(window.location.href);
}

function numOrUndef(v: unknown): number | undefined {
  if (v == null) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

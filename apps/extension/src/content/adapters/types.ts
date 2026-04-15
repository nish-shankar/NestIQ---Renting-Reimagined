import type { ListingData } from "@nestiq/shared-types";

export interface ListingAdapter {
  source: ListingData["source"];
  /** Return true if this adapter handles the current URL. */
  matches(url: string): boolean;
  /** Extract listing data from the current page DOM, or null if not a listing page. */
  extract(): ListingData | null;
  /** CSS selector whose mutation should trigger a re-extraction (SPA navigation). */
  observeSelector?: string;
}

import type { ListingAdapter } from "./types";
import { zillowAdapter } from "./zillow";

export const adapters: ListingAdapter[] = [zillowAdapter];

export function findAdapter(url: string): ListingAdapter | null {
  return adapters.find((a) => a.matches(url)) ?? null;
}

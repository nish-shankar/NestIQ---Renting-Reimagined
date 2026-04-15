import { z } from "zod";

export const ListingSourceSchema = z.enum([
  "zillow",
  "apartments",
  "redfin",
]);
export type ListingSource = z.infer<typeof ListingSourceSchema>;

export const ListingDataSchema = z.object({
  source: ListingSourceSchema,
  url: z.string().url(),
  address: z.string().min(1),
  city: z.string().optional(),
  state: z.string().length(2).optional(),
  zip: z.string().optional(),
  price: z.number().positive(),
  beds: z.number().int().nonnegative().optional(),
  baths: z.number().nonnegative().optional(),
  sqft: z.number().positive().optional(),
  daysOnMarket: z.number().int().nonnegative().optional(),
  listingType: z.enum(["rent", "sale"]),
});
export type ListingData = z.infer<typeof ListingDataSchema>;

export const PriceVerdictLabelSchema = z.enum([
  "fair",
  "slightly_high",
  "overpriced",
  "unknown",
]);
export type PriceVerdictLabel = z.infer<typeof PriceVerdictLabelSchema>;

export const PriceCheckResponseSchema = z.object({
  verdict: PriceVerdictLabelSchema,
  listedPrice: z.number(),
  marketLow: z.number().nullable(),
  marketHigh: z.number().nullable(),
  marketMedian: z.number().nullable(),
  pctAboveMedian: z.number().nullable(),
  sampleSize: z.number().int().nonnegative(),
  explanation: z.string(),
});
export type PriceCheckResponse = z.infer<typeof PriceCheckResponseSchema>;

export const PriceCheckRequestSchema = ListingDataSchema;
export type PriceCheckRequest = z.infer<typeof PriceCheckRequestSchema>;

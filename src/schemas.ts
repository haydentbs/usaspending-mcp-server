import { z } from "zod";
import { DEFAULT_AWARD_FIELDS, DEFAULT_TRANSACTION_FIELDS } from "./constants.js";

export const ResponseFormatSchema = z
  .enum(["markdown", "json"])
  .default("markdown")
  .describe("Output format: markdown for readable summaries, json for raw structured data.");

export const JsonObjectSchema = z
  .record(z.string(), z.unknown())
  .describe("Raw USAspending API JSON object. Use official field names from the endpoint docs.");

export const PaginationShape = {
  limit: z.number().int().min(1).max(100).default(10).describe("Results per page."),
  page: z.number().int().min(1).default(1).describe("Page number to return.")
};

export const FiltersSchema = JsonObjectSchema.default({}).describe(
  "USAspending AdvancedFilterObject. Common keys include time_period, keywords, agencies, recipient_search_text, award_type_codes, award_ids, naics_codes, psc_codes, and place_of_performance_locations. Specify an explicit time_period for time-sensitive analysis."
);

export const SpendingLevelSchema = z
  .enum(["transactions", "awards", "subawards"])
  .default("transactions");

export const SpendingAwardLevelSchema = z
  .enum(["awards", "subawards"])
  .default("awards");

export const AwardFieldsSchema = z
  .array(z.string())
  .min(1)
  .default(DEFAULT_AWARD_FIELDS)
  .describe("Fields to return. Examples: Award ID, Recipient Name, Award Amount, Awarding Agency, Description, generated_internal_id.");

export const TransactionFieldsSchema = z
  .array(z.string())
  .min(1)
  .default(DEFAULT_TRANSACTION_FIELDS)
  .describe("Transaction fields to return. Examples: Award ID, Mod, Recipient Name, Action Date, Transaction Amount, Awarding Agency, Award Type.");

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { requestUsaSpending, ensureSafeGenericEndpoint, formatApiError } from "./client.js";
import {
  AwardFieldsSchema,
  FiltersSchema,
  JsonObjectSchema,
  PaginationShape,
  ResponseFormatSchema,
  SpendingAwardLevelSchema,
  SpendingLevelSchema,
  TransactionFieldsSchema
} from "./schemas.js";
import { ResponseFormat, formatMoney, table, truncateJson } from "./format.js";

function toolResult(data: unknown, text: string) {
  return {
    content: [{ type: "text" as const, text }],
    structuredContent: data as Record<string, unknown>
  };
}

function errorResult(error: unknown) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: formatApiError(error) }]
  };
}

function asArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
}

function validateAwardSearchFilterGroups(filters: Record<string, unknown>): string | undefined {
  const codes = filters.award_type_codes;
  if (!Array.isArray(codes)) return undefined;
  const groups = new Set(
    codes.map((code) => {
      const value = String(code);
      if (["A", "B", "C", "D"].includes(value)) return "contracts";
      if (value.startsWith("IDV_")) return "idvs";
      if (["02", "03", "04", "05"].includes(value)) return "grants";
      if (["06", "10"].includes(value)) return "direct_payments";
      if (["07", "08", "F003", "F004"].includes(value)) return "loans";
      if (["09", "11", "-1"].includes(value)) return "other";
      return "unknown";
    })
  );
  if (groups.size <= 1) return undefined;
  return `spending_by_award requires award_type_codes from only one award group per call. Split mixed filters into separate calls for contracts, IDVs, grants, direct_payments, loans, and other assistance. Received groups: ${Array.from(groups).join(", ")}.`;
}

function agenciesMarkdown(data: Record<string, unknown>, limit: number): string {
  const rows = asArray(data.results)
    .slice(0, limit)
    .map((agency) => [
      String(agency.agency_name ?? ""),
      String(agency.abbreviation ?? ""),
      String(agency.toptier_code ?? ""),
      formatMoney(agency.obligated_amount),
      formatMoney(agency.outlay_amount)
    ]);
  return `# USAspending Toptier Agencies\n\n${table([
    ["Agency", "Abbrev.", "Code", "Obligations", "Outlays"],
    ...rows
  ])}`;
}

function autocompleteMarkdown(title: string, data: Record<string, unknown>): string {
  const rawResults = data.results;
  if (rawResults && typeof rawResults === "object" && !Array.isArray(rawResults)) {
    const rows: string[][] = [];
    for (const [groupName, groupValue] of Object.entries(rawResults as Record<string, unknown>)) {
      for (const item of asArray(groupValue).slice(0, 10)) {
        const subtiers = asArray(item.subtier_agencies)
          .map((subtier) => `${subtier.name ?? ""} (${subtier.code ?? ""})`)
          .filter(Boolean)
          .slice(0, 3)
          .join("; ");
        const offices = asArray(item.offices).length;
        rows.push([
          String(item.name ?? ""),
          String(item.code ?? ""),
          groupName,
          subtiers || `${offices} office${offices === 1 ? "" : "s"}`
        ]);
      }
    }
    return `# ${title}\n\n${table([["Name", "Code", "Group", "Subtiers / Offices"], ...rows])}`;
  }

  const rows = asArray(rawResults).slice(0, 25).map((item) => {
    const top = item.toptier_agency as Record<string, unknown> | undefined;
    const sub = item.subtier_agency as Record<string, unknown> | undefined;
    return [
      String(item.recipient_name ?? top?.name ?? item.name ?? ""),
      String(item.uei ?? top?.toptier_code ?? ""),
      String(item.duns ?? sub?.name ?? ""),
      String(item.id ?? item.recipient_level ?? "")
    ];
  });
  return `# ${title}\n\n${table([["Name", "Primary ID", "Secondary", "Other"], ...rows])}`;
}

function awardsMarkdown(data: Record<string, unknown>): string {
  const rows = asArray(data.results).map((award) => [
    String(award["Award ID"] ?? award.generated_internal_id ?? ""),
    String(award["Recipient Name"] ?? ""),
    formatMoney(award["Award Amount"]),
    String(award["Awarding Agency"] ?? ""),
    String(award["Start Date"] ?? award["Base Obligation Date"] ?? "")
  ]);
  const metadata = data.page_metadata as Record<string, unknown> | undefined;
  return `# Spending By Award\n\nPage ${metadata?.page ?? data.page ?? "n/a"}; showing ${rows.length} awards.\n\n${table([
    ["Award", "Recipient", "Amount", "Awarding Agency", "Date"],
    ...rows
  ])}`;
}

function transactionsMarkdown(data: Record<string, unknown>): string {
  const rows = asArray(data.results).map((transaction) => [
    String(transaction["Award ID"] ?? transaction.generated_internal_id ?? ""),
    String(transaction.Mod ?? ""),
    String(transaction["Recipient Name"] ?? ""),
    formatMoney(Number(transaction["Transaction Amount"])),
    String(transaction["Action Date"] ?? ""),
    String(transaction["Awarding Agency"] ?? "")
  ]);
  const metadata = data.page_metadata as Record<string, unknown> | undefined;
  return `# Spending By Transaction\n\nPage ${metadata?.page ?? "n/a"}; showing ${rows.length} transactions.\n\n${table([
    ["Award", "Mod", "Recipient", "Amount", "Action Date", "Awarding Agency"],
    ...rows
  ])}`;
}

function transactionCountMarkdown(data: Record<string, unknown>): string {
  const counts = (data.results ?? {}) as Record<string, unknown>;
  const rows = Object.entries(counts).map(([category, count]) => [category, String(count)]);
  return `# Transaction Counts\n\n${table([["Category", "Count"], ...rows])}`;
}

function categoryMarkdown(data: Record<string, unknown>): string {
  const rows = asArray(data.results).map((item) => [
    String(item.name ?? item.display_name ?? ""),
    String(item.code ?? item.id ?? ""),
    formatMoney(item.amount ?? item.aggregated_amount),
    formatMoney(item.total_outlays)
  ]);
  return `# Spending By Category: ${data.category ?? ""}\n\n${table([
    ["Name", "Code", "Obligations", "Outlays"],
    ...rows
  ])}`;
}

function geographyMarkdown(data: Record<string, unknown>): string {
  const rows = asArray(data.results).map((item) => [
    String(item.display_name ?? ""),
    String(item.shape_code ?? ""),
    formatMoney(item.aggregated_amount),
    String(item.population ?? "n/a"),
    String(item.per_capita ?? "n/a")
  ]);
  return `# Spending By Geography: ${data.geo_layer ?? ""}\n\n${table([
    ["Area", "Code", "Obligations", "Population", "Per Capita"],
    ...rows
  ])}`;
}

function overTimeMarkdown(data: Record<string, unknown>): string {
  const rows = asArray(data.results).map((item) => {
    const period = item.time_period as Record<string, unknown> | undefined;
    return [
      String(period?.fiscal_year ?? period?.calendar_year ?? ""),
      String(period?.quarter ?? period?.month ?? ""),
      formatMoney(item.aggregated_amount),
      formatMoney(item.total_outlays)
    ];
  });
  return `# Spending Over Time: ${data.group ?? ""}\n\n${table([
    ["Year", "Period", "Obligations", "Outlays"],
    ...rows
  ])}`;
}

function newAwardsOverTimeMarkdown(data: Record<string, unknown>): string {
  const rows = asArray(data.results).map((item) => {
    const period = item.time_period as Record<string, unknown> | undefined;
    return [
      String(period?.fiscal_year ?? ""),
      String(period?.quarter ?? period?.month ?? ""),
      String(item.new_award_count_in_period ?? "")
    ];
  });
  return `# New Awards Over Time: ${data.group ?? ""}\n\n${table([
    ["Fiscal Year", "Period", "New Awards"],
    ...rows
  ])}`;
}

function awardDetailMarkdown(data: Record<string, unknown>): string {
  const recipient = data.recipient as Record<string, unknown> | undefined;
  const awarding = data.awarding_agency as Record<string, unknown> | undefined;
  const awardingTop = awarding?.toptier_agency as Record<string, unknown> | undefined;
  return [
    `# Award ${data.generated_unique_award_id ?? data.id ?? ""}`,
    "",
    `- Recipient: ${recipient?.recipient_name ?? "n/a"}`,
    `- Category: ${data.category ?? "n/a"}`,
    `- Type: ${data.type_description ?? data.type ?? "n/a"}`,
    `- Total obligation: ${formatMoney(data.total_obligation)}`,
    `- Awarding agency: ${awardingTop?.name ?? "n/a"}`,
    `- Signed: ${data.date_signed ?? "n/a"}`,
    `- Description: ${data.description ?? "n/a"}`
  ].join("\n");
}

export function registerTools(server: McpServer) {
  server.registerTool(
    "usaspending_list_toptier_agencies",
    {
      title: "List USAspending Toptier Agencies",
      description:
        "List federal toptier agencies with current USAspending budgetary, obligation, and outlay summary fields. No authentication required.",
      inputSchema: {
        limit: z.number().int().min(1).max(500).default(100),
        response_format: ResponseFormatSchema
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    async ({ limit, response_format }) => {
      try {
        const data = await requestUsaSpending<Record<string, unknown>>(
          "GET",
          "/api/v2/references/toptier_agencies/"
        );
        const results = asArray(data.results).slice(0, limit);
        const output = { ...data, results, count: results.length };
        return toolResult(
          output,
          response_format === "json" ? truncateJson(output) : agenciesMarkdown(output, limit)
        );
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "usaspending_autocomplete_recipient",
    {
      title: "Autocomplete USAspending Recipients",
      description:
        "Search recipient names, UEIs, and DUNS values for use in USAspending filters.",
      inputSchema: {
        search_text: z.string().min(2).max(200),
        limit: z.number().int().min(1).max(500).default(10),
        recipient_levels: z.array(z.enum(["C", "P", "R"])).optional(),
        response_format: ResponseFormatSchema
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    async ({ search_text, limit, recipient_levels, response_format }) => {
      try {
        const data = await requestUsaSpending<Record<string, unknown>>(
          "POST",
          "/api/v2/autocomplete/recipient/",
          { search_text, limit, recipient_levels }
        );
        return toolResult(
          data,
          response_format === "json" ? truncateJson(data) : autocompleteMarkdown("Recipient Matches", data)
        );
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "usaspending_autocomplete_agency",
    {
      title: "Autocomplete USAspending Agencies",
      description:
        "Search awarding or funding agency offices for USAspending AdvancedFilterObject agency filters.",
      inputSchema: {
        search_text: z.string().min(2).max(200),
        agency_kind: z.enum(["awarding", "funding"]).default("awarding"),
        limit: z.number().int().min(1).max(100).default(10),
        response_format: ResponseFormatSchema
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    async ({ search_text, agency_kind, limit, response_format }) => {
      try {
        const path =
          agency_kind === "awarding"
            ? "/api/v2/autocomplete/awarding_agency_office/"
            : "/api/v2/autocomplete/funding_agency_office/";
        const data = await requestUsaSpending<Record<string, unknown>>("POST", path, {
          search_text,
          limit
        });
        return toolResult(
          data,
          response_format === "json" ? truncateJson(data) : autocompleteMarkdown(`${agency_kind} Agency Matches`, data)
        );
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "usaspending_search_awards",
    {
      title: "Search USAspending Awards",
      description:
        "Search prime awards or subawards with USAspending AdvancedFilterObject filters and selected fields. Use for questions like top awards for a recipient, agency, date range, award type, NAICS, PSC, or keyword.",
      inputSchema: {
        filters: FiltersSchema,
        fields: AwardFieldsSchema,
        ...PaginationShape,
        sort: z.string().optional(),
        order: z.enum(["asc", "desc"]).default("desc"),
        spending_level: SpendingAwardLevelSchema,
        response_format: ResponseFormatSchema
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    async ({ filters, fields, limit, page, sort, order, spending_level, response_format }) => {
      try {
        const groupError = validateAwardSearchFilterGroups(filters);
        if (groupError) {
          return {
            isError: true,
            content: [{ type: "text" as const, text: groupError }]
          };
        }
        const data = await requestUsaSpending<Record<string, unknown>>(
          "POST",
          "/api/v2/search/spending_by_award/",
          { filters, fields, limit, page, sort, order, spending_level, subawards: spending_level === "subawards" }
        );
        return toolResult(data, response_format === "json" ? truncateJson(data) : awardsMarkdown(data));
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "usaspending_spending_by_category",
    {
      title: "Aggregate USAspending By Category",
      description:
        "Aggregate obligations/outlays by category such as awarding_agency, recipient_duns, naics, psc, federal_account, state_territory, cfda, or defc.",
      inputSchema: {
        category: z.enum([
          "awarding_agency",
          "awarding_subagency",
          "cfda",
          "country",
          "county",
          "defc",
          "district",
          "federal_account",
          "funding_agency",
          "funding_subagency",
          "naics",
          "object_class",
          "program_activity",
          "psc",
          "recipient",
          "recipient_duns",
          "state_territory",
        ]),
        filters: FiltersSchema,
        ...PaginationShape,
        spending_level: SpendingLevelSchema,
        response_format: ResponseFormatSchema
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    async ({ category, filters, limit, page, spending_level, response_format }) => {
      try {
        const data = await requestUsaSpending<Record<string, unknown>>(
          "POST",
          `/api/v2/search/spending_by_category/${category}/`,
          { filters, limit, page, spending_level }
        );
        const output = { category, ...data };
        return toolResult(output, response_format === "json" ? truncateJson(output) : categoryMarkdown(output));
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "usaspending_spending_by_geography",
    {
      title: "Aggregate USAspending By Geography",
      description:
        "Aggregate spending by state, county, congressional district, or country using place of performance or recipient location.",
      inputSchema: {
        filters: FiltersSchema,
        scope: z.enum(["place_of_performance", "recipient_location"]).default("place_of_performance"),
        geo_layer: z.enum(["state", "county", "district", "country"]).default("state"),
        geo_layer_filters: z.array(z.string()).optional(),
        spending_level: SpendingLevelSchema,
        response_format: ResponseFormatSchema
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    async ({ filters, scope, geo_layer, geo_layer_filters, spending_level, response_format }) => {
      try {
        const data = await requestUsaSpending<Record<string, unknown>>(
          "POST",
          "/api/v2/search/spending_by_geography/",
          { filters, scope, geo_layer, geo_layer_filters, spending_level }
        );
        return toolResult(data, response_format === "json" ? truncateJson(data) : geographyMarkdown(data));
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "usaspending_spending_over_time",
    {
      title: "Aggregate USAspending Over Time",
      description:
        "Aggregate obligations and outlays over fiscal years, calendar years, quarters, or months for a USAspending filter set.",
      inputSchema: {
        group: z.enum(["calendar_year", "fiscal_year", "quarter", "month"]).default("fiscal_year"),
        filters: FiltersSchema,
        spending_level: SpendingLevelSchema,
        response_format: ResponseFormatSchema
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    async ({ group, filters, spending_level, response_format }) => {
      try {
        const data = await requestUsaSpending<Record<string, unknown>>(
          "POST",
          "/api/v2/search/spending_over_time/",
          { group, filters, spending_level }
        );
        return toolResult(data, response_format === "json" ? truncateJson(data) : overTimeMarkdown(data));
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "usaspending_new_awards_over_time",
    {
      title: "Count New USAspending Awards Over Time",
      description:
        "Count new awards for a specific USAspending recipient over fiscal years, quarters, or months. Requires a recipient_id hash such as values returned by /api/v2/recipient/duns/.",
      inputSchema: {
        group: z.enum(["fiscal_year", "quarter", "month"]).default("quarter"),
        filters: z.object({
          recipient_id: z
            .string()
            .min(1)
            .describe("USAspending recipient hash, for example 6cf5fb1b-4988-d087-5dc1-70939d8fc6c4-C."),
          time_period: z
            .array(
              z.object({
                start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
                end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
              })
            )
            .optional()
            .describe("Optional date ranges. USAspending currently limits search start dates to 2007-10-01 or later.")
        }),
        response_format: ResponseFormatSchema
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    async ({ group, filters, response_format }) => {
      try {
        const data = await requestUsaSpending<Record<string, unknown>>(
          "POST",
          "/api/v2/search/new_awards_over_time/",
          { group, filters }
        );
        return toolResult(data, response_format === "json" ? truncateJson(data) : newAwardsOverTimeMarkdown(data));
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "usaspending_search_transactions",
    {
      title: "Search USAspending Transactions",
      description:
        "Search individual transaction records with USAspending AdvancedFilterObject filters. Use when award-level results are too aggregated and you need action dates, modifications, or transaction amounts.",
      inputSchema: {
        filters: FiltersSchema,
        fields: TransactionFieldsSchema,
        ...PaginationShape,
        sort: z.string().default("Transaction Amount"),
        order: z.enum(["asc", "desc"]).default("desc"),
        response_format: ResponseFormatSchema
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    async ({ filters, fields, limit, page, sort, order, response_format }) => {
      try {
        const data = await requestUsaSpending<Record<string, unknown>>(
          "POST",
          "/api/v2/search/spending_by_transaction/",
          { filters, fields, limit, page, sort, order }
        );
        return toolResult(data, response_format === "json" ? truncateJson(data) : transactionsMarkdown(data));
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "usaspending_count_transactions",
    {
      title: "Count USAspending Transactions",
      description:
        "Count matching transaction records grouped by award category: contracts, grants, direct payments, loans, IDVs, and other.",
      inputSchema: {
        filters: FiltersSchema,
        response_format: ResponseFormatSchema
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    async ({ filters, response_format }) => {
      try {
        const data = await requestUsaSpending<Record<string, unknown>>(
          "POST",
          "/api/v2/search/spending_by_transaction_count/",
          { filters }
        );
        return toolResult(data, response_format === "json" ? truncateJson(data) : transactionCountMarkdown(data));
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "usaspending_get_award",
    {
      title: "Get USAspending Award Detail",
      description:
        "Get detailed USAspending award profile data by generated unique award ID or internal award database ID.",
      inputSchema: {
        award_id: z.string().min(1).max(300),
        response_format: ResponseFormatSchema
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    async ({ award_id, response_format }) => {
      try {
        const data = await requestUsaSpending<Record<string, unknown>>(
          "GET",
          `/api/v2/awards/${encodeURIComponent(award_id)}/`
        );
        return toolResult(data, response_format === "json" ? truncateJson(data) : awardDetailMarkdown(data));
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "usaspending_call_endpoint",
    {
      title: "Call Safe USAspending Endpoint",
      description:
        "Call a documented read-only USAspending v2 endpoint that is not covered by a purpose-built tool. Blocks download and bulk_download paths. Use only with official /api/v2/ endpoints.",
      inputSchema: {
        method: z.enum(["GET", "POST"]).default("GET"),
        endpoint_path: z.string().startsWith("/api/v2/"),
        body: JsonObjectSchema.default({}),
        query: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
        response_format: ResponseFormatSchema
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    async ({ method, endpoint_path, body, query, response_format }) => {
      try {
        const safePath = ensureSafeGenericEndpoint(endpoint_path);
        const data = await requestUsaSpending<Record<string, unknown>>(method, safePath, body, query);
        return toolResult(data, response_format === "json" ? truncateJson(data) : `# USAspending Response\n\n\`\`\`json\n${truncateJson(data)}\n\`\`\``);
      } catch (error) {
        return errorResult(error);
      }
    }
  );
}

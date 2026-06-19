import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

type ToolCall = [string, Record<string, unknown>, boolean?];

function firstText(result: Awaited<ReturnType<Client["callTool"]>>): string {
  const first = Array.isArray(result.content) ? result.content[0] : undefined;
  if (first && typeof first === "object" && "text" in first && typeof first.text === "string") {
    return first.text;
  }
  return "";
}

const fy2025ContractFilters = {
  time_period: [{ start_date: "2024-10-01", end_date: "2025-09-30" }],
  award_type_codes: ["A", "B", "C", "D"]
};

const calls: ToolCall[] = [
  ["usaspending_list_toptier_agencies", { limit: 3, response_format: "json" }],
  ["usaspending_autocomplete_recipient", { search_text: "Lockheed", limit: 2, response_format: "json" }],
  ["usaspending_autocomplete_agency", { search_text: "Defense", agency_kind: "awarding", limit: 2, response_format: "markdown" }],
  [
    "usaspending_search_awards",
    {
      filters: fy2025ContractFilters,
      fields: ["Award ID", "Recipient Name", "Award Amount", "Awarding Agency", "generated_internal_id"],
      limit: 2,
      page: 1,
      spending_level: "awards",
      response_format: "json"
    }
  ],
  [
    "usaspending_spending_by_category",
    {
      category: "awarding_agency",
      filters: fy2025ContractFilters,
      limit: 2,
      page: 1,
      spending_level: "transactions",
      response_format: "json"
    }
  ],
  [
    "usaspending_spending_by_geography",
    {
      filters: fy2025ContractFilters,
      scope: "place_of_performance",
      geo_layer: "state",
      spending_level: "transactions",
      response_format: "json"
    }
  ],
  [
    "usaspending_spending_over_time",
    {
      group: "fiscal_year",
      filters: {
        time_period: [{ start_date: "2020-10-01", end_date: "2025-09-30" }],
        award_type_codes: ["A", "B", "C", "D"]
      },
      spending_level: "transactions",
      response_format: "json"
    }
  ],
  [
    "usaspending_new_awards_over_time",
    {
      group: "fiscal_year",
      filters: {
        recipient_id: "6cf5fb1b-4988-d087-5dc1-70939d8fc6c4-C",
        time_period: [{ start_date: "2024-10-01", end_date: "2025-09-30" }]
      },
      response_format: "json"
    }
  ],
  [
    "usaspending_search_transactions",
    {
      filters: fy2025ContractFilters,
      fields: ["Award ID", "Mod", "Recipient Name", "Action Date", "Transaction Amount", "Awarding Agency"],
      limit: 2,
      page: 1,
      response_format: "json"
    }
  ],
  ["usaspending_count_transactions", { filters: fy2025ContractFilters, response_format: "json" }],
  ["usaspending_call_endpoint", { method: "GET", endpoint_path: "/api/v2/references/toptier_agencies/", response_format: "json" }],
  [
    "usaspending_call_endpoint",
    { method: "GET", endpoint_path: "/api/v2/download/status/", response_format: "json" },
    true
  ]
];

const client = new Client({ name: "usaspending-regression", version: "0.0.1" });
const transport = new StdioClientTransport({ command: "node", args: ["dist/index.js"] });
await client.connect(transport);

const tools = await client.listTools();
const names = new Set(tools.tools.map((tool) => tool.name));
for (const [name] of calls) {
  if (!names.has(name)) {
    throw new Error(`Missing MCP tool: ${name}`);
  }
}

let awardId: string | undefined;
for (const [name, args, expectError] of calls) {
  const result = await client.callTool({ name, arguments: args });
  const isError = result.isError === true;
  const expectedError = expectError === true;
  if (expectedError !== isError) {
    throw new Error(`${name} expected isError=${expectedError} but got ${isError}: ${firstText(result)}`);
  }
  const text = firstText(result);
  if (!text.trim()) {
    throw new Error(`${name} returned empty content`);
  }
  if (name === "usaspending_search_awards" && !isError) {
    const parsed = JSON.parse(text) as { results?: Array<Record<string, unknown>> };
    awardId = parsed.results?.[0]?.generated_internal_id as string | undefined;
  }
  console.log(`${isError ? "expected-error" : "ok"} ${name}`);
}

if (!awardId) {
  throw new Error("Award search did not return generated_internal_id for award detail test.");
}

const award = await client.callTool({
  name: "usaspending_get_award",
  arguments: { award_id: awardId, response_format: "json" }
});
if (award.isError) {
  throw new Error(`usaspending_get_award failed: ${firstText(award)}`);
}
console.log("ok usaspending_get_award");

await client.close();

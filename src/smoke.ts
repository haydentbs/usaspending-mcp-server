import { requestUsaSpending } from "./client.js";

const agencies = await requestUsaSpending<{ results: unknown[] }>(
  "GET",
  "/api/v2/references/toptier_agencies/"
);
console.log(`toptier agencies: ${agencies.results.length}`);

const awards = await requestUsaSpending<{ results: unknown[] }>(
  "POST",
  "/api/v2/search/spending_by_award/",
  {
    limit: 1,
    page: 1,
    filters: {
      time_period: [{ start_date: "2024-10-01", end_date: "2025-09-30" }],
      award_type_codes: ["A", "B", "C", "D"]
    },
    fields: ["Award ID", "Recipient Name", "Award Amount", "Awarding Agency"]
  }
);
console.log(`award search results: ${awards.results.length}`);

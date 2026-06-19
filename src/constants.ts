export const API_BASE_URL =
  process.env.USASPENDING_API_BASE_URL ?? "https://api.usaspending.gov";

export const USER_AGENT =
  process.env.USASPENDING_USER_AGENT ?? "usaspending-mcp-server/0.1.0";

export const DEFAULT_AWARD_FIELDS = [
  "Award ID",
  "Recipient Name",
  "Start Date",
  "End Date",
  "Award Amount",
  "Total Outlays",
  "Awarding Agency",
  "Awarding Sub Agency",
  "Funding Agency",
  "Funding Sub Agency",
  "Award Type",
  "Description",
  "generated_internal_id"
];

export const DEFAULT_TRANSACTION_FIELDS = [
  "Award ID",
  "Mod",
  "Recipient Name",
  "Action Date",
  "Transaction Amount",
  "Awarding Agency",
  "Awarding Sub Agency",
  "Award Type",
  "generated_internal_id"
];

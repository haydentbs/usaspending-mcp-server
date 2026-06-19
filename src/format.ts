export type ResponseFormat = "markdown" | "json";

export function formatMoney(value: unknown): string {
  if (typeof value !== "number" || Number.isNaN(value)) return "n/a";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0
  }).format(value);
}

export function truncateJson(value: unknown, maxChars = 16000): string {
  const json = JSON.stringify(value, null, 2);
  if (json.length <= maxChars) return json;
  return `${json.slice(0, maxChars)}\n... truncated; request fewer results or use response_format=json for structuredContent`;
}

export function table(rows: string[][]): string {
  if (rows.length === 0) return "";
  const widths = rows[0].map((_, column) =>
    Math.max(...rows.map((row) => String(row[column] ?? "").length))
  );
  return rows
    .map((row, rowIndex) => {
      const line = `| ${row
        .map((cell, index) => String(cell ?? "").padEnd(widths[index]))
        .join(" | ")} |`;
      if (rowIndex === 0) {
        return `${line}\n| ${widths.map((width) => "-".repeat(width)).join(" | ")} |`;
      }
      return line;
    })
    .join("\n");
}

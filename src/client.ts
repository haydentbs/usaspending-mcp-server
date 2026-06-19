import { API_BASE_URL, USER_AGENT } from "./constants.js";

type HttpMethod = "GET" | "POST";

const REQUEST_TIMEOUT_MS = Number(process.env.USASPENDING_TIMEOUT_MS ?? 30000);

export class UsaSpendingApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly details?: unknown
  ) {
    super(message);
    this.name = "UsaSpendingApiError";
  }
}

function normalizePath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed.startsWith("/api/v2/")) {
    throw new UsaSpendingApiError(
      "Endpoint path must start with /api/v2/. Try a documented USAspending v2 path such as /api/v2/search/spending_by_award/."
    );
  }
  if (trimmed.includes("..")) {
    throw new UsaSpendingApiError("Endpoint path cannot contain '..'.");
  }
  return trimmed;
}

export function ensureSafeGenericEndpoint(path: string): string {
  const normalized = normalizePath(path);
  if (normalized === "/api/v2/download/count/") {
    return normalized;
  }
  const blockedPrefixes = [
    "/api/v2/download/",
    "/api/v2/bulk_download/"
  ];
  if (blockedPrefixes.some((prefix) => normalized.startsWith(prefix))) {
    throw new UsaSpendingApiError(
      "Download and bulk_download endpoints are intentionally blocked by the generic tool because they generate jobs or zipped files. Add a purpose-built tool if you need that workflow."
    );
  }
  return normalized;
}

export async function requestUsaSpending<T>(
  method: HttpMethod,
  path: string,
  body?: unknown,
  query?: Record<string, string | number | boolean | undefined>
): Promise<T> {
  const normalizedPath = normalizePath(path);
  const url = new URL(normalizedPath, API_BASE_URL);

  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) {
      url.searchParams.set(key, String(value));
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const response = await fetch(url, {
    method,
    signal: controller.signal,
    headers: {
      Accept: "application/json",
      "User-Agent": USER_AGENT,
      ...(method === "POST" ? { "Content-Type": "application/json" } : {})
    },
    body: method === "POST" ? JSON.stringify(body ?? {}) : undefined
  }).finally(() => clearTimeout(timeout));

  const text = await response.text();
  let parsed: unknown = text;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!response.ok) {
    const hint =
      response.status === 400
        ? "Check filter names, date format YYYY-MM-DD, fields, pagination, and enum values against the USAspending endpoint docs."
        : "Try again later or narrow the query if the API is timing out.";
    throw new UsaSpendingApiError(
      `USAspending API returned HTTP ${response.status}. ${hint}`,
      response.status,
      parsed
    );
  }

  return parsed as T;
}

export function formatApiError(error: unknown): string {
  if (error instanceof UsaSpendingApiError) {
    const detailText =
      error.details === undefined
        ? ""
        : `\n\nDetails:\n${JSON.stringify(error.details, null, 2).slice(0, 4000)}`;
    return `${error.message}${detailText}`;
  }
  if (error instanceof Error) {
    return `${error.message}. Confirm your network connection and retry with a narrower request.`;
  }
  return "Unknown USAspending API error. Retry with a narrower request.";
}

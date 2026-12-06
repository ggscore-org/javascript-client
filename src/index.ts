export type QueryValue = string | number | boolean | null | undefined;
export type Query = Record<string, QueryValue>;

export interface ListMeta {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

export interface ListResponse<T = Record<string, unknown>> {
  data: T[];
  meta: ListMeta;
}

export interface ClientOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
  fetch?: typeof fetch;
}

export interface IterateMatchesOptions extends Query {
  pageSize?: number;
  maxPages?: number | null;
}

export interface GGScoreErrorOptions {
  status?: number;
  body?: unknown;
  retryAfter?: number;
  cause?: unknown;
}

export class GGScoreError extends Error {
  readonly status?: number;
  readonly body?: unknown;
  readonly retryAfter?: number;

  constructor(message: string, options: GGScoreErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.name = "GGScoreError";
    this.status = options.status;
    this.body = options.body;
    this.retryAfter = options.retryAfter;
  }
}

export class AuthenticationError extends GGScoreError {
  constructor(message: string, options: GGScoreErrorOptions = {}) {
    super(message, options);
    this.name = "AuthenticationError";
  }
}

export class NotFoundError extends GGScoreError {
  constructor(message: string, options: GGScoreErrorOptions = {}) {
    super(message, options);
    this.name = "NotFoundError";
  }
}

export class RateLimitError extends GGScoreError {
  constructor(message: string, options: GGScoreErrorOptions = {}) {
    super(message, options);
    this.name = "RateLimitError";
  }
}

const RETRYABLE_STATUSES = new Set([408, 500, 502, 503, 504]);
const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function errorDetail(body: unknown, fallback: string): string {
  if (typeof body !== "object" || body === null) return fallback;
  const record = body as Record<string, unknown>;
  const detail = record.detail ?? record.message;
  if (typeof detail === "string") return detail;
  if (typeof detail === "object" && detail !== null) {
    const nested = detail as Record<string, unknown>;
    if (typeof nested.message === "string") return nested.message;
  }
  return fallback;
}

function retryAfter(headers: Headers): number | undefined {
  const raw = headers.get("Retry-After");
  if (!raw) return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.max(0, value) : undefined;
}

function httpError(response: Response, body: unknown): GGScoreError {
  const options = {
    status: response.status,
    body,
    retryAfter: retryAfter(response.headers),
  };
  const message = errorDetail(body, response.statusText || `HTTP ${response.status}`);
  if (response.status === 401) return new AuthenticationError(message, options);
  if (response.status === 404) return new NotFoundError(message, options);
  if (response.status === 429) {
    return new RateLimitError(`${message} — wait for Retry-After, cache, or upgrade.`, options);
  }
  return new GGScoreError(message, options);
}

export class GGScoreClient {
  readonly baseUrl: string;
  readonly maxRetries: number;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ClientOptions = {}) {
    const apiKey = options.apiKey ?? process.env.GGSCORE_API_KEY ?? process.env.CS2_MATCH_API_KEY;
    if (!apiKey?.trim()) {
      throw new AuthenticationError(
        "Set GGSCORE_API_KEY or pass apiKey. Get a key at https://ggscore.net",
      );
    }
    if (typeof (options.fetch ?? globalThis.fetch) !== "function") {
      throw new GGScoreError("Node.js 20+ or a fetch implementation is required");
    }
    this.apiKey = apiKey.trim();
    this.baseUrl = (
      options.baseUrl ?? process.env.GGSCORE_API_BASE ?? "https://api.ggscore.net"
    ).replace(/\/$/, "");
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.maxRetries = Math.max(0, options.maxRetries ?? 2);
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  private async request<T>(path: string, query?: Query): Promise<T> {
    const url = new URL(path, this.baseUrl);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== null && value !== undefined) url.searchParams.set(key, String(value));
    }

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          headers: { "X-API-Key": this.apiKey, Accept: "application/json" },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (error) {
        if (attempt >= this.maxRetries) {
          throw new GGScoreError(`Network request failed: ${String(error)}`, { cause: error });
        }
        await sleep(Math.min(250 * 2 ** attempt, 5_000));
        continue;
      }

      const text = await response.text();
      let body: unknown = text;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        // Preserve non-JSON error bodies for diagnostics.
      }
      if (response.ok) return body as T;
      if (!RETRYABLE_STATUSES.has(response.status) || attempt >= this.maxRetries) {
        throw httpError(response, body);
      }
      const reset = retryAfter(response.headers);
      await sleep(Math.min(reset === undefined ? 250 * 2 ** attempt : reset * 1000, 5_000));
    }
    throw new GGScoreError("Unreachable request state");
  }

  matches<T = Record<string, unknown>>(query: Query = {}): Promise<ListResponse<T>> {
    return this.request("/api/v2/matches", { page: 1, limit: 10, ...query });
  }

  matchesLatest<T = Record<string, unknown>>(query: Query = {}): Promise<ListResponse<T>> {
    return this.request("/api/v2/matches/latest", { limit: 10, ...query });
  }

  upcomingMatches<T = Record<string, unknown>>(query: Query = {}): Promise<ListResponse<T>> {
    return this.request("/api/v2/upcoming_matches", { page: 1, limit: 10, ...query });
  }

  match<T = Record<string, unknown>>(id: string): Promise<T> {
    return this.request(`/api/v2/match/${encodeURIComponent(id)}`);
  }

  teams<T = Record<string, unknown>>(query: Query = {}): Promise<ListResponse<T>> {
    return this.request("/api/v2/teams", { page: 1, limit: 50, ...query });
  }

  team<T = Record<string, unknown>>(id: string): Promise<T> {
    return this.request(`/api/v2/team/${encodeURIComponent(id)}`);
  }

  events<T = Record<string, unknown>>(query: Query = {}): Promise<ListResponse<T>> {
    return this.request("/api/v2/events", { page: 1, limit: 50, ...query });
  }

  event<T = Record<string, unknown>>(id: string): Promise<T> {
    return this.request(`/api/v2/event/${encodeURIComponent(id)}`);
  }

  player<T = Record<string, unknown>>(id: string, recentLimit = 10): Promise<T> {
    return this.request(`/api/v2/player/${encodeURIComponent(id)}`, { recent_limit: recentLimit });
  }

  countries<T = Record<string, unknown>>(query: Query = {}): Promise<T[]> {
    return this.request("/api/v2/countries", query);
  }

  maps<T = Record<string, unknown>>(): Promise<{ items: T[] }> {
    return this.request("/api/v2/maps");
  }

  mapRecentMatches<T = Record<string, unknown>>(slug: string, limit = 30): Promise<{ items: T[] }> {
    return this.request(`/api/v2/maps/${encodeURIComponent(slug)}/recent_matches`, { limit });
  }

  ping(): Promise<{ message: string }> {
    return this.request("/api/v2/ping");
  }

  stats<T = Record<string, unknown>>(): Promise<T> {
    return this.request("/api/v2/stats");
  }

  async *iterateMatches<T = Record<string, unknown>>(
    options: IterateMatchesOptions = {},
  ): AsyncGenerator<T> {
    const { pageSize = 100, maxPages = 1, ...filters } = options;
    let page = 1;
    while (maxPages === null || page <= maxPages) {
      const payload = await this.matches<T>({ ...filters, page, limit: pageSize });
      for (const row of payload.data) yield row;
      if (!payload.data.length || page >= payload.meta.pages) return;
      page += 1;
    }
  }
}

export function createClient(options: ClientOptions = {}): GGScoreClient {
  return new GGScoreClient(options);
}

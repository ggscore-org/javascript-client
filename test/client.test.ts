import assert from "node:assert/strict";
import test from "node:test";
import { GGScoreClient, RateLimitError } from "../src/index.js";

const matchPage = (page: number, pages = 2) => ({
  data: [{ id: `match-${page}`, team_won: { title: "Vitality" }, score_won: 2, score_lose: 0 }],
  meta: { page, limit: 1, total: pages, pages },
});

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });

test("quickstart authenticates and reads data + meta", async () => {
  let requestUrl = "";
  let apiKey = "";
  const client = new GGScoreClient({
    apiKey: "test-key",
    baseUrl: "https://api.test",
    fetch: async (input, init) => {
      requestUrl = String(input);
      apiKey = new Headers(init?.headers).get("X-API-Key") ?? "";
      return json(200, matchPage(1, 1));
    },
  });
  const body = await client.matches({ page: 1, limit: 1 });
  assert.equal(body.data[0].id, "match-1");
  assert.equal(body.meta.pages, 1);
  assert.equal(apiKey, "test-key");
  assert.equal(requestUrl, "https://api.test/api/v2/matches?page=1&limit=1");
});

test("bounded pagination fetches exactly two pages", async () => {
  let calls = 0;
  const client = new GGScoreClient({
    apiKey: "test-key",
    baseUrl: "https://api.test",
    fetch: async (input) => {
      calls += 1;
      const page = Number(new URL(String(input)).searchParams.get("page"));
      return json(200, matchPage(page));
    },
  });
  const rows = [];
  for await (const row of client.iterateMatches({ pageSize: 1, maxPages: 2 })) rows.push(row);
  assert.deepEqual(rows.map((row) => row.id), ["match-1", "match-2"]);
  assert.equal(calls, 2);
});

test("daily quota errors are not retried and expose Retry-After", async () => {
  let calls = 0;
  const client = new GGScoreClient({
    apiKey: "test-key",
    baseUrl: "https://api.test",
    fetch: async () => {
      calls += 1;
      return json(429, { detail: { message: "Daily rate limit exceeded" } }, { "Retry-After": "3600" });
    },
  });
  await assert.rejects(client.matches(), (error: unknown) => {
    assert.ok(error instanceof RateLimitError);
    assert.equal(error.retryAfter, 3600);
    return true;
  });
  assert.equal(calls, 1);
});

test("transient 503 is retried", async () => {
  let calls = 0;
  const client = new GGScoreClient({
    apiKey: "test-key",
    baseUrl: "https://api.test",
    maxRetries: 1,
    fetch: async () => {
      calls += 1;
      return calls === 1 ? json(503, { detail: "unavailable" }) : json(200, matchPage(1, 1));
    },
  });
  assert.equal((await client.matches()).meta.pages, 1);
  assert.equal(calls, 2);
});

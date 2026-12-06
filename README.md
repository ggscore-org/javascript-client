# JavaScript/TypeScript SDK for the GGScore CS2 API

Official zero-runtime-dependency client for [GGScore](https://ggscore.net): finished Counter-Strike 2 matches, fixtures, maps, teams, events, and player box scores in REST JSON.

- Website and free key: [ggscore.net](https://ggscore.net/developers?utm_source=github&utm_medium=referral&utm_campaign=javascript_sdk&utm_content=readme)
- API documentation: [ggscore.net/docs](https://ggscore.net/docs?utm_source=github&utm_medium=referral&utm_campaign=javascript_sdk&utm_content=readme)
- Source: https://github.com/ggscore-org/javascript-client
- Python SDK: https://github.com/ggscore-org/python-client

## Install

```bash
git clone https://github.com/ggscore-org/javascript-client.git
cd javascript-client
npm ci
npm run build
```

Node.js 20+ is required. The package includes TypeScript declarations and uses the built-in `fetch`. npm registry publication is pending `NPM_TOKEN` setup; `npm install ggscore-cs2` will be the install command once that release is available.

## Complete quickstart

```bash
export GGSCORE_API_KEY="your-key"
```

```ts
import { AuthenticationError, GGScoreClient, RateLimitError } from "ggscore-cs2";

if (!process.env.GGSCORE_API_KEY) throw new Error("Set GGSCORE_API_KEY");
const client = new GGScoreClient();

try {
  const results = await client.matches({ page: 1, limit: 5 });
  for (const match of results.data) {
    const won = match.team_won as { title: string };
    const lost = match.team_lose as { title: string };
    console.log(match.id, won.title, `${match.score_won}-${match.score_lose}`, lost.title);
  }
  console.log(`Page ${results.meta.page} of ${results.meta.pages}`);

  const first = results.data[0];
  if (first) console.log(await client.match(String(first.id)));
} catch (error) {
  if (error instanceof AuthenticationError) {
    console.error("Replace GGSCORE_API_KEY");
  } else if (error instanceof RateLimitError) {
    console.error(`Quota exhausted; retry after ${error.retryAfter} seconds`);
  } else {
    throw error;
  }
}
```

You can pass `apiKey`, `baseUrl`, `timeoutMs`, `maxRetries`, or a custom `fetch` to the constructor. `CS2_MATCH_API_KEY` and `GGSCORE_API_BASE` are also supported.

## Bounded pagination

One page is fetched by default so an example cannot accidentally consume an entire prototype quota.

```ts
for await (const match of client.iterateMatches({
  pageSize: 100,
  maxPages: 2,
  played_from: "2026-01-01",
})) {
  console.log(match.id, match.played_at);
}
```

Set `maxPages: null` only for a bounded export with sufficient quota. Lists return `data` + `meta`; stop at `meta.pages` and cache successful GETs by the full URL in your application.

## Errors and retries

- `401` → `AuthenticationError`; fix the key instead of retrying.
- `404` → `NotFoundError`.
- `429` → `RateLimitError`, including `status`, parsed `body`, and numeric `retryAfter` when available. Daily quota responses are never automatically retried.
- Other failures → `GGScoreError`.

Network errors and HTTP `408`, `500`, `502`, `503`, and `504` use bounded exponential backoff. Set `maxRetries: 0` to disable retries.

## Methods

| Method | Endpoint |
|--------|----------|
| `matches(query)` / `matchesLatest(query)` | Finished match lists |
| `iterateMatches(options)` | Bounded async pagination |
| `upcomingMatches(query)` | Scheduled fixtures |
| `match(id)` | One match with available maps and players |
| `teams()` / `team(id)` | Team list and card |
| `events()` / `event(id)` | Event list and card |
| `player(id, recentLimit)` | Player card and recent maps |
| `countries()` | Country directory |
| `maps()` / `mapRecentMatches(slug)` | Map catalog and results |
| `ping()` | API health/authentication probe |
| `stats()` | Aggregate counters |

## Runnable starters

- Discord: https://github.com/ggscore-org/discord-cs2-bot
- Telegram: https://github.com/ggscore-org/telegram-cs2-bot
- Match-data guide: https://ggscore.net/guides/cs2-match-data-api

## Development and releases

```bash
npm ci
npm run build
npm test
npm run contract
npm pack --dry-run
```

CI builds and tests the package, then checks its methods against the live public OpenAPI paths. Versioned GitHub releases publish to npm with provenance through the `npm` environment and `NPM_TOKEN` secret.

## License

MIT

const required = [
  "/api/v2/ping",
  "/api/v2/matches",
  "/api/v2/matches/latest",
  "/api/v2/upcoming_matches",
  "/api/v2/match/{match_id}",
  "/api/v2/teams",
  "/api/v2/team/{team_id}",
  "/api/v2/events",
  "/api/v2/event/{event_id}",
  "/api/v2/player/{player_id}",
  "/api/v2/countries",
  "/api/v2/maps",
  "/api/v2/maps/{slug}/recent_matches",
];
const base = (process.env.GGSCORE_API_BASE || "https://api.ggscore.net").replace(/\/$/, "");
const response = await fetch(base + "/api/v2/openapi-public.json", {
  headers: { Accept: "application/json", "User-Agent": "ggscore-js-contract-test" },
});
if (!response.ok) throw new Error(`OpenAPI request failed: ${response.status}`);
const schema = await response.json();
const missing = required.filter((path) => !schema.paths?.[path]?.get);
if (missing.length) throw new Error(`SDK contract is missing: ${missing.join(", ")}`);
console.log(`OpenAPI contract OK: ${required.length} operations covered`);

// Netlify Function: /api/stats-hist — the Stats page's round history since ORE's day one (owner 12-10: DOJO PASS data).
// These were public files (/stats/days.json, /stats/cal/<YYYY-MM>.json, /stats/w/<char code>.json). build-store-deploy now bakes
// them into stats-hist-w.mjs + stats-hist-cal.mjs next to this function, so only pass holders can read them.
//   ?days=1          → the calendar rows (was /stats/days.json)
//   ?cal=YYYY-MM     → that month's SOLO / MOTHERLODE lists (was /stats/cal/<m>.json)
//   ?w=<char code>   → the wallets starting with that character (was /stats/w/<code>.json)
import { getStore } from "@netlify/blobs";
import { limited } from "./store-ratelimit-core.mjs";
import { passOfRequest } from "./store-pass-core.mjs";

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "private, max-age=600", vary: "authorization" } });

export default async (request) => {
  const blocked = limited(request, "stats-hist", 60); if (blocked) return blocked;
  const pass = await passOfRequest(getStore({ name: "dojo-pass", consistency: "strong" }), request);
  if (!pass.active) return json({ locked: true, signedIn: !!pass.wallet }, 402);
  const q = new URL(request.url).searchParams;
  if (q.get("w")) {
    const code = q.get("w");
    if (!/^\d{2,3}$/.test(code)) return json({ error: "bad code" }, 400);
    const { W } = await import("./stats-hist-w.mjs");
    return json(W[code] || {});
  }
  const { CAL, DAYS } = await import("./stats-hist-cal.mjs");
  if (q.get("days")) return json(DAYS || []);
  if (q.get("cal")) {
    const m = q.get("cal");
    if (!/^\d{4}-\d{2}$/.test(m)) return json({ error: "bad month" }, 400);
    return json(CAL[m] || {});
  }
  return json({ error: "ask for days, cal or w" }, 400);
};

export const config = { path: "/api/stats-hist" };

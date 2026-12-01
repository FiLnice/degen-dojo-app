// Netlify Function: /api/miner?slug=<slug> — public config for a hosted branded miner (/m/<slug>).
//   → {slug, name, degens[25]{name,image,mint?}, wallet?}   (404 if unknown / not approved; wallet = the collection's payout
//     wallet, which gets 1.2% of every deposit in the page's own transaction — owner 2026-11-16)
// Written by /api/miner-requests on approve (Netlify Blobs "miner-requests", key miner:<slug>).
// Public data only. Cached briefly at the edge.
import { limited } from "./store-ratelimit-core.mjs";
import { getStore } from "@netlify/blobs";

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const json = (o, s = 200, cache = "no-store") =>
  new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": cache } });

export default async (request) => {
  const blocked = limited(request, "miner", 60); if (blocked) return blocked;   // 60 / minute / IP (DD-04)
  if (request.method !== "GET") return new Response("GET only", { status: 405 });
  const slug = (new URL(request.url).searchParams.get("slug") || "").toLowerCase();
  if (!SLUG_RE.test(slug)) return json({ error: "bad slug" }, 400);
  const m = await getStore({ name: "miner-requests", consistency: "strong" }).get(`miner:${slug}`, { type: "json" });
  if (!m) return json({ error: "not found" }, 404, "public, max-age=15");
  return json(
    { slug: m.slug, name: m.name, degens: m.degens, ...(m.wallet ? { wallet: m.wallet } : {}) },
    200,
    "public, max-age=60, stale-while-revalidate=300",
  );
};

export const config = { path: "/api/miner" };

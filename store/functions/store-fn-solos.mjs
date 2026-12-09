// Netlify Function: /api/solos?day=YYYY-MM-DD — the ORE solos leaderboard for one UTC day (default: the newest day kept).
// Read only: it answers from the Blobs the solos cron writes, so traffic never reaches ORE's API.
// ?live=1 is the newest solos for the page's notice, plus the round now running for its countdown: one shared Blob,
// refreshed from ORE (and one RPC call) at most every 25 seconds, however many people are watching.
import { getStore } from "@netlify/blobs";
import { limited } from "./store-ratelimit-core.mjs";
import { minerLife } from "./store-ore-life.mjs";
import { aprNow } from "./store-ore-apr.mjs";
import { boardFor, calDay, calDays, liveSolos, minerMotherlode, minerSolos, minerSplits, motherlodeView, splitsDay, trends, weekBoard } from "./store-solos-core.mjs";
import { passOfRequest } from "./store-pass-core.mjs";   // owner 12-10: DOJO PASS

const DAY = /^\d{4}-\d{2}-\d{2}$/;
// owner 12-10 DOJO PASS: only ?live and ?apr are public; every other answer is for pass holders, so it is private (never kept
// by a CDN for the next visitor) and varies with the Authorization header.
let PUBLIC = false;
const json = (body, status = 200, maxAge = 60) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json", "cache-control": `${PUBLIC ? "public" : "private"}, max-age=${maxAge}`, vary: "authorization" },
});

export default async (request) => {
  const blocked = limited(request, "solos", 60); if (blocked) return blocked;   // 60 / minute / IP
  const store = getStore({ name: "ore-solos", consistency: "strong" });
  PUBLIC = true;
  // ?apr=1 (owner 11-27): ORE's refining APR from the last ~24 h of Treasury readings (the cron saves them)
  if (new URL(request.url).searchParams.get("apr")) return json(await aprNow(store), 200, 600);
  if (new URL(request.url).searchParams.get("live")) {
    const { at, board, solos, splits } = await liveSolos(store, { rpcUrl: process.env.SOLANA_RPC || process.env.HELIUS_RPC || "https://api.mainnet-beta.solana.com" });
    // owner 12-10: without a pass the live strip is the round and the tile only (who won and their stake are pass data)
    const full = (await passOfRequest(getStore({ name: "dojo-pass", consistency: "strong" }), request)).active;
    if (!full) { PUBLIC = true; return json({ at, board, pass: false, splits: (splits || []).map(({ id, tile, ts, n, ml }) => ({ id, tile, ts, n, ml })), solos: solos.map(({ id, tile, ts, mlOre }) => ({ id, tile, ts, mlOre })) }, 200, 15); }
    PUBLIC = false;
    return json({ at, board, pass: true, splits: splits || [], solos: solos.map(({ id, w, u, tile, ts, sol, share, mlOre, tm, so }) => ({ id, w, u, tile, ts, sol, share, mlOre, tm, so })) }, 200, 15);
  }
  // ?mlsum=1 (owner 12-10): only the Motherlode averages the Wizard's odds use (free; the hits and who got them are pass data)
  if (new URL(request.url).searchParams.get("mlsum")) { const m = await motherlodeView(store); return json({ avgSize: m.avgSize, avgGap: m.avgGap, count: m.count }, 200, 600); }
  // owner 12-10: everything below needs an active DOJO PASS (402 → the page shows the lock card)
  PUBLIC = false;
  const pass = await passOfRequest(getStore({ name: "dojo-pass", consistency: "strong" }), request);
  if (!pass.active) return json({ locked: true, signedIn: !!pass.wallet, until: pass.until }, 402, 0);
  // ?splits=1 (owner 11-26, Stats page → Splits): the same three answers for split rounds: a day / the week / one miner
  const q = new URL(request.url).searchParams;
  // ?trends=1&days=1..14 (owner 12-10): solo / split / empty rounds per hour
  if (q.get("trends")) return json(await trends(store, { days: Number(q.get("days")) || 7 }), 200, 120);
  // ?life=<wallet> (owner 11-27): that miner's totals since day one, from their ORE miner account (one RPC read, 2 min cache)
  if (q.get("life")) {
    const w = q.get("life");
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(w)) return json({ error: "not a wallet" }, 400, 300);
    const slow = limited(request, "solos-life", 30); if (slow) return slow;
    return json(await minerLife(w, process.env.SOLANA_RPC || process.env.HELIUS_RPC || "https://api.mainnet-beta.solana.com"), 200, 120);
  }
  // ?cal=1 (owner 11-27, Stats → Calendar): the kept days as calendar rows; the page adds them to /stats/days.json
  if (q.get("cal")) return json({ cal: await calDays(store) }, 200, 60);   // 11-29: was 300, a new Motherlode showed late
  // ?calday=YYYY-MM-DD (owner 11-27): that day's SOLO / SPLiT / MOTHERLODE miners
  if (q.get("calday")) { const d = q.get("calday"); if (!DAY.test(d)) return json({ error: "not a day" }, 400, 300);
    const x = await calDay(store, d); return json(x, 200, x.found && d < new Date().toISOString().slice(0, 10) ? 3600 : 60); }
  // ?ml=1 (owner 11-26, Stats page → Motherlode): the hits and their leaderboard / one miner's parts; Blobs only, no ORE calls
  if (q.get("ml")) {
    const m = q.get("miner");
    if (m) {
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(m) && !/^[\w.\-]{1,32}$/.test(m)) return json({ error: "not a wallet or name" }, 400, 300);
      return json(await minerMotherlode(store, m), 200, 120);
    }
    return json(await motherlodeView(store), 200, 60);
  }
  if (q.get("splits")) {
    const m = q.get("miner");
    if (m) {
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(m) && !/^[\w.\-]{1,32}$/.test(m)) return json({ error: "not a wallet or name" }, 400, 300);
      // a profile may read that wallet's deploys from ORE (3 calls at most, cached 10 min a wallet): fewer per IP
      const slow = limited(request, "splits-miner", 12); if (slow) return slow;
      return json(await minerSplits(store, m, { live: true }), 200, 120);
    }
    const day = q.get("day"), d = await splitsDay(store, day && DAY.test(day) ? day : null, { week: !!q.get("week") });
    return json(d, 200, q.get("week") ? 300 : d.day && d.days && d.day !== d.days[0] && d.day !== d.days[1] ? 3600 : 60);
  }
  // ?miner=<wallet>: that miner's solos over every day kept (their profile on /oresolos/?miner=…)
  const miner = new URL(request.url).searchParams.get("miner");
  if (miner) {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(miner) && !/^[\w.\-]{1,32}$/.test(miner)) return json({ error: "not a wallet or name" }, 400, 300);   // wallet or ORE username
    return json(await minerSolos(store, miner), 200, 60);
  }
  // ?week=1: the last 7 days as one leaderboard (owner 11-22 "This week")
  if (new URL(request.url).searchParams.get("week")) {
    const w = await weekBoard(store), m = (await store.get("meta", { type: "json" })) || { days: [] };
    return json({ ...w, days: m.days || [] }, 200, 300);
  }
  const meta = (await store.get("meta", { type: "json" })) || { days: [] };
  const days = meta.days || [];
  const asked = new URL(request.url).searchParams.get("day");
  const day = asked && DAY.test(asked) ? asked : days[0];
  if (!day || !days.includes(day)) return json({ day: day || null, days, rounds: 0, solos: 0, winners: 0, board: [], updated: meta.updated || null }, 200, 30);
  const doc = await store.get(`day:${day}`, { type: "json" });
  // older days never change again, so they can be cached longer (yesterday may still be getting its SOL figures)
  return json({ ...boardFor(doc), days }, 200, day === days[0] || day === days[1] ? 60 : 3600);
};

export const config = { path: "/api/solos" };

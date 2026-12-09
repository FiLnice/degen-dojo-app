// Netlify Function: OREWORLD (owner 2026-12-08) — pilots, points, ranks and the live-round race for /oreworld/.
//   GET  /api/world/board?id=&round=   top pilots by points, fastest deliveries, round wins, this round's first pilot, "me"
//   POST /api/world/profile {id,name,x} set a pilot's name / X handle
//   POST /api/world/claim   {id,name,round,time} first pilot to deliver a live ORE round wins it
//   POST /api/world/score   {id,name,x,time,live,round} add a delivery's points
//
// Ported from the game's Cloudflare Worker (oredojo.com is served by Netlify, so a Worker route never runs there).
// Points are worked out here, never taken from the game. Tightened over the Worker:
//   - a pilot id is the game's random device id only (hex). Wallet-shaped ids are refused: nothing proves a wallet, so
//     anyone could have written to someone else's wallet name.
//   - a live round must be a real ORE round that ended in the last ~90 s (read from the Stats page's shared "live" Blob),
//     and the Motherlode x10 comes from that round's data, not from the game.
//   - one live score per pilot per round, demo scores at most one every 20 s.
// Delivery TIMES still come from the game, so "fastest" is a fun board, not proof. No prizes ride on it.
// Storage: Netlify Blobs "oreworld": "pilots" (one map, compare-and-swap writes) + "r/<round>" first-claim markers.
import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";
import { limited } from "./store-ratelimit-core.mjs";
import { casUpdate, putIfNew, CasError } from "./store-cas-core.mjs";

const DELIVER_WIN = 13;            // seconds a delivery may take (matches the game)
const DEMO_GAP_MS = 20000;         // demo rounds: at most one scored delivery every 20 s per pilot
const LIVE_WINDOW_S = 90;          // a live round counts for this long after it ended (feed delay + flight time)
const MAX_PILOTS = 20000;
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const cleanId = (s) => (typeof s === "string" && /^[0-9a-f]{12,32}$/.test(s) ? s : null);
const cleanName = (s) => String(s || "").normalize("NFKC").replace(/[^\p{L}\p{N} _.\-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 16);
const cleanX = (s) => String(s || "").replace(/[^A-Za-z0-9_]/g, "").slice(0, 15);
const cleanRound = (s) => { const n = Number(s); return Number.isSafeInteger(n) && n > 0 ? n : null; };
const points = (time, won, mother) => (Math.round(800 * Math.max(0.1, 1 - time / DELIVER_WIN)) + (won ? 300 : 0)) * (mother ? 10 : 1);
// a pilot id doubles as the pilot's login code ("USE" on another device), so the public board never shows other pilots' ids:
// the asker's own rows keep their real id (the game highlights "you"), everyone else gets a short one-way tag
const tag = (i, asker) => (i === asker ? i : "p" + createHash("sha256").update("oreworld|" + i).digest("hex").slice(0, 12));
const okTime = (t) => t > 0.3 && t <= DELIVER_WIN + 1;

// the recent finished ORE rounds, from the Blob /api/solos?live=1 keeps fresh (the OREWORLD page polls that every 15 s)
async function recentRound(round) {
  const live = await getStore({ name: "ore-solos", consistency: "strong" }).get("live", { type: "json" }).catch(() => null);
  const all = [...(live?.splits || []), ...(live?.solos || [])];
  const r = all.find((x) => Number(x.id) === round);
  if (!r || !(Date.now() / 1000 - Number(r.ts) <= LIVE_WINDOW_S)) return null;
  return { id: round, mother: Number(r.ml) > 0 || Number(r.mlOre) > 0 };
}

function meOf(pilots, id) {
  const p = pilots[id]; if (!p) return null;
  let pos = 1, of = 0;
  for (const q of Object.values(pilots)) { if (q.p > p.p) pos++; if (q.p > 0) of++; }
  return { id, name: p.n || "", x: p.x || "", pts: p.p || 0, deliveries: p.d || 0, wins: p.w || 0, best: p.b ?? null, pos, of: Math.max(of, pos) };
}
const blank = () => ({ n: "", x: "", p: 0, d: 0, w: 0, b: null, l: 0, lr: 0 });
// owner 12-08: a pilot name belongs to the first pilot who saved it ("FiL", "fil", "F.i_L" all count as the same name)
const nameKey = (s) => String(s || "").toLowerCase().replace(/[\s_.\-]/g, "");
function nameTaken(m, id, name) { const k = nameKey(name); if (!k) return false; for (const i in m) if (i !== id && m[i].n && nameKey(m[i].n) === k) return true; return false; }
// sets the X handle always, the name only when nobody else has it; returns false when the name was taken
function setNames(m, id, p, name, x) { if (x) p.x = x; if (!name || nameKey(p.n) === nameKey(name)) { if (name) p.n = name; return true; } if (nameTaken(m, id, name)) return false; p.n = name; return true; }

export default async (request) => {
  const blocked = limited(request, "world", 60); if (blocked) return blocked;   // 60 / minute / IP
  const url = new URL(request.url), path = url.pathname.replace(/^\/api\/world/, "") || "/";
  const store = getStore({ name: "oreworld", consistency: "strong" });
  try {
    if (request.method === "GET" && path === "/board") {
      const pilots = (await store.get("pilots", { type: "json" }).catch(() => null)) || {};
      const id = cleanId(url.searchParams.get("id")), round = cleanRound(url.searchParams.get("round"));
      const rows = Object.entries(pilots).filter(([, p]) => p.n);
      const top = (f, k, n, asc) => rows.filter(([, p]) => f(p)).sort((a, b) => (asc ? a[1][k] - b[1][k] : b[1][k] - a[1][k])).slice(0, n);
      const r = round ? await store.get("r/" + round, { type: "json" }).catch(() => null) : null;
      return json({
        points: top((p) => p.p > 0, "p", 20).map(([i, p]) => ({ id: tag(i, id), name: p.n, pts: p.p })),
        fastest: top((p) => p.b != null, "b", 10, true).map(([i, p]) => ({ id: tag(i, id), name: p.n, best: p.b })),
        wins: top((p) => p.w > 0, "w", 10).map(([i, p]) => ({ id: tag(i, id), name: p.n, wins: p.w })),
        round: r ? { round: String(round), name: pilots[r.winner]?.n || r.name || "A pilot", time: r.time } : null,
        me: id ? meOf(pilots, id) : null,
      });
    }
    if (request.method !== "POST") return json({ error: "not found" }, 404);
    let b; try { b = JSON.parse((await request.text()).slice(0, 2000)); } catch { b = {}; }
    const id = cleanId(b.id); if (!id) return json({ error: "bad id" }, 400);
    const name = cleanName(b.name), x = cleanX(b.x);
    const upsert = (fn) => casUpdate(store, "pilots", (m) => {
      m = m || {};
      if (!m[id]) { if (Object.keys(m).length >= MAX_PILOTS) return undefined; m[id] = blank(); }
      return fn(m, m[id]) === false ? undefined : m;
    });

    if (path === "/profile") {
      let taken = false;
      const { value } = await upsert((m, p) => { taken = !setNames(m, id, p, name, x); });
      if (taken) return json({ ok: false, reason: "name taken", me: value ? meOf(value, id) : null });
      return json({ ok: true, me: value ? meOf(value, id) : null });
    }
    if (path === "/claim") {   // first pilot to deliver a live ORE round wins it
      const round = cleanRound(b.round), time = Number(b.time);
      if (!round || !okTime(time)) return json({ error: "bad claim" }, 400);
      if (!(await recentRound(round))) return json({ error: "round closed" }, 400);
      await upsert((m, p) => { setNames(m, id, p, name, ""); });
      const cur = (await store.get("pilots", { type: "json" }).catch(() => null)) || {};
      await putIfNew(store, "r/" + round, { winner: id, name: cur[id]?.n || "", time, at: Date.now() });
      const w = await store.get("r/" + round, { type: "json" });
      return json({ first: w?.winner === id, round: String(round), name: w?.name || "Pilot", time: w?.time });
    }
    if (path === "/score") {
      const time = Number(b.time), live = !!b.live;
      if (!okTime(time)) return json({ error: "bad time" }, 400);
      let round = null, won = false, mother = false;
      if (live) {
        round = cleanRound(b.round); if (!round) return json({ error: "bad round" }, 400);
        const rr = await recentRound(round); if (!rr) return json({ ok: false, reason: "round closed" });
        mother = rr.mother;
        const w = await store.get("r/" + round, { type: "json" }).catch(() => null);
        won = !!(w && w.winner === id);
      }
      const pts = points(time, won, mother), now = Date.now();
      let reason = null;
      const { value } = await upsert((m, p) => {
        reason = null;   // casUpdate may re-run this after a write conflict
        setNames(m, id, p, name, x);   // a taken name is simply not used
        if (live) { if (round <= (p.lr || 0)) { reason = "already scored"; return false; } p.lr = round; }
        else if (now - (p.l || 0) < DEMO_GAP_MS) { reason = "too fast"; return false; }
        p.p = (p.p || 0) + pts; p.d = (p.d || 0) + 1; if (won) p.w = (p.w || 0) + 1;
        if (p.b == null || time < p.b) p.b = time;
        p.l = now;
      });
      if (reason) {
        const cur = (await store.get("pilots", { type: "json" }).catch(() => null)) || {};
        return json({ ok: false, reason, me: meOf(cur, id) });
      }
      return json({ ok: true, pts, won, me: value ? meOf(value, id) : null });
    }
    return json({ error: "not found" }, 404);
  } catch (e) {
    return json({ error: e instanceof CasError ? "busy, try again" : "server" }, e instanceof CasError ? 503 : 500);
  }
};

export const config = { path: ["/api/world/*"] };

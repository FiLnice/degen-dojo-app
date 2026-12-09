// ORE Solos (owner 2026-11-22): a daily leaderboard of every miner who took a solo round, from ORE's own public API.
//
// Where the numbers come from (api.ore.com, the same feed ore.com/explore shows):
//   /events/reset?limit=100&page=N  every finished round, newest first: winning tile, top miner (the solo winner, or
//                                   "SpLiT…" on a split round), their ORE username if they set one, Motherlode paid,
//                                   SOL on the winning tile and the SOL the winners got back.
//   /events/deploys/<wallet>        one wallet's deploys, newest first: SOL per tile (`amount`) and the tiles (`mask`).
// Round accounts on chain are closed after about a day, so this keeps its own copy: one Blob per UTC day.
//
// A winner's SOL on the tile is their deploys' `amount` in that round (per tile, the mask must include the winning tile).
// Share of the tile = stake ÷ all SOL on the winning tile, which is the chance they had of taking that solo. There is no
// "SOL won": ORE isn't parimutuel, every tile's SOL goes back to its own miners (99% on the winning tile), so what a solo
// wins is the 1 ORE, plus a Motherlode share (ORE × their share) when it pays out. (total_winnings = ALL SOL returned.)
// Both are ORE's own figures; usernames are what people typed on ore.com, so pages must show them as text only.
//
// No @netlify/blobs import here: the cron and /api/solos pass the store in, so this runs in a local test too.

import { setupOf } from "./store-ore-mask.mjs";   // owner 11-22: show each winner's setup ("10 solo + 15 split")

export const API = "https://api.ore.com";
const ALPH = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
// Gentle on ORE's API (it answers 429 to bursts): one call at a time, a short gap, at most MAX_CALLS a run, and a 429
// ends the run. Every 10 minutes that's normally 1 rounds page plus a few wallets; a first run fills in over a few runs.
// DEPLOY_PAGES 12 reaches about a day back even for a miner in every round (checked 11-22: ~100 rounds a page).
const PAGE = 100, TIMEOUT_MS = 6000, KEEP_DAYS = 14, DEPLOY_PAGES = 12, MAX_CALLS = 40, GAP_MS = 300;
// Splits (owner 11-26, Stats page): ORE's per-round miner list answers 12 miners a call, biggest deploys first. One call per
// split round reads its 12 biggest miners (about 80% of the ORE shared). SPLIT_CALLS a run, on top of the solos' own budget.
const SPLIT_TOP = 12, SPLIT_CALLS = 12, SPLIT_BACKFILL_PAGES = 15;

export function b58(bytes) {
  let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b);
  let s = ""; while (n > 0n) { s = ALPH[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b === 0) s = "1" + s; else break; }
  return s;
}
export const dayOf = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
const WALLET = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
// ORE shows "48B6...LBKj" when someone never picked a name: that's no username
const realName = (u, w) => (typeof u === "string" && u.trim() && !/^\w{4}\.\.\.\w{4}$/.test(u.trim()) ? u.trim().slice(0, 32) : null);

function caller(max = MAX_CALLS) {
  const c = { calls: 0, limited: false, max };
  c.get = async (url) => {
    if (c.limited || c.calls >= c.max) throw new Error("budget");
    if (c.calls++) await new Promise((r) => setTimeout(r, GAP_MS));
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(url, { signal: ac.signal, headers: { accept: "application/json" } });
      if (r.status === 429) { c.limited = true; throw new Error("429"); }
      if (!r.ok) throw new Error(`${r.status} ${url.replace(API, "")}`);
      return await r.json();
    } finally { clearTimeout(t); }
  };
  return c;
}

/** one round from the reset feed, or null if the row isn't one */
function cleanRound(row) {
  const e = Array.isArray(row) ? row[1] : row;
  if (!e || !Number.isSafeInteger(e.round_id) || !Array.isArray(e.top_miner) || e.top_miner.length !== 32) return null;
  const top = b58(e.top_miner);
  return {
    id: e.round_id, ts: e.ts, ws: e.winning_square, solo: !top.startsWith("SpLiT") && top !== "11111111111111111111111111111111",
    w: top, u: realName(e.top_miner_username, top),
    ml: Number(e.motherlode) || 0,                 // ORE (×1e11) paid from the Motherlode this round, 0 most rounds
    dw: Number(e.deployed_winning_square) || 0,    // lamports on the winning tile, everyone's
    n: Number(e.num_winners) || 0,                 // miners in the round (ORE's count)
    tw: Number(e.total_winnings) || 0,             // lamports the winning tile paid back
    dep: Number(e.total_deployed) || 0,            // owner 11-27 calendar: lamports on all tiles this round
    mint: Number(e.total_minted) || 0,             // owner 11-27 calendar: ORE (×1e11) minted this round
    split: top.startsWith("SpLiT"),
  };
}

/**
 * Read new rounds into the day Blobs, then fill in the winners' SOL on the tile.
 * store: { get(key, {type:"json"}), setJSON(key, value) }   budgetMs: stop starting new calls after this
 */
export async function refreshSolos(store, { budgetMs = 20000, now = Date.now(), maxCalls = MAX_CALLS } = {}) {
  const t0 = Date.now(), left = () => budgetMs - (Date.now() - t0), api = caller(maxCalls);
  const meta = (await store.get("meta", { type: "json" })) || { lastId: 0, days: [] };
  // the very first run reads back to the start of today (UTC); after that, everything since the bookmark (00:00 included)
  const floorTs = meta.lastId ? 0 : Math.floor(now / 86400000) * 86400;

  // 1. new rounds, newest first, a few pages at a time, until we meet the last round we already have
  const got = new Map(); let stop = false, complete = false, page = 0;
  while (!stop && left() > 8000 && page < 30) {
    const p = await api.get(`${API}/events/reset?limit=${PAGE}&page=${page++}`).catch(() => null);
    if (!Array.isArray(p)) break;   // a failed page or the call budget: the next run carries on from the bookmark
    for (const row of p) { const r = cleanRound(row); if (r) got.set(r.id, r); }
    const oldest = p.length ? cleanRound(p[p.length - 1]) : null;
    if (!oldest || oldest.id <= meta.lastId || oldest.ts < floorTs) stop = complete = true;   // met what we have
  }

  // a cron that was off for over a day can't walk all the way back inside one run's calls: accept the gap and carry on
  if (!complete && !api.limited && got.size && Math.min(...got.keys()) - meta.lastId > 1500) complete = true;

  // 2. merge into the day Blobs (keyed by round id, so a repeat page is harmless)
  const byDay = {};
  for (const r of got.values()) if (r.id > meta.lastId && r.ts >= floorTs) (byDay[dayOf(r.ts)] ??= []).push(r);
  const days = {};
  const load = async (d) => (days[d] ??= (await store.get(`day:${d}`, { type: "json" })) || { day: d, rounds: 0, solos: {}, minId: null, maxId: null });
  for (const [d, list] of Object.entries(byDay)) {
    const doc = await load(d);
    for (const r of list) {
      if (doc.minId != null && r.id >= doc.minId && r.id <= doc.maxId) continue;   // counted already
      doc.rounds++;
      // owner 11-27 Stats CALENDAR: the day's totals (cr = rounds counted this way; a day is shown once cr = rounds)
      if (doc.cr == null && doc.rounds === 1) doc.cr = 0;
      if (doc.cr != null) { doc.cr++; doc.dep = (doc.dep || 0) + r.dep; doc.mint = (doc.mint || 0) + r.mint; doc.nw = (doc.nw || 0) + r.n; if (r.split) doc.sp = (doc.sp || 0) + 1;
        if (r.ml > 0) (doc.mlh ??= []).push([r.id, r.solo ? r.w : null, r.solo ? r.u : null, +(r.ml / 1e11).toFixed(2)]); }
      if (r.solo) doc.solos[r.id] = { w: r.w, u: r.u, ws: r.ws, ml: r.ml, dw: r.dw, tw: r.tw, ts: r.ts };
    }
    const ids = list.map((r) => r.id);
    doc.minId = Math.min(doc.minId ?? Infinity, ...ids); doc.maxId = Math.max(doc.maxId ?? 0, ...ids);
  }
  // only move the bookmark on when every round since it was read, or a gap would never be filled
  if (complete && got.size) meta.lastId = Math.max(meta.lastId, ...got.keys());

  // 3. SOL on the tile for solos that don't have it yet, newest first (a fresh solo is on the wallet's first deploys page)
  const recent = [dayOf(now / 1000), dayOf(now / 1000 - 86400)];
  for (const d of recent) await load(d);
  const want = {};   // wallet → [[day, roundId]]
  for (const d of recent) for (const [id, s] of Object.entries(days[d].solos)) if (s.stake == null || s.tm == null) (want[s.w] ??= []).push([d, Number(id)]);   // tm = the tiles they mined that round (11-22)
  const wallets = Object.keys(want).filter((w) => WALLET.test(w)).sort((a, b) => Math.max(...want[b].map((x) => x[1])) - Math.max(...want[a].map((x) => x[1])));
  let filled = 0;
  for (const w of wallets) {
    if (left() < 9000 || api.limited || api.calls >= api.max) break;   // the last ~6 s are the splits' (step 5)
    const need = want[w], low = Math.min(...need.map(([, id]) => id)), found = {}, tmF = {};
    for (let p = 0; p < DEPLOY_PAGES; p++) {
      let rows; try { rows = await api.get(`${API}/events/deploys/${w}?limit=${PAGE}&page=${p}`); } catch { break; }
      if (!Array.isArray(rows) || !rows.length) { for (const [, id] of need) found[id] ??= -1; break; }
      for (const x of rows) {
        const hit = need.find(([, id]) => id === x.round_id);
        if (!hit || !Number.isFinite(x.amount) || !Number.isFinite(x.mask)) continue;
        tmF[x.round_id] = (tmF[x.round_id] || 0) | (x.mask & 0x1ffffff);
        const s = days[hit[0]].solos[x.round_id];
        if ((x.mask >>> s.ws) & 1) found[x.round_id] = (found[x.round_id] || 0) + x.amount;
      }
      const reachedLow = rows[rows.length - 1].round_id <= low;
      if (reachedLow || p === DEPLOY_PAGES - 1) {   // looked far enough: anything still missing shows as —
        for (const [, id] of need) if (reachedLow || id >= rows[rows.length - 1].round_id) found[id] ??= -1;
        if (p === DEPLOY_PAGES - 1) for (const [, id] of need) found[id] ??= -1;
        break;
      }
    }
    for (const [d, id] of need) if (found[id] != null) { const s = days[d].solos[id]; if (s.stake == null || s.stake < 0) s.stake = found[id]; s.tm = tmF[id] || -1; filled++; }
  }

  // 4b. Motherlode hits (owner 11-26): new hits, then the biggest miners' parts of the last 30 days' hits
  let mlr; try { mlr = await refreshMotherlode(store, { left, now }); } catch (e) { mlr = { error: String(e?.message || e) }; }

  // 5. splits (owner 11-26): every split round of the new rounds into its own day Blob, then who shared it
  const sp = await refreshSplits(store, { got, floorTs: Math.floor(now / 86400000) * 86400, left, now });

  // 6. owner 11-27 calendar: keep finished days for good
  let snapped = 0; try { snapped = await snapCalDays(store, now); } catch {}

  // 4. save, remember which days exist, keep two weeks
  const saved = Object.entries(days).filter(([, doc]) => doc.rounds > 0);   // a day with nothing read yet isn't a day yet
  for (const [d, doc] of saved) { doc.updated = now; await store.setJSON(`day:${d}`, doc); }
  meta.days = [...new Set([...(meta.days || []), ...saved.map(([d]) => d)])].sort().reverse().slice(0, KEEP_DAYS);
  meta.updated = now;
  await store.setJSON("meta", meta);
  return { rounds: got.size, complete, lastId: meta.lastId, filled, calls: api.calls, limited: api.limited, days: saved.map(([d]) => d), splits: sp, ml: mlr, snapped, ms: Date.now() - t0 };
}

/** owner 11-27 Stats CALENDAR, a day's own page: SOLO (every solo winner), SPLiT (each miner's split ORE, the 12 biggest of
 *  each split round, kept since 26 Nov 2026) and MOTHERLODE (each hit and the biggest miners' parts). A finished day is kept
 *  for good as "cal:<day>" (the Motherlode parts are only kept 30 days in "ml"), see snapCalDays. */
async function buildCalDay(store, d) {
  const doc = await store.get(`day:${d}`, { type: "json" }).catch(() => null);
  if (!doc) return { d, found: false };
  const sdoc = await store.get(`sday:${d}`, { type: "json" }).catch(() => null), ml = await store.get("ml", { type: "json" }).catch(() => null);
  const so = boardFor(doc).board.map((r) => [r.w, r.name, r.solos]);
  const spb = sdoc ? splitsBoardFor([sdoc], { limit: 2000 }) : null;
  const sp = spb && spb.read ? spb.board.map((r) => [r.w, r.name, +r.ore.toFixed(4), r.splits]) : null;
  const hits = (ml?.hits || []).filter((h) => dayOf(h.ts) === d).sort((a, b) => a.id - b.id)
    .map((h) => ({ id: h.id, solo: !!h.solo, w: h.w || null, u: h.u || null, ore: +(h.ml / 1e11).toFixed(2), p: h.p ? h.p.map(([w, u, m]) => [w, u, +(m / 1e6).toFixed(4)]) : null }));
  return { d, found: true, so, sp, spRead: spb ? [spb.read, spb.rounds] : null, ml: hits, full: !!(spb && spb.read === spb.rounds) && hits.every((h) => h.p) };
}
export async function calDay(store, d) {
  const snap = await store.get(`cal:${d}`, { type: "json" }).catch(() => null);
  return snap || buildCalDay(store, d);
}
/** called by refreshSolos: keep each finished day (yesterday and back) for good once all its splits and hits are read */
async function snapCalDays(store, now) {
  const cm = (await store.get("calmeta", { type: "json" })) || { snapped: [] }, meta = (await store.get("meta", { type: "json" })) || { days: [] };
  const today = dayOf(now / 1000), done = new Set(cm.snapped);
  let n = 0;
  for (const d of meta.days || []) {
    if (d >= today || done.has(d) || n >= 2) continue;
    const x = await buildCalDay(store, d); if (!x.found) continue;
    if (!x.full && now / 1000 - Date.parse(d + "T00:00:00Z") / 1000 < 3 * 86400) continue;   // wait up to 2 days for the last reads
    await store.setJSON(`cal:${d}`, x); done.add(d); n++;
  }
  if (n) { cm.snapped = [...done].sort().reverse().slice(0, 400); cm.updated = now; await store.setJSON("calmeta", cm); }
  return n;
}

/** owner 11-27 Stats CALENDAR: the kept days as calendar rows (same shape as /stats/days.json), only days counted in full */
export async function calDays(store) {
  const meta = (await store.get("meta", { type: "json" })) || { days: [] }, out = [];
  for (const d of meta.days || []) {
    const doc = await store.get(`day:${d}`, { type: "json" }).catch(() => null);
    if (!doc) continue;
    // a day the cron only started counting part-way (27 Nov 2026): rounds, solos, splits and hits are whole, SOL and ORE minted aren't
    const full = doc.cr != null && doc.cr === doc.rounds, sdoc = full ? null : await store.get(`sday:${d}`, { type: "json" }).catch(() => null);
    if (!full) { const mlDoc = (await store.get("ml", { type: "json" }).catch(() => null)) || { hits: [] };
      doc.mlh = mlDoc.hits.filter((h) => dayOf(h.ts) === d).map((h) => [h.id, h.solo ? h.w : null, h.solo ? h.u : null, +(h.ml / 1e11).toFixed(2)]);
      doc.sp = sdoc ? Object.keys(sdoc.r || {}).length : doc.rounds - Object.keys(doc.solos || {}).length; }
    const who = {}; for (const s of Object.values(doc.solos || {})) { const x = (who[s.w] ??= [0, s.u]); x[0]++; if (s.u) x[1] = s.u; }
    const mls = (doc.mlh || []).slice().sort((a, b) => b[3] - a[3]);
    out.push({ d, r: doc.rounds, s: Object.keys(doc.solos || {}).length, p: doc.sp || 0, m: mls.length, mo: +mls.reduce((a, x) => a + x[3], 0).toFixed(2),
      sol: full ? Math.round((doc.dep || 0) / 1e9) : null, mint: full ? +((doc.mint || 0) / 1e11).toFixed(1) : null, mi: full && doc.rounds ? Math.round((doc.nw || 0) / doc.rounds) : null,
      first: doc.minId, last: doc.maxId, top: Object.entries(who).sort((a, b) => b[1][0] - a[1][0]).slice(0, 5).map(([w, [c, u]]) => [w, u, c]), mls });
  }
  return out;
}

/** one miner's solos over every day kept (owner 11-22: a profile per name, with share cards for X). Newest first. */
// `key` = their wallet, or their ORE username (any case; owner 11-22: profile links are /oresolos/<name>). A name used by
// more than one wallet goes to the wallet that used it most recently.
export async function minerSolos(store, key) {
  const meta = (await store.get("meta", { type: "json" })) || { days: [] };
  const days = meta.days || [], solos = [], docs = [];
  for (const day of days) docs.push(await store.get(`day:${day}`, { type: "json" }));
  let w = null, best = 0;
  const lk = String(key).toLowerCase();
  for (const doc of docs) for (const s of Object.values(doc?.solos || {})) {
    if (s.w === key) { w = key; break; }
    if (s.u && s.u.toLowerCase() === lk && s.ts > best) { best = s.ts; w = s.w; }
  }
  if (!w) return { w: null, key, name: null, solos: [], days: days.length, from: days[days.length - 1] || null, updated: meta.updated || null };
  let name = null, nameTs = 0;
  for (const doc of docs) {
    for (const [id, s] of Object.entries(doc?.solos || {})) {
      if (s.w !== w) continue;
      if (s.u && s.ts >= nameTs) { name = s.u; nameTs = s.ts; }
      const stake = s.stake > 0 ? s.stake / 1e9 : null, share = stake != null && s.dw > 0 ? stake * 1e9 / s.dw : null;
      solos.push({ id: Number(id), tile: s.ws + 1, ts: s.ts, stake: stake == null ? null : +stake.toFixed(9), share: share == null ? null : +share.toFixed(7),
        ml: s.ml > 0 && share != null ? +((s.ml / 1e11) * share).toFixed(3) : 0, ...setupFields(id, s.tm) });
    }
  }
  solos.sort((a, b) => b.id - a.id);
  return { w, name, solos, days: days.length, from: days[days.length - 1] || null, updated: meta.updated || null };
}

// tm: the winner's tiles that round (bit i = tile i+1), so: how many of them were solo tiles (the rest split). Absent until read.
const setupFields = (id, tm) => { const st = setupOf(Number(id), tm); return st ? { tm, so: st[1] } : {}; };

/** the leaderboard for one day Blob: one row per winner, most solos first */
export function boardFor(doc) {
  const by = {};
  for (const [id, s] of Object.entries(doc?.solos || {})) {
    const row = (by[s.w] ??= { w: s.w, name: null, nameTs: 0, solos: 0, stake: 0, unknown: 0, ml: 0, rounds: [] });
    if (s.u && s.ts >= row.nameTs) { row.name = s.u; row.nameTs = s.ts; }   // the newest name they used
    const stake = s.stake > 0 ? s.stake / 1e9 : null;
    const mlShare = s.ml > 0 && stake != null && s.dw > 0 ? (s.ml / 1e11) * (stake * 1e9 / s.dw) : 0;
    row.solos++; row.stake += stake || 0; if (stake == null) row.unknown++; if (s.ml > 0) row.ml += mlShare || 0;
    row.rounds.push({ id: Number(id), tile: s.ws + 1, stake, share: stake != null && s.dw > 0 ? +(stake * 1e9 / s.dw).toFixed(7) : null, ml: s.ml > 0 ? +(s.ml / 1e11).toFixed(2) : 0, ts: s.ts, ...setupFields(id, s.tm) });
  }
  const board = Object.values(by).map(({ nameTs, ...r }) => ({ ...r, stake: +r.stake.toFixed(9), ml: +r.ml.toFixed(3), rounds: r.rounds.sort((a, b) => b.id - a.id) }))
    .sort((a, b) => b.solos - a.solos || b.ml - a.ml || a.stake - b.stake);
  const solos = board.reduce((t, r) => t + r.solos, 0);
  return { day: doc?.day, rounds: doc?.rounds || 0, solos, winners: board.length, updated: doc?.updated || null, board };
}

/** owner 11-22: "This week", the last 7 UTC days kept, as one leaderboard (same shape as a day; day = "week") */
export async function weekBoard(store) {
  const meta = (await store.get("meta", { type: "json" })) || { days: [] };
  const days = (meta.days || []).slice(0, 7), merged = { day: "week", rounds: 0, solos: {}, updated: 0 };
  for (const day of days) {
    const doc = await store.get(`day:${day}`, { type: "json" }); if (!doc) continue;
    merged.rounds += doc.rounds || 0; Object.assign(merged.solos, doc.solos || {}); merged.updated = Math.max(merged.updated, doc.updated || 0);
  }
  return { ...boardFor(merged), from: days[days.length - 1] || null, to: days[0] || null, nDays: days.length };
}

/**
 * The newest solos, for the page's "just took a solo" notice (owner 2026-11-22). Shared by every visitor through one
 * Blob: ORE's API is asked at most once per LIVE_MS, 1 rounds call plus a deploys call for each brand-new solo (max 2).
 */
const LIVE_MS = 25000;
// The round now running, for the page's countdown: ORE's Board account (round id @8, start slot @16, end slot @24) and the
// current slot, in one batched RPC call. end slot is u64 max until the round's first deploy.
const BOARD = "BrcSxdp1nXFzou1YyDnQJcPNBNHgoypZmTsyKBSLLXzi";
// ORE's Treasury (PDA "treasury" of oreV3…): the Motherlode pot is a u64 at offset 8, 1e11 = 1 ORE (owner 11-26, Motherlode view)
const TREASURY = "45db2FSR4mcXdSVVZbKbwojU6uYDpMyhpEi7cC8nHaWG";
async function readBoard(rpcUrl) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const r = await (await fetch(rpcUrl, { method: "POST", signal: ac.signal, headers: { "content-type": "application/json" }, body: JSON.stringify([
      { jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [BOARD, { encoding: "base64", commitment: "confirmed" }] },
      { jsonrpc: "2.0", id: 2, method: "getSlot", params: [{ commitment: "confirmed" }] },
      { jsonrpc: "2.0", id: 3, method: "getRecentPerformanceSamples", params: [3] },
      { jsonrpc: "2.0", id: 4, method: "getAccountInfo", params: [TREASURY, { encoding: "base64", commitment: "confirmed" }] },
    ]) })).json();
    const perf = r.find((x) => x.id === 3)?.result || [];
    const perSlot = perf.length ? perf.reduce((t, p) => t + p.samplePeriodSecs, 0) / perf.reduce((t, p) => t + p.numSlots, 0) : 0.4;
    const acc = r.find((x) => x.id === 1)?.result?.value, slot = r.find((x) => x.id === 2)?.result;
    if (!acc || !Number.isFinite(slot)) return null;
    const d = Buffer.from(acc.data[0], "base64");
    const end = d.readBigUInt64LE(24);
    const tr = r.find((x) => x.id === 4)?.result?.value, trd = tr ? Buffer.from(tr.data[0], "base64") : null;
    const ml = trd && trd.length >= 16 ? +(Number(trd.readBigUInt64LE(8)) / 1e11).toFixed(2) : null;
    return { round: Number(d.readBigUInt64LE(8)), start: Number(d.readBigUInt64LE(16)), end: end > 2n ** 62n ? null : Number(end), slot, perSlot: +perSlot.toFixed(4), ml };
  } catch { return null; } finally { clearTimeout(t); }
}
export async function liveSolos(store, { now = Date.now(), rpcUrl = null } = {}) {
  const prev = (await store.get("live", { type: "json" })) || { at: 0, solos: [] };
  if (now - prev.at < LIVE_MS) return prev;
  const api = caller();
  const boardP = rpcUrl ? readBoard(rpcUrl) : Promise.resolve(null);
  let rows; try { rows = await api.get(`${API}/events/reset?limit=20&page=0`); } catch { return prev; }
  const known = Object.fromEntries(prev.solos.map((s) => [s.id, s]));
  const solos = (Array.isArray(rows) ? rows : []).map(cleanRound).filter((r) => r && r.solo).slice(0, 8)
    .map((r) => known[r.id] || { id: r.id, w: r.w, u: r.u, tile: r.ws + 1, ws: r.ws, ts: r.ts, ml: r.ml, dw: r.dw, tw: r.tw, stake: null });
  for (const s of solos.filter((x) => x.stake == null && now / 1000 - x.ts < 600).slice(0, 2)) {
    try {
      const d = await api.get(`${API}/events/deploys/${s.w}?limit=100&page=0`);
      const mine = (Array.isArray(d) ? d : []).filter((x) => x.round_id === s.id && Number.isFinite(x.mask));
      const amt = mine.filter((x) => (x.mask >>> s.ws) & 1).reduce((t, x) => t + (Number(x.amount) || 0), 0);
      s.stake = amt > 0 ? amt : -1; s.tm = mine.reduce((m, x) => m | (x.mask & 0x1ffffff), 0) || -1;
    } catch { break; }
  }
  let splits = prev.splits || [];
  try { splits = await liveSplits(store, (Array.isArray(rows) ? rows : []).map(cleanRound)); } catch {}
  const out = {
    at: now, board: await boardP, splits,
    solos: solos.map((s) => ({ ...s, sol: s.stake > 0 ? +(s.stake / 1e9).toFixed(9) : null,
      share: s.stake > 0 && s.dw > 0 ? +(s.stake / s.dw).toFixed(7) : null,
      mlOre: s.ml > 0 && s.stake > 0 && s.dw > 0 ? +((s.ml / 1e11) * (s.stake / s.dw)).toFixed(3) : 0, ...setupFields(s.id, s.tm) })),
  };
  await store.setJSON("live", out);
  return out;
}

// ── SPLITS (owner 2026-11-26: "a page split that shares info on split per wallet"; the Stats page's Splits view) ──
// A split round shares the 1 ORE (+ a Motherlode when it pays) among every miner on the winning tile, by their part of the
// SOL on it. ORE's per-round miner list (/round/<id>/miners, 12 a call, biggest deploys first) gives each miner's `rewards`:
// the ORE they got that round (base units, 1e11 = 1 ORE; adds up to the 1 ORE + Motherlode over all miners, checked 11-26).
// So: part of the split = rewards ÷ (1 ORE + Motherlode), their SOL on the tile = that part × the tile's SOL.
// One Blob per UTC day ("sday:YYYY-MM-DD"), compact: wl = wallets, nm = {index: ORE name}, r = {round id: {ws, dw, ml, ts, n, t}}
// with t = [[wallet index, ORE in millionths], …] for the biggest miners on the tile (null until read, [] if ORE had none).
const IX = new WeakMap();
const newSplitDoc = (d) => ({ day: d, wl: [], nm: {}, r: {} });
function walletIdx(doc, w, name) {
  let ix = IX.get(doc); if (!ix) { ix = new Map(doc.wl.map((x, i) => [x, i])); IX.set(doc, ix); }
  let i = ix.get(w); if (i == null) { i = doc.wl.length; doc.wl.push(w); ix.set(w, i); }
  if (name) doc.nm[i] = name;
  return i;
}
const addSplit = (doc, r) => { if (!doc.r[r.id]) doc.r[r.id] = { ws: r.ws, dw: r.dw, ml: r.ml, ts: r.ts, n: r.n, t: null }; };

/** called by refreshSolos (step 5): new split rounds → day Blobs, then their biggest miners, newest first, SPLIT_CALLS a run */
async function refreshSplits(store, { got, floorTs, left, now }) {
  const smeta = (await store.get("smeta", { type: "json" })) || null;
  const sapi = caller(SPLIT_CALLS + (smeta ? 0 : SPLIT_BACKFILL_PAGES));
  const sdays = {};
  const sload = async (d) => (sdays[d] ??= (await store.get(`sday:${d}`, { type: "json" })) || newSplitDoc(d));
  for (const r of got.values()) if (!r.solo && r.ts >= floorTs - 86400) addSplit(await sload(dayOf(r.ts)), r);
  // the very first run: today's split rounds so far (the solos' bookmark was set long before splits were kept)
  if (!smeta) for (let p = 0; p < SPLIT_BACKFILL_PAGES && left() > 6000; p++) {
    let rows; try { rows = await sapi.get(`${API}/events/reset?limit=${PAGE}&page=${p}`); } catch { break; }
    if (!Array.isArray(rows) || !rows.length) break;
    let old = false;
    for (const row of rows) { const r = cleanRound(row); if (!r) continue; if (r.ts < floorTs) { old = true; continue; } if (!r.solo) addSplit(await sload(dayOf(r.ts)), r); }
    if (old) break;
  }
  const recent = [dayOf(now / 1000), dayOf(now / 1000 - 86400)];
  for (const d of recent) await sload(d);
  const todo = recent.flatMap((d) => Object.entries(sdays[d].r).filter(([, x]) => x.t == null).map(([id]) => [d, Number(id)])).sort((a, b) => b[1] - a[1]);
  let read = 0;
  for (const [d, id] of todo) {
    if (left() < 2500 || sapi.limited || sapi.calls >= sapi.max) break;
    const doc = sdays[d], x = doc.r[id];
    let j; try { j = await sapi.get(`${API}/round/${id}/miners?limit=${SPLIT_TOP}&offset=0`); }
    catch (e) { if (sapi.limited || String(e?.message) === "budget") break; if (/^404/.test(String(e?.message))) x.t = []; continue; }
    const on = (Array.isArray(j?.miners) ? j.miners : []).filter((m) => m && WALLET.test(m.authority) && Number(m.rewards) > 0 && ((Number(m.combined_mask) >>> x.ws) & 1));
    if (!on.length && now / 1000 - x.ts < 300) continue;   // ORE may not have counted a just-finished round yet: next run
    x.t = on.map((m) => [walletIdx(doc, m.authority, realName(m.username)), Math.round(Number(m.rewards) / 1e5)]);
    read++;
  }
  const saved = Object.entries(sdays).filter(([, doc]) => Object.keys(doc.r).length);
  for (const [d, doc] of saved) { doc.updated = now; await store.setJSON(`sday:${d}`, doc); }
  const days = [...new Set([...(smeta?.days || []), ...saved.map(([d]) => d)])].sort().reverse().slice(0, KEEP_DAYS);
  await store.setJSON("smeta", { days, updated: now, started: smeta?.started || now });
  return { read, left: todo.length - read, calls: sapi.calls, limited: sapi.limited };
}

// one stored split round, as a miner's row: their ORE, part of the split, SOL on the tile
const splitRow = (id, x, oreMillionths) => {
  const pot = 1 + (x.ml || 0) / 1e11, ore = oreMillionths / 1e6, share = Math.min(1, ore / pot);
  return { id: Number(id), tile: x.ws + 1, ts: x.ts, ore: +ore.toFixed(6), share: +share.toFixed(7), sol: +(share * x.dw / 1e9).toFixed(9), n: x.n, ml: x.ml > 0 ? +(x.ml / 1e11).toFixed(2) : 0 };
};

/** the splits leaderboard over one or more day docs: one row per wallet, most ORE from splits first */
export function splitsBoardFor(docs, { limit = 300 } = {}) {
  const by = new Map(); let rounds = 0, read = 0, miners = 0, updated = 0;
  for (const doc of [...docs].filter(Boolean).reverse()) {   // oldest first, so the newest name wins
    updated = Math.max(updated, doc.updated || 0);
    for (const [id, x] of Object.entries(doc.r || {})) {
      rounds++; miners += x.n || 0; if (!x.t) continue; read++;
      for (const [i, m] of x.t) {
        const w = doc.wl[i]; if (!w) continue;
        const row = by.get(w) || { w, name: null, n: 0, ore: 0, share: 0, sol: 0 };
        if (doc.nm[i]) row.name = doc.nm[i];
        const s = splitRow(id, x, m); row.n++; row.ore += s.ore; row.share += s.share; row.sol += s.sol;
        by.set(w, row);
      }
    }
  }
  const all = [...by.values()].map((r) => ({ w: r.w, name: r.name, splits: r.n, ore: +r.ore.toFixed(6), share: +(r.share / r.n).toFixed(7), sol: +(r.sol / r.n).toFixed(9) }))
    .sort((a, b) => b.ore - a.ore || b.splits - a.splits);
  return { rounds, read, wallets: all.length, ore: +all.reduce((t, r) => t + r.ore, 0).toFixed(4), avgMiners: rounds ? Math.round(miners / rounds) : null, updated: updated || null, board: all.slice(0, limit) };
}

/** /api/solos?splits=1[&day=|&week=1] */
export async function splitsDay(store, day, { week = false } = {}) {
  const sm = (await store.get("smeta", { type: "json" })) || { days: [] }, days = sm.days || [];
  if (week) {
    const list = days.slice(0, 7), docs = []; for (const d of list) docs.push(await store.get(`sday:${d}`, { type: "json" }));
    return { day: "week", days, from: list[list.length - 1] || null, to: list[0] || null, nDays: list.length, ...splitsBoardFor(docs) };
  }
  const d = day && days.includes(day) ? day : days[0];
  if (!d) return { day: null, days, rounds: 0, read: 0, wallets: 0, ore: 0, board: [], updated: sm.updated || null };
  return { day: d, days, ...splitsBoardFor([await store.get(`sday:${d}`, { type: "json" })]) };
}

/**
 * One wallet's splits over the days kept (a Splits profile). From the stored biggest-miner lists, plus, when `live` is set,
 * their own deploys from ORE's API (at most 3 calls, cached 10 min per wallet) for the rounds where they weren't among the
 * biggest 12: their SOL on the winning tile ÷ all SOL on it = their part of that split.
 */
export async function minerSplits(store, key, { live = false, now = Date.now() } = {}) {
  const sm = (await store.get("smeta", { type: "json" })) || { days: [] }, days = sm.days || [];
  const docs = []; for (const d of days) docs.push(await store.get(`sday:${d}`, { type: "json" }));
  let w = WALLET.test(key) ? key : null, name = null;
  if (!w) { const lk = String(key).toLowerCase(); out: for (const doc of docs) for (const [i, n] of Object.entries(doc?.nm || {})) if (n.toLowerCase() === lk) { w = doc.wl[i]; break out; } }
  const base = { key, days: days.length, from: days[days.length - 1] || null, updated: sm.updated || null };
  if (!w) return { ...base, w: null, name: null, splits: [], total: null };
  const rows = new Map(), split = new Map();
  for (const doc of docs) {
    if (!doc) continue;
    const i = doc.wl.indexOf(w); if (i >= 0 && doc.nm[i] && !name) name = doc.nm[i];
    for (const [id, x] of Object.entries(doc.r || {})) {
      split.set(Number(id), x);
      const hit = i >= 0 && x.t ? x.t.find((e) => e[0] === i) : null;
      if (hit) rows.set(Number(id), { ...splitRow(id, x, hit[1]), from: "top" });
    }
  }
  let reach = null;
  if (live && split.size) {
    let c = await store.get(`smine:${w}`, { type: "json" });
    if (!c || now - c.at > 600000) {
      const api = caller(3), st = {}; let low = null;
      for (let p = 0; p < 3; p++) {
        let d; try { d = await api.get(`${API}/events/deploys/${w}?limit=${PAGE}&page=${p}`); } catch { break; }
        if (!Array.isArray(d) || !d.length) break;
        for (const r of d) {
          const x = split.get(r.round_id); low = low == null ? r.round_id : Math.min(low, r.round_id);
          if (x && Number.isFinite(r.mask) && Number.isFinite(r.amount) && (r.mask >>> x.ws) & 1) st[r.round_id] = (st[r.round_id] || 0) + r.amount;
        }
        if (d.length < PAGE) break;
      }
      c = { at: now, st, low }; await store.setJSON(`smine:${w}`, c);
    }
    reach = c.low;
    for (const [id, lam] of Object.entries(c.st || {})) {
      const x = split.get(Number(id)); if (!x || rows.has(Number(id)) || !(x.dw > 0)) continue;
      const share = Math.min(1, lam / x.dw), pot = 1 + (x.ml || 0) / 1e11;
      rows.set(Number(id), { id: Number(id), tile: x.ws + 1, ts: x.ts, ore: +(share * pot).toFixed(6), share: +share.toFixed(7), sol: +(lam / 1e9).toFixed(9), n: x.n, ml: x.ml > 0 ? +(x.ml / 1e11).toFixed(2) : 0, from: "deploys" });
    }
  }
  const list = [...rows.values()].sort((a, b) => b.id - a.id);
  const total = list.length ? { splits: list.length, ore: +list.reduce((t, r) => t + r.ore, 0).toFixed(6), share: +(list.reduce((t, r) => t + r.share, 0) / list.length).toFixed(7),
    sol: +(list.reduce((t, r) => t + r.sol, 0) / list.length).toFixed(9), best: list.reduce((a, b) => (b.ore > a.ore ? b : a)) } : null;
  return { ...base, w, name, total, reach, splits: list.slice(0, 300) };
}

/** the newest split rounds for the live strip, with the biggest parts when the cron has read them (2 Blob reads, every 25 s at most) */
async function liveSplits(store, rows) {
  const list = rows.filter((r) => r && !r.solo).slice(0, 10), docs = {};
  for (const d of [...new Set(list.map((r) => dayOf(r.ts)))].slice(0, 2)) docs[d] = await store.get(`sday:${d}`, { type: "json" });
  return list.map((r) => {
    const doc = docs[dayOf(r.ts)], x = doc?.r?.[r.id];
    const top = x?.t ? x.t.slice().sort((a, b) => b[1] - a[1]).slice(0, 3).map(([i, m]) => ({ w: doc.wl[i], u: doc.nm[i] || null, share: splitRow(r.id, x, m).share })) : null;
    return { id: r.id, tile: r.ws + 1, ts: r.ts, n: r.n, sol: +(r.dw / 1e9).toFixed(6), ml: r.ml > 0 ? +(r.ml / 1e11).toFixed(2) : 0, top };
  });
}

// ── MOTHERLODE (owner 2026-11-26: "add a motherlode option in the toggle"; the Stats page's third view) ──
// /events/motherlode lists every round that paid the Motherlode, newest first (the same rows as /events/reset; 817 hits from
// Oct 2025 to 26 Nov 2026). The pot is shared by everyone on the winning tile by their SOL on it, on solo and split rounds
// alike. A miner's Motherlode part comes from /round/<id>/miners `rewards` (all the ORE they got that round): on a split
// round rewards × ML ÷ (ML + 1); on a solo round the solo winner's rewards less the 1 ORE, everyone else's whole rewards.
// One Blob "ml": every hit as a small row, plus p = [[wallet, ORE name|null, ORE in millionths], …] for the biggest miners
// on the tile (the 12 biggest of the round, like the splits) of the hits in the last ML_DAYS days (null until read).
const ML_DAYS = 30, ML_CALLS = 5, ML_BACKFILL_PAGES = 12;
const mlRow = (r) => ({ id: r.id, ts: r.ts, ws: r.ws, ml: r.ml, solo: r.solo, n: r.n, w: r.solo ? r.w : null, u: r.solo ? r.u : null, p: null });

/** called by refreshSolos (step 4b): new hits, the history on the first runs, then parts for the newest unread hits */
export async function refreshMotherlode(store, { left, now }) {
  const doc = (await store.get("ml", { type: "json" })) || { hits: [], full: false, next: 0 };
  const api = caller(ML_CALLS + (doc.full ? 0 : ML_BACKFILL_PAGES));
  const byId = new Map(doc.hits.map((h) => [h.id, h]));
  let added = 0;
  const take = (rows) => { let met = false; for (const row of rows) { const r = cleanRound(row); if (!r || !(r.ml > 0)) continue; if (byId.has(r.id)) met = true; else { byId.set(r.id, mlRow(r)); added++; } } return met; };
  // 1. new hits on top: page 0 (one call a run); the next page only when all of it was new
  if (doc.hits.length) for (let p = 0; p < 3 && left() > 6500; p++) {
    let rows; try { rows = await api.get(`${API}/events/motherlode?limit=${PAGE}&page=${p}`); } catch { break; }
    if (!Array.isArray(rows) || take(rows) || rows.length < PAGE) break;
  }
  // 2. the history back to the first hit: the first runs read it a few pages a run, from where the last run stopped
  for (let p = doc.next || 0, end = p + ML_BACKFILL_PAGES; !doc.full && p < end && left() > 6500; p++) {
    let rows; try { rows = await api.get(`${API}/events/motherlode?limit=${PAGE}&page=${p}`); } catch { break; }
    if (!Array.isArray(rows)) break;
    take(rows); doc.next = p + 1;
    if (rows.length < PAGE) doc.full = true;
  }
  // 3. the biggest miners' parts, newest hits first; hits older than ML_DAYS drop theirs (nothing shows them)
  const hits = [...byId.values()].sort((a, b) => b.id - a.id), from = now / 1000 - ML_DAYS * 86400;
  let read = 0, stop = false;
  for (const h of hits) {
    if (h.ts < from) { h.p = null; continue; }
    if (h.p != null || stop) continue;
    if (left() < 4500 || api.limited || api.calls >= api.max) { stop = true; continue; }
    let j; try { j = await api.get(`${API}/round/${h.id}/miners?limit=${SPLIT_TOP}&offset=0`); }
    catch (e) { if (api.limited || String(e?.message) === "budget") stop = true; else if (/^404/.test(String(e?.message))) h.p = []; continue; }
    const pot = h.ml / 1e11;
    const on = (Array.isArray(j?.miners) ? j.miners : []).filter((m) => m && WALLET.test(m.authority) && Number(m.rewards) > 0 && ((Number(m.combined_mask) >>> h.ws) & 1));
    if (!on.length && now / 1000 - h.ts < 300) continue;   // ORE may not have counted a just-finished round yet: next run
    h.p = on.map((m) => {
      const r = Number(m.rewards) / 1e11, part = h.solo ? (m.authority === h.w ? r - 1 : r) : (r * pot) / (pot + 1);
      return [m.authority, realName(m.username, m.authority), Math.round(Math.max(0, part) * 1e6)];
    }).filter((x) => x[2] > 0).sort((a, b) => b[2] - a[2]);
    read++;
  }
  doc.hits = hits; doc.updated = now;
  await store.setJSON("ml", doc);
  return { hits: hits.length, added, read, full: !!doc.full, calls: api.calls, limited: api.limited };
}

/** /api/solos?ml=1 — the Motherlode view: the figures over every hit, the newest hits, and the leaderboard of the last ML_DAYS days */
export async function motherlodeView(store, { now = Date.now() } = {}) {
  const doc = await store.get("ml", { type: "json" }), hits = doc?.hits || [];
  if (!hits.length) return { updated: doc?.updated || null, full: false, count: 0, days: ML_DAYS, last: [], board: [], window: { hits: 0, read: 0, ore: 0 } };
  const ore = (x) => +(x / 1e11).toFixed(2), big = hits.reduce((a, b) => (b.ml > a.ml ? b : a));
  const win = hits.filter((h) => h.ts >= now / 1000 - ML_DAYS * 86400), by = new Map();
  for (const h of win) if (h.p) for (const [w, u, m] of h.p) {   // newest first, so a wallet keeps its newest name
    const r = by.get(w) || { w, name: null, ml: 0, hits: 0, best: 0 }; if (u && !r.name) r.name = u;
    r.ml += m; r.hits++; r.best = Math.max(r.best, m); by.set(w, r);
  }
  const board = [...by.values()].sort((a, b) => b.ml - a.ml || b.hits - a.hits).slice(0, 300)
    .map((r) => ({ w: r.w, name: r.name, hits: r.hits, ore: +(r.ml / 1e6).toFixed(4), best: +(r.best / 1e6).toFixed(4) }));
  const last = hits.slice(0, 12).map((h) => ({ id: h.id, ts: h.ts, tile: h.ws + 1, ml: ore(h.ml), solo: h.solo, n: h.n, w: h.w, u: h.u,
    top: h.p ? h.p.slice(0, 3).map(([w, u, m]) => ({ w, u, ore: +(m / 1e6).toFixed(3) })) : null }));
  return {
    updated: doc.updated, full: !!doc.full, count: hits.length, days: ML_DAYS,
    avgGap: hits.length > 1 ? Math.round((hits[0].id - hits[hits.length - 1].id) / (hits.length - 1)) : null,
    avgSize: +(hits.reduce((t, h) => t + h.ml, 0) / hits.length / 1e11).toFixed(1),
    biggest: { ml: ore(big.ml), id: big.id, ts: big.ts }, solo: +(hits.filter((h) => h.solo).length / hits.length).toFixed(3),
    oldest: hits[hits.length - 1].ts, lastId: hits[0].id,
    window: { hits: win.length, read: win.filter((h) => h.p).length, ore: ore(win.reduce((t, h) => t + h.ml, 0)) }, last, board,
  };
}

/** /api/solos?ml=1&miner=<wallet or ORE name> — one wallet's Motherlode parts over the last ML_DAYS days, newest first */
export async function minerMotherlode(store, key) {
  const doc = await store.get("ml", { type: "json" }), hits = doc?.hits || [];
  const isW = WALLET.test(key), k = String(key).toLowerCase();
  let w = isW ? key : null, name = null;
  if (!w) for (const h of hits) { const f = h.p?.find((x) => x[1] && x[1].toLowerCase() === k); if (f) { w = f[0]; break; } }
  const list = [];
  if (w) for (const h of hits) {
    const f = h.p?.find((x) => x[0] === w); if (!f) continue;
    if (!name && f[1]) name = f[1];
    const pot = h.ml / 1e11, o = f[2] / 1e6;
    list.push({ id: h.id, ts: h.ts, tile: h.ws + 1, pot: +pot.toFixed(2), ore: +o.toFixed(4), share: +Math.min(1, o / pot).toFixed(5), solo: h.solo, n: h.n });
  }
  const total = list.length ? { hits: list.length, ore: +list.reduce((t, x) => t + x.ore, 0).toFixed(4), best: list.reduce((a, b) => (b.ore > a.ore ? b : a)) } : null;
  return { key, w, name, days: ML_DAYS, total, hits: list };
}

// ── TRENDS (owner 12-10, a Dojo Pass view; asked on X: "a Split/Solo trend graph, hourly"): every hour of the last `days`
// days: solo rounds, split rounds (miners shared the tile) and empty rounds (nobody on the winning tile). Blobs only,
// from the day docs the cron already keeps (solos with ts, split-or-empty rounds with ts + dw), so no ORE calls.
export async function trends(store, { days = 7, now = Date.now() } = {}) {
  days = Math.max(1, Math.min(14, Math.floor(days) || 7));
  const endH = Math.floor(now / 3600000), startH = endH - days * 24 + 1, hours = new Map();
  for (let h = startH; h <= endH; h++) hours.set(h, { so: 0, sp: 0, em: 0 });
  const seen = new Set();
  for (let i = 0; i <= days; i++) {
    const d = dayOf(now / 1000 - i * 86400);
    const [doc, sdoc] = await Promise.all([store.get(`day:${d}`, { type: "json" }).catch(() => null), store.get(`sday:${d}`, { type: "json" }).catch(() => null)]);
    for (const [id, s] of Object.entries(doc?.solos || {})) { const b = hours.get(Math.floor((s.ts || 0) / 3600)); if (b && !seen.has(id)) { seen.add(id); b.so++; } }
    for (const [id, x] of Object.entries(sdoc?.r || {})) { const b = hours.get(Math.floor((x.ts || 0) / 3600)); if (b && !seen.has(id)) { seen.add(id); if (x.dw > 0) b.sp++; else b.em++; } }
  }
  const rows = [...hours].map(([h, x]) => ({ h: h * 3600, ...x }));
  const tot = rows.reduce((a, r) => ({ so: a.so + r.so, sp: a.sp + r.sp, em: a.em + r.em }), { so: 0, sp: 0, em: 0 });
  return { days, from: startH * 3600, to: (endH + 1) * 3600, hours: rows, total: tot, at: now };
}

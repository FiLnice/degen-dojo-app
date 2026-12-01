// Netlify Function: /api/oresim — the ORE mining simulator's leaderboard (owner 2026-11-14: "type your name or username and it
// shows people's settings and ranks on a board", ranked by "uORE mined versus the SOL … efficiency").
//
// Paper SOL only: nothing here touches a wallet, signs or sends anything. No wallet needed: a player picks a name and gets a
// secret code their browser keeps (only its SHA-256 is stored), so nobody else can deploy under that name.
//
// Scores can't be typed in (owner: "server checks"). The browser only says WHICH tiles and HOW MUCH, while the round is open; this
// function checks the round is really still open (the ORE Board + the slot it was read at, one call shared by everyone for 4 s),
// takes the paper SOL, and later settles each stake on the REAL finished round itself — the same rules as the simulator page
// (degen-dojo-ore lib/paperSim.ts, keep the two in step):
//   your stake joins the real final SOL on the tile · winning tile: 99% of your stake back + 89.1% of all the other SOL × your share
//   ORE: split round (Round.top_miner = SpLiT…) → 1 × your share; solo round → 1 ORE with chance = your share (a fixed draw from the
//   round id and the player's own seed, so every replay agrees) · Motherlode (Round @656 > 0) → it × your share
//   winning tile = XOR of the four u64 in slot_hash @616, mod 25, once slot_hash is set.
// Strategies that mine ORE's tile groups (Split only = the round's 15 split tiles, Solo hunter = its 10 solo tiles) settle exactly
// too: a split round's winner is one of the split tiles, so a split-only stake is on the winner exactly when the round was split.
// A part of a group (Custom: 4 of the 10 solo tiles) is on the winner with chance 4/10, a fixed draw like the solo one.
//
// Finished rounds never change: each is read once (getMultipleAccounts, up to 100 a call) and kept in Blobs for good. The board is
// worked out from every player's record (stakes settled in memory, never written by the board) and cached 30 s.
//
//   GET  ?board=1                       → { rows:[…], players, at }      ranked by uORE per SOL used up (owner)
//   GET  ?me=1&id=&secret=              → the player's settled state (settles and saves their finished rounds)
//   POST { action:"join", name }         → { id, secret } — a fresh 1 SOL paper wallet
//   POST { action:"deploy", id, secret, roundId, per, tiles?:[0..24], group?:{s:0–10 solo, p:0–15 split}, auto?, set? }
//   POST { action:"reset", id, secret }  → back to 1 SOL, results cleared, name kept
// Storage: Netlify Blobs "oresim" — p:<id> player, n:<name lowercased> → id, r:<round id> finished round, board (cache).
import { limited } from "./store-ratelimit-core.mjs";
import { getStore } from "@netlify/blobs";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { casUpdate, putIfNew, readWithEtag, CasError } from "./store-cas-core.mjs";

const ORE_PROGRAM = "oreV3EG1i9BEgiAJ8b177Z2S2rMarzak4NMv1kULvWv";
const BOARD = "BrcSxdp1nXFzou1YyDnQJcPNBNHgoypZmTsyKBSLLXzi";
// REAL ORE RULES (program checkpoint.rs, checked 2026-11-15): every tile's SOL goes back to its own miners less fees: the winning
// tile 99% (1% admin fee), the other 24 tiles 89.1% (1% admin, then 10% to the treasury). Nobody gets the losers' SOL.
const WIN_BACK = 0.99, LOSE_BACK = 0.891, BOT_FEE = 0.000007, START_SOL = 1;
const MIN_RANKED_ROUNDS = 25;          // fewer settled rounds and one lucky round could top the board
const MAX_PER_TILE = 1, MIN_PER_TILE = 0.00001;
const HIST_KEEP = 100, SERIES_KEEP = 300, BOARD_TTL_MS = 30_000, BOARD_STATE_TTL_MS = 4_000, TIMEOUT_MS = 5000;
const CLOSE_MARGIN_SLOTS = 6;          // a stake must arrive at least ~2 s before the round's end slot
const FAST_SLOT_MS = 300;              // assume quick slots when guessing the slot now, so the cut-off errs early
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{1,18}[A-Za-z0-9]$/;
const RESERVED = /^(admin|administrator|mod|moderator|support|official|degen ?dojo|degendojo|dojo|ore|system|null|undefined)$/i;

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const store = () => getStore({ name: "oresim", consistency: "strong" });
const r9 = (n) => Math.round(n * 1e9) / 1e9;

// ---------- chain reads (self-contained, no web3 in the bundle: same base58 + PDA maths as store-fn-wizard.mjs) ----------
const ALPH = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58decode(s) { let n = 0n; for (const c of s) n = n * 58n + BigInt(ALPH.indexOf(c)); const out = []; while (n > 0n) { out.unshift(Number(n & 255n)); n >>= 8n; } for (const c of s) { if (c === "1") out.unshift(0); else break; } return Uint8Array.from(out); }
function b58encode(bytes) { let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b); let s = ""; while (n > 0n) { s = ALPH[Number(n % 58n)] + s; n /= 58n; } for (const b of bytes) { if (b === 0) s = "1" + s; else break; } return s; }
const P = (1n << 255n) - 19n, D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n, SQRT_M1 = 19681161376707505956807079304988542015446066515923890162744021073123829784752n;
const md = (a) => { const r = a % P; return r >= 0n ? r : r + P; };
function pw(b, e) { let r = 1n; b = md(b); while (e > 0n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; } return r; }
function isOnCurve(bytes) {
  const last = bytes[31]; let y = 0n; for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? last & 0x7f : bytes[i]);
  if (y >= P) return false;
  const y2 = (y * y) % P, u = md(y2 - 1n), v = md(D * y2 + 1n), v3 = (v * v % P) * v % P, v7 = (v3 * v3 % P) * v % P;
  let x = (u * v3 % P) * pw(u * v7 % P, (P - 5n) / 8n) % P; const vx2 = (v * x % P) * x % P;
  const r1 = vx2 === u, r2 = vx2 === md(-u); if (!r1 && !r2) return false; if (r2) x = (x * SQRT_M1) % P;
  return !(x === 0n && (last & 0x80));
}
const PROG = b58decode(ORE_PROGRAM);
const u64le = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
function roundAddress(id) {
  for (let bump = 255; bump >= 0; bump--) {
    const h = createHash("sha256"); h.update(Buffer.from("round")); h.update(u64le(id)); h.update(Uint8Array.of(bump)); h.update(PROG); h.update(Buffer.from("ProgramDerivedAddress"));
    const d = new Uint8Array(h.digest()); if (!isOnCurve(d)) return b58encode(d);
  }
  throw new Error("no viable bump");
}
const PUBLIC_RPC = "https://api.mainnet-beta.solana.com";
async function rpcAt(url, method, params) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!r.ok) throw new Error(`rpc ${method}: HTTP ${r.status}`);
  const j = await r.json(); if (j.error) throw new Error(`rpc ${method}: ${j.error.message || "error"}`);
  return j.result;
}
async function rpc(method, params) {   // Helius first, Solana's public RPC when it refuses (as store-fn-wizard.mjs)
  const url = [process.env.SOLANA_RPC, process.env.HELIUS_RPC].find((u) => /^https:\/\//.test(u || ""));
  if (!url) return rpcAt(PUBLIC_RPC, method, params);
  try { return await rpcAt(url, method, params); } catch (e) { try { return await rpcAt(PUBLIC_RPC, method, params); } catch { throw e; } }
}

// The live round: Board = round id @8, start slot @16, end slot @24 (u64::MAX until the round's first deploy). One read, shared 4 s.
let liveCache = { at: 0, v: null };
async function liveBoard() {
  if (liveCache.v && Date.now() - liveCache.at < BOARD_STATE_TTL_MS) return liveCache.v;
  const res = await rpc("getMultipleAccounts", [[BOARD], { encoding: "base64", commitment: "confirmed" }]);
  const d = Buffer.from(res.value[0].data[0], "base64");
  const v = { roundId: d.readBigUInt64LE(8).toString(), start: d.readBigUInt64LE(16), end: d.readBigUInt64LE(24), slot: BigInt(res.context.slot) };
  liveCache = { at: Date.now(), v };
  return v;
}
function roundIsOpen(b) {
  if (b.end === 0xffff_ffff_ffff_ffffn) return true;                         // a fresh round waits for its first deploy
  const now = b.slot + BigInt(Math.floor((Date.now() - liveCache.at) / FAST_SLOT_MS));
  return now >= b.start && now < b.end - BigInt(CLOSE_MARGIN_SLOTS);
}

// A finished round: tiles (SOL) @16, slot_hash @616 (winner), Motherlode paid @656, top_miner @920 (SpLiT… = split round).
function decodeFinal(buf) {
  const hash = buf.subarray(616, 648);
  if (hash.every((b) => b === 0) || hash.every((b) => b === 255)) return null;   // not revealed yet
  let x = 0n; for (let k = 0; k < 4; k++) x ^= buf.readBigUInt64LE(616 + 8 * k);
  const d = []; for (let i = 0; i < 25; i++) d.push(Number(buf.readBigUInt64LE(16 + 8 * i)) / 1e9);
  return { d, w: Number(x % 25n), ml: Number(buf.readBigUInt64LE(656)) / 1e11, split: b58encode(buf.subarray(920, 952)).startsWith("SpLiT") };
}
// The finished rounds for these ids: Blobs first, then the chain (≤ 100 a call, at most 3 calls a request). Missing = not over yet.
async function finals(ids) {
  const s = store(), out = new Map(), need = [];
  await Promise.all([...new Set(ids)].map(async (id) => { const v = await s.get(`r:${id}`, { type: "json" }); if (v) out.set(id, v); else need.push(id); }));
  need.sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
  for (let i = 0; i < need.length && i < 300; i += 100) {
    const chunk = need.slice(i, i + 100);
    const res = await rpc("getMultipleAccounts", [chunk.map(roundAddress), { encoding: "base64", commitment: "confirmed" }]);
    await Promise.all(res.value.map(async (acc, k) => {
      if (!acc) return;
      const f = decodeFinal(Buffer.from(acc.data[0], "base64"));
      if (!f) return;
      out.set(chunk[k], f);
      await s.set(`r:${chunk[k]}`, JSON.stringify(f));
    }));
  }
  return out;
}

// ---------- the settle rule (same as lib/paperSim.ts settle) ----------
// The solo draw is fixed by the round and the player's seed, so the board and the player's own view always agree.
const draw = (rid, seed) => createHash("sha256").update(`${rid}:${seed}`).digest().readUIntBE(0, 6) / 2 ** 48;
function settleStake(r, st, rid, seed) {
  const fee = st.fee || 0;
  let mine = 0, onWinner = 0, n;
  if (st.g) {   // ORE's autominer picks st.g.s of the 10 solo tiles and st.g.p of the 15 split tiles: all of a group = exact
    n = st.g.s + st.g.p; mine = st.a * n;
    const odds = r.split ? st.g.p / 15 : st.g.s / 10;
    onWinner = odds >= 1 || draw(`${rid}:tile`, seed) < odds ? st.a : 0;
  } else { const t = st.t || {}; n = Object.keys(t).length; for (const k in t) mine += t[k]; onWinner = t[r.w] || 0; }
  let back = mine * LOSE_BACK + onWinner * (WIN_BACK - LOSE_BACK), ore = 0, type = r.split ? "split (not yours)" : "solo (not yours)", solo = false, ml = false;
  if (onWinner > 0) {
    const Tw = r.d[r.w] + onWinner, share = onWinner / Tw;
    if (r.split) { ore = share; type = "split"; }
    else if (draw(rid, seed) < share) { ore = 1; type = "SOLO"; solo = true; }
    else type = "solo (not you)";
    if (r.ml > 0) { ore += r.ml * share; type += " + MOTHERLODE"; ml = true; }
  } else if (r.ml > 0) type += " · Motherlode hit";
  const dep = mine + fee;
  return { row: { id: rid, w: r.w, n, dep: r9(dep), back: r9(back), ore: r9(ore), type, net: r9(back - dep) }, back, ore, dep, won: onWinner > 0, solo, ml };
}
/** p with every finished stake settled (pure: the board uses it without saving). */
function settled(p, rounds) {
  const q = { ...p, pending: { ...p.pending }, hist: [...(p.hist || [])], series: [...(p.series || [p.bal])] };
  for (const rid of Object.keys(q.pending).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1))) {
    const r = rounds.get(rid); if (!r) continue;
    const s = settleStake(r, q.pending[rid], rid, q.seed);
    delete q.pending[rid];
    q.bal = r9(q.bal + s.back); q.ore = r9(q.ore + s.ore); q.dep = r9(q.dep + s.dep); q.back = r9(q.back + s.back);
    q.rounds += 1; if (s.won) q.wins += 1; if (s.solo) q.solos += 1; if (s.ml) q.mls += 1;
    q.hist.unshift(s.row); q.series.push(q.bal);
  }
  q.hist = q.hist.slice(0, HIST_KEEP); q.series = q.series.slice(-SERIES_KEEP);
  return q;
}
const used = (p) => r9(p.dep - p.back);   // SOL used up on settled rounds (fees included); ≤ 0 = ahead on SOL
const publicView = (p) => ({
  name: p.name, bal: p.bal, start: p.start, ore: p.ore, dep: p.dep, back: p.back, used: used(p), rounds: p.rounds, wins: p.wins, solos: p.solos, mls: p.mls,
  eff: used(p) > 0 ? p.ore / used(p) : null, set: p.set || null, last: p.last,
});

// ---------- players ----------
const hashSecret = (s) => createHash("sha256").update(String(s)).digest();
function authed(p, secret) {
  if (!p || typeof secret !== "string" || secret.length < 20 || secret.length > 100) return false;
  const a = hashSecret(secret), b = Buffer.from(p.sh, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
const ID_RE = /^[a-f0-9]{16}$/;
function freshWallet(p) {
  return { ...p, start: START_SOL, bal: START_SOL, ore: 0, dep: 0, back: 0, rounds: 0, wins: 0, solos: 0, mls: 0, pending: {}, hist: [], series: [START_SOL], set: null, seed: randomBytes(16).toString("hex") };
}
async function settleAndSave(id) {
  const s = store(), { value } = await readWithEtag(s, `p:${id}`);
  if (!value) return null;
  const rounds = await finals(Object.keys(value.pending || {}));
  if (![...rounds.keys()].some((rid) => value.pending[rid])) return value;
  const { value: v } = await casUpdate(s, `p:${id}`, (cur) => (cur ? settled(cur, rounds) : undefined));
  return v;
}
const mine = (p) => ({ ...publicView(p), id: p.id, pending: p.pending, hist: p.hist, series: p.series });

function cleanSet(set) {
  if (!set || typeof set !== "object") return null;
  const num = (v, lo, hi) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : null);
  return {
    label: String(set.label || "").slice(0, 20).replace(/[^A-Za-z0-9 _.-]/g, ""), auto: !!set.auto,
    per: num(set.per, 0, MAX_PER_TILE), s: num(set.s, 0, 10), p: num(set.p, 0, 15), n: num(set.n, 0, 25),
    min: num(set.min, 0, 65535), max: num(set.max, 0, 65535),
  };
}

async function board() {
  const s = store();
  const cached = await s.get("board", { type: "json" });
  if (cached && Date.now() - cached.at < BOARD_TTL_MS) return cached;
  const { blobs } = await s.list({ prefix: "p:" });
  const players = (await Promise.all(blobs.slice(0, 2000).map((b) => s.get(b.key, { type: "json" })))).filter(Boolean);
  const rounds = await finals(players.flatMap((p) => Object.keys(p.pending || {}))).catch(() => new Map());
  const views = players.map((p) => publicView(settled(p, rounds)));
  const ranked = views.filter((v) => v.rounds >= MIN_RANKED_ROUNDS), rest = views.filter((v) => v.rounds < MIN_RANKED_ROUNDS);
  // Owner: uORE mined against the SOL it used up. Anyone who used none (ahead on SOL) leads, by uORE.
  ranked.sort((a, b) => (a.used <= 0) !== (b.used <= 0) ? (a.used <= 0 ? -1 : 1) : a.used <= 0 ? b.ore - a.ore : (b.eff ?? 0) - (a.eff ?? 0));
  rest.sort((a, b) => b.rounds - a.rounds || b.ore - a.ore);
  const out = { at: Date.now(), minRounds: MIN_RANKED_ROUNDS, players: views.length, rows: ranked.slice(0, 100).map((v, i) => ({ rank: i + 1, ...v })), unranked: rest.slice(0, 50) };
  await s.set("board", JSON.stringify(out));
  return out;
}

export default async (request) => {
  const blocked = limited(request, "oresim", 120); if (blocked) return blocked;
  try {
    const url = new URL(request.url);
    if (request.method === "GET") {
      if (url.searchParams.get("board")) return json(await board());
      if (url.searchParams.get("me")) {
        const id = url.searchParams.get("id") || "", secret = url.searchParams.get("secret") || "";
        if (!ID_RE.test(id)) return json({ error: "unknown player" }, 404);
        const p = await store().get(`p:${id}`, { type: "json" });
        if (!authed(p, secret)) return json({ error: "unknown player" }, 404);
        return json(mine(await settleAndSave(id)));
      }
      return json({ error: "bad request" }, 400);
    }
    if (request.method !== "POST") return json({ error: "method" }, 405);
    let body; try { body = await request.json(); } catch { return json({ error: "bad json" }, 400); }
    const s = store();

    if (body.action === "join") {
      if (limited(request, "oresim-join", 5)) return json({ error: "too many new names from here — try again in a minute" }, 429);
      const name = String(body.name || "").trim().replace(/\s+/g, " ");
      if (!NAME_RE.test(name)) return json({ error: "Use 3–20 letters, numbers, spaces, _ . or -" }, 400);
      if (RESERVED.test(name)) return json({ error: "That name is taken" }, 409);
      const id = randomBytes(8).toString("hex"), secret = randomBytes(24).toString("base64url");
      if (!(await putIfNew(s, `n:${name.toLowerCase()}`, { id }))) return json({ error: "That name is taken" }, 409);
      const p = freshWallet({ id, name, sh: hashSecret(secret).toString("hex"), at: Date.now(), last: Date.now() });
      await putIfNew(s, `p:${id}`, p);
      return json({ id, secret, name });
    }

    const id = String(body.id || "");
    if (!ID_RE.test(id)) return json({ error: "unknown player" }, 404);
    const p0 = await s.get(`p:${id}`, { type: "json" });
    if (!authed(p0, body.secret)) return json({ error: "unknown player" }, 404);

    if (body.action === "reset") {
      const { value } = await casUpdate(s, `p:${id}`, (cur) => cur && { ...freshWallet(cur), last: Date.now() });
      return json(mine(value));
    }

    if (body.action === "deploy") {
      const per = Number(body.per), rid = String(body.roundId || "");
      if (!Number.isFinite(per) || per < MIN_PER_TILE || per > MAX_PER_TILE) return json({ error: `SOL per tile must be ${MIN_PER_TILE}–${MAX_PER_TILE}` }, 400);
      // group = the autominer's way: { s: solo tiles 0–10, p: split tiles 0–15 }, ORE picks which
      const group = body.group == null ? null : { s: Math.round(Number(body.group.s)), p: Math.round(Number(body.group.p)) };
      if (group && !(group.s >= 0 && group.s <= 10 && group.p >= 0 && group.p <= 15 && group.s + group.p >= 1)) return json({ error: "bad tiles" }, 400);
      const tiles = group ? [] : [...new Set((Array.isArray(body.tiles) ? body.tiles : []).map(Number))];
      if (!group && (!tiles.length || tiles.some((t) => !Number.isInteger(t) || t < 0 || t > 24))) return json({ error: "Pick at least one tile" }, 400);
      // the round must really be open right now, so nobody can stake after seeing the result
      const live = await liveBoard();
      if (live.roundId !== rid || !roundIsOpen(live)) return json({ error: "That round has closed. Try the next one.", roundId: live.roundId }, 409);
      const auto = !!body.auto, set = cleanSet(body.set);
      await settleAndSave(id).catch(() => null);   // settle anything finished first, so the balance is current
      let reason = "";
      const { value, changed } = await casUpdate(s, `p:${id}`, (cur) => {
        if (!cur) return undefined;
        const st = cur.pending?.[rid] ? { ...cur.pending[rid], t: { ...(cur.pending[rid].t || {}) } } : { a: per, fee: 0, t: {} };
        if (group && (st.g || Object.keys(st.t || {}).length)) { reason = "You already have SOL in this round."; return undefined; }
        if (!group && st.g) { reason = "You already have SOL in this round."; return undefined; }
        const fresh = group ? group.s + group.p : tiles.filter((t) => !(st.t || {})[t]).length;   // ORE takes one stake per tile a round
        if (!fresh) { reason = "Those tiles already have your SOL this round."; return undefined; }
        const fee = auto && !st.fee ? BOT_FEE : 0, cost = r9(per * fresh + fee);
        if (cost > cur.bal + 1e-12) { reason = "Not enough paper SOL. Reset to start again."; return undefined; }
        if (group) { Object.assign(st, { g: group, a: per }); delete st.t; } else for (const t of tiles) if (!st.t[t]) st.t[t] = per;
        st.fee = r9((st.fee || 0) + fee);
        return { ...cur, bal: r9(cur.bal - cost), pending: { ...cur.pending, [rid]: st }, set: set || cur.set, last: Date.now() };
      });
      if (!changed) return json({ error: reason || "Not deployed", ...mine(value) }, 409);
      return json(mine(value));
    }
    return json({ error: "bad action" }, 400);
  } catch (e) {
    console.error("oresim:", e?.stack || e);   // Netlify function log: the visitor only sees "busy"
    const status = e instanceof CasError ? e.status : 502;
    return json({ error: "The simulator's server is busy. Try again in a moment." }, status);
  }
};

export const config = { path: "/api/oresim" };

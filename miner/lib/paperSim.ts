// Practice mode (paper SOL) maths for /mine/sim — owner 2026-11-14, spec = mockups/ore-sim.html (its model, not mineEstimate's).
// Nothing here touches a wallet. The board's server copy is bulkitor/scripts/store-fn-oresim.mjs: keep settle() in step with it.
import type { OreRound } from "@/lib/ore";

// REAL ORE RULES (program source checkpoint.rs / round.rs, checked 2026-11-15; "remove parimutuel" Aug 2026): every tile's SOL goes
// back to that tile's own miners, less fees. Nobody gets the losers' SOL. A round costs SOL; the winning tile's miners get the ORE.
export const WIN_BACK = 0.99; // the winning tile: 1% admin fee
export const LOSE_BACK = 0.891; // the other 24 tiles: 1% admin fee, then 10% to the ORE treasury
export const ML_GROWTH = 0.2; // the Motherlode grows 0.2 ORE every round
export const BOT_FEE = 0.000007; // the autominer's fee per round
export const ML_ODDS = 500; // the Motherlode hits about 1 round in 500
export const SPLIT_ODDS = 15 / 25; // each round 15 of the 25 tiles are split tiles, 10 solo (round.rs distribution_mask)
export const REFINE = 0.9; // claiming ORE costs 10%
export const ROUND_SLOTS = 300;
export const START_SOL = 1;

/** One paper stake in a round: picked tiles (SOL per tile), or the autominer's way (s solo + p split tiles, ORE picks). */
export type Stake = { t?: Record<number, number>; g?: { s: number; p: number }; a?: number; fee: number };
/** A finished real round, in SOL and whole ORE. */
export type FinalRound = { id: string; d: number[]; w: number; ml: number; split: boolean; miners: number[] };
export type HistRow = { id: string; w: number; n: number; dep: number; back: number; ore: number; type: string; net: number };

export const lamToSol = (n: bigint | number) => Number(n) / 1e9;
export const gramsToOre = (n: bigint | number) => Number(n) / 1e11;

export function finalOf(r: OreRound | null): FinalRound | null {
  if (!r || r.winningSquare === null || r.split === null) return null;
  return {
    id: r.id.toString(),
    d: r.deployed.map(lamToSol),
    w: r.winningSquare,
    ml: gramsToOre(r.motherlode),
    split: r.split,
    miners: r.miners,
  };
}

export const stakeTiles = (s: Stake) => (s.g ? s.g.s + s.g.p : Object.keys(s.t || {}).length);
export const stakeSol = (s: Stake) =>
  s.g ? (s.a || 0) * (s.g.s + s.g.p) : Object.values(s.t || {}).reduce((a, c) => a + c, 0);

/** What a winning tile pays a stake of `a` on it: SOL back, and the stake's share of the tile. */
export function payout(d: number[], w: number, a: number) {
  const share = a / (d[w] + a);
  return { back: a * WIN_BACK, share };
}
/** SOL back from a round: the losing tiles' 89.1% on everything, plus the winning tile's extra 9.9% on what sat on it. */
export const solBack = (used: number, onWinner: number) => used * LOSE_BACK + onWinner * (WIN_BACK - LOSE_BACK);

/** Settle one stake on the real finished round (as the mockup's settle()). `rand` decides the solo draw and, for a part of a
 *  group, whether ORE's pick put the stake on the winner. */
export function settle(r: FinalRound, st: Stake, rand: () => number = Math.random) {
  const mine = stakeSol(st), fee = st.fee || 0;
  let onWinner = 0;
  if (st.g) {
    const odds = r.split ? st.g.p / 15 : st.g.s / 10;
    onWinner = odds >= 1 || rand() < odds ? st.a || 0 : 0;
  } else onWinner = st.t?.[r.w] || 0;
  const back = solBack(mine, onWinner);
  let ore = 0, type = r.split ? "split (not yours)" : "solo (not yours)", solo = false, ml = false;
  if (onWinner > 0) {
    const p = payout(r.d, r.w, onWinner);
    if (r.split) { ore = p.share; type = "split"; }
    else if (rand() < p.share) { ore = 1; type = "SOLO"; solo = true; }
    else type = "solo (not you)";
    if (r.ml > 0) { ore += r.ml * p.share; type += " + MOTHERLODE"; ml = true; }
  } else if (r.ml > 0) type += " · Motherlode hit";
  const dep = mine + fee;
  const row: HistRow = { id: r.id, w: r.w, n: stakeTiles(st), dep, back, ore, type, net: back - dep };
  return { row, back, ore, dep, won: onWinner > 0, solo, ml };
}

/** Your share of a tile at the close: tiles fill up in the last seconds, so judge a tile by the larger of what's on it so far
 *  and what tiles usually close at (owner 11-15: live numbers mid-round mislead). */
export const closeShare = (soFar: number, typClose: number | null, a: number) => a / (Math.max(soFar, typClose ?? 0) + a);
/** Average cost per ORE (kept after the 10% claim fee) of one tile a round, by the real rules: 10.5% of the SOL is used up
 *  on average; 1 in 25 rounds the tile wins and brings your share of 1 ORE (+ the Motherlode's 1-in-500 average). */
export const COST_SHARE = 1 - (WIN_BACK + 24 * LOSE_BACK) / 25; // ≈ 0.105
export function costPerOre(typClose: number, per: number, mlOre: number) {
  const ore = ((1 + mlOre / ML_ODDS) * (per / (typClose + per)) * REFINE) / 25;
  return (per * COST_SHARE) / ore;
}

/** The plan preview: SOL back if each picked tile wins, and the average SOL back and uORE a round. */
export function previewTiles(d: number[], picks: number[], per: number, treasuryMl: number, typClose: number | null = null) {
  const mine = per * picks.length;
  let evSol = 0, evOre = 0;
  const ifWin: number[] = [];
  evSol = mine * LOSE_BACK * (1 - picks.length / 25);
  for (const w of picks) {
    const p = { share: closeShare(d[w], typClose, per) };
    ifWin.push(solBack(mine, per));
    evSol += solBack(mine, per) / 25;
    evOre += ((1 + treasuryMl / ML_ODDS) * p.share) / 25;
  }
  return { evSol, evOre, ifWin, total: mine };
}
/** The same for the autominer's way: an average tile of the board, on the winner (s+p) rounds in 25. */
export function previewGroup(d: number[], s: number, p: number, per: number, treasuryMl: number, typClose: number | null = null) {
  const n = s + p, avg = d.reduce((x, c) => x + c, 0) / 25, mine = per * n;
  const share = closeShare(avg, typClose, per);
  const back = solBack(mine, per);
  return { evSol: mine * LOSE_BACK * (1 - n / 25) + (back * n) / 25, evOre: ((1 + treasuryMl / ML_ODDS) * share * n) / 25, ifWin: [back], total: mine };
}

// ---------- paper wallet (this browser only) ----------
export type Wallet = { bal: number; start: number; ore: number; dep: number; back: number; rounds: number; wins: number; solos: number; mls: number };
export type LocalState = { v: 1; wallet: Wallet; pending: Record<string, Stake>; hist: HistRow[]; series: number[] };
const KEY = "dd-ore-sim-v1";
export const freshLocal = (sol = START_SOL): LocalState => ({
  v: 1,
  wallet: { bal: sol, start: sol, ore: 0, dep: 0, back: 0, rounds: 0, wins: 0, solos: 0, mls: 0 },
  pending: {},
  hist: [],
  series: [sol],
});
export function loadLocal(): LocalState {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) || "null");
    if (j && j.v === 1 && j.wallet) return j;
  } catch {}
  return freshLocal();
}
export function saveLocal(s: LocalState) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
}
/** Settle every pending stake whose real round is in `rounds` (oldest first). Returns the new state and the rows added. */
export function settleLocal(s: LocalState, rounds: Map<string, FinalRound>): LocalState {
  const ids = Object.keys(s.pending).filter((id) => rounds.has(id)).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
  if (!ids.length) return s;
  const q: LocalState = { ...s, wallet: { ...s.wallet }, pending: { ...s.pending }, hist: [...s.hist], series: [...s.series] };
  for (const id of ids) {
    const r = settle(rounds.get(id)!, q.pending[id]);
    delete q.pending[id];
    const w = q.wallet;
    w.bal += r.back; w.ore += r.ore; w.dep += r.dep; w.back += r.back; w.rounds += 1;
    if (r.won) w.wins += 1; if (r.solo) w.solos += 1; if (r.ml) w.mls += 1;
    q.hist.unshift(r.row); q.series.push(w.bal);
  }
  q.hist = q.hist.slice(0, 100); q.series = q.series.slice(-300);
  return q;
}
export const inFlight = (pending: Record<string, Stake>) => Object.values(pending).reduce((t, p) => t + stakeSol(p) + (p.fee || 0), 0);

// ---------- fast-forward (Monte Carlo on boards shaped like the live one: the mockup's runOnce) ----------
// s solo + p split tiles a round, as the real autominer (owner 11-15: solo/split choice in Test a plan)
export type FFOpts = { sol: number; per: number; s: number; p: number; min: number; max: number; ml0: number; tpl: number[] };
function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
function runOnce(o: FFOpts & { tot: number }) {
  let bal = o.sol, ore = 0, ml = o.ml0, rounds = 0, idle = 0, solo = false, mlHit = false;
  const tiles = o.s + o.p, cost = o.per * tiles + BOT_FEE;
  while (bal >= cost && rounds < 200000) {
    const inRange = ml >= o.min && (o.max <= 0 || ml <= o.max);
    if (inRange) {
      const scale = Math.exp(0.2 * gauss());
      const winner = Math.floor(Math.random() * 25);
      // the winning tile is a split tile 15 times in 25; it's one of yours with p of the 15 split (or s of the 10 solo) tiles
      const isSplit = Math.random() < SPLIT_ODDS;
      const mineWin = Math.random() < (isSplit ? o.p / 15 : o.s / 10);
      bal -= cost; rounds++;
      bal += o.per * tiles * LOSE_BACK; // every tile's SOL comes back less fees; the winner's extra 9.9% is added below
      if (mineWin) {
        const Tw = o.tpl[winner] * scale + o.per, share = o.per / Tw;
        bal += o.per * (WIN_BACK - LOSE_BACK);
        if (isSplit) ore += share; else if (Math.random() < share) { ore += 1; solo = true; }
      }
      if (Math.random() < 1 / ML_ODDS) { if (mineWin) { ore += ml * (o.per / (o.tpl[winner] * scale + o.per)); mlHit = true; } ml = 0; }
    } else {
      idle++;
      if (Math.random() < 1 / ML_ODDS) ml = 0; // the Motherlode still hits for everyone else while you wait
    }
    ml += 0.2;
    if (idle > 200000) break;
  }
  return { ore, rounds, idle, solo, mlHit, left: bal };
}
/** cost = SOL used up ÷ ORE kept after the 10% claim fee, over all runs together (the mean, so rare solos and Motherlodes count). */
export type FFResult = { ores: number[]; med: number; p10: number; p90: number; ahead: number | null; rounds: number; idle: number; secs: number; solo: number; ml: number; cost: number | null };
export function fastForward(o: FFOpts, runs: number, price: number | null, slotMs: number): FFResult {
  const res = [];
  for (let k = 0; k < runs; k++) {
    const t = o.tpl.slice().sort(() => Math.random() - 0.5);
    res.push(runOnce({ ...o, tpl: t, tot: t.reduce((a, c) => a + c, 0) }));
  }
  const ores = res.map((r) => r.ore).sort((a, b) => a - b);
  const q = (p: number) => ores[Math.min(ores.length - 1, Math.floor(p * ores.length))];
  const mid = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const rounds = mid(res.map((r) => r.rounds)), idle = mid(res.map((r) => r.idle));
  return {
    ores,
    med: q(0.5), p10: q(0.1), p90: q(0.9),
    ahead: price ? res.filter((r) => r.ore * REFINE * price + r.left >= o.sol).length / res.length : null,
    rounds, idle,
    secs: ((rounds + idle) * (ROUND_SLOTS + 61) * slotMs) / 1000, // 300 mining slots + the ~61-slot draw (≈77 s, measured 11-15)
    solo: res.filter((r) => r.solo).length / res.length,
    ml: res.filter((r) => r.mlHit).length / res.length,
    cost: (() => {
      const used = res.reduce((a, r) => a + (o.sol - r.left), 0), got = res.reduce((a, r) => a + r.ore * REFINE, 0);
      return got > 0 ? used / got : null;
    })(),
  };
}

// ---------- the leaderboard server (/api/oresim) ----------
/** The settings a player last deployed with, shown on the board: strategy, SOL a tile, solo+split tiles (or n picked), Motherlode range. */
export type SimSet = { label: string; auto: boolean; per: number | null; s: number | null; p: number | null; n: number | null; min: number | null; max: number | null };
export function setText(s: SimSet | null) {
  if (!s) return "—";
  const tiles = s.s != null && s.p != null && s.s + s.p > 0 ? `${s.s}+${s.p}` : s.n ? `${s.n} picked` : "";
  const ml = s.min || (s.max && s.max < 65535) ? `ML ${s.min || 0}–${s.max && s.max < 65535 ? s.max : "∞"}` : "";
  return [s.label, s.per ? `${Number(s.per.toPrecision(2))}/tile` : "", tiles, ml].filter(Boolean).join(" · ");
}
export type BoardRow = {
  rank?: number; name: string; bal: number; start: number; ore: number; dep: number; back: number; used: number;
  rounds: number; wins: number; solos: number; mls: number; eff: number | null;
  set: SimSet | null; last: number;
};
export type Me = BoardRow & { id: string; pending: Record<string, Stake>; hist: HistRow[]; series: number[]; error?: string };
export type Board = { at: number; minRounds: number; players: number; rows: BoardRow[]; unranked: BoardRow[] };
export const ID_KEY = "dd-ore-sim-player";

export async function simApi<T>(body?: object, query?: string): Promise<T> {
  const r = await fetch(`/api/oresim${query ? `?${query}` : ""}`, body
    ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }
    : { cache: "no-store" });
  const j = await r.json().catch(() => ({ error: "The simulator's server didn't answer." }));
  if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { data: j, status: r.status });
  return j as T;
}

// ---------- the live ORE price in SOL (Jupiter, allowed by the store's CSP) ----------
const ORE_MINT = "oreoU2P8bN6jkk3jbaiVxYnG1dCXcYxwhwyK9jSybcp", SOL_MINT = "So11111111111111111111111111111111111111112";
export async function orePriceSol(): Promise<{ sol: number; usd: number } | null> {
  try {
    const j = await (await fetch(`https://lite-api.jup.ag/price/v3?ids=${ORE_MINT},${SOL_MINT}`)).json();
    const o = j[ORE_MINT]?.usdPrice, s = j[SOL_MINT]?.usdPrice;
    return o && s ? { sol: o / s, usd: o } : null;
  } catch { return null; }
}

/** owner 11-25 (Practice keeps going with the tab closed): a round that can no longer be read (round accounts are closed on
 *  chain after about a day) counts at the average for the autominer's way: the winning tile is one of your s+p tiles
 *  (s+p) times in 25; then you get your share of its 1 ORE (split) or that same chance at the whole ORE (solo). */
export function averageRound(avgTile: number, a: number, s: number, p: number, fee: number) {
  const mine = a * (s + p), onWin = (s + p) / 25, share = a / (avgTile + a);
  return { back: solBack(mine, a * onWin), ore: onWin * share, dep: mine + fee, solo: false };
}

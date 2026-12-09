// owner 12-03: the MINE box picks its own setting: the ORE Advisor's best pick (store /orewizard/, store-ore-tools.js +
// store-wizard.html), ported here so both give the same answer. It tries every SOL a tile (NICE) × tiles (split / all 25 /
// solo) × Motherlode range, keeps the runs that finish within the time asked, and takes the most uORE on average; near-ties
// (within 1%) go to the steadiest (highest 10th percentile). Counts: ORE's 1% admin fee and 10% on losing tiles, the
// executor's fee a round, how busy the board is at each Motherlode size, solos, split drips and Motherlode hits.

// ORE's code says 1 in 500, but 832 real Motherlodes (rounds 11,261 to 496,499) came every 583 rounds on average (owner 12-04)
const ML_ODDS = 1 / 583;

export type Market = {
  budget: number; // SOL that goes into the run (the deposit, after the 2.4% fee)
  tilePot: number; // others' SOL on a tile, on average, right now
  mlPool: number; // the Motherlode now (whole ORE)
  roundSec: number; // seconds a round takes
  autoFee: number; // the executor's SOL a round
};

function model(p: Market & { perTile: number; soloTiles: number; splitTiles: number; tilePot: number; mlPool: number }) {
  const x = Math.max(0, p.perTile), S = p.soloTiles, P = p.splitTiles, T = Math.max(0, p.tilePot), k = S + P;
  const D = x * k;
  const share = x > 0 ? x / (T + x) : 0;
  // ORE returns each miner's own SOL (checkpoint.rs): 1% admin fee on every tile, plus 10% of the rest on tiles that lose
  const lossPerTile = 0.01 * x + (24 / 25) * 0.1 * 0.99 * x;
  const solLoss = k * lossPerTile + (D > 0 ? p.autoFee : 0);
  const soloP = (S / 25) * share;
  const splitOre = (P / 25) * share;
  const mlOre = ML_ODDS * p.mlPool * (k / 25) * share;
  return { k, share, solLoss, soloP, splitOre, mlOre };
}

// How busy the board is by Motherlode size: share = fraction of rounds in that range, f = average board there against the overall
// average. 51,153 rounds: 35,655 from Sep–Oct 2026 + 15,498 from 20 Nov–4 Dec 2026 (owner 12-04 "as precise as possible").
// Same table as store-ore-tools.js.
const BANDS = [
  { lo: 0, hi: 50, share: 0.379, f: 0.908 }, { lo: 50, hi: 100, share: 0.24, f: 0.973 }, { lo: 100, hi: 150, share: 0.134, f: 1.029 },
  { lo: 150, hi: 200, share: 0.083, f: 1.114 }, { lo: 200, hi: 250, share: 0.061, f: 1.246 }, { lo: 250, hi: 300, share: 0.043, f: 1.326 },
  { lo: 300, hi: 350, share: 0.03, f: 1.452 }, { lo: 350, hi: 400, share: 0.015, f: 1.555 }, { lo: 400, hi: 500, share: 0.013, f: 1.487 },
];
const bandOf = (pool: number) => BANDS.find((b) => pool < b.hi) ?? BANDS[BANDS.length - 1];

export type CapRun = { active: number; rounds: number; days: number; lam: number; pSolo: number; drip: number; ml: number; total: number; mlOnYou: number; mlPayout: number };

/** A run's averages over the Motherlode ranges it mines (cap = max Motherlode, 1e9 = none; minMl = min). */
export function capRun(p: Market, x: number, S: number, P: number, cap: number, minMl = 0): CapRun {
  const Tavg = p.tilePot / bandOf(p.mlPool).f;
  let w = 0;
  const acc = { soloP: 0, splitOre: 0, mlOre: 0, solLoss: 0, mlRate: 0, share: 0 };
  BANDS.forEach((b, i) => {
    const top = i === BANDS.length - 1 ? Math.max(b.hi, cap > 1e8 ? b.hi : cap) : b.hi;
    const lo = Math.max(b.lo, minMl), hi = Math.min(top, cap);
    if (hi <= lo) return;
    const wb = b.share * Math.min(1, (hi - lo) / (top - b.lo));
    if (wb <= 0) return;
    const pool = (lo + hi) / 2;
    const q = model({ ...p, perTile: x, soloTiles: S, splitTiles: P, tilePot: Tavg * b.f, mlPool: pool });
    acc.soloP += wb * q.soloP; acc.splitOre += wb * q.splitOre; acc.mlOre += wb * q.mlOre; acc.solLoss += wb * q.solLoss;
    acc.mlRate += wb * ML_ODDS * (q.k / 25); acc.share += wb * q.share * pool; w += wb;
  });
  if (!w) return { active: 0, rounds: 0, days: Infinity, lam: 0, pSolo: 0, drip: 0, ml: 0, total: 0, mlOnYou: 0, mlPayout: 0 };
  (Object.keys(acc) as (keyof typeof acc)[]).forEach((k) => { acc[k] /= w; });
  const rounds = acc.solLoss > 0 ? Math.floor(p.budget / acc.solLoss) : 0;
  const perDay = 86400 / Math.max(30, p.roundSec);
  const lam = rounds * acc.soloP;
  return {
    active: w, rounds, days: rounds / perDay / w, lam, pSolo: 1 - Math.exp(-lam),
    drip: rounds * acc.splitOre, ml: rounds * acc.mlOre, total: rounds * (acc.soloP + acc.splitOre + acc.mlOre),
    mlOnYou: 1 - Math.pow(1 - acc.mlRate, rounds), mlPayout: acc.share,
  };
}

/** 10th / 50th / 90th percentile of a run's uORE: split drip (steady) + solos (Poisson) + maybe one Motherlode share. */
export function spreadOf(r: CapRun) {
  const out: [number, number][] = [];
  const lam = r.lam, pm = Math.min(1, r.mlOnYou), M = r.mlPayout;
  const nMax = Math.ceil(lam + 8 * Math.sqrt(lam) + 3);
  let pn = Math.exp(-lam);
  for (let n = 0; n <= nMax; n++) {
    if (n > 0) pn *= lam / n;
    out.push([r.drip + n, pn * (1 - pm)], [r.drip + n + M, pn * pm]);
  }
  out.sort((a, b) => a[0] - b[0]);
  const q = (t: number) => { let c = 0; for (const [v, pr] of out) { c += pr; if (c >= t) return v; } return out[out.length - 1][0]; };
  return { p10: q(0.1), p50: q(0.5), p90: q(0.9) };
}

// ---- owner 12-04: "as precise as possible". Simulate whole runs round by round, starting from the Motherlode as it is NOW ----
// Each round: the Motherlode grows 0.2 and hits 1 round in 500 (then back to 0); the run mines only inside its range; the winning
// tile is one of 25 (10 solo, 15 split); a split tile pays your share of 1 uORE, a solo pays 1 uORE to one miner picked by SOL;
// a Motherlode on your tile pays your share of it; the board is as busy as usual for that Motherlode size. Checked against
// 15,498 real rounds (20 Nov–4 Dec 2026): within a few % of a replay of the same settings.
function rng32(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export type SimRun = { mean: number; p10: number; p50: number; p90: number; drip: number; solo: number; ml: number; pSolo: number; pMl: number; mlIf: number; days: number; rounds: number };

/** Many runs of one setting from the Motherlode now. days = the middle run's time (waits outside the range included). */
export function simRun(p: Market, x: number, S: number, P: number, mn: number, mx: number, sims = 600, seed = 7): SimRun | null {
  const k = S + P;
  if (!(x > 0) || !k) return null;
  const cost = k * (0.01 * x + (24 / 25) * 0.1 * 0.99 * x) + p.autoFee;
  const n = Math.floor(p.budget / cost + 1e-9);
  if (n < 1) return null;
  const Tavg = p.tilePot / bandOf(p.mlPool).f;
  const sh = BANDS.map((b) => x / (Tavg * b.f + x));
  const top = mx > 0 ? mx : Infinity, pP = P / 25, pS = S / 25, lnq = Math.log(1 - ML_ODDS);
  if (mn >= top) return null;
  const rnd = rng32(seed), tot: number[] = [], walls: number[] = [];
  // averages add each round's expected uORE (no coin flips), so close settings compare without noise; the spread uses the real draws
  let D = 0, So = 0, M = 0, anySolo = 0, anyMl = 0, mlSum = 0;
  for (let s = 0; s < sims; s++) {
    let m = p.mlPool, left = n, wall = 0, ore = 0, solos = 0, mlGot = 0, drip = 0;
    while (left > 0 && wall < 3e5) {
      if (m < mn || m >= top) { // waiting: jump straight to the next hit, or to the range's start
        const g = Math.max(1, Math.ceil(Math.log(1 - rnd()) / lnq));
        if (m >= top) { wall += g; m = 0; continue; }
        const need = Math.ceil((mn - m) / 0.2 - 1e-9);
        if (g <= need) { wall += g; m = 0; } else { wall += need; m += need * 0.2; }
        continue;
      }
      wall++; left--;
      const hit = rnd() < ML_ODDS, b = sh[Math.min(BANDS.length - 1, Math.floor(m / 50))], u = rnd();
      D += pP * b; So += pS * b; M += (pP + pS) * b * ML_ODDS * m;
      if (u < pP) { drip += b; if (hit) mlGot += b * m; }
      else if (u < pP + pS) { if (rnd() < b) solos++; if (hit) mlGot += b * m; }
      m = hit ? 0 : m + 0.2;
    }
    ore = drip + solos + mlGot;
    tot.push(ore); walls.push(wall);
    if (solos) anySolo++;
    if (mlGot > 0) { anyMl++; mlSum += mlGot; }
  }
  tot.sort((a, b) => a - b); walls.sort((a, b) => a - b);
  const q = (a: number[], t: number) => a[Math.min(a.length - 1, Math.floor(t * a.length))];
  return {
    mean: (D + So + M) / sims, p10: q(tot, 0.1), p50: q(tot, 0.5), p90: q(tot, 0.9),
    drip: D / sims, solo: So / sims, ml: M / sims, pSolo: anySolo / sims, pMl: anyMl / sims, mlIf: anyMl ? mlSum / anyMl : 0,
    days: (q(walls, 0.5) * Math.max(30, p.roundSec)) / 86400, rounds: n,
  };
}

export const NICE = [0.0002, 0.0003, 0.0004, 0.0005, 0.0006, 0.0008, 0.001, 0.0012, 0.0015, 0.002, 0.003, 0.004, 0.005, 0.006, 0.008, 0.01, 0.015, 0.02, 0.03, 0.05];
const TILESETS: [number, number][] = [[0, 15], [10, 15], [10, 0]];
// [min, max] Motherlode; max 0 = no upper limit. The MINE box only uses 0-120 / 0-140 (owner 12-04: "we mine up to 140 or 120")
export const RANGES: [number, number][] = [[0, 50], [0, 60], [0, 90], [0, 120], [0, 140], [0, 200], [0, 300], [0, 0], [100, 0], [100, 200]];

export type BestPick = { x: number; S: number; P: number; mn: number; mx: number; r: CapRun; s: SimRun; total: number; days: number; late: boolean; tried: number };

/** owner 12-04: "if you have 0.5 SOL and can run for 24 hours you will hit 1-4 small Motherlodes". Every SOL a tile gives about the
 *  same uORE (within 1%), so for each tiles × Motherlode range the run uses the SMALLEST size that still finishes within `days`
 *  (simulated from the Motherlode now): the most rounds, the most Motherlode chances, the steadiest result. Then the tiles × range
 *  with the most uORE on average wins; within 1%, the steadiest (highest 10th percentile). */
export function bestFor(p: Market, days = 1, ranges: [number, number][] = RANGES, sims = 400): BestPick | null {
  type C = { x: number; S: number; P: number; mn: number; mx: number; r: CapRun };
  const pairs: C[][] = [];
  let tried = 0;
  for (const [S, P] of TILESETS) for (const [mn, mx] of ranges) {
    const list: C[] = [];
    for (const x of NICE) {
      if (x * (S + P) > p.budget) continue;
      const r = capRun(p, x, S, P, mx > 0 ? mx : 1e9, mn);
      if (r.rounds && r.active) list.push({ x, S, P, mn, mx, r });
    }
    tried += list.length;
    if (list.length) pairs.push(list); // NICE is smallest first
  }
  if (!pairs.length) return null;
  pairs.sort((a, b) => Math.max(...b.map((c) => c.r.total)) - Math.max(...a.map((c) => c.r.total)));
  const picks: (C & { s: SimRun; late: boolean })[] = [];
  for (const list of pairs.slice(0, 8)) {
    let i = list.findIndex((c) => c.r.days <= days * 1.3);
    if (i < 0) i = list.length - 1;
    let got: (C & { s: SimRun; late: boolean }) | null = null;
    for (; i < list.length; i++) {
      const c = list[i], q = simRun(p, c.x, c.S, c.P, c.mn, c.mx, 250);
      if (q && q.days <= days * 1.05) { got = { ...c, s: q, late: false }; break; }
      if (q && i === list.length - 1) got = { ...c, s: q, late: true };
    }
    if (got) picks.push({ ...got, s: simRun(p, got.x, got.S, got.P, got.mn, got.mx, sims) ?? got.s });
  }
  if (!picks.length) return null;
  let fit = picks.filter((c) => !c.late), late = false;
  if (!fit.length) { late = true; const fast = Math.min(...picks.map((c) => c.s.days)); fit = picks.filter((c) => c.s.days <= fast * 1.25); }
  const top = Math.max(...fit.map((c) => c.s.mean));
  const near = fit.filter((c) => c.s.mean >= top * 0.99);
  near.sort((a, b) => b.s.p10 - a.s.p10 || b.s.mean - a.s.mean);
  const b = near[0];
  return { ...b, total: b.s.mean, days: b.s.days, late, tried };
}

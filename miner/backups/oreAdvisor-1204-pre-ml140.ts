// owner 12-03: the MINE box picks its own setting: the ORE Advisor's best pick (store /orewizard/, store-ore-tools.js +
// store-wizard.html), ported here so both give the same answer. It tries every SOL a tile (NICE) × tiles (split / all 25 /
// solo) × Motherlode range, keeps the runs that finish within the time asked, and takes the most uORE on average; near-ties
// (within 1%) go to the steadiest (highest 10th percentile). Counts: ORE's 1% admin fee and 10% on losing tiles, the
// executor's fee a round, how busy the board is at each Motherlode size, solos, split drips and Motherlode hits.

const ML_ODDS = 1 / 500;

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

// How busy the board is by Motherlode size (35,655 rounds, Sep–Oct 2026), the same table as store-ore-tools.js
const BANDS = [
  { lo: 0, hi: 50, share: 0.385, f: 0.92 }, { lo: 50, hi: 100, share: 0.232, f: 0.978 }, { lo: 100, hi: 150, share: 0.121, f: 1.025 },
  { lo: 150, hi: 200, share: 0.082, f: 1.1 }, { lo: 200, hi: 250, share: 0.061, f: 1.235 }, { lo: 250, hi: 300, share: 0.045, f: 1.353 },
  { lo: 300, hi: 350, share: 0.032, f: 1.484 }, { lo: 350, hi: 400, share: 0.022, f: 1.555 }, { lo: 400, hi: 500, share: 0.019, f: 1.487 },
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

export const NICE = [0.0002, 0.0003, 0.0004, 0.0005, 0.0006, 0.0008, 0.001, 0.0012, 0.0015, 0.002, 0.003, 0.004, 0.005, 0.006, 0.008, 0.01, 0.015, 0.02, 0.03, 0.05];
const TILESETS: [number, number][] = [[0, 15], [10, 15], [10, 0]];
// [min, max] Motherlode; max 0 = no upper limit
const RANGES: [number, number][] = [[0, 50], [0, 60], [0, 90], [0, 120], [0, 140], [0, 200], [0, 300], [0, 0], [100, 0], [100, 200]];

export type BestPick = { x: number; S: number; P: number; mn: number; mx: number; r: CapRun; d: { p10: number; p50: number; p90: number }; late: boolean };

/** The setting that gives the most uORE on average and still finishes within `days` (else the quickest good ones). */
export function bestFor(p: Market, days = 1): BestPick | null {
  const all: { x: number; S: number; P: number; mn: number; mx: number; r: CapRun }[] = [];
  for (const x of NICE) for (const [S, P] of TILESETS) for (const [mn, mx] of RANGES) {
    if (x * (S + P) > p.budget) continue;
    const r = capRun(p, x, S, P, mx > 0 ? mx : 1e9, mn);
    if (!r.rounds || !r.active) continue;
    all.push({ x, S, P, mn, mx, r });
  }
  if (!all.length) return null;
  let pool = all.filter((c) => c.r.days <= days * 1.05), late = false;
  if (!pool.length) { late = true; const fast = Math.min(...all.map((c) => c.r.days)); pool = all.filter((c) => c.r.days <= fast * 1.5); }
  const top = Math.max(...pool.map((c) => c.r.total));
  const near = pool.filter((c) => c.r.total >= top * 0.99).map((c) => ({ ...c, d: spreadOf(c.r) }));
  near.sort((a, b) => b.d.p10 - a.d.p10 || b.r.total - a.r.total);
  return { ...near[0], late };
}

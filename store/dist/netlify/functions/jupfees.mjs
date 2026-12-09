// Netlify Function: /api/jup-fees — PRIVATE. What the Degen Dojo fee on the "Get ORE" swap has brought in (owner 2026-11-16).
//
// Admin only: `Authorization: Bearer <JUP_ADMIN_PASSWORD>` (falls back to ADMIN_KEY when JUP_ADMIN_PASSWORD is unset), the same
// constant-time header check as the other operator pages; a key in the URL is ignored. Read-only: it never signs or moves anything.
//
// The fee lands in the Jupiter referral token accounts of JUP_REFERRAL_ACCOUNT — one PDA ["referral_ata", account, mint] per
// coin (wSOL, USDC, and ORE in case it is ever used). This reads each one's history through Helius's batch history (100 txs a
// request, cached 5 minutes, at most a few requests a call; the rest is filled in on later calls) and sums every incoming
// transfer by day and coin. A swap = one transaction that paid a fee. Withdrawals (claims on referral.jup.ag) are not income
// and are skipped. Current balances (still unclaimed) come from one getMultipleAccounts.
import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";
import { adminRequestOk } from "./store-session-core.mjs";
import { heliusKey, walkHistory } from "./store-helius-core.mjs";

const REF_PROG = "REFER4ZgmyYx9c6He5XfaTMiGfdLwRnkV4RPp9t9iF3";
export const COINS = [
  { coin: "SOL", mint: "So11111111111111111111111111111111111111112" },
  { coin: "USDC", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
  { coin: "ORE", mint: "oreoU2P8bN6jkk3jbaiVxYnG1dCXcYxwhwyK9jSybcp" },
];
const KEEP_MS = 90 * 86400000, CACHE_MS = 300000, MIN_REFRESH_MS = 60000, TIME_BUDGET_MS = 6500, MAX_PAGES = 4, STATE_V = 1;

// ── PDA without web3 (same base58 + on-curve rule as store-fn-wizard.mjs / store-fn-dd-listings.mjs) ──
const ALPH = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58decode(s) {
  let n = 0n; for (const c of s) n = n * 58n + BigInt(ALPH.indexOf(c));
  const out = []; while (n > 0n) { out.unshift(Number(n & 255n)); n >>= 8n; }
  for (const c of s) { if (c === "1") out.unshift(0); else break; }
  return Uint8Array.from(out);
}
function b58encode(bytes) {
  let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b);
  let s = ""; while (n > 0n) { s = ALPH[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b === 0) s = "1" + s; else break; }
  return s;
}
const isAddress = (s) => typeof s === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s) && b58decode(s).length === 32;
const P = (1n << 255n) - 19n;
const D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;
const SQRT_M1 = 19681161376707505956807079304988542015446066515923890162744021073123829784752n;
const md = (a) => { const r = a % P; return r >= 0n ? r : r + P; };
function pw(b, e) { let r = 1n; b = md(b); while (e > 0n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; } return r; }
function isOnCurve(bytes) {
  const last = bytes[31];
  let y = 0n; for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? last & 0x7f : bytes[i]);
  if (y >= P) return false;
  const y2 = (y * y) % P, u = md(y2 - 1n), v = md(D * y2 + 1n);
  const v3 = (v * v % P) * v % P, v7 = (v3 * v3 % P) * v % P;
  let x = (u * v3 % P) * pw(u * v7 % P, (P - 5n) / 8n) % P;
  const vx2 = (v * x % P) * x % P;
  if (vx2 !== u && vx2 !== md(-u)) return false;
  if (vx2 !== u) x = (x * SQRT_M1) % P;
  if (x === 0n && (last & 0x80)) return false;
  return true;
}
function findPda(seeds, programB58) {
  const prog = b58decode(programB58);
  for (let bump = 255; bump >= 0; bump--) {
    const h = createHash("sha256"); for (const s of seeds) h.update(s); h.update(Uint8Array.of(bump)); h.update(prog); h.update(Buffer.from("ProgramDerivedAddress"));
    const d = new Uint8Array(h.digest()); if (!isOnCurve(d)) return b58encode(d);
  }
  throw new Error("no viable bump");
}
/** the referral token account (fee account) of a referral account for one mint */
export const referralTokenAccount = (referral, mint) => findPda([Buffer.from("referral_ata"), b58decode(referral), b58decode(mint)], REF_PROG);

/** incoming fee transfers in one Helius parsed tx → { mint: uiAmount } for our fee accounts only */
export function feesIn(e, accts) {
  const got = {};
  for (const t of e?.tokenTransfers || []) {
    const a = accts.find((x) => x.pda === t.toTokenAccount && x.mint === t.mint);
    if (a && t.fromTokenAccount !== t.toTokenAccount && +t.tokenAmount > 0) got[a.coin] = (got[a.coin] || 0) + +t.tokenAmount;
  }
  return got;
}

/** per day (UTC) per coin: { day, coins: { SOL: { amount, swaps } }, swaps } newest first, + totals */
export function summarize(items) {
  const days = {}, totals = {};
  for (const it of Object.values(items)) {
    const day = new Date(it.t).toISOString().slice(0, 10);
    const d = (days[day] ||= { day, coins: {}, swaps: 0 });
    d.swaps++;
    for (const [coin, amt] of Object.entries(it.m)) {
      const c = (d.coins[coin] ||= { amount: 0, swaps: 0 }); c.amount += amt; c.swaps++;
      const T = (totals[coin] ||= { amount: 0, swaps: 0 }); T.amount += amt; T.swaps++;
    }
  }
  return { days: Object.values(days).sort((a, b) => (a.day < b.day ? 1 : -1)), totals, swaps: Object.keys(items).length };
}

async function rpc(method, params) {
  const r = await fetch(process.env.SOLANA_RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json(); if (j.error) throw new Error(j.error.message || "rpc"); return j.result;
}

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

// Shared wrong-password cap (12-02 review): the per-IP limit lives in each warm instance, so a guesser rotating IPs
// could keep trying. After 30 wrong passwords in one hour this page locks for everyone until the hour ends.
async function adminGate(request, name, ...envNames) {
  const fs = getStore({ name: "admin-fails", consistency: "strong" }), k = name + ":" + new Date().toISOString().slice(0, 13);
  const n = Number(await fs.get(k).catch(() => 0)) || 0;
  if (n >= 30) return json({ error: "too many wrong passwords this hour, try again later" }, 429);
  if (adminRequestOk(request, ...envNames)) return null;
  await fs.set(k, String(n + 1)).catch(() => {});
  return json({ error: "forbidden" }, 403);
}

export default async (request) => {
  if (request.method !== "GET") return json({ error: "GET only" }, 405);
  const denied = await adminGate(request, "jupfees", "JUP_ADMIN_PASSWORD", "ADMIN_KEY"); if (denied) return denied;
  const referral = String(process.env.JUP_REFERRAL_ACCOUNT || "").trim();
  const enabled = String(process.env.JUP_FEES_ENABLED || "").trim() === "true";
  const bps = parseInt(process.env.JUP_REFERRAL_FEE_BPS || "", 10);
  if (!isAddress(referral)) return json({ enabled: false, error: "JUP_REFERRAL_ACCOUNT is not set (or not an address) — no data yet" });
  const accts = COINS.map((c) => ({ ...c, pda: referralTokenAccount(referral, c.mint) }));
  const base = { referralAccount: referral, enabled, bps: Number.isFinite(bps) ? Math.min(255, Math.max(50, bps)) : 50 };
  if (!process.env.SOLANA_RPC) return json({ ...base, accounts: accts, error: "SOLANA_RPC is not set" });

  const store = getStore("jup-fees"), now = Date.now();
  let state = await store.get("state", { type: "json" }).catch(() => null);
  if (!state || state.v !== STATE_V || state.referral !== referral) state = { v: STATE_V, referral, items: {}, newest: {}, gaps: {}, at: 0, bal: null };
  const wantRefresh = new URL(request.url).searchParams.get("refresh") === "1";
  const stale = now - state.at > CACHE_MS || (wantRefresh && now - state.at > MIN_REFRESH_MS);
  let note = "";
  if (stale) {
    const started = Date.now(), key = heliusKey();
    try {
      const r = await rpc("getMultipleAccounts", [accts.map((a) => a.pda), { encoding: "jsonParsed" }]);
      state.bal = (r.value || []).map((a) => (a ? +(a.data?.parsed?.info?.tokenAmount?.uiAmountString || 0) : null));
    } catch { /* keep the last balances */ }
    if (key) {
      for (const a of accts) {
        if (state.bal && state.bal[accts.indexOf(a)] === null) continue;   // account not created yet: nothing to read
        await walkHistory(state, a.pda, key, { since: now - KEEP_MS, maxPages: MAX_PAGES, budgetOk: () => Date.now() - started < TIME_BUDGET_MS,
          onTx: (e, t) => {
            const got = feesIn(e, [a]);
            if (!Object.keys(got).length) return;
            const it = (state.items[e.signature] ||= { t, m: {} });
            Object.assign(it.m, got);   // idempotent: a re-walked tx sets the same numbers again
          } }).catch(() => { note = "Helius history unavailable right now — showing what was read before."; });
      }
    } else note = "SOLANA_RPC is not a Helius URL, so the fee history can't be read (balances only).";
    for (const [s, it] of Object.entries(state.items)) if (now - it.t > KEEP_MS) delete state.items[s];
    state.at = now;
    await store.setJSON("state", state).catch(() => {});
  }
  const gaps = Object.values(state.gaps || {}).some((g) => g && g.length);
  return json({
    ...base,
    accounts: accts.map((a, i) => ({ coin: a.coin, mint: a.mint, pda: a.pda, exists: state.bal ? state.bal[i] !== null : null, unclaimed: state.bal ? state.bal[i] : null })),
    ...summarize(state.items),
    at: state.at, catchingUp: gaps, note,
  });
};

export const config = { path: "/api/jup-fees" };

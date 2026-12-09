// DOJO PASS (owner 2026-12-10): the ORE DOJO tools are for pass holders. 0.1 ORE buys 30 days.
//
// Identity  = the wallet's /api/auth session token (sign a message once, 12 h, no transaction), sent as "Authorization: Bearer".
// Payment   = an ORE transfer of at least PRICE to the Reserve wallet, tagged with the memo "ddpass:<wallet>". The wallet signs
//             and sends it itself; we only read it back from the chain (never sign, never hold anything).
// Record    = Netlify Blobs "dojo-pass": w:<wallet> → { until, paid: [{ s, t, raw, days }] }, tx:<signature> (each payment counts once).
//
// FAIL-CLOSED: no SESSION_SECRET → nobody has a pass (the page then shows the lock); no SOLANA_RPC → a payment can't be checked yet.
import { checkToken, bearerKey } from "./store-session-core.mjs";
import { casUpdate, putIfNew } from "./store-cas-core.mjs";

export const ORE_MINT = "oreoU2P8bN6jkk3jbaiVxYnG1dCXcYxwhwyK9jSybcp";
export const ORE_DECIMALS = 11;
export const RECEIVER = "5w55F58ia3H71QjBD9bYvNQF2DcNu8K3AfJj9A4WMuWp";   // the Reserve wallet (same as /reserve)
export const PRICE_RAW = 10_000_000_000n;                                  // 0.1 ORE (11 decimals)
export const DAYS = 30;
export const MAX_PERIODS = 12;                                              // one payment buys at most a year
export const MEMO_PREFIX = "ddpass:";
const DAY_MS = 86400000, MAX_TX_AGE_MS = 7 * DAY_MS;
const ADDR_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;
const MEMO_PROGRAMS = new Set(["MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo"]);

/** the signed-in wallet of this request, or null */
export function walletOf(request, now = Date.now()) {
  return checkToken(bearerKey(request), now);
}

// owner 12-09: wallets that always have the pass (the owner's own wallet). Public addresses only; more via env PASS_FREE_WALLETS (comma list).
export const FREE_WALLETS = new Set(["FTrH7Q3jJ2gkPwvpgR8KDGtmewRbB2RKBeKYaZH7hiNy", ...String(process.env.PASS_FREE_WALLETS || "").split(",").map((w) => w.trim()).filter(Boolean)]);

/** { active, until, wallet } for a wallet (until = ms, 0 when it never had a pass) */
export async function passOf(store, wallet, now = Date.now()) {
  if (!wallet || !ADDR_RE.test(wallet)) return { wallet: null, active: false, until: 0 };
  if (FREE_WALLETS.has(wallet)) return { wallet, active: true, until: now + 3650 * 864e5, free: true };
  const rec = await store.get(`w:${wallet}`, { type: "json" }).catch(() => null);
  const until = Number(rec?.until) || 0;
  return { wallet, active: until > now, until };
}

/** the request's pass: { wallet, active, until } (wallet null = not signed in) */
export async function passOfRequest(store, request, now = Date.now()) {
  const wallet = walletOf(request, now);
  return wallet ? passOf(store, wallet, now) : { wallet: null, active: false, until: 0 };
}

/**
 * Read one transaction (jsonParsed) and say what it paid for the pass.
 * → { ok: true, raw: BigInt, periods, t } or { ok: false, error }
 * Rules: succeeded · `wallet` signed it · carries the memo "ddpass:<wallet>" · the Reserve's ORE went up by ≥ PRICE ·
 * `wallet`'s own ORE went down by at least as much · no older than 7 days.
 */
export function readPayment(tx, wallet, now = Date.now()) {
  if (!tx) return { ok: false, error: "transaction not found yet, try again in a few seconds" };
  if (tx.meta?.err) return { ok: false, error: "that transaction failed on chain" };
  const t = (Number(tx.blockTime) || 0) * 1000;
  if (!t || now - t > MAX_TX_AGE_MS) return { ok: false, error: "that payment is older than 7 days" };
  const keys = (tx.transaction?.message?.accountKeys || []).map((k) => (typeof k === "string" ? { pubkey: k, signer: false } : k));
  if (!keys.some((k) => k.pubkey === wallet && k.signer)) return { ok: false, error: "that transaction was not signed by this wallet" };
  const ixs = [...(tx.transaction?.message?.instructions || []), ...(tx.meta?.innerInstructions || []).flatMap((x) => x.instructions || [])];
  const memos = ixs.filter((i) => MEMO_PROGRAMS.has(i.programId) || i.program === "spl-memo").map((i) => String(typeof i.parsed === "string" ? i.parsed : i.parsed?.memo ?? ""));
  if (!memos.some((m) => m.trim() === MEMO_PREFIX + wallet)) return { ok: false, error: "that transaction is not a Dojo Pass payment" };
  const bal = (list, owner) => (list || []).filter((b) => b.mint === ORE_MINT && b.owner === owner).reduce((s, b) => s + BigInt(b.uiTokenAmount?.amount || "0"), 0n);
  const got = bal(tx.meta?.postTokenBalances, RECEIVER) - bal(tx.meta?.preTokenBalances, RECEIVER);
  const gave = bal(tx.meta?.preTokenBalances, wallet) - bal(tx.meta?.postTokenBalances, wallet);
  if (got < PRICE_RAW) return { ok: false, error: "less than 0.1 ORE reached the Dojo" };
  if (gave < got) return { ok: false, error: "the ORE did not come from this wallet" };
  const periods = Number(got / PRICE_RAW > BigInt(MAX_PERIODS) ? BigInt(MAX_PERIODS) : got / PRICE_RAW);
  return { ok: true, raw: got, periods, t };
}

/** add the days a checked payment bought; each signature counts once (tx:<sig>, create-only) */
export async function creditPayment(store, wallet, sig, pay, now = Date.now()) {
  const fresh = await putIfNew(store, `tx:${sig}`, { w: wallet, at: now, raw: String(pay.raw) });
  if (!fresh) {
    const was = await store.get(`tx:${sig}`, { type: "json" }).catch(() => null);
    if (was?.w !== wallet) return { ok: false, error: "that payment was already used" };
    return { ok: true, again: true, ...(await passOf(store, wallet, now)) };   // the same wallet asking twice: no double credit
  }
  const days = pay.periods * DAYS;
  let rec;
  try {
    ({ value: rec } = await casUpdate(store, `w:${wallet}`, (cur) => {
      const r = cur && typeof cur === "object" ? cur : { until: 0, paid: [] };
      if ((r.paid || []).some((p) => p.s === sig)) return undefined;   // already in (a retried run)
      r.until = Math.max(Number(r.until) || 0, now) + days * DAY_MS;
      r.paid = [...(Array.isArray(r.paid) ? r.paid : []), { s: sig, t: pay.t, raw: String(pay.raw), days }].slice(-50);
      return r;
    }));
  } catch (e) {
    await store.delete(`tx:${sig}`).catch(() => {});   // let the same payment be claimed again
    return { ok: false, error: "busy, please try again" };
  }
  return { ok: true, wallet, active: true, until: rec.until, days };
}

/** fetch + check + credit (rpc = async (method, params) → result) */
export async function claimPayment(store, rpc, wallet, sig, now = Date.now()) {
  if (!ADDR_RE.test(wallet || "")) return { ok: false, error: "bad wallet" };
  if (!SIG_RE.test(sig || "")) return { ok: false, error: "bad transaction signature" };
  let tx = null;
  try { tx = await rpc("getTransaction", [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]); }
  catch (e) { return { ok: false, error: "could not read the chain, try again" }; }
  const pay = readPayment(tx, wallet, now);
  if (!pay.ok) return pay;
  return creditPayment(store, wallet, sig, pay, now);
}

export const PASS_INFO = { price: "0.1", priceRaw: String(PRICE_RAW), decimals: ORE_DECIMALS, mint: ORE_MINT, receiver: RECEIVER, days: DAYS, memoPrefix: MEMO_PREFIX };

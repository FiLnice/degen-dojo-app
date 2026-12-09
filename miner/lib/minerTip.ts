"use client";

// Shared by the miner (/mine and its burn mode): the preacher referral, the Dojo fee on auto-mining deposits and the
// best-effort record of it.
import { SystemProgram, type PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { refMemoIx } from "@/lib/ore";
import { dojoFeeOf, partnerFeeOf } from "@/lib/dojoFee";
// ─── Preacher referral ───────────────────────────────────────────────────────
export const REF_RE = /^[a-zA-Z0-9_-]{2,32}$/;
export function readRef(): string | null {
  try {
    const q = new URLSearchParams(window.location.search).get("ref");
    // the store's host-only referral cookie, read through wallet-picker.js (loaded before this app on /mine)
    const dojoRef = (window as unknown as { DojoRef?: { code?: () => string | null } }).DojoRef;
    const raw = q || (dojoRef?.code ? dojoRef.code() || "" : "");
    return raw && REF_RE.test(raw) ? raw.toLowerCase() : null;
  } catch {
    return null;
  }
}

// ─── The Dojo fee on auto-mining (owner 2026-10-27; replaces the Degen Dojo miner's optional tip) ─────────────
// 2.4% of the deposit since 2026-11-16 (was 1%), ALWAYS, as SOL transfers inside the Automate transaction — so it is paid
// only if that lands — plus the preacher's signed "ddref:<code>" memo when one referred this miner (attribution only:
// preachers earn from coin purchases). The store (store-verify-core) books what reaches the Reserve wallet half Reserve,
// half ops.
// Branded /m/<slug> miners (owner 2026-11-16, replaces 10-30's "no share"): with a payout wallet, 1.2% of the deposit goes
// to the collection and 1.2% to the Reserve wallet; with none, all 2.4% goes to the Reserve wallet like /mine.
// the fee math itself lives in lib/dojoFee.ts (import-free, shared with lib/burnMine.ts)
export { DOJO_FEE_BPS, DOJO_FEE_PCT, PARTNER_FEE_BPS, PARTNER_FEE_PCT, PASS_FEE_BPS, dojoFeeOf, partnerFeeOf, depositWithin, feePctNow, feeBpsNow } from "@/lib/dojoFee";
/** partner: the branded miner's payout wallet, or null (all to wallet). The caller decides whether the partner can be
 *  paid (see partnerPayable). dojoLamports = what reaches wallet, the amount the store's ledger books. */
export function dojoFeeIxs(
  payer: PublicKey,
  depositLamports: number,
  wallet: PublicKey,
  partner: PublicKey | null = null,
): { ixs: TransactionInstruction[]; feeLamports: number; dojoLamports: number; partnerLamports: number } {
  const feeLamports = dojoFeeOf(depositLamports);
  if (feeLamports <= 0) return { ixs: [], feeLamports: 0, dojoLamports: 0, partnerLamports: 0 };
  const partnerLamports = partner && !partner.equals(wallet) ? Math.min(feeLamports, partnerFeeOf(depositLamports)) : 0;
  const dojoLamports = feeLamports - partnerLamports;
  const ixs: TransactionInstruction[] = [];
  if (dojoLamports > 0) ixs.push(SystemProgram.transfer({ fromPubkey: payer, toPubkey: wallet, lamports: dojoLamports }));
  if (partner && partnerLamports > 0) ixs.push(SystemProgram.transfer({ fromPubkey: payer, toPubkey: partner, lamports: partnerLamports }));
  const ref = readRef();
  if (ref) ixs.push(refMemoIx(ref));
  return { ixs, feeLamports, dojoLamports, partnerLamports };
}
/** A SOL transfer into an account that doesn't exist yet fails unless it leaves it rent-exempt (~0.00089 SOL). A branded
 *  miner's payout wallet that is empty and would get less than that can't be paid, so its part goes to the Reserve wallet
 *  instead (same total for the miner). minRent = getMinimumBalanceForRentExemption(0). */
export function partnerPayable(partnerExists: boolean, partnerLamports: number, minRent: number): boolean {
  return partnerExists || partnerLamports >= minRent;
}

export type TipCurrency = "SOL" | "ORE";
const PRICE_MINT: Record<TipCurrency, string> = {
  SOL: "So11111111111111111111111111111111111111112",
  ORE: "oreoU2P8bN6jkk3jbaiVxYnG1dCXcYxwhwyK9jSybcp",
};
export async function usdPrice(currency: TipCurrency): Promise<number> {
  const mint = PRICE_MINT[currency];
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 3000);
    const j = await (await fetch(`https://lite-api.jup.ag/price/v3?ids=${mint}`, { signal: ctl.signal })).json();
    clearTimeout(t);
    const p = Number(j?.[mint]?.usdPrice);
    return p > 0 ? p : 0;
  } catch {
    return 0;
  }
}
/** Best effort: log a confirmed tip to the store's ledger (with the preacher ref, if any).
 *  Never throws, never blocks mining — an untrusted hint the backend re-verifies on-chain. */
export async function recordTip(sig: string, buyer: string, tipAmount: number, currency: TipCurrency): Promise<void> {
  try {
    const px = await usdPrice(currency);
    await fetch("/api/coinbuy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        sig,
        buyer,
        kind: "tip",
        coins: 0,
        currency,
        tokenAmount: tipAmount,
        usd: px ? Math.round(tipAmount * px * 100) / 100 : 0,
        ref: readRef(),
        ts: Date.now(),
      }),
    });
  } catch {
    /* best effort */
  }
}


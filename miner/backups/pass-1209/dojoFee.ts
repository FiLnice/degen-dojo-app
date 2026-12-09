// The Dojo fee on auto-mining deposits — the pure math, kept free of browser/web3 imports so the sizing in lib/burnMine.ts
// (and its tests) can use it. lib/minerTip.ts re-exports these and adds the transfer + memo instructions.
// Owner 2026-11-16: 2.4% (was 1%). On /mine and Burn to Mine all of it goes to the Reserve wallet (the store books half
// Reserve, half ops). On a branded /m/<slug> miner with a payout wallet, PARTNER_FEE_BPS of it goes to that collection
// in the same transaction and the rest to the Reserve wallet.
export const DOJO_FEE_BPS = 240;
export const PARTNER_FEE_BPS = 120;
/** the % shown on the pages, e.g. "2.4" */
export const DOJO_FEE_PCT = String(DOJO_FEE_BPS / 100);
export const PARTNER_FEE_PCT = String(PARTNER_FEE_BPS / 100);
export const dojoFeeOf = (depositLamports: number) => Math.floor((Math.max(0, depositLamports) * DOJO_FEE_BPS) / 10_000);
/** The collection's part of the fee on a branded miner (the rest of dojoFeeOf goes to the Reserve wallet). */
export const partnerFeeOf = (depositLamports: number) => Math.floor((Math.max(0, depositLamports) * PARTNER_FEE_BPS) / 10_000);
/** The largest deposit whose deposit + fee fits in `lamports` (Burn to Mine spends exactly what came back). */
export const depositWithin = (lamports: number) => {
  let d = Math.floor((Math.max(0, lamports) * 10_000) / (10_000 + DOJO_FEE_BPS));
  while (d > 0 && d + dojoFeeOf(d + 1) + 1 <= lamports) d++;
  while (d > 0 && d + dojoFeeOf(d) > lamports) d--;
  return d;
};

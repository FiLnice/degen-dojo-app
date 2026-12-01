// Netlify Function: /api/jup-config — the Degen Dojo fee on the store's "Get ORE" token swap (owner 2026-11-16).
//
// Read by dojo-swap.js before each quote. Everything comes from Netlify env vars (nothing in the repo):
//   JUP_FEES_ENABLED      kill switch — only the exact value "true" turns the fee on; unset / anything else = off
//   JUP_REFERRAL_FEE_BPS  the fee in basis points, default 50 (0.5%), kept within Jupiter's 50–255
//   JUP_REFERRAL_ACCOUNT  the Jupiter referral account (a public address made on referral.jup.ag); missing or not a
//                         valid address → off
// The answer holds no secret: the fee itself goes to the referral token accounts (PDAs of that address, one per coin),
// which the page derives and checks on chain before it asks for a fee. Card trading and our own payouts never read this.
const ALPH = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** true when s is base58 for exactly 32 bytes (a Solana address). */
export function isAddress(s) {
  if (typeof s !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false;
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(ALPH.indexOf(c));
  let len = 0; while (n > 0n) { len++; n >>= 8n; }
  for (const c of s) { if (c === "1") len++; else break; }
  return len === 32;
}

export function jupConfig(env = process.env) {
  const account = String(env.JUP_REFERRAL_ACCOUNT || "").trim();
  const raw = parseInt(String(env.JUP_REFERRAL_FEE_BPS || "").trim(), 10);
  const bps = Number.isFinite(raw) ? Math.min(255, Math.max(50, raw)) : 50;
  const on = String(env.JUP_FEES_ENABLED || "").trim() === "true" && isAddress(account);
  return on ? { enabled: true, bps, referralAccount: account } : { enabled: false, bps: 0, referralAccount: null };
}

export default async () =>
  new Response(JSON.stringify(jupConfig()), {
    headers: { "content-type": "application/json", "cache-control": "public, max-age=60" },
  });

export const config = { path: "/api/jup-config" };

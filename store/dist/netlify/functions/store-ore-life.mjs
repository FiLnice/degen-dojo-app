// owner 11-27 "show all the mining activity since the beginning": a miner's totals since day one, read from their ORE
// miner account on chain (ORE's own lifetime counters in the Miner account, 752 bytes, same layout as
// degen-dojo-ore/lib/ore.ts decodeMiner): lifetime_rewards_ore @728 (unrefined ORE mined, 1 ORE = 1e11),
// lifetime_deployed @736 (SOL put on tiles, lamports), lifetime_rewards_sol @744 (SOL back from rounds), round_id @664,
// and what they hold NOW: unrefined_ore @704 (their VAULT on the card), refined_ore @696.
// The miner account is the PDA ["miner", wallet] of ORE's program. Worked out here with Node's sha256 and a small
// ed25519 on-curve check, so the store's functions need no @solana/web3.js (checked against web3.js on 2 wallets, 11-27).
import { createHash } from "node:crypto";

const ORE_PROGRAM = "oreV3EG1i9BEgiAJ8b177Z2S2rMarzak4NMv1kULvWv";
const ALPH = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const WALLET = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function b58dec(s) {
  let n = 0n; for (const c of s) { const i = ALPH.indexOf(c); if (i < 0) throw new Error("b58"); n = n * 58n + BigInt(i); }
  const out = []; while (n > 0n) { out.unshift(Number(n & 0xffn)); n >>= 8n; }
  for (const c of s) { if (c === "1") out.unshift(0); else break; }
  return Uint8Array.from(out);
}
function b58enc(bytes) {
  let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b);
  let s = ""; while (n > 0n) { s = ALPH[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b === 0) s = "1" + s; else break; }
  return s;
}
// ed25519: is this 32-byte string a point on the curve? (a PDA must NOT be)
const P = 2n ** 255n - 19n;
const mod = (a) => ((a % P) + P) % P;
const pow = (b, e) => { let r = 1n; b = mod(b); while (e > 0n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; } return r; };
const D = mod(-121665n * pow(121666n, P - 2n));
function onCurve(bytes) {
  let y = 0n; for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? bytes[i] & 0x7f : bytes[i]);
  if (y >= P) return false;
  const y2 = (y * y) % P, u = mod(y2 - 1n), v = mod(D * y2 + 1n);
  const v3 = (v * v % P) * v % P, v7 = (v3 * v3 % P) * v % P;
  const x = (u * v3 % P) * pow(u * v7, (P - 5n) / 8n) % P;
  const vx2 = v * (x * x % P) % P;
  return vx2 === u || vx2 === mod(-u);
}
export function minerPda(wallet) {
  const prog = b58dec(ORE_PROGRAM), auth = b58dec(wallet);
  if (auth.length !== 32) throw new Error("wallet");
  for (let bump = 255; bump >= 0; bump--) {
    const h = createHash("sha256").update(Buffer.from("miner")).update(auth).update(Buffer.from([bump])).update(prog).update(Buffer.from("ProgramDerivedAddress")).digest();
    if (!onCurve(h)) return b58enc(h);
  }
  throw new Error("no pda");
}

// owner 11-27 "show if a miner is profitable": ORE's price in SOL today (Jupiter's price API, cached 2 minutes)
let price = { at: 0, v: null };
async function oreInSol() {
  if (Date.now() - price.at < 120000) return price.v;
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 4000);
  try {
    const j = await (await fetch("https://lite-api.jup.ag/price/v3?ids=oreoU2P8bN6jkk3jbaiVxYnG1dCXcYxwhwyK9jSybcp,So11111111111111111111111111111111111111112", { signal: ac.signal })).json();
    const o = j?.oreoU2P8bN6jkk3jbaiVxYnG1dCXcYxwhwyK9jSybcp?.usdPrice, sl = j?.So11111111111111111111111111111111111111112?.usdPrice;
    price = { at: Date.now(), v: o > 0 && sl > 0 ? +(o / sl).toFixed(6) : null };
  } catch { price = { at: Date.now() - 90000, v: price.v }; } finally { clearTimeout(t); }
  return price.v;
}
// owner 11-27 "show the profile picture in the profile page": their ORE name and photo from ORE's public profile
// (api.ore.com/users/<wallet>, 10 min a wallet). Only a photo on ORE's own photo store, never one of a banned user.
const users = new Map();
const PFP = /^https:\/\/ore-user-pfps\.s3\.us-east-1\.amazonaws\.com\/profile-photos\/[1-9A-HJ-NP-Za-km-z]{32,44}\/[\w-]{1,64}\.(?:jpe?g|png|webp|gif)$/;
async function oreUser(wallet) {
  const hit = users.get(wallet); if (hit && Date.now() - hit.at < 600000) return hit.v;
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 4000);
  let v = null;
  try {
    const r = await fetch(`https://api.ore.com/users/${wallet}`, { signal: ac.signal, headers: { accept: "application/json" } });
    if (r.ok) { const j = await r.json();
      const name = typeof j?.username === "string" && j.username.trim() && !/^\w{4}\.\.\.\w{4}$/.test(j.username.trim()) ? j.username.trim().slice(0, 32) : null;
      v = { oreName: j?.is_banned ? null : name, pfp: !j?.is_banned && PFP.test(j?.profile_photo_url || "") ? j.profile_photo_url : null }; }
  } catch {} finally { clearTimeout(t); }
  users.set(wallet, { at: Date.now() - (v ? 0 : 480000), v });   // a failed read is tried again after 2 minutes
  return v;
}
const cache = new Map();   // per function instance: a wallet is read at most every 2 minutes
export async function minerLife(wallet, rpcUrl) {
  if (!WALLET.test(wallet || "")) return { w: wallet || null, found: false };
  const hit = cache.get(wallet); if (hit && Date.now() - hit.at < 120000) return hit.v;
  let pda; try { pda = minerPda(wallet); } catch { return { w: wallet, found: false }; }
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 6000);
  try {
    const r = await (await fetch(rpcUrl, { method: "POST", signal: ac.signal, headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [pda, { encoding: "base64", commitment: "confirmed" }] }) })).json();
    const acc = r?.result?.value, d = acc ? Buffer.from(acc.data[0], "base64") : null;
    const v = !d || d.length < 752 ? { w: wallet, found: false } : {
      w: wallet, found: true,
      ore: +(Number(d.readBigUInt64LE(728)) / 1e11).toFixed(4),       // unrefined ORE mined, all time
      solIn: +(Number(d.readBigUInt64LE(736)) / 1e9).toFixed(4),      // SOL put on tiles, all time
      solBack: +(Number(d.readBigUInt64LE(744)) / 1e9).toFixed(4),    // SOL back from rounds, all time
      lastRound: Number(d.readBigUInt64LE(664)),
      uore: +(Number(d.readBigUInt64LE(704)) / 1e11).toFixed(4),       // owner 11-27 VAULT: unrefined ORE they hold now (not claimed)
      rore: +(Number(d.readBigUInt64LE(696)) / 1e11).toFixed(4),       // refined ORE they hold now
    };
    if (v.found) { const [px, u] = await Promise.all([oreInSol(), oreUser(wallet)]); v.oreSol = px; if (u) { v.oreName = u.oreName; v.pfp = u.pfp; } }   // 1 ORE in SOL today (up or down) + their ORE name and photo
    cache.set(wallet, { at: Date.now(), v });
    return v;
  } catch { return { w: wallet, found: false, error: true }; } finally { clearTimeout(t); }
}

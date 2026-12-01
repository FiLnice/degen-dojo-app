// owner 11-27 "it shows 40% and now the APR shows 33%, this should update by itself": ORE's refining APR, live.
// Refining: every ORE claim pays a 10% fee that is shared by everyone holding unrefined ORE. ORE's Treasury account
// (45db2FSR…HaWG, 48 bytes) keeps the running total of that as miner_rewards_factor (I80F48 at 16..32: refined ORE paid
// per 1 unrefined ORE since launch). The chain only shows today's value, so the solos cron saves a reading every
// 10 minutes and the APR is the change over the last ~24 h, made yearly: (f_now - f_then) / days x 365.
// Also read: total refined ORE (u64 @ 32) and total unrefined ORE (u64 @ 40), both 11 decimals. Read only.
const TREASURY = "45db2FSR4mcXdSVVZbKbwojU6uYDpMyhpEi7cC8nHaWG";
const KEY = "apr";
const DAY = 86400;

export async function readTreasury(rpcUrl) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000);
  try {
    const j = await (await fetch(rpcUrl, { method: "POST", signal: ac.signal, headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [TREASURY, { encoding: "base64", commitment: "confirmed" }] }) })).json();
    const b = Buffer.from(j?.result?.value?.data?.[0] || "", "base64");
    if (b.length < 48) return null;
    const factor = (b.readBigInt64LE(24) << 64n) | b.readBigUInt64LE(16);
    return { factor, refined: Number(b.readBigUInt64LE(32)) / 1e11, unrefined: Number(b.readBigUInt64LE(40)) / 1e11 };
  } catch { return null; } finally { clearTimeout(t); }
}

// the APR between two readings [unix s, factor as a string], as a percent
const aprOf = (a, b) => (Number(BigInt(b[1]) - BigInt(a[1])) / 2 ** 48 / ((b[0] - a[0]) / DAY)) * 365 * 100;

/** From the saved readings: the one closest to 24 h ago (at least 6 h back, so a few claims don't swing it). */
export function aprFrom(snaps) {
  if (!Array.isArray(snaps) || snaps.length < 2) return null;
  const now = snaps[snaps.length - 1];
  let best = null;
  for (const s of snaps) { const age = now[0] - s[0]; if (age >= 6 * 3600 && (!best || Math.abs(age - DAY) < Math.abs(now[0] - best[0] - DAY))) best = s; }
  if (!best) return null;
  const apr = aprOf(best, now);
  return Number.isFinite(apr) && apr >= 0 && apr < 1000 ? { apr: Math.round(apr * 10) / 10, hours: Math.round((now[0] - best[0]) / 360) / 10, at: now[0] } : null;
}

/** Cron: save a reading (at most one per 9 minutes, kept 50 h) and the APR it gives. */
export async function snapApr(store, rpcUrl, now = Math.floor(Date.now() / 1000)) {
  const doc = (await store.get(KEY, { type: "json" }).catch(() => null)) || { snaps: [] };
  const snaps = Array.isArray(doc.snaps) ? doc.snaps.filter((s) => Array.isArray(s) && now - s[0] <= 50 * 3600) : [];
  if (snaps.length && now - snaps[snaps.length - 1][0] < 540) return { skipped: true, apr: doc.last?.apr ?? null };
  const t = await readTreasury(rpcUrl);
  if (!t) return { error: "treasury read failed" };
  snaps.push([now, t.factor.toString()]);
  const last = aprFrom(snaps);
  await store.setJSON(KEY, { snaps, last, unrefined: t.unrefined, refined: t.refined });
  return { saved: snaps.length, apr: last?.apr ?? null };
}

/** For the page: the last APR worked out (null until 6 h of readings exist). */
export async function aprNow(store) {
  const doc = await store.get(KEY, { type: "json" }).catch(() => null);
  return { apr: doc?.last?.apr ?? null, hours: doc?.last?.hours ?? null, at: doc?.last?.at ?? null, unrefined: doc?.unrefined ?? null, refined: doc?.refined ?? null };
}

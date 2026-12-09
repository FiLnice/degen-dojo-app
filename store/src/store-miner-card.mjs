// owner 11-27: one miner's card numbers since ORE's day one, for their link preview (text in solos-page, picture in
// miner-og). Same sums as the Stats page's miner card:
//   SOLO       every solo since launch (/stats/w/<char code>.json from the round history) + the kept solos after its last round
//   MOTHERLODE their parts of every hit (the 12 biggest miners of each) + the kept hits after it
//   SPLiT      the rest of the unrefined ORE their miner account says they mined (on chain)
//   VAULT      the unrefined ORE they hold now (on chain)
// Read only: Blobs the solos cron writes, the site's own static history files, one RPC read.
import { minerMotherlode, minerSolos } from "./store-solos-core.mjs";
import { minerLife } from "./store-ore-life.mjs";

const WALLET = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const shortW = (w) => w.slice(0, 4) + "…" + w.slice(-4);
const DY = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export async function minerCard(store, key, { origin, rpcUrl }) {
  const [so, ml] = await Promise.all([minerSolos(store, key), minerMotherlode(store, key)].map((p) => p.catch(() => null)));
  const w = so?.w || ml?.w || (WALLET.test(key) ? key : null);
  if (!w) return null;
  const [life, hj] = await Promise.all([
    minerLife(w, rpcUrl).catch(() => null),
    import("./stats-hist-w.mjs").then((m) => m.W[String(w.charCodeAt(0))] || null).catch(() => null),   // owner 12-10: the history is baked into the functions (DOJO PASS), no longer public files
  ]);
  const cut = hj?._?.cut || 0, hx = (hj && hj[w]) || [0, null, null, 0, 0, null];
  const keptS = (so?.solos || []).filter((x) => x.id > cut), keptM = (ml?.hits || []).filter((h) => h.id > cut);
  const solo = hx[0] + keptS.length, mlO = hx[3] + keptM.reduce((a, h) => a + (h.ore || 0), 0), hits = hx[4] + keptM.length;
  const lf = life && life.found ? life : null;
  const split = lf ? Math.max(0, lf.ore - solo - mlO) : null;
  const first = [hx[1], hx[5], so?.from, ml?.from].filter(Boolean).sort()[0] || null;
  return { w, name: so?.name || ml?.name || null, solo, split, ml: mlO, hits, vault: lf ? lf.uore : null, ore: lf ? lf.ore : null,
    solIn: lf ? lf.solIn : null, solBack: lf ? lf.solBack : null, since: first ? DY(first) : null };
}

// Netlify Function: /stats/<ORE name or wallet>, a miner's profile link on the ORE DOJO Stats page (owner 11-22: "also fix the embed";
// 11-26: /oresolos became /stats with a Solos | Splits toggle, old /oresolos/… links 301 here; ?view=splits = their splits).
// It serves the same /oresolos/ page, with that miner's name and solo count in the title and link preview, so a profile
// shared on X or Discord says whose it is. The page itself reads the path and opens the profile, as before.
// Read only: answers from the Blobs the solos cron writes (never ORE's API). ORE usernames are what people typed on
// ore.com, so they are HTML-escaped before going into the tags.
import { getStore } from "@netlify/blobs";
import { minerCard } from "./store-miner-card.mjs";

const BASE = "https://oredojo.com";   // owner 11-26: shared links read oredojo.com
const KEY = /^(?:[1-9A-HJ-NP-Za-km-z]{32,44}|[\w.\-]{1,32})$/;   // a wallet, or an ORE username (same rule as /api/solos)
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const short = (w) => w.slice(0, 4) + "…" + w.slice(-4);

export default async (request) => {
  const url = new URL(request.url);
  const page = await fetch(new URL("/stats/index.html", url));
  let html = await page.text();
  const send = (h, maxAge) => new Response(h, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": `public, max-age=${maxAge}` } });
  let key = ""; try { key = decodeURIComponent(url.pathname.split("/")[2] || ""); } catch {}
  if (!page.ok || !KEY.test(key)) return send(html, 300);

  // owner 11-27: ONE miner profile, so one link preview for every view: their card since ORE's day one (store-miner-card.mjs),
  // and the card itself as the picture (/og/miner/<wallet>.png, a new picture each day). ?view= stays so it opens that tab.
  const store = getStore({ name: "ore-solos", consistency: "strong" });
  const c = await minerCard(store, key, { origin: url.origin, rpcUrl: process.env.SOLANA_RPC || process.env.HELIUS_RPC || "https://api.mainnet-beta.solana.com" }).catch(() => null);
  const who = c ? c.name || short(c.w) : key;
  const num = (v) => Math.round(v || 0).toLocaleString("en-US");
  const title = c && c.ore != null ? `${who} · ORE miner: ${num(c.ore)} ORE mined` : `${who} · ORE miner profile`;
  const parts = [];
  if (c) {
    const got = [`${num(c.solo)} solo${c.solo === 1 ? "" : "s"}`, c.split != null ? `${num(c.split)} ORE from splits` : "", `${num(c.ml)} uORE from Motherlodes`].filter(Boolean);
    parts.push(`${c.since ? "Since " + c.since : "Since day one"}: ${got.join(", ")}.`);
    if (c.vault != null) parts.push(`Vault: ${num(c.vault)} uORE.`);
  }
  parts.push("Every solo, split and Motherlode, with a miner card.");
  const view = url.searchParams.get("view"), q = view === "splits" || view === "motherlode" ? `?view=${view}` : "";
  const img = c ? `${BASE}/og/miner/${c.w}.png?v=${new Date().toISOString().slice(0, 10)}` : null;
  return send(tags(html, title, parts.join(" "), `${BASE}/stats/${encodeURIComponent(key)}${q}`, img), 300);
};

function tags(html, title, desc, url, img) {
  const T = esc(title), D = esc(desc), U = esc(url);
  if (img) html = html   // owner 11-27: their miner card as the picture, 1200 x 630
    .replace(/(<meta (?:property="og:image"|name="twitter:image") content=")[^"]*"/gi, `$1${esc(img)}"`)
    .replace(/(<meta property="og:image:width" content=")[^"]*"/i, (m, a) => a + '1200"').replace(/(<meta property="og:image:height" content=")[^"]*"/i, (m, a) => a + '630"')
    .replace(/(<meta name="twitter:card" content=")[^"]*"/i, "$1summary_large_image\"");
  return html
    .replace(/<title>[^<]*<\/title>/i, `<title>${T}</title>`)
    .replace(/(<meta (?:property="og:title"|name="twitter:title") content=")[^"]*"/gi, `$1${T}"`)
    .replace(/(<meta (?:property="og:description"|name="twitter:description"|name="description") content=")[^"]*"/gi, `$1${D}"`)
    .replace(/(<meta property="og:url" content=")[^"]*"/i, `$1${U}"`)
    .replace(/(<link rel="canonical" href=")[^"]*"/i, `$1${U}"`);
}

// preferStatic: the real /stats/index.html (which this fetches) is always served as the file, never by this function
export const config = { path: "/stats/:key", preferStatic: true };

// ============================================================================
//  Degen Dojo — build the STORE page (the Pagoda, owner 2026-11-03; was "the Tower") from indexed listings.
//
//  Injects scripts/listings.json into scripts/store-template.html and writes a
//  standalone page. Run the indexer first (or pass --index to chain it).
//
//    node scripts/build-store.mjs            -> scripts/store.html
//    node scripts/build-store.mjs --index    -> re-index listings, then build
//    node scripts/build-store.mjs --open     -> also copy to site-build/store/
// ============================================================================
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from "fs";
import { execSync } from "child_process";
import { ddStats } from "./lore-maps.mjs";
import { jsonForScript } from "./html-safe.mjs";
import { FRAMES, frameOf, frameScript, singularAttrs, raceName, cardOf, CARD420 } from "./frames.mjs";   // 11-30: cardOf = the 420 card set   // CARD FRAMES (owner 2026-11-18): the belts are gone
// the store's card picture cache key: fr1 = the 11-18 frame renders (keeper-mint-layout CARD_V still says 9e for the Keeper)
const STORE_CARD_V = "fr1";

const ROOT = "C:/Users/sazei/Documents/DEGEN DOJO/BULKITOR/bulkitor";
const TEMPLATE = `${ROOT}/scripts/store-template.html`;
const DATA = `${ROOT}/scripts/listings.json`;
const OUT = process.env.STORE_OUT || `${ROOT}/scripts/store.html`;   // 11-30: STORE_OUT = a test build somewhere else

// The same enrichment the explore/framed pages show: per-fighter special move
// (from the founders' D table), rank-based stats, the long diary and the short
// quote. Keyed by mint AND number, so a listing resolves either way.
const STATS = ddStats();
const MINT2NUM = (() => { try { return JSON.parse(readFileSync(`${ROOT}/scripts/mint-to-num.json`, "utf8")); } catch { return {}; } })();
// CARD NUMBERS (owner 2026-10-29): display + links only (Framed #1–#42, Mint #43–#597, cracked the rest). `number` above stays the old id
// for every data lookup; the live map (dd-states.js) overrides this build-time copy after a repair.
const CARDNO = (() => { try { const b = JSON.parse(readFileSync(`${ROOT}/scripts/card-numbers.json`, "utf8")).byMint || {}; return Object.fromEntries(Object.entries(b).filter(([, v]) => v && v.no != null).map(([m, v]) => [m, v.no])); } catch { return {}; } })();
// listings.json keeps the picture links from when it was indexed and --nofetch reuses them: point each at the card's
// current condition and cache key, or a re-rendered or repaired card shows its old picture from cache. 11-18 (no belts): a piece
// that is not a card (an old cracked piece, a returning Rugged Dojo piece) shows its plain original art, degen/img/<mint>.png.
const CARD_KIND = (() => { try { return JSON.parse(readFileSync(`${ROOT}/scripts/card-numbers.json`, "utf8")).byMint || {}; } catch { return {}; } })();
// 11-30: an old degen/card/ picture → the fighter's first new card (one of the 420), else its plain original art
const freshCard = (u) => String(u || "").replace(/https:\/\/degendojo\.s3\.us-west-1\.amazonaws\.com\/degen\/card(?:-cracked)?\/([1-9A-HJ-NP-Za-km-z]{32,44})\.png(?:\?[\w=.-]*)?/, (all, mint) => {
  const k = cardOf(mint); return k && k.imgs.length ? k.imgs[0] : `https://degendojo.s3.us-west-1.amazonaws.com/degen/img/${mint}.png`; });
// Mints that must NEVER appear in the Degen store: demons (now in Demon Dojo). They share
// character NAMES with real degens (e.g. "Teary Goro"), so a name-level filter won't do —
// exclude them by MINT, or their cardless copies leak into a degen floor and render raw
// (demon) art. Derived from the on-chain race cache. The Senseis are cards, so they stay in.
const CARDLESS_RACES = new Set(["demons", "oni senseis", "demon", "oni sensei"]);   // plural (old) + singular (11-18)
const CARDLESS_MINTS = (() => {
  try {
    const c = JSON.parse(readFileSync(`${ROOT}/scripts/claim-onchain-cache.json`, "utf8"));
    return Object.values(c).filter((v) => v.mint && CARDLESS_RACES.has(String(v.race || "").toLowerCase())).map((v) => v.mint);
  } catch { return []; }
})();
const CARDLESS_SET = new Set(CARDLESS_MINTS);
// Nov 2 (owner 2026-10-24): the Demons + Oni Senseis join Degen Dojo as cards. Their listings always stay in the data;
// the page drops them from CARDLESS_MINTS from Nov 2 (or ?labels=new) and shows their card.
const DEMON_RACES = new Set(["demons", "oni senseis", "demon", "oni sensei"]);
const DEMON_MINTS = (() => {
  try {
    const c = JSON.parse(readFileSync(`${ROOT}/scripts/claim-onchain-cache.json`, "utf8"));
    return Object.values(c).filter((v) => v.mint && DEMON_RACES.has(String(v.race || "").toLowerCase())).map((v) => v.mint);
  } catch { return []; }
})();
const DEMON_SET = new Set(DEMON_MINTS);

// Trait emoji come from the site's lore explorer (site-template.html) so the two
// surfaces always agree. Pulled at build time rather than copied.
const TRAIT_EMOJI = (() => {
  const tpl = readFileSync(`${ROOT}/scripts/site-template.html`, "utf8");
  const grab = (name) => {
    const at = tpl.indexOf(`const ${name}=`);
    if (at < 0) return {};
    const s = tpl.indexOf("{", at);
    let depth = 0, e = -1;
    for (let i = s; i < tpl.length; i++) { const c = tpl[i]; if (c === "{") depth++; else if (c === "}" && --depth === 0) { e = i + 1; break; } }
    try { return JSON.parse(tpl.slice(s, e)); } catch { return {}; }
  };
  return { cat: grab("TRAIT_EMOJIS"), val: grab("TRAIT_ITEM_EMOJIS") };
})();

function dossier(mint) {
  const num = MINT2NUM[mint];
  const k = cardOf(mint);   // 11-30: only a stat card has stats (Strike / Guard / Spirit / Chaos); no degen-stats.csv numbers
  return {
    stats: k && k.s ? { strike: k.s.strike, guard: k.s.guard, spirit: k.s.spirit, chaos: k.s.chaos } : null,
    number: num ?? null,
    cardNo: CARDNO[mint] ?? null,
  };
}

if (process.argv.includes("--index")) {
  execSync("node scripts/index-listings.mjs", { cwd: ROOT, stdio: "inherit" });
}
if (!existsSync(DATA)) {
  console.error("No listings.json — run: node scripts/index-listings.mjs");
  process.exit(1);
}

const data = JSON.parse(readFileSync(DATA, "utf8"));
// THE PAGODA = ONE FLOOR PER CARD FRAME (owner 2026-11-18, the belts are gone): Framed (gold) at the summit, then Mythic (black),
// Demon (green), Degen (red) at the ground, every Degen Dojo card, listed or held. A card's frame = frames.mjs frameOf on its
// downloaded metadata (run download-metadata.mjs first), so it holds before and after the S3 rewrite that drops the Belt trait.
// A piece that is not a card (no stats: an old torn piece, a returning Rugged Dojo piece) stays off the Pagoda as -1.
// /market is not touched. Fails closed: no metadata, no build.
const META = "C:/Users/sazei/Documents/DEGEN DOJO/BULKITOR/degen-dojo-metadata";
const FRAME_OF = {};   // first 8 chars of the mint → index in FRAMES
{
  let manifest = null; try { manifest = JSON.parse(readFileSync(`${META}/_manifest.json`, "utf8")); } catch {}
  if (!Array.isArray(manifest) || !manifest.length) { console.error(`${META}/_manifest.json unreadable — run node scripts/download-metadata.mjs first; nothing built.`); process.exit(1); }
  for (const e of manifest) {
    let j = null; try { j = JSON.parse(readFileSync(e.file, "utf8")); } catch {}
    const key = frameOf((j && j.attributes) || [], e.mint);
    FRAME_OF[e.mint.slice(0, 8)] = key ? FRAMES.findIndex((f) => f.key === key) : -1;
  }
  // 11-30: the 420 card set decides, by mint: a card the metadata cache doesn't hold (9 returned pieces) still gets its floor
  // (Race from card-420.json); and only the 420 are cards, whatever the cache says
  const C420 = (() => { try { return JSON.parse(readFileSync(`${ROOT}/scripts/card-420.json`, "utf8")).cards; } catch { return {}; } })();
  for (const m of Object.keys(CARD420)) { const key = frameOf([{ trait_type: "Race", value: (C420[m] && C420[m].race) || "Degen" }, { trait_type: "Character", value: (C420[m] && C420[m].name) || "" }], m); if (FRAME_OF[m.slice(0, 8)] == null || FRAME_OF[m.slice(0, 8)] === -1) FRAME_OF[m.slice(0, 8)] = FRAMES.findIndex((f) => f.key === key); }
  for (const k of Object.keys(FRAME_OF)) if (FRAME_OF[k] !== -1 && !Object.keys(CARD420).some((m) => m.slice(0, 8) === k)) FRAME_OF[k] = -1;
}
// What the page needs per frame: name, colours (base / light / dark for the floor's roof, sign and lanterns), the text ink that
// reads on it and the light of its lanterns and windows (Mythic black glows gold).
const PAGODA_FRAMES = [
  { key: "gold",   name: "Framed", base: "#e8b84b", hi: "#f4e2b4", lo: "#8b6020", ink: "#22170f", glow: "#e8b84b" },
  { key: "mythic", name: "Mythic", base: "#151515", hi: "#3a3b40", lo: "#0b0b0b", ink: "#f3d889", glow: "#e8b84b" },
  { key: "demon",  name: "Demon",  base: "#2f8a2e", hi: "#4fa64a", lo: "#1f5e1e", ink: "#fff3d6", glow: "#4fa64a" },
  { key: "degen",  name: "Degen",  base: "#c0392b", hi: "#e0505a", lo: "#7a1620", ink: "#fff3d6", glow: "#c0392b" },
];
if (PAGODA_FRAMES.map((f) => f.key).join() !== FRAMES.map((f) => f.key).join()) throw new Error("PAGODA_FRAMES must follow frames.mjs FRAMES");
const pagodaListings = data.listings;
const charOf = (l) => ((l.attributes || []).find((a) => a.trait_type === "Character") || {}).value || l.name || "Unknown";
const listedBy = new Map();
for (const l of pagodaListings) { const c = charOf(l); if (!listedBy.has(c)) listedBy.set(c, []); listedBy.get(c).push(l); }
const characters = (data.characters || []).map((c) => {
  const items = listedBy.get(c.character) || [], unlisted = c.unlisted || [];
  return { ...c, race: c.race == null ? c.race : raceName(c.race), image: freshCard(c.image), unlisted, supply: items.length + unlisted.length, listedCount: items.length,
    floorAllIn: items.length ? Math.min(...items.map((l) => l.priceAllIn)) : null };
}).filter((c) => c.supply > 0);
const minOf = (k) => (pagodaListings.length ? Math.min(...pagodaListings.map((l) => l[k])) : null);
console.log(`Pagoda: ${PAGODA_FRAMES.map((b, i) => `${b.name} ${Object.values(FRAME_OF).filter((x) => x === i).length}`).join(" · ")} · not a card (off the Pagoda) ${Object.values(FRAME_OF).filter((x) => x === -1).length} · ${pagodaListings.length} listed`);
// Only what the page needs — keep the served payload lean.
const slim = {
  updatedAt: data.updatedAt,
  supply: characters.reduce((s, c) => s + c.supply, 0),
  listedCount: pagodaListings.length,
  floorPrice: minOf("price"),
  floorPriceAllIn: minOf("priceAllIn"),
  sources: pagodaListings.reduce((o, l) => ((o[l.source] = (o[l.source] || 0) + 1), o), {}),
  characters,
  // Demons always in the data: the page hides them (CARDLESS_MINTS) until Nov 2 by itself, so no re-upload then.
  listings: pagodaListings.filter((l) => !CARDLESS_SET.has(l.mint) || DEMON_SET.has(l.mint)).map((l) => ({
    mint: l.mint, name: l.name, image: (cardOf(l.mint) && cardOf(l.mint).imgs[0]) || freshCard(l.image), attributes: singularAttrs(l.attributes),   // 11-30: one of the 420 → its card   // Race singular (11-18)
    externalUrl: l.externalUrl || "",
    source: l.source, price: l.price, priceAllIn: l.priceAllIn,
    royaltyBps: l.royaltyBps, royaltySol: l.royaltySol, takerFeeSol: l.takerFeeSol,
    seller: l.seller, tradeState: l.tradeState,
    // everything the buy transaction needs, straight from on-chain state
    creators: (l.creators || []).map((c) => c.address),
    sellerReferral: l.sellerReferral || null,
    tokenAccount: l.tokenAccount || null,
    ...dossier(l.mint),
  })),
};

const withStats = slim.listings.filter((l) => l.stats).length;

const template = readFileSync(TEMPLATE, "utf8");
for (const ph of ["__STORE_DATA__", "__TRAIT_EMOJI__", "__CARDLESS_MINTS__", "__DEMON_MINTS__", "__FRAMES__", "__FRAME_OF__", "__DD_FRAME__"]) {
  if (!template.includes(ph)) { console.error(`Template is missing the ${ph} placeholder.`); process.exit(1); }
}
// JSON is injected as a JS literal: escape < > & U+2028/9 (html-safe.mjs) so no NFT string can close
// the block, and splice with FUNCTION replacers — a string replacement would expand "$'" / "$&" inside
// an NFT name and re-inject template text (incl. a raw </script>) into the page.
const safe = (o) => jsonForScript(o);
writeFileSync(
  OUT,
  template
    .replace("__STORE_DATA__", () => safe(slim))
    .replace("__TRAIT_EMOJI__", () => safe(TRAIT_EMOJI))
    .replace("__CARDLESS_MINTS__", () => safe(CARDLESS_MINTS))
    .replace("__DEMON_MINTS__", () => safe(DEMON_MINTS))
    .replace("__FRAMES__", () => safe(PAGODA_FRAMES))
    .replace("__FRAME_OF__", () => safe(FRAME_OF))
    .replace("__DD_FRAME__", () => frameScript()),
);

console.log(`Built ${OUT}`);
console.log(`  ${slim.listedCount} listings · floor ${slim.floorPriceAllIn} ◎ all-in · ${Object.entries(slim.sources).map(([k, v]) => `${v} ${k}`).join(", ")}`);
console.log(`  ${slim.characters.length} chambers (${slim.characters.filter((c) => c.listedCount).length} with stock, ${slim.characters.filter((c) => !c.listedCount).length} faded)`);
console.log(`  dossiers: ${withStats}/${slim.listedCount} stat lines`);

if (process.argv.includes("--open")) {
  const dir = `${ROOT}/scripts/site-build/store`;
  mkdirSync(dir, { recursive: true });
  copyFileSync(OUT, `${dir}/index.html`);
  console.log(`  → ${dir}/index.html`);
}

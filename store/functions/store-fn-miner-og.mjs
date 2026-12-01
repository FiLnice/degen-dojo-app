// Netlify Function: /og/miner/<wallet>.png (owner 11-27 "miner card as picture"): a miner's card as the link-preview
// picture of their /stats/<name or wallet> profile, 1200 x 630 like every link preview. Same numbers as the card on the
// page, since ORE's day one (store-miner-card.mjs). Drawn as SVG, made into a PNG by resvg (WebAssembly, no native
// parts, so the same files run on Netlify's Linux). The fonts (Dela Gothic One, Inter, Orbitron, all OFL) and resvg's
// wasm are in og-assets.mjs, which the store build writes from scripts/og-fonts + node_modules. Read only.
// ORE usernames are what people typed on ore.com: XML-escaped before they go into the SVG.
import { getStore } from "@netlify/blobs";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { WASM, FONTS } from "./og-assets.mjs";
import { minerCard, shortW } from "./store-miner-card.mjs";
import { limited } from "./store-ratelimit-core.mjs";

const WALLET = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
let ready = null;
const init = () => (ready ??= initWasm(Buffer.from(WASM, "base64")));
const fontBufs = FONTS.map((b) => new Uint8Array(Buffer.from(b, "base64")));
let logo = null;

const x = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const whole = (v) => (v == null ? "—" : Math.round(v).toLocaleString("en-US"));
const GEM = (gx, gy, z, mid, lo, hi) => `<g transform="translate(${gx} ${gy}) scale(${z / 24})"><path d="M6 3h12l4 6-10 12L2 9z" fill="${mid}" stroke="${lo}" stroke-width="1.4" stroke-linejoin="round"/><path d="M2 9h20M9 3 7.5 9 12 21M15 3l1.5 6L12 21M7.5 9 12 3l4.5 6" fill="none" stroke="${hi}" stroke-width="1" stroke-opacity=".9"/></g>`;
const VAULT = (gx, gy, z) => { let t = ""; for (let k = 0; k < 12; k++) { const a = (k * Math.PI) / 6; t += `<path d="M${(12 + Math.cos(a) * 7.6).toFixed(2)} ${(12 + Math.sin(a) * 7.6).toFixed(2)}L${(12 + Math.cos(a) * 9).toFixed(2)} ${(12 + Math.sin(a) * 9).toFixed(2)}"/>`; }
  return `<g transform="translate(${gx} ${gy}) scale(${z / 24})"><circle cx="12" cy="12" r="10" fill="#2a2520" stroke="#e8b84b" stroke-width="2"/><g stroke="#e8b84b" stroke-width="1.2">${t}</g><circle cx="12" cy="12" r="5" fill="#3a0c10" stroke="#e8b84b" stroke-width="1.4"/><path d="M12 1.2 10.3 4h3.4z" fill="#e3202f"/></g>`; };

// the number's size: as big as fits between the label and the right edge (Dela Gothic One is about 0.86 em a digit)
const LABEL_W = { SOLO: 95, SPLiT: 95, MOTHERLODE: 240, VAULT: 110 };
const fit = (k, v) => Math.max(30, Math.min(58, Math.floor((1112 - 708 - LABEL_W[k] - 24) / (String(v).length * 0.86))));
export function cardSvg(c, logoSvg) {
  const name = c.name || shortW(c.w), mono = !c.name;
  const size = Math.max(34, Math.min(78, Math.floor(500 / Math.max(1, name.length * (mono ? 0.62 : 0.78)))));
  const pill = c.since ? "SINCE " + c.since.toUpperCase() : null, pw = pill ? pill.length * 16 + 60 : 0;
  const rows = [["SOLO", whole(c.solo), ["#f5b60f", "#8a5a00", "#fff6c2"], "#fbbf24"], ["SPLiT", whole(c.split), ["#38bdf8", "#0b4f7a", "#e6f7ff"], "#38bdf8"],
    ["MOTHERLODE", whole(c.ml), ["#ff8a2a", "#7a0a12", "#fff1a8"], "#ff8a2a"], ["VAULT", whole(c.vault), null, "#f4f0ea"]];
  const L = 320, logoTag = logoSvg ? `<image href="data:image/svg+xml;base64,${Buffer.from(logoSvg).toString("base64")}" x="${L - 85}" y="62" width="170" height="106"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="#000"/>
<rect x="12" y="12" width="1176" height="606" rx="30" fill="none" stroke="#d9b45a" stroke-width="8"/>
<rect x="32" y="32" width="1136" height="566" rx="20" fill="none" stroke="#d9b45a" stroke-opacity=".45" stroke-width="2"/>
${logoTag}
<text x="${L}" y="222" text-anchor="middle" font-family="Inter" font-weight="700" font-size="22" letter-spacing="7" fill="#908c86">MINER CARD</text>
<text x="${L}" y="${300 + size * 0.3}" text-anchor="middle" font-family="${mono ? "Inter" : "Dela Gothic One"}" font-weight="${mono ? 700 : 400}" font-size="${size}" fill="#f4f0ea">${x(name)}</text>
${pill ? `<rect x="${L - pw / 2}" y="376" width="${pw}" height="52" rx="26" fill="#2a1d0c" stroke="#6b5020" stroke-width="2"/><text x="${L}" y="410" text-anchor="middle" font-family="Inter" font-weight="700" font-size="22" letter-spacing="4" fill="#d6d3d1">${x(pill)}</text>` : ""}
<text x="${L}" y="548" text-anchor="middle" font-family="Orbitron" font-weight="900" font-size="44"><tspan fill="#fbbf24">ORE</tspan><tspan fill="#e3202f">DOJO</tspan></text>
${rows.map(([k, v, g, col], i) => { const y = 62 + i * 130, h = 112;
    return `<rect x="610" y="${y}" width="530" height="${h}" rx="18" fill="${g ? "#141210" : "#211b10"}"${g ? "" : ' stroke="#e8b84b" stroke-opacity=".5" stroke-width="2"'}/>` +
      (g ? GEM(640, y + h / 2 - 24, 48, ...g) : VAULT(640, y + h / 2 - 24, 48)) +
      `<text x="708" y="${y + h / 2 + 12}" font-family="Inter" font-weight="600" font-size="34" fill="#f4f0ea">${k}</text>` +
      `<text x="1112" y="${Math.round(y + h / 2 + fit(k, v) * 0.38)}" text-anchor="end" font-family="Dela Gothic One" font-size="${fit(k, v)}" fill="${col}">${x(v)}</text>`; }).join("\n")}
</svg>`;
}

export async function renderPng(svg) {
  await init();
  const r = new Resvg(svg, { fitTo: { mode: "width", value: 1200 }, font: { fontBuffers: fontBufs, defaultFontFamily: "Inter", loadSystemFonts: false } });
  return r.render().asPng();
}

export default async (request) => {
  const url = new URL(request.url);
  const w = (url.pathname.split("/")[3] || "").replace(/\.png$/i, "");
  if (!WALLET.test(w)) return new Response("not a wallet", { status: 400 });
  const blocked = limited(request, "miner-og", 30); if (blocked) return blocked;
  const card = await minerCard(getStore({ name: "ore-solos", consistency: "strong" }), w,
    { origin: url.origin, rpcUrl: process.env.SOLANA_RPC || process.env.HELIUS_RPC || "https://api.mainnet-beta.solana.com" }).catch(() => null);
  if (!card) return Response.redirect(new URL("/og/ore-stats.jpg", url.origin), 302);
  logo ??= await fetch(new URL("/oredojo-logo.svg", url.origin)).then((r) => (r.ok ? r.text() : "")).catch(() => "");
  const png = await renderPng(cardSvg(card, logo));
  return new Response(png, { status: 200, headers: { "content-type": "image/png", "cache-control": "public, max-age=3600",
    "netlify-cdn-cache-control": "public, durable, max-age=21600, stale-while-revalidate=86400" } });
};

export const config = { path: "/og/miner/:file" };

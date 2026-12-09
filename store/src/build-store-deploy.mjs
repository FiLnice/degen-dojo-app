// ============================================================================
//  Degen Dojo — package THE STORE for Netlify.
//
//  Builds the store, drops it in its own folder and zips it for drag-and-drop
//  onto Netlify.
//
//    node scripts/build-store-deploy.mjs           -> re-index + build + zip
//    node scripts/build-store-deploy.mjs --nofetch -> reuse the current listings
//    node scripts/build-store-deploy.mjs --nozip   -> build the folder only (local preview, no zip)
//
//  Output: scripts/store-deploy/  and  Downloads/degendojo-store.zip
//
//  SEARCH: the store is public, so Google may list it (robots.txt + sitemap.xml
//  + the page tags near the end of this file). Operator pages, /raffle and the
//  miner's wallet-only sub-pages stay out via `X-Robots-Tag: noindex` in _headers.
// ============================================================================
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, cpSync, rmSync, existsSync, readdirSync } from "fs";
import { assertNoSecrets, assertZipClean } from "./build-leak-guard.mjs";
import { STORE_CSP as CSP } from "./csp.mjs";
import { solutionPages } from "./store-solutions.mjs";   // owner 11-24: /tools/ + one page per other ORE service
import { v2nav } from "./dd-v2nav.mjs";   // owner 11-14: the new site menu on every store page   // the store loads nothing from cdnjs (security review L8)
import { execSync } from "child_process";
import { REPAIR_ORE } from "./belts.mjs";   // the repair price (belts.mjs keeps it for the Keeper)
import { FRAMED_MINTS, frameScript } from "./frames.mjs";   // CARD FRAMES (owner 2026-11-18): no belts on any page

const ROOT = "C:/Users/sazei/Documents/DEGEN DOJO/BULKITOR/bulkitor";
const OUT = `${ROOT}/scripts/store-deploy`;
const ZIP = "C:/Users/sazei/Downloads/degendojo-store.zip";

const run = (cmd) => execSync(cmd, { cwd: ROOT, stdio: "inherit" });

console.log("\n[1/4] Building the store…");
run(`node scripts/build-store.mjs${process.argv.includes("--nofetch") ? "" : " --index"}`);

console.log("[2/4] Assembling the deploy folder…");
// Every file below is rewritten, so a locked folder (preview server holding a
// handle on Windows) is not a reason to fail the build.
try { rmSync(OUT, { recursive: true, force: true }); } catch {}
mkdirSync(OUT, { recursive: true });
copyFileSync(`${ROOT}/scripts/store.html`, `${OUT}/index.html`);
// Strip the "Paste any Magic Eden / Tensor link — own it in ORE" search bar (not wanted on the
// store). Done here so it stays gone even if the source file gets re-saved with it.
{
  let _idx = readFileSync(`${OUT}/index.html`, "utf8");
  _idx = _idx.replace(/\s*<div class="pastebar">[\s\S]*?<\/div>\s*<div class="pastemsg"[^>]*>\s*<\/div>/, "");
  // owner 11-14: the Pagoda gets the NEW SITE menu too. Its "i" (filter) + wallet buttons keep their ids and handlers; an
  // empty hidden #topNav/#navHam stay so the page script's lookups still find them; setNavH measures the new bar.
  if (!process.argv.includes("--old-skin")) {
    const top = /<div class="top">[\s\S]*?<button class="cta" id="walletBtn" onclick="walletClick\(\)">Connect Wallet<\/button>\s*<\/div>/;
    if (!top.test(_idx)) throw new Error("store home: top bar not found for the new menu");
    _idx = _idx.replace(top, () => v2nav('<button class="navinfo" id="navInfo" onclick="toggleInfo(event)" aria-label="Info / Filter">i</button><button class="cta" id="walletBtn" onclick="walletClick()">Connect Wallet</button>', "store") +
      '<nav class="topnav" id="topNav" hidden></nav><button class="navham" id="navHam" hidden></button>');
    _idx = _idx.replace("function setNavH(){ const t=document.querySelector('.top');", "function setNavH(){ const t=document.querySelector('.v2n')||document.querySelector('.top');");
  }
  writeFileSync(`${OUT}/index.html`, _idx);
}
// The Become a Preacher page — same origin so /api/preacher is same-origin too.
copyFileSync(`${ROOT}/scripts/become-a-preacher.html`, `${OUT}/become-a-preacher.html`);
// Economy / tokenomics page. Self-contained (logo + favicon embedded, nav links absolute to degendojo.xyz).
mkdirSync(`${OUT}/economy`, { recursive: true });
copyFileSync(`${ROOT}/scripts/economy-page.html`, `${OUT}/economy/index.html`);
// owner 11-16: Rescue REMOVED (source kept in rescue-template.html); /rescue forwards to the homepage. Was: NFT rescue tool — read-only scanner for NFTs stuck in a rugged staking program. Lives on the
// STORE (not the main site) because recovery needs a wallet connection. Optional SOL/ORE/SKR tip.
// owner 11-14: the new site menu on Rescue (had none) and Economy (had its own) too — the pages' own wallet code is untouched
if (!process.argv.includes("--old-skin")) {
  const ep = `${OUT}/economy/index.html`; let eh = readFileSync(ep, "utf8");
  if (!eh.includes("data-v2n")) { eh = eh.replace(/<nav class="gsite-nav">[\s\S]*?<\/nav>/, () => v2nav("", "economy")); writeFileSync(ep, eh); }
}
// GAMES — the store IS the wallet-connected app, so Play + its games live here too (same origin →
// the wallet connection + game session carry across store/shelves/play). Hub at /play; games under
// /play/* and /dojo-flip/. Games reference /dojo-credits.js /dojo-scores.js /dojo-wallet.js /wallet-picker.js.
mkdirSync(`${OUT}/play/cluck-fu`, { recursive: true });
mkdirSync(`${OUT}/play/teto-wars`, { recursive: true });
mkdirSync(`${OUT}/dojo-flip`, { recursive: true });
copyFileSync(`${ROOT}/scripts/store-play-hub.html`, `${OUT}/play/index.html`);
copyFileSync(`${ROOT}/scripts/dojo-flip.html`, `${OUT}/dojo-flip/index.html`);
copyFileSync(`${ROOT}/scripts/chicken-game-mockup.html`, `${OUT}/play/cluck-fu/index.html`);
copyFileSync(`${ROOT}/scripts/teto-wars-game.html`, `${OUT}/play/teto-wars/index.html`);
mkdirSync(`${OUT}/play/degen-duel`, { recursive: true });
copyFileSync(`${ROOT}/scripts/dojo-duel.html`, `${OUT}/play/degen-duel/index.html`);   // standalone Degen Duel (4th game)
mkdirSync(`${OUT}/play/cock-brawl`, { recursive: true });
copyFileSync(`${ROOT}/scripts/cock-brawl.html`, `${OUT}/play/cock-brawl/index.html`);   // 5th game — kept IN the store so its nav is the store nav, not the public site's
for (const f of ["dojo-credits.js", "dojo-scores.js", "dojo-wallet.js", "teto.png", "teto-board.jpg", "dd-logo.png"])
  copyFileSync(`${ROOT}/scripts/${f}`, `${OUT}/${f}`);
// Coins page — buy game coins (ORE/SKR/SOL), server-credited; the hub + games read the balance.
mkdirSync(`${OUT}/credits`, { recursive: true });
copyFileSync(`${ROOT}/scripts/dojo-credits.html`, `${OUT}/credits/index.html`);
mkdirSync(`${OUT}/pot`, { recursive: true });
copyFileSync(`${ROOT}/scripts/weekly-pot.html`, `${OUT}/pot/index.html`);   // transparent weekly Dojo Pot
// The games ship with the MAIN-SITE nav (Lore/Traits/Framed/ORE…). Inside the store that's the
// wrong menu, so swap in the STORE nav (same .flips-nav styling) for the store's copies only.
// Self-contained (inline-styled) so ALL games get the IDENTICAL store nav regardless of each
// game's own .flips-nav / .gsite-nav CSS — fixes both the "wrong menu" and the "font changes
// between games" issues. Matches whichever nav class the game shipped with.
// ── THE canonical top menu — identical on every store page + game. Same DD logo + "DEGEN DOJO"
//    with a per-page sublabel below it, and the same pills (the current section highlighted). Only
//    `sub` + `active` change per page. `extra` appends a right-side element (wallet button / coins). ──
const navPill = (href, label, on) =>
  `<a href="${href}" style="font-family:'Cinzel',serif;font-size:11px;font-weight:700;letter-spacing:.08em;border-radius:8px;padding:9px 14px;text-decoration:none;white-space:nowrap;${on ? "color:#e8b84b;border:1px solid rgba(201,151,58,.6);background:rgba(201,151,58,.14);" : "color:#efe6d2;border:1px solid rgba(201,151,58,.32);"}">${label}</a>`;
// Responsive: desktop shows the pills inline (unchanged); ≤640px collapses them behind a ☰
// hamburger (dropdown), matching the store home. One <style> block + classes; the toggle is a
// self-contained inline handler (no globals).
const ddNavCss =
  `<style>.dn-ham{display:none}.dn-connect{display:none}.dn-home{display:none}.dn-extra{margin-left:auto;display:flex;align-items:center;gap:10px;flex-wrap:wrap;}` +
  `@media(max-width:640px){` +
  `.dn-bar{gap:10px!important;padding:10px 14px!important;}.dn-extra{display:none!important;}.dn-connect{display:block!important;}.dn-home{display:block!important;}` +
  `.dn-ham{display:flex!important;align-items:center;justify-content:center;width:44px;height:44px;border-radius:10px;cursor:pointer;background:rgba(201,151,58,.12);border:1px solid rgba(201,151,58,.45);color:#e8b84b;font-size:22px;line-height:1;margin-left:auto;flex:0 0 auto;}` +
  `.dn-links{position:absolute!important;top:calc(100% - 2px);right:10px;min-width:214px;flex-direction:column!important;align-items:stretch;gap:5px!important;background:rgba(12,10,18,.98);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border:1px solid rgba(201,151,58,.4);border-radius:12px;padding:9px;box-shadow:0 16px 36px rgba(0,0,0,.6);display:none!important;z-index:80;}` +
  `.dn-links.dn-open{display:flex!important;}` +
  `.dn-links a{text-align:left;font-size:13px!important;padding:11px 13px!important;}}` +
  `</style>`;
// owner 11-14: every store page gets the NEW SITE menu (dd-v2nav.mjs: logo · Playing Cards · Stat Game · LAB ▾ · wallet · Order).
// `sub` (the old per-page sublabel) is no longer shown; `active` marks the page in the LAB fold-out. --old-skin keeps the old bar.
const ddNavOld = (sub, active, extra = "") =>
  ddNavCss +
  `<div class="dn-bar" style="position:sticky;top:0;z-index:72;background:rgba(10,10,15,.94);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);border-bottom:1px solid rgba(201,151,58,.18);display:flex;align-items:center;gap:16px;padding:11px 20px;flex-wrap:wrap;font-family:'Cinzel',serif;">` +
  `<a href="https://degendojo.xyz/" title="Degen Dojo home" style="display:flex;align-items:center;gap:11px;text-decoration:none;color:#efe6d2;"><img src="/dd-mark.jpg" alt="Degen Dojo" style="width:40px;height:40px;border-radius:9px;object-fit:cover;display:block;box-shadow:0 0 0 1px rgba(201,151,58,.35);" onerror="this.style.display='none'"/>` +
  `<div style="text-align:left;"><b style="font-family:'Cinzel',serif;font-size:15px;letter-spacing:.16em;display:block;color:#efe6d2;">DEGEN DOJO</b><small style="font-family:'Cinzel',serif;font-size:9px;letter-spacing:.26em;color:#a99a7e;">${sub}</small></div></a>` +
  `<nav class="dn-links" style="display:flex;gap:8px;flex-wrap:wrap;"><a href="https://degendojo.xyz/" class="dn-home" style="font-family:'Cinzel',serif;font-size:11px;font-weight:700;letter-spacing:.08em;border-radius:8px;padding:9px 14px;text-decoration:none;white-space:nowrap;color:#efe6d2;border:1px solid rgba(201,151,58,.32);">⛩ Home</a><a href="#" class="dn-connect" onclick="var b=this.closest('.dn-bar').querySelector('.dn-extra button');if(b)b.click();return false;" style="font-family:'Cinzel',serif;font-size:11px;font-weight:700;letter-spacing:.08em;border-radius:8px;padding:9px 14px;text-decoration:none;white-space:nowrap;color:#e8b84b;border:1px solid rgba(201,151,58,.5);background:rgba(201,151,58,.12);">🔑 Connect</a>${navPill("/", "🏯 Pagoda", active === "store")}${navPill("/market", "🛒 Market", active === "market")}${navPill("/list", "🏷 List", active === "list")}${navPill("/jpeg-dojo/", "🖼 JPEG Dojo", active === "jpeg-dojo")}${navPill("/play", "▶ Play", active === "play")}${navPill("/mine", "⛏ Mine", active === "mine")}${navPill("/sweep", "💰 Claim", active === "sweep")}${navPill("/launch", "🚀 Launch", active === "launch")}${navPill("/pot", "🏆 Pot", active === "pot")}${navPill("/become-a-preacher", "📣 Preacher", active === "preacher")}</nav><span class="dn-extra">${extra}</span>` +
  `<button class="dn-ham" type="button" aria-label="Menu" onclick="var n=this.closest('.dn-bar').querySelector('.dn-links');if(n)n.classList.toggle('dn-open');">☰</button>` +
  `</div>`;   // Market = browse/buy any collection; Launch = mining-drip launchpad (preview); List = sell your Degen
const ddNav = (sub, active, extra = "") => (process.argv.includes("--old-skin") ? ddNavOld(sub, active, extra) : v2nav(extra, active));
const walletBtnHtml = `<button id="dojoNavWallet" style="font-family:'Cinzel',serif;font-size:11px;font-weight:700;letter-spacing:.05em;color:#0a0814;background:linear-gradient(135deg,#c8962a,#8b6018);border:none;padding:9px 16px;border-radius:8px;cursor:pointer;white-space:nowrap;margin-left:auto;">Connect wallet</button>`;
const storeGameNav = ddNav("PLAY", "play", walletBtnHtml);
// The Play hub's own header (coin badge + "Buy coins" + wallet) is wiped by the nav swap below,
// so re-add a coins group as the nav's right-hand extra: balance readout + a Buy-coins button
// (links to /credits) + the shared wallet button. The button has no data-dc-credits, so it shows
// even in demo mode; the badge number fills in when the local economy is on.
const playNavExtra =
  `<span style="margin-left:auto;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">` +
  `<span style="font-family:'Teko',sans-serif;font-size:16px;color:#e8b84b;padding:6px 12px;border:1px solid rgba(201,151,58,.3);border-radius:9px;">🪙 <b data-dc-credits>0</b> coins</span>` +
  `<a href="/credits" style="color:#e8b84b;font-family:'Cinzel',serif;font-size:11px;font-weight:700;letter-spacing:.06em;padding:9px 14px;border:1px solid #c9973a;border-radius:8px;text-decoration:none;white-space:nowrap;">＋ Buy coins</a>` +
  walletBtnHtml.replace("margin-left:auto;", "") +
  `</span>`;
// Wire the nav wallet button through the shared picker. autoConnect shares ONE session across every
// page (connect once → connected everywhere). Disconnected = gold; connected = subtle pill (matches
// the store home). Sets window.DOJO_WALLET for the games' economy.
const walletWire = `<script src="/dojo-credits.js"></script><script src="/dojo-wallet.js"></script><script src="/dojo-profile.js"></script><script src="/mwa.js"></script><script src="/wallet-picker.js"></script><script>/*navwallet-wire*/(function(){var b=document.getElementById('dojoNavWallet');if(!b)return;var A=null,sh=function(p){return p.slice(0,4)+'\\u2026'+p.slice(-4);};var G="font-family:'Cinzel',serif;font-size:11px;font-weight:700;letter-spacing:.05em;color:#0a0814;background:linear-gradient(135deg,#c8962a,#8b6018);border:none;padding:9px 16px;border-radius:8px;cursor:pointer;white-space:nowrap;margin-left:auto;",C="font-family:'Cinzel',serif;font-size:11px;font-weight:700;letter-spacing:.05em;color:#e8b84b;background:rgba(201,151,58,.12);border:1px solid rgba(201,151,58,.5);padding:9px 14px;border-radius:8px;cursor:pointer;white-space:nowrap;margin-left:auto;";function set(a){A=a;window.DOJO_WALLET=a||null;window.dispatchEvent(new Event('dojo-wallet-change'));if(a){b.textContent='\\u25ce '+sh(a.pubkey);b.setAttribute('style',C);}else{b.textContent='Connect wallet';b.setAttribute('style',G);}document.querySelectorAll('.dn-connect').forEach(function(x){x.textContent=a?'\\u25ce '+sh(a.pubkey):'\\ud83d\\udd11 Connect';});}window.dojoNavSetWallet=set;b.onclick=function(){if(A){var dc=function(){try{A.disconnect&&A.disconnect();}catch(e){}set(null);};if(window.DojoProfile)DojoProfile.menu(b,A.pubkey,dc);else dc();return;}if(window.DojoWalletPicker)DojoWalletPicker.pick().then(set).catch(function(){});};if(window.DojoWalletPicker&&DojoWalletPicker.autoConnect)DojoWalletPicker.autoConnect().then(function(a){if(a&&!A)set(a);});})();</script>`;
for (const gf of ["dojo-flip/index.html", "play/cluck-fu/index.html", "play/teto-wars/index.html", "play/degen-duel/index.html", "play/cock-brawl/index.html"]) {
  const gp = `${OUT}/${gf}`;
  let gh = readFileSync(gp, "utf8");
  gh = gh.replace(/<nav class="(?:flips-nav|gsite-nav)">[\s\S]*?<\/nav>/, storeGameNav);
  // The store IS the coin app: every game here is PAID from the SERVER coin ledger — a play
  // signs in (once, 12h) and /api/play debits the coin + verifies the outcome (DojoWallet.begin).
  // Set BEFORE any game script runs. Main-site copies stay free demos (no flag).
  if (!gh.includes("DOJO_SERVER_ECON=1")) gh = gh.replace(/<head(\s[^>]*)?>/i, (m) => m + "\n<script>window.DOJO_SERVER_ECON=1;</script>");
  // A consistent wallet button in the nav on every game (connect / ◎ shortPk), shared session.
  if (!gh.includes("navwallet-wire")) gh = gh.replace(/<\/body>/i, walletWire + "</body>");
  writeFileSync(gp, gh);
}
// Solana web3.js, self-hosted so checkout has no third-party runtime dependency.
copyFileSync(`${ROOT}/scripts/site-assets/web3.js`, `${OUT}/web3.js`);
copyFileSync(`${ROOT}/scripts/site-assets/buffer.js`, `${OUT}/buffer.js`);
copyFileSync(`${ROOT}/scripts/site-assets/dd-mark.jpg`, `${OUT}/dd-mark.jpg`);   // brand logo
copyFileSync(`${ROOT}/scripts/site-assets/demon-mark.png`, `${OUT}/demon-mark.png`);   // Demon Dojo case crest (collection image)
copyFileSync(`${ROOT}/scripts/site-assets/teto-mark.png`, `${OUT}/teto-mark.png`);     // TETO case crest (the coin)
// Same-origin RPC proxy, so the page never carries a keyed endpoint.
mkdirSync(`${OUT}/netlify/functions`, { recursive: true });
copyFileSync(`${ROOT}/scripts/store-fn-rpc.mjs`, `${OUT}/netlify/functions/rpc.mjs`);
// Preacher referral ledger (writes to Netlify Blobs; @netlify/blobs is provided
// by the Netlify functions runtime, no install needed). Needs env ATTR_ADMIN_KEY.
copyFileSync(`${ROOT}/scripts/store-fn-attr.mjs`, `${OUT}/netlify/functions/attr.mjs`);
// Preacher identity + dashboard (claim code, stats). Needs env ATTR_ADMIN_KEY + DAS SOLANA_RPC.
copyFileSync(`${ROOT}/scripts/store-fn-preacher.mjs`, `${OUT}/netlify/functions/preacher.mjs`);
// Per-mint SEO pages, rendered on first visit + edge-cached. The function imports
// the pure renderer and the DD rarity table, so both are co-located for bundling.
copyFileSync(`${ROOT}/scripts/store-fn-nft.mjs`, `${OUT}/netlify/functions/nft.mjs`);
copyFileSync(`${ROOT}/scripts/seo-nft.mjs`, `${OUT}/netlify/functions/seo-nft.mjs`);
copyFileSync(`${ROOT}/scripts/csp.mjs`, `${OUT}/netlify/functions/csp.mjs`);   // /nft/<mint> sends the same CSP (_headers doesn't reach functions)
copyFileSync(`${ROOT}/scripts/dd-trait-rarity.json`, `${OUT}/netlify/functions/dd-trait-rarity.json`);
// Cross-collection browse: live collection search + a collection's live listings.
copyFileSync(`${ROOT}/scripts/store-fn-collection.mjs`, `${OUT}/netlify/functions/collection.mjs`);
copyFileSync(`${ROOT}/scripts/store-fn-search.mjs`, `${OUT}/netlify/functions/search.mjs`);
// Top ~100 collections by weekly volume (ME stats leaderboard) — powers the shelf hall.
copyFileSync(`${ROOT}/scripts/store-fn-topcollections.mjs`, `${OUT}/netlify/functions/topcollections.mjs`);
// Coin economy: record purchases + the admin dashboard aggregation. Needs env ADMIN_KEY.
copyFileSync(`${ROOT}/scripts/store-fn-coinbuy.mjs`, `${OUT}/netlify/functions/coinbuy.mjs`);
// LIVE Magic Eden listings per collection — the shelves fetch this so they show only
// real, currently-buyable NFTs. Standard NFTs buy via our own engine now; once the ME key is
// activated set ME_BUY_ACTIVE=1 and pNFT/Core buy via ME too. Needs MAGICEDEN_API_KEY (+ SOLANA_RPC).
copyFileSync(`${ROOT}/scripts/store-fn-listings.mjs`, `${OUT}/netlify/functions/listings.mjs`);
copyFileSync(`${ROOT}/scripts/store-fn-admin.mjs`, `${OUT}/netlify/functions/admin.mjs`);
// Payment verification (on-chain) + provably-fair weekly draw. Need ADMIN_KEY + SOLANA_RPC.
copyFileSync(`${ROOT}/scripts/store-fn-verify.mjs`, `${OUT}/netlify/functions/verify.mjs`);
// Auto-verify on a 1-minute cron so coins credit without anyone hitting /api/verify by hand.
copyFileSync(`${ROOT}/scripts/store-fn-verify-cron.mjs`, `${OUT}/netlify/functions/verify-cron.mjs`);
// Shared verification core — coins are derived from the VERIFIED on-chain USD via the
// server pack table (client's claimed amount ignored). Imported by BOTH verify fns.
copyFileSync(`${ROOT}/scripts/store-verify-core.mjs`, `${OUT}/netlify/functions/store-verify-core.mjs`);
// Shared Dojo Pot ledger — verify-core adds each purchase's pot share; draw reads/resets it.
copyFileSync(`${ROOT}/scripts/store-pot-core.mjs`, `${OUT}/netlify/functions/store-pot-core.mjs`);
copyFileSync(`${ROOT}/scripts/store-cas-core.mjs`, `${OUT}/netlify/functions/store-cas-core.mjs`);   // atomic (compare-and-swap) ledger writes
// Rate limits (audit DD-04). Two layers:
//  • Netlify platform rules (global per IP+domain; the plan allows only 2 code-defined rules per site on
//    Free/Personal, 5 on Pro): /api/rpc 300/min, /api/collection 90/min — declared in each function's config.
//  • store-ratelimit-core.mjs, an in-memory per-IP window in EVERY public function (per warm instance):
//    rpc 240 · nft 120 · collection/search/topcollections/listings/tensor-listings/resolve/dd-listings/miner/play/wizard 60
//    · preacher/draw/payouts 30 · attr/coinbuy/mebuy/tensorbuy/dd-cosign/dd-royalty/miner-requests 20
//    · admin/verify/launch-apply 10 (per minute). Crons are not limited. On Pro, spend the 3 extra platform
//    rules on /api/dd-cosign, /api/mebuy and /api/play.
copyFileSync(`${ROOT}/scripts/store-ratelimit-core.mjs`, `${OUT}/netlify/functions/store-ratelimit-core.mjs`);
copyFileSync(`${ROOT}/scripts/store-preacher-core.mjs`, `${OUT}/netlify/functions/store-preacher-core.mjs`);   // shared preacher maths (dashboard + payouts)
copyFileSync(`${ROOT}/scripts/store-ref-core.mjs`, `${OUT}/netlify/functions/store-ref-core.mjs`);   // signed "ddref:" memo → preacher referral
copyFileSync(`${ROOT}/scripts/store-min-core.mjs`, `${OUT}/netlify/functions/store-min-core.mjs`);
copyFileSync(`${ROOT}/scripts/store-genuine-core.mjs`, `${OUT}/netlify/functions/store-genuine-core.mjs`);   // genuine vs look-alike Degens (one rule everywhere)   // 1.5 SOL listing floor (dd-listings + dd-cosign)
// (/api/ticket — the old unauthenticated ticket POST — is retired: security review LOW-3. Tickets come only from /api/play.)
copyFileSync(`${ROOT}/scripts/store-fn-draw.mjs`, `${OUT}/netlify/functions/draw.mjs`);
// Weekly payout: the cron commits + draws + plans + notifies; /api/payouts backs the owner's /payouts
// page (ONE wallet-signed "Pay" click — no key on the server). Shared cores ride along.
copyFileSync(`${ROOT}/scripts/store-draw-core.mjs`, `${OUT}/netlify/functions/store-draw-core.mjs`);     // commit/draw/verify (draw + payouts)
copyFileSync(`${ROOT}/scripts/store-payout-core.mjs`, `${OUT}/netlify/functions/store-payout-core.mjs`); // plan + fraud checks + paid verification
copyFileSync(`${ROOT}/scripts/store-notify.mjs`, `${OUT}/netlify/functions/store-notify.mjs`);           // Telegram / Discord (no-op if unset)
copyFileSync(`${ROOT}/scripts/store-fn-payout-cron.mjs`, `${OUT}/netlify/functions/payout-cron.mjs`);    // every 10 min: weekly commit → draw → plan → notify
copyFileSync(`${ROOT}/scripts/store-fn-payouts.mjs`, `${OUT}/netlify/functions/payouts.mjs`);            // /api/payouts (ADMIN_KEY)
copyFileSync(`${ROOT}/scripts/store-raffle-core.mjs`, `${OUT}/netlify/functions/store-raffle-core.mjs`);  // Burn Raffle: tickets from burns, pot, weekly draw
copyFileSync(`${ROOT}/scripts/store-fn-raffle.mjs`, `${OUT}/netlify/functions/raffle.mjs`);              // /api/raffle — status, burn reports, draw records
// Anti-cheat backbone: wallet sign-in + server-authoritative play lifecycle.
// Coins live server-side (credited only by verify.mjs on a confirmed purchase);
// tickets are minted only by play.mjs after it recomputes the outcome itself.
copyFileSync(`${ROOT}/scripts/store-fn-auth.mjs`, `${OUT}/netlify/functions/auth.mjs`);
// Dojo Keeper money backend: royalties (88/12), repairs (0.05 ORE), burn claims (stORE) — store-keeper-core.mjs
copyFileSync(`${ROOT}/scripts/store-keeper-core.mjs`, `${OUT}/netlify/functions/store-keeper-core.mjs`);
copyFileSync(`${ROOT}/scripts/belts.mjs`, `${OUT}/netlify/functions/belts.mjs`);   // store-keeper-core imports it (the repair price + the old Belt names it still reads)
copyFileSync(`${ROOT}/scripts/store-fn-vault.mjs`, `${OUT}/netlify/functions/vault.mjs`);         // /api/vault
copyFileSync(`${ROOT}/scripts/store-fn-repair.mjs`, `${OUT}/netlify/functions/repair.mjs`);       // /api/repair
// JPEG DOJO (2026-11-05): /api/jpeg + its rules + the server price list; the wall data + hero art for /jpeg-dojo/
// (run node scripts/build-jpeg-dojo.mjs --live first: it writes jpeg-dojo.json + jpeg-pool.json from the claim pool)
copyFileSync(`${ROOT}/scripts/store-fn-jpeg.mjs`, `${OUT}/netlify/functions/jpeg.mjs`);
copyFileSync(`${ROOT}/scripts/store-jpeg-core.mjs`, `${OUT}/netlify/functions/store-jpeg-core.mjs`);
copyFileSync(`${ROOT}/scripts/frames.mjs`, `${OUT}/netlify/functions/frames.mjs`);   // store-jpeg-core: card vs plain art (11-19)
copyFileSync(`${ROOT}/scripts/html-safe.mjs`, `${OUT}/netlify/functions/html-safe.mjs`);   // frames.mjs imports it
copyFileSync(`${ROOT}/scripts/card-420.mjs`, `${OUT}/netlify/functions/card-420.mjs`);   // 11-30: frames.mjs imports the 420 card set
copyFileSync(`${ROOT}/scripts/jpeg-pool.json`, `${OUT}/netlify/functions/jpeg-pool.json`);
copyFileSync(`${ROOT}/scripts/jpeg-dojo.json`, `${OUT}/jpeg-dojo.json`);
// /market's JPEG DOJO case (2026-11-05): the 400 cheapest designs, light fields only (the full wall is 1.4 MB)
{ const wall = JSON.parse(readFileSync(`${ROOT}/scripts/jpeg-dojo.json`, "utf8"));
  const items = [...wall].sort((a, b) => a.p - b.p || a.r - b.r).slice(0, 400).map(({ id, n, p, k, no }) => ({ id, n, p, k, no }));
  writeFileSync(`${OUT}/jpeg-market.json`, JSON.stringify({ total: wall.length, items })); }
copyFileSync(`${ROOT}/scripts/site-assets/jpeg-dojo-logo.png`, `${OUT}/jpeg-dojo-logo.png`);
// (the gate photo hero was dropped 2026-11-05 — the page shows the JPEG DOJO logo on beige instead)
copyFileSync(`${ROOT}/scripts/store-fn-burnclaim.mjs`, `${OUT}/netlify/functions/burnclaim.mjs`); // /api/burnclaim
copyFileSync(`${ROOT}/scripts/store-helius-core.mjs`, `${OUT}/netlify/functions/store-helius-core.mjs`);   // Helius batch history (keeper + reserve)
copyFileSync(`${ROOT}/scripts/store-fn-reserve.mjs`, `${OUT}/netlify/functions/reserve.mjs`);   // /api/reserve — last-7-days inflow by source for the Reserve page
// Shared auth primitives (SESSION_SECRET tokens, fail-closed; constant-time admin-key checks) — imported by
// auth/play and the admin-gated functions. Not a function itself (no default export / config).
copyFileSync(`${ROOT}/scripts/store-session-core.mjs`, `${OUT}/netlify/functions/store-session-core.mjs`);
copyFileSync(`${ROOT}/scripts/store-fn-mebuy.mjs`, `${OUT}/netlify/functions/mebuy.mjs`);   // Magic Eden universal buy builder (/api/mebuy)
copyFileSync(`${ROOT}/scripts/store-fn-tensorbuy.mjs`, `${OUT}/netlify/functions/tensorbuy.mjs`);   // Tensor aggregator buy builder — buys ME AMM pools too (/api/tensorbuy)
copyFileSync(`${ROOT}/scripts/store-fn-floors.mjs`, `${OUT}/netlify/functions/floors.mjs`);   // collection floors for the burn lists (/api/floors)
copyFileSync(`${ROOT}/scripts/store-fn-wizard.mjs`, `${OUT}/netlify/functions/wizard.mjs`);
// The Degen Dojo fee on the Get ORE swap (owner 2026-11-16, scripts/JUPITER-FEES-SETUP.md): /api/jup-config (public: on/off + bps +
// referral account, from Netlify env) and /api/jup-fees (PRIVATE, JUP_ADMIN_PASSWORD) behind the /jup-fees page.
copyFileSync(`${ROOT}/scripts/store-fn-jupconfig.mjs`, `${OUT}/netlify/functions/jupconfig.mjs`);
copyFileSync(`${ROOT}/scripts/store-fn-jupfees.mjs`, `${OUT}/netlify/functions/jupfees.mjs`);
// Hidden visit counter (owner 2026-11-28): /api/v (beacon from dd-v.js on every page) + /api/visits (PRIVATE, VISITS_PASSWORD or ADMIN_KEY) behind /visits
copyFileSync(`${ROOT}/scripts/store-fn-visits.mjs`, `${OUT}/netlify/functions/visits.mjs`);
copyFileSync(`${ROOT}/scripts/store-fn-oresim.mjs`, `${OUT}/netlify/functions/oresim.mjs`);   // /mine/sim paper-SOL leaderboard (/api/oresim): names, server-held paper wallets, settled on real rounds   // live market numbers + ore.party parties for /orewizard and /oreparties (/api/wizard)
// ORE Solos (2026-11-22): the cron keeps each day's solo winners from ORE's API in Blobs, /api/solos reads them for /oresolos/
copyFileSync(`${ROOT}/scripts/store-solos-core.mjs`, `${OUT}/netlify/functions/store-solos-core.mjs`);
copyFileSync(`${ROOT}/scripts/store-ore-mask.mjs`, `${OUT}/netlify/functions/store-ore-mask.mjs`);   // solo/split tiles per round (owner 11-22: winners' setup)
copyFileSync(`${ROOT}/scripts/store-ore-life.mjs`, `${OUT}/netlify/functions/store-ore-life.mjs`);   // owner 11-27: a miner's totals since day one (their ORE miner account)
copyFileSync(`${ROOT}/scripts/store-ore-apr.mjs`, `${OUT}/netlify/functions/store-ore-apr.mjs`);   // owner 11-27: live refining APR (Treasury readings)
copyFileSync(`${ROOT}/scripts/store-fn-solos-cron.mjs`, `${OUT}/netlify/functions/solos-cron.mjs`);   // every 2 min (11-29)
copyFileSync(`${ROOT}/scripts/store-fn-solos.mjs`, `${OUT}/netlify/functions/solos.mjs`);             // /api/solos
// owner 12-10 DOJO PASS: 0.1 ORE / 30 days for the ORE DOJO tools (/api/pass), checked by /api/solos, /api/wizard?miner= and /api/stats-hist
copyFileSync(`${ROOT}/scripts/store-pass-core.mjs`, `${OUT}/netlify/functions/store-pass-core.mjs`);
copyFileSync(`${ROOT}/scripts/store-fn-pass.mjs`, `${OUT}/netlify/functions/pass.mjs`);
copyFileSync(`${ROOT}/scripts/store-fn-stats-hist.mjs`, `${OUT}/netlify/functions/stats-hist.mjs`);
copyFileSync(`${ROOT}/scripts/store-fn-world.mjs`, `${OUT}/netlify/functions/world.mjs`);             // owner 12-08 OREWORLD: /api/world/* pilots, points, ranks
copyFileSync(`${ROOT}/scripts/store-fn-solos-page.mjs`, `${OUT}/netlify/functions/solos-page.mjs`);
copyFileSync(`${ROOT}/scripts/store-fn-miner-og.mjs`, `${OUT}/netlify/functions/miner-og.mjs`);   // owner 11-27: /og/miner/<wallet>.png, the miner card as the link-preview picture
copyFileSync(`${ROOT}/scripts/store-miner-card.mjs`, `${OUT}/netlify/functions/store-miner-card.mjs`);   // /stats/<name>: the page with that miner's name in the link preview (11-22; /oresolos → /stats 11-26)
copyFileSync(`${ROOT}/scripts/store-fn-dd-listings.mjs`, `${OUT}/netlify/functions/dd-listings.mjs`);   // DD ORE/SKR/USDC AuctionHouse listing index (/api/dd-listings)
copyFileSync(`${ROOT}/scripts/store-fn-dd-cosign.mjs`, `${OUT}/netlify/functions/dd-cosign.mjs`);   // pNFT buy cosigner (/api/dd-cosign) — holds COSIGNER_SECRET
copyFileSync(`${ROOT}/scripts/store-fn-dd-royalty.mjs`, `${OUT}/netlify/functions/dd-royalty.mjs`);
copyFileSync(`${ROOT}/scripts/store-fn-launch-apply.mjs`, `${OUT}/netlify/functions/launch-apply.mjs`);   // /api/launch-apply — launchpad application intake
// Branded miners: paid signups (ORE fee verified on-chain) + the public config each /m/<slug> loads.
// Need ADMIN_KEY + SOLANA_RPC; optional OPERATOR_WALLET (default store treasury) + SETUP_FEE_ORE.
copyFileSync(`${ROOT}/scripts/store-fn-miner-requests.mjs`, `${OUT}/netlify/functions/miner-requests.mjs`);   // /api/miner-requests
copyFileSync(`${ROOT}/scripts/store-miner-core.mjs`, `${OUT}/netlify/functions/store-miner-core.mjs`);   // pure payment/slug checks, imported by miner-requests
copyFileSync(`${ROOT}/scripts/store-fn-miner.mjs`, `${OUT}/netlify/functions/miner.mjs`);   // /api/miner?slug= — hosted miner config
copyFileSync(`${ROOT}/scripts/store-fn-miner-page.mjs`, `${OUT}/netlify/functions/miner-page.mjs`);   // /m/<slug> — the one page other sites may frame
copyFileSync(`${ROOT}/scripts/store-fn-resolve.mjs`, `${OUT}/netlify/functions/resolve.mjs`);   // /api/resolve — find a live listing for a pasted/clicked mint
copyFileSync(`${ROOT}/scripts/store-fn-tensor-listings.mjs`, `${OUT}/netlify/functions/tensor-listings.mjs`);   // live Tensor book for the tower (/api/tensor-listings)
copyFileSync(`${ROOT}/scripts/store-tensor-core.mjs`, `${OUT}/netlify/functions/store-tensor-core.mjs`);   // shared Tensor book (tower + the market's Dojo cases)
copyFileSync(`${ROOT}/scripts/store-royalty-core.mjs`, `${OUT}/netlify/functions/store-royalty-core.mjs`);   // MARKETPLACES list (keeper + reserve); its royalty→Pot sweep is retired
// royalty-cron RETIRED 2026-10-23 (royalties no longer feed the Pot; the Keeper core handles them) — not shipped any more,
// so the next deploy removes the every-minute scheduled function.
copyFileSync(`${ROOT}/scripts/store-fn-play.mjs`, `${OUT}/netlify/functions/play.mjs`);
// Shared Dojo Flip engine + card pool — bundled WITH play.mjs (server verifies the
// winner) and also served at root so the browser animates the identical game.
copyFileSync(`${ROOT}/scripts/dojo-flip-engine.mjs`, `${OUT}/netlify/functions/dojo-flip-engine.mjs`);
copyFileSync(`${ROOT}/scripts/flip-pool.mjs`, `${OUT}/netlify/functions/flip-pool.mjs`);
copyFileSync(`${ROOT}/scripts/dojo-duel-engine.mjs`, `${OUT}/netlify/functions/dojo-duel-engine.mjs`);
copyFileSync(`${ROOT}/scripts/duel-pool.mjs`, `${OUT}/netlify/functions/duel-pool.mjs`);
// Public verification page for the weekly draw.
copyFileSync(`${ROOT}/scripts/dojo-draw.html`, `${OUT}/draw.html`);
copyFileSync(`${ROOT}/scripts/dojo-admin.html`, `${OUT}/admin.html`);
copyFileSync(`${ROOT}/scripts/miner-admin.html`, `${OUT}/miner-admin.html`);   // /miner-admin — approve/reject branded-miner requests (key kept in sessionStorage)
copyFileSync(`${ROOT}/scripts/preacher-admin.html`, `${OUT}/preacher-admin.html`);   // /preacher-admin — who each preacher brought in + what's owed (ATTR_ADMIN_KEY)
copyFileSync(`${ROOT}/scripts/visits.html`, `${OUT}/visits.html`);   // /visits — the hidden visit counter (views, unique visitors, sources, wallets, txs)
copyFileSync(`${ROOT}/scripts/jup-fees.html`, `${OUT}/jup-fees.html`);   // /jup-fees — Get ORE swap fees per day per coin (JUP_ADMIN_PASSWORD, kept in the tab only)
copyFileSync(`${ROOT}/scripts/payouts.html`, `${OUT}/payouts.html`);   // /payouts — weekly winners + preachers, ONE wallet-signed Pay (ADMIN_KEY in sessionStorage)
copyFileSync(`${ROOT}/scripts/payout-tx.js`, `${OUT}/payout-tx.js`);   // its tx builder (Jupiter swap + SPL transfers, packed ≤1232B)
copyFileSync(`${ROOT}/scripts/dojo-credits.html`, `${OUT}/credits.html`);
// Force the coin-buy page onto the same-origin /api/rpc proxy — never a public/keyed RPC
// (public mainnet-beta 403s; the proxy uses our Helius with the key held server-side).
{ let _c = readFileSync(`${OUT}/credits.html`, "utf8");
  _c = _c.replace(/const RPC = '[^']*';/, "const RPC = location.origin + '/api/rpc';");
  writeFileSync(`${OUT}/credits.html`, _c); }
// Shelves RETIRED — the "buy any top collection in ORE" aggregation was broken by Magic Eden's
// pool cosigner lock (most listings are un-buyable MMM pools; showing only the buyable ones
// misrepresents the floor). Replaced by a DD-native ORE/SKR marketplace for the Degen collection.
// (build-shelves-standalone.mjs + shelves-100.html kept in the repo but no longer deployed.)

// ── The games + shared economy client, co-located with /api so sign-in, coins and
// the verified play loop are all same-origin (one Netlify Blobs ledger). ──
copyFileSync(`${ROOT}/scripts/dojo-scores.js`, `${OUT}/dojo-scores.js`);
copyFileSync(`${ROOT}/scripts/dojo-credits.js`, `${OUT}/dojo-credits.js`);
copyFileSync(`${ROOT}/scripts/dojo-profile.js`, `${OUT}/dojo-profile.js`);   // connected-wallet menu + profile card
copyFileSync(`${ROOT}/scripts/dojo-wallet.js`, `${OUT}/dojo-wallet.js`);
// Wallet Standard picker (official icons: Phantom / Solflare / Backpack / Jupiter). Used by
// the coin-buy page (credits.html) and the games (via dojo-wallet.js).
copyFileSync(`${ROOT}/scripts/wallet-picker.js`, `${OUT}/wallet-picker.js`);
copyFileSync(`${ROOT}/scripts/mwa.js`, `${OUT}/mwa.js`);   // Solana Mobile Wallet Adapter (Seeker/Saga native connect)
copyFileSync(`${ROOT}/scripts/dojo-buy.js`, `${OUT}/dojo-buy.js`);   // shared inline "buy any NFT in ORE/SKR/SOL" engine for shelves
// DD AuctionHouse client (list/buy/cancel pNFTs in ORE/SKR/USDC) — bake in the buy lookup-table address.
{
  let ah = readFileSync(`${ROOT}/scripts/dojo-ah.js`, "utf8");
  let alt = "", auth = "";
  try { alt = JSON.parse(readFileSync(`${ROOT}/scripts/dd-alt.json`, "utf8")).address || ""; } catch {}
  try { auth = JSON.parse(readFileSync(`${ROOT}/scripts/dd-authority.json`, "utf8")).authority || ""; } catch {}
  ah = ah.replace("__DD_ALT_TABLE__", alt);
  if (auth) ah = ah.replace("__DD_AUTHORITY__", auth);
  writeFileSync(`${OUT}/dojo-ah.js`, ah);
  copyFileSync(`${ROOT}/scripts/dojo-swap.js`, `${OUT}/dojo-swap.js`);   // "Get ORE" swap (SOL/USDC → ORE via Jupiter, checked before signing)
  console.log(alt ? `  buy lookup-table baked in: ${alt}` : "  ⚠ no scripts/dd-alt.json — buy stays disabled until you run create-lookup-table.mjs");
  console.log(auth ? `  house authority (cosigner) baked in: ${auth}` : "  · house authority: ED3GMC (default — run set-ah-authority.mjs to switch to the cosigner)");
}
mkdirSync(`${OUT}/list`, { recursive: true });
copyFileSync(`${ROOT}/scripts/dd-list.html`, `${OUT}/list/index.html`);   // the ORE/SKR/USDC "List a Degen" page → /list
copyFileSync(`${ROOT}/scripts/dojo-flip-engine.mjs`, `${OUT}/dojo-flip-engine.mjs`);   // client loads it as a module
copyFileSync(`${ROOT}/scripts/dojo-duel-engine.mjs`, `${OUT}/dojo-duel-engine.mjs`);   // Degen Duel deals the server's seeded hands with it (window.DuelEngine)
// (The old free-demo copies /cluck-fu.html, /teto.html and /flip.html are no longer shipped — they
// 301 to the real coin-paid games, see _redirects.)
copyFileSync(`${ROOT}/scripts/teto.png`, `${OUT}/teto.png`);   // the TETO potato image (referenced as /teto.png)
copyFileSync(`${ROOT}/scripts/teto-board.jpg`, `${OUT}/teto-board.jpg`);   // shoji + DD logo board background
copyFileSync(`${ROOT}/scripts/dd-logo.png`, `${OUT}/dd-logo.png`);
// Digital Asset Links — verifies the Android TWA (xyz.degendojo.store.twa) so the installed
// app opens FULL-SCREEN with no browser address bar. Served at /.well-known/assetlinks.json.
mkdirSync(`${OUT}/.well-known`, { recursive: true });
copyFileSync(`${ROOT}/scripts/assetlinks.json`, `${OUT}/.well-known/assetlinks.json`);

// The market (shelf) browse page — featured collections from the bundled index.
{
  const index = JSON.parse(readFileSync(`${ROOT}/scripts/collections-index.json`, "utf8"));
  const featured = index.slice(0, 8);
  let shelf = readFileSync(`${ROOT}/scripts/shelf-mockup.html`, "utf8");
  // Collection names/logos come from Magic Eden (untrusted): HTML-safe JSON (no </script> breakout) and a
  // FUNCTION replacer (a string one would expand "$'"/"$&" inside a collection name).
  const { jsonForScript } = await import("./html-safe.mjs");
  shelf = shelf.replace("let COLLECTIONS = window.__DATA__ || [];",
    () => `window.__DATA__ = ${jsonForScript(featured)};\nlet COLLECTIONS = window.__DATA__ || [];`);
  writeFileSync(`${OUT}/market.html`, shelf);
  copyFileSync(`${ROOT}/scripts/collections-index.json`, `${OUT}/collections-index.json`);
}

// ── ONE top menu everywhere: swap each store page's nav for the canonical ddNav (DD logo +
//    "DEGEN DOJO" + per-page sublabel + pills), so the header is identical on every page. ──
const STORENAV_RE = /<nav class="dojo-storenav"[\s\S]*?<\/nav>/;
// nav + the shared wallet button + its wiring (before </body>) — one session across every page.
const applyNavWire = (rel, re, sub, active, walletBtn = walletBtnHtml, wire = true) => {
  const fp = `${OUT}/${rel}`;
  try { let h = readFileSync(fp, "utf8");
    if (re.test(h)) h = h.replace(re, ddNav(sub, active, walletBtn));
    if (wire && !h.includes("navwallet-wire")) h = h.replace(/<\/body>/i, walletWire + "</body>");
    writeFileSync(fp, h);
  } catch {}
};
applyNavWire("pot/index.html", STORENAV_RE, "POT", "pot");
// Coins + Buy coins now sit under the Play hub's title (visible on phones); the top bar keeps just the wallet.
applyNavWire("play/index.html", /<header class="top">[\s\S]*?<\/header>/, "PLAY", "play", walletBtnHtml);
// Play hub had its own wallet JS bound to the removed #wBtn — strip that script so it can't error.
{ const fp = `${OUT}/play/index.html`;
  try { let h = readFileSync(fp, "utf8");
    h = h.replace(/<script>(?:(?!<\/script>)[\s\S])*var WADAPTER=null;(?:(?!<\/script>)[\s\S])*<\/script>/, "");
    writeFileSync(fp, h);
  } catch {} }
// Preacher: put the wallet button in the nav (runs the preacher's own connect+sign flow start()),
// and KEEP the central desk button: a visitor who arrives already connected has no other way to sign and open the
// desk (the nav button then opens the profile menu). The page labels it by state. No generic wire — start() drives it.
{ const fp = `${OUT}/become-a-preacher.html`;
  try { let h = readFileSync(fp, "utf8");
    const preachWallet = walletBtnHtml.replace('id="dojoNavWallet"', 'id="preachNavWallet" onclick="navWalletClick()"');
    if (!h.includes("/dojo-profile.js")) h = h.replace('<script src="/wallet-picker.js"', '<script src="/dojo-profile.js"></script><script src="/wallet-picker.js"');
    if (STORENAV_RE.test(h)) h = h.replace(STORENAV_RE, ddNav("PREACHER", "preacher", preachWallet));
    writeFileSync(fp, h);
  } catch {} }
// Credits/coins page shipped with the OLD static store nav (Store/Shelves/Play/Preacher) — swap it
// for the canonical ddNav so the top menu matches every other store page. The page's own in-page
// wallet (connectWallet) drives the nav button; no generic wire (it already loads wallet-picker.js).
for (const cf of ["credits/index.html", "credits.html"]) {
  const fp = `${OUT}/${cf}`;
  try { let h = readFileSync(fp, "utf8");
    // Use the SHARED wallet button + wire (same as every game/page) so it actually connects,
    // shows the connected pill, auto-reconnects, and sets window.DOJO_WALLET. The page's buy()
    // reads window.DOJO_WALLET — one session across the whole store.
    if (STORENAV_RE.test(h)) h = h.replace(STORENAV_RE, ddNav("COINS", "", walletBtnHtml));
    if (!h.includes("navwallet-wire")) h = h.replace(/<\/body>/i, walletWire + "</body>");
    writeFileSync(fp, h);
  } catch {} }
// The weekly-draw verification page ships with NO top menu — insert the canonical ddNav after
// <body> so it matches every other store page (it had no nav at all). Read-only page → no wallet.
{ const fp = `${OUT}/draw.html`;
  try { let h = readFileSync(fp, "utf8");
    if (!h.includes("dn-bar")) h = h.replace(/<body[^>]*>/i, (m) => m + "\n" + ddNav("THE DRAW", "pot"));
    writeFileSync(fp, h);
  } catch {} }
// Market (shelf browse) — replace its bespoke top bar with the canonical ddNav (so the header
// matches every other store page), wire the shared wallet button, make the copy ORE-only, and
// mount the live Degen Dojo case (our own ORE/SKR/USDC AuctionHouse listings) ABOVE the external
// cases — this is where a listed Degen now shows (the old strip on the Store/tower page is gone).
copyFileSync(`${ROOT}/scripts/dd-case.js`, `${OUT}/dd-case.js`);
{ const fp = `${OUT}/market.html`;
  const ddCaseHtml = `
<section id="ddCase" style="display:none;max-width:1100px;margin:6px auto 22px;padding:0 20px;">
  <div style="border:1px solid rgba(201,151,58,.28);border-radius:16px;background:linear-gradient(180deg,rgba(201,151,58,.06),rgba(0,0,0,.15));padding:20px 20px 22px;">
    <div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;">
      <h3 style="margin:0;font-family:'Cinzel',serif;color:#e8b84b;font-size:19px;letter-spacing:.04em;">⛩ Listed on Degen Dojo — pay in ORE</h3>
      <span style="color:#a99a7e;font-size:12px;">(<span id="ddCaseCount">0</span>)</span>
    </div>
    <div style="color:#c9bda3;font-size:12.5px;margin:6px 0 16px;line-height:1.5;"><b style="color:#e8b84b;">0% marketplace fee.</b> Royalties come off the seller's side, so you pay the flat price you see — the only place you can buy <b>any</b> NFT with <b>ORE</b>.</div>
    <div id="ddCaseRow" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;"></div>
  </div>
</section>`;
  // NOTE: buffer.js (a browserify UMD) only sets window.buffer — it does NOT set window.Buffer,
  // which dojo-buy.js reads as global.Buffer. Without this shim, clicking Buy on the market throws
  // "Cannot read properties of undefined (reading 'from')" (global.Buffer.from in resolveListing).
  const ddCaseScripts = `<script src="/buffer.js"></script><script>window.Buffer=window.Buffer||(window.buffer&&window.buffer.Buffer);</script><script src="/web3.js"></script><script src="/dojo-ah.js"></script><script src="/dojo-swap.js"></script><script src="/dojo-buy.js"></script><script src="/dd-case.js"></script>`;
  try { let h = readFileSync(fp, "utf8");
    // Swap the bespoke top bar for the canonical ddNav AND drop the Dojo Pot notice in one go:
    // the old markup runs <div class="top">…</div><div class="pot">…</div> right before <div class="intro">.
    h = h.replace(/<div class="top">[\s\S]*?<div class="intro">/, ddNav("THE MARKET", "market", walletBtnHtml) + '<div class="intro">');
    if (!h.includes("navwallet-wire")) h = h.replace(/<\/body>/i, walletWire + "</body>");
    // ORE-only marketplace: drop the "SKR or SOL" from the intro copy.
    h = h.replace(/own it with\s*<b>ORE<\/b>,\s*SKR or SOL\./, "own it in <b>ORE</b>.");
    // Mount the Degen Dojo case BELOW the hero title/search, just above the external cases.
    if (!h.includes('id="ddCase"')) h = h.replace(/<div class="filters">/, ddCaseHtml + "\n<div class=\"filters\">");
    if (!h.includes("/dd-case.js")) h = h.replace(/<\/body>/i, ddCaseScripts + "</body>");
    writeFileSync(fp, h);
  } catch {} }
// Launchpad preview page (/launch) — the ORE mining-drip mint concept + the milestone escrow
// rug-guard. PREVIEW only (no live mint yet); gets the canonical ddNav + shared wallet.
copyFileSync(`${ROOT}/scripts/launch.html`, `${OUT}/launch.html`);
mkdirSync(`${OUT}/launch/apply`, { recursive: true });
copyFileSync(`${ROOT}/scripts/launch-apply.html`, `${OUT}/launch/apply/index.html`);   // /launch/apply intake form
for (const fp of [`${OUT}/launch.html`, `${OUT}/launch/apply/index.html`]) {
  try { let h = readFileSync(fp, "utf8");
    h = h.replace('<div id="ddnav-mount"></div>', ddNav("THE LAUNCHPAD", "launch", walletBtnHtml));
    if (!h.includes("navwallet-wire")) h = h.replace(/<\/body>/i, walletWire + "</body>");
    writeFileSync(fp, h);
  } catch {} }
// List page (/list): give it the canonical ddNav + shared wallet, like every other page (its JS
// now syncs WALLET from window.DOJO_WALLET). dd-list.html has no </body>, so append the wire.
{ const fp = `${OUT}/list/index.html`;
  try { let h = readFileSync(fp, "utf8");
    h = h.replace('<div id="ddnav-mount"></div>', ddNav("LIST", "list", walletBtnHtml));
    if (!h.includes("navwallet-wire")) h = h.includes("</body>") ? h.replace(/<\/body>/i, walletWire + "</body>") : (h + walletWire);
    writeFileSync(fp, h);
  } catch {} }
// Degen Dojo Reserve page (/reserve): what the Reserve wallets hold, read live (read-only) — same nav + shared wallet as /list.
mkdirSync(`${OUT}/reserve`, { recursive: true });
copyFileSync(`${ROOT}/scripts/store-wallets.html`, `${OUT}/reserve/index.html`);
{ const fp = `${OUT}/reserve/index.html`;
  try { let h = readFileSync(fp, "utf8");
    h = h.replace('<div id="ddnav-mount"></div>', ddNav("RESERVE", "reserve", walletBtnHtml));
    if (!h.includes("navwallet-wire")) h = h.includes("</body>") ? h.replace(/<\/body>/i, walletWire + "</body>") : (h + walletWire);
    writeFileSync(fp, h);
  } catch {} }
// Repair (/repair) page: paste a wallet (or connect) → Cracked/Faded → Mint for 0.05 ORE a card (Mint cap shown).
// The Burn page (store-burn.html) is NOT shipped while burning is off (BURN_ENABLED) — kept in the repo for later:
// add ["store-burn.html", "burn", "BURN"] back to the list below when the owner opens burning. Same nav + wallet as /list.
copyFileSync(`${ROOT}/scripts/dojo-card-tx.js`, `${OUT}/dojo-card-tx.js`);   // repair (ORE + ddfix memos) / burn (BurnV1) txs
copyFileSync(`${ROOT}/scripts/dojo-qr.js`, `${OUT}/dojo-qr.js`);             // inline QR encoder for Solana Pay links
// Dojo Sweep (/sweep, alias /claim): free — empty token accounts, burnable NFTs, Magic Eden bid escrow, staking; txs built + simulated in the browser
{ const src = readFileSync(`${ROOT}/scripts/dojo-burn.js`, "utf8"), re = /var FRAMED_MINTS = {};/;   // shared burn + close + tip logic (/sweep and the miner's burn mode, /mine?burn=1)
  if (!re.test(src)) throw new Error("dojo-burn.js: FRAMED_MINTS line not found");
  writeFileSync(`${OUT}/dojo-burn.js`, src.replace(re, () => `var FRAMED_MINTS = ${JSON.stringify(Object.fromEntries(FRAMED_MINTS.map((m) => [m, 1])))};`)); }
copyFileSync(`${ROOT}/scripts/dojo-sweep.js`, `${OUT}/dojo-sweep.js`);
copyFileSync(`${ROOT}/scripts/store-ore-tools.js`, `${OUT}/ore-tools.js`);     // /orewizard + /oreparties: ORE's maths and the live market numbers
copyFileSync(`${ROOT}/scripts/store-ore-tools.css`, `${OUT}/ore-tools.css`);
copyFileSync(`${ROOT}/scripts/dd-enamel-logo.png`, `${OUT}/dd-enamel-logo.png`);   // the DD enamel logo: ORE Solos share images (owner 11-22)
copyFileSync(`${ROOT}/scripts/oredojo-logo.svg`, `${OUT}/oredojo-logo.svg`);   // owner 11-26: the ORE DOJO logo on the Stats share images (same shapes as OreLogo.tsx)
copyFileSync(`${ROOT}/scripts/dojo-raffle.js`, `${OUT}/dojo-raffle.js`);   // Burn Raffle (/raffle): burns + the freed rent → raffle wallet + ddraffle memo, one tx
copyFileSync(`${ROOT}/scripts/dojo-gift.js`, `${OUT}/dojo-gift.js`);       // "Add to the prize" (/raffle) + the raffle's gift payouts (/payouts): transfers of any asset
// Degen Dojo CARD numbers (#123) for the raffle's burn list — fetched by /raffle only when the wallet holds a card.
// Owner 2026-10-29: these are the card numbers (Framed #1–#42, Mint #43–#597, cracked the rest — card-numbers.json), display only; before the
// renumbering exists the old fighter numbers are shipped instead. The page also takes the live S3 map when it loads.
{ const cn = `${ROOT}/scripts/card-numbers.json`;
  const nums = existsSync(cn) ? Object.fromEntries(Object.entries(JSON.parse(readFileSync(cn, "utf8")).byMint || {}).filter(([, v]) => v && v.no != null).map(([m, v]) => [m, v.no]))
    : JSON.parse(readFileSync(`${ROOT}/scripts/mint-to-num.json`, "utf8"));
  writeFileSync(`${OUT}/dd-nums.json`, JSON.stringify(nums)); }
// 11-19: the /repair page is gone (no torn cards any more): /repair/ forwards to /market (see _redirects)
for (const [src, dir, label] of [["store-jpeg.html", "jpeg-dojo", "JPEG DOJO"], ["store-sweep.html", "sweep", "SWEEP"], ["store-wizard.html", "orewizard", "WIZARD"], ["store-solos.html", "stats", "STATS"], ["store-raffle.html", "raffle", "RAFFLE"],["store-privacy.html", "privacy", "PRIVACY"], ["store-terms.html", "terms", "TERMS"]]) {   // /privacy + /terms: the dApp-store / app listing pages
  mkdirSync(`${OUT}/${dir}`, { recursive: true });
  copyFileSync(`${ROOT}/scripts/${src}`, `${OUT}/${dir}/index.html`);
  const fp = `${OUT}/${dir}/index.html`;
  try { let h = readFileSync(fp, "utf8");
    h = h.replace('<div id="ddnav-mount"></div>', ddNav(label, dir, walletBtnHtml));
    if (!h.includes("navwallet-wire")) h = h.includes("</body>") ? h.replace(/<\/body>/i, walletWire + "</body>") : (h + walletWire);
    writeFileSync(fp, h);
  } catch {} }
// owner 12-08 OREWORLD: the 3D game at /oreworld/ (scripts/oreworld/make-page.mjs builds store-oreworld.html from the game file),
// with three.js r128 + its bloom files served from /oreworld/vendor/ (the store CSP allows no outside script host)
mkdirSync(`${OUT}/gridland`, { recursive: true });   // owner 12-09: OREWORLD renamed GRIDLAND, served at /gridland/ (/oreworld 301s here)
{ const h = readFileSync(`${ROOT}/scripts/store-oreworld.html`, "utf8"); if (!h.includes('<div id="ddnav-mount"></div>')) throw new Error("oreworld: no menu mount"); writeFileSync(`${OUT}/gridland/index.html`, h.replace('<div id="ddnav-mount"></div>', () => ddNav("GRIDLAND", "gridland", "")).replace(/\/oreworld\//g, "/gridland/").replace(/ORE World|ORE WORLD/g, "GRIDLAND").replace(/OREWORLD(?!_API)/g, "GRIDLAND")); }   // owner 12-08: ORE DOJO top menu in the game
cpSync(`${ROOT}/scripts/oreworld/vendor`, `${OUT}/gridland/vendor`, { recursive: true });
cpSync(`${ROOT}/scripts/oreworld/dd`, `${OUT}/gridland/dd`, { recursive: true });   // the game's 20 fighter pictures + 3 track textures
// owner 11-27 Stats CALENDAR: every day since ORE launched, one row a day (scripts/ore-history: backfill.mjs then aggregate.mjs)
// owner 12-10 DOJO PASS: the history is no longer public files. It is baked into two modules beside /api/stats-hist (pass holders only):
//   stats-hist-cal.mjs = DAYS (was /stats/days.json) + CAL[YYYY-MM] (was /stats/cal/<m>.json);  stats-hist-w.mjs = W[<char code>] (was /stats/w/)
{
  const H = `${ROOT}/scripts/ore-history`, rd = (f) => JSON.parse(readFileSync(f, "utf8"));
  const DAYS = existsSync(`${H}/days.json`) ? rd(`${H}/days.json`) : [];
  const CAL = {}, W = {};
  if (existsSync(`${H}/cal`)) for (const f of readdirSync(`${H}/cal`)) if (/^\d{4}-\d{2}\.json$/.test(f)) CAL[f.slice(0, 7)] = rd(`${H}/cal/${f}`);
  if (existsSync(`${H}/w`)) for (const f of readdirSync(`${H}/w`)) if (/^\d+\.json$/.test(f)) W[f.slice(0, -5)] = rd(`${H}/w/${f}`);
  writeFileSync(`${OUT}/netlify/functions/stats-hist-cal.mjs`, `// built by build-store-deploy.mjs from scripts/ore-history (DOJO PASS data)
export const DAYS = ${JSON.stringify(DAYS)};
export const CAL = ${JSON.stringify(CAL)};
`);
  writeFileSync(`${OUT}/netlify/functions/stats-hist-w.mjs`, `// built by build-store-deploy.mjs from scripts/ore-history (DOJO PASS data)
export const W = ${JSON.stringify(W)};
`);
  if (existsSync(`${OUT}/stats/days.json`) || existsSync(`${OUT}/stats/cal`) || existsSync(`${OUT}/stats/w`)) throw new Error("DOJO PASS: history files must not be public");
}
// owner 11-24: "Other tools" on ORE DOJO (was "Other solutions" until 11-26): /tools/ (the other ORE tools, grouped) and a page per tool;
// /tools/ore-party/ carries the ORE Parties calculator (store-parties.html), so /oreparties/ forwards there (see _redirects).
cpSync(`${ROOT}/scripts/ore-partners`, `${OUT}/ore-partners`, { recursive: true });
cpSync(`${ROOT}/scripts/ore-icons`, `${OUT}/ore-icons`, { recursive: true });   // ORE DOJO tab icons (oredojo.com)
for (const [dir, html] of solutionPages(readFileSync(`${ROOT}/scripts/store-parties.html`, "utf8"))) {
  mkdirSync(`${OUT}/${dir}`, { recursive: true });
  let h = html.replace('<div id="ddnav-mount"></div>', ddNav("TOOLS", dir, walletBtnHtml));
  if (!h.includes("navwallet-wire")) h = h.replace(/<\/body>/i, walletWire + "</body>");
  writeFileSync(`${OUT}/${dir}/index.html`, h);
}
// Store home keeps its own (reference) nav but build-store.mjs regenerates it, so patch the copy to
// highlight its own "Pagoda" pill (the store home, owner 2026-11-03: was "Store") — matching how every other page highlights its active pill.
{ const fp = `${OUT}/index.html`;
  try { let h = readFileSync(fp, "utf8");
    h = h.replace('<a href="/">🏯 Pagoda</a>', '<a href="/" class="here">🏯 Pagoda</a>');
    h = h.replace('.topnav a:hover{', '.topnav a.here{border-color:rgba(201,151,58,.6);color:var(--gold-l);background:rgba(201,151,58,.14);}\n.topnav a:hover{');
    writeFileSync(fp, h);
  } catch {} }

// The store is public, so search engines may list it. /api is off limits (every hit is a function call) and so is
// /nft/<mint> (each page spends Helius credits, and degendojo.xyz already has a page per fighter).
writeFileSync(`${OUT}/robots.txt`, "User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /nft/\nSitemap: https://store.degendojo.xyz/sitemap.xml\n");

// ── PWA: makes the store installable so it can be wrapped as a TWA/APK for the
// Solana dApp Store (Seeker). See SEEKER-PUBLISHING.md. ──
copyFileSync(`${ROOT}/scripts/store-manifest.json`, `${OUT}/manifest.json`);
copyFileSync(`${ROOT}/scripts/store-sw.js`, `${OUT}/sw.js`);
for (const ic of ["icon-192.png", "icon-512.png", "icon-192-maskable.png", "icon-512-maskable.png"]) {
  if (existsSync(`${ROOT}/scripts/${ic}`)) copyFileSync(`${ROOT}/scripts/${ic}`, `${OUT}/${ic}`);
}
// The tab icons the shared pages link (Flip, Cock Brawl, Rescue, Terms, Privacy…), cut by gen-favicons.mjs. They 404'd on the store until 2026-11-02.
for (const ic of ["favicon-16.png", "favicon-32.png", "favicon-48.png", "apple-touch-icon.png"]) {
  copyFileSync(`${ROOT}/scripts/site-assets/${ic}`, `${OUT}/${ic}`);
}
// Most store pages name no icon, so browsers ask for /favicon.ico; PNG bytes there are shown by every current browser.
copyFileSync(`${ROOT}/scripts/site-assets/favicon-48.png`, `${OUT}/favicon.ico`);
// Digital Asset Links: served from scripts/assetlinks.json (copied above): xyz.degendojo.app + com.oredojo.app (+ the old TWA id), 12-04.
// A leftover block here used to OVERWRITE it with a "REPLACE_ME_WITH_APK_SHA256" / xyz.degendojo.app
// placeholder, so the live store never verified the TWA. Guard against that ever coming back:
if (/REPLACE_ME/.test(readFileSync(`${OUT}/.well-known/assetlinks.json`, "utf8"))) {
  throw new Error("assetlinks.json is a placeholder — put the real APK signing fingerprint in scripts/assetlinks.json");
}
// Inject the manifest link, theme color, and SW registration into the store shell.
{
  let idx = readFileSync(`${OUT}/index.html`, "utf8");
  if (!idx.includes("/manifest.json")) {
    idx = idx.replace(/<head(\s[^>]*)?>/i, (m) => m +
      '\n<link rel="manifest" href="/manifest.json"><meta name="theme-color" content="#c9973a"><link rel="apple-touch-icon" href="/icon-192.png">');
    idx = idx.replace(/<\/body>/i,
      "<script>if('serviceWorker' in navigator){addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){})})}</script></body>");
    writeFileSync(`${OUT}/index.html`, idx);
  }
}

// Route /api/rpc to the function's default path too, in case in-code routing
// (config.path) isn't honoured on a drag-and-drop deploy.
writeFileSync(`${OUT}/_redirects`,
  // the zip carries function sources + node_modules in the publish root — never serve them
  "/netlify/*  /404.html  404!\n/node_modules/*  /404.html  404!\n/package.json  /404.html  404!\n/package-lock.json  /404.html  404!\n/netlify.toml  /404.html  404!\n" +
  // owner 11-24: oredojo.com is the simple miner's own domain (an alias of this site): its home page IS /mine/easy, www forwards.
  // Host rules must come before the plain "/" rule below, which sends the store's own home to degendojo.xyz.
  "https://www.oredojo.com/*  https://oredojo.com/:splat  301!\n" +
  "https://oredojo.com/  /mine/easy.html  200!\n" +
  // owner 11-15: entering the store shows the cards (the main homepage). The old Pagoda home is retired.
  // 302 (not 301) so browsers don't cache it for good if the store ever gets its own home again.
  "/  https://degendojo.xyz/  302!\n/index.html  https://degendojo.xyz/  302!\n" +
  // owner 11-24: the ORE Parties calculator now lives on the ORE Party page under Other solutions
  "/oreparties  /tools/ore-party/  301!\n/oreparties/  /tools/ore-party/  301!\n/oreparties/*  /tools/ore-party/  301!\n" +
  // owner 11-27: /solutions/ is now /tools/ (old links and shares keep working)
  "/solutions  /tools/  301!\n/solutions/*  /tools/:splat  301!\n" +
  // owner 11-16: Rescue is gone
  "/rescue  https://degendojo.xyz/  301!\n/rescue/*  https://degendojo.xyz/  301!\n" +
  // owner 11-22: profiles /stats/<ORE name or wallet> are served by the solos-page function (the page with that miner's name in the link preview), so no rewrite here.
  // owner 11-26: ORE Solos became the Stats page (Solos | Splits toggle) at /stats/; every old /oresolos link forwards (query kept)
  "/oresolos  /stats/  301!\n/oresolos/  /stats/  301!\n/oresolos/*  /stats/:splat  301!\n" +
  // owner 12-08 OREWORLD (also asked as "25WORLD")
  "/25world  /gridland/  301!\n/world  /gridland/  301!\n/oreworld  /gridland/  301!\n/oreworld/*  /gridland/:splat  301!\n" +   // owner 12-09: renamed GRIDLAND
    // Netlify matches these with or without the trailing slash
  "/api/rpc  /.netlify/functions/rpc  200\n" +
  "/api/attr  /.netlify/functions/attr  200\n" +
  "/api/preacher  /.netlify/functions/preacher  200\n" +
  "/api/collection  /.netlify/functions/collection  200\n" +
  "/api/search  /.netlify/functions/search  200\n" +
  "/api/topcollections  /.netlify/functions/topcollections  200\n" +
  "/api/coinbuy  /.netlify/functions/coinbuy  200\n" +
  "/api/listings  /.netlify/functions/listings  200\n" +
  "/api/admin  /.netlify/functions/admin  200\n" +
  "/api/verify  /.netlify/functions/verify  200\n" +
  "/api/draw  /.netlify/functions/draw  200\n" +
  "/api/payouts  /.netlify/functions/payouts  200\n" +
  "/api/raffle  /.netlify/functions/raffle  200\n" +
  "/api/auth  /.netlify/functions/auth  200\n" +
  "/api/vault  /.netlify/functions/vault  200\n" +
  "/api/repair  /.netlify/functions/repair  200\n" +
  "/repair  /market  301\n" +
  "/repair/*  /market  301\n" +
  "/api/jpeg  /.netlify/functions/jpeg  200\n" +
  "/api/burnclaim  /.netlify/functions/burnclaim  200\n" +
  "/api/play  /.netlify/functions/play  200\n" +
  "/api/mebuy  /.netlify/functions/mebuy  200\n" +
  "/api/tensorbuy  /.netlify/functions/tensorbuy  200\n" +
  "/api/dd-listings  /.netlify/functions/dd-listings  200\n" +
  "/api/dd-cosign  /.netlify/functions/dd-cosign  200\n" +
  "/api/dd-royalty  /.netlify/functions/dd-royalty  200\n" +
  "/api/launch-apply  /.netlify/functions/launch-apply  200\n" +
  "/api/resolve  /.netlify/functions/resolve  200\n" +
  "/api/tensor-listings  /.netlify/functions/tensor-listings  200\n" +
  "/api/miner-requests  /.netlify/functions/miner-requests  200\n" +
  "/api/miner  /.netlify/functions/miner  200\n" +
  "/nft/*  /.netlify/functions/nft  200\n" +
  // Hosted branded miners: /m/<slug> is the /mine page, through a function so it alone can be
  // framed on a collection's website; it loads that collection's name/25 NFTs from /api/miner?slug=.
  "/m/*  /.netlify/functions/miner-page  200\n" +
  "/wallets  /reserve/  301\n/wallets/*  /reserve/  301\n" +
  "/jpeg  /jpeg-dojo/  301\n/jpegdojo  /jpeg-dojo/  301\n" +   // (no /jpeg-dojo rule: Netlify matches it with the slash too = a loop)
  // Dojo Sweep's short alias on the STORE only (nothing here used /claim; degendojo.xyz/claim is the main site's gallery)
  "/claim  /sweep  301\n/claim/*  /sweep  301\n" +
  "/wizard  /orewizard/  301\n/wizard/*  /orewizard/  301\n/wizardore  /orewizard/  301\n/wizardore/*  /orewizard/  301\n" +
  // Shelves retired → send any old links to the store home so nothing 404s.
  "/shelves  /  301\n" +
  "/shelves-100  /  301\n" +
  "/shelves-100.html  /  301\n" +
  // Old free-demo game copies → the real coin-paid games (no free side door around server coins).
  "/cluck-fu.html  /play/  301\n" +
  // owner 12-01 "hide them": Cluck-Fu + Cock Brawl hidden (pages kept in the build, forced 301 to the play hub)
  "/play/cluck-fu  /play/  301!\n/play/cluck-fu/*  /play/  301!\n/play/cock-brawl  /play/  301!\n/play/cock-brawl/*  /play/  301!\n" +
  "/teto.html  /play/teto-wars/  301\n" +
  "/flip.html  /dojo-flip/  301\n" +
  // The games' shared nav points at main-site-only content (/lore /traits /framed /ore /teahouse);
  // the store hosts Play + the games itself, so send only those to the main site (Play/dojo-flip stay local).
  "/lore  https://degendojo.xyz/lore  301\n" +
  "/traits  https://degendojo.xyz/traits  301\n" +
  "/framed  https://degendojo.xyz/framed  301\n" +
  "/ore  https://degendojo.xyz/ore  301\n" +
  "/teahouse  https://degendojo.xyz/teahouse  301\n" +
  // Pretty vanity links: store.degendojo.xyz/preacher/<code> → the store, ref set.
  // (The apex degendojo.xyz/preacher/<code> rule lives in the main site's build.)
  "/preacher/*  /?ref=:splat  302\n");
writeFileSync(
  `${OUT}/_headers`,
  [
    "/*",
    "  Referrer-Policy: no-referrer",
    "  X-Content-Type-Options: nosniff",
    // no other site may frame the store (a hidden frame could trick a click onto Own / List / Sign)
    // — except a branded miner at /m/<slug>, which store-fn-miner-page.mjs serves with its own headers
    "  X-Frame-Options: DENY",
    "  Content-Security-Policy: " + CSP,   // scripts/csp.mjs — what pages may load / talk to (+ frame-ancestors 'none')
    // The miner's Next export references content-hashed /_next assets that change every build.
    // If an old HTML page is cached it points at chunks the new deploy removed → CSS 404 → the
    // page renders unstyled (huge images/icons). So: cache the hashed _next assets forever
    // (safe — new build = new filename), but always REVALIDATE HTML so a redeploy is picked up
    // immediately. `mine.html`/`mine/vault.html` are served at the extension-less /mine routes.
    "/_next/static/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "/*.html",
    "  Cache-Control: public, max-age=0, must-revalidate",
    // owner 11-23: clicking Vault on /mine showed the OLD vault until a refresh. In-app clicks load the page's .txt
    // files (mine/vault.txt, mine/vault/__next.*.txt), which had no rule, so browsers kept an old copy for hours.
    "/*.txt",
    "  Cache-Control: public, max-age=0, must-revalidate",
    "/mine",
    "  Cache-Control: public, max-age=0, must-revalidate",
    "/mine/vault",
    "  Cache-Control: public, max-age=0, must-revalidate",
    "  X-Robots-Tag: noindex, nofollow",
    "/mine/lock",
    "  Cache-Control: public, max-age=0, must-revalidate",
    "/mine/easy",
    "  Cache-Control: public, max-age=0, must-revalidate",
    "/mine/burn",
    "  Cache-Control: public, max-age=0, must-revalidate",
    "/mine/sim",
    "  Cache-Control: public, max-age=0, must-revalidate",
    "  X-Robots-Tag: noindex, nofollow",
    "/whitelabel",
    "  Cache-Control: public, max-age=0, must-revalidate",
    "/create",
    "  Cache-Control: public, max-age=0, must-revalidate",
    // operator pages: never cached by the browser (security review L7) — the service worker skips them too (store-sw.js) — and never listed by search engines
    ...["/admin", "/admin.html", "/miner-admin", "/miner-admin.html", "/preacher-admin.html", "/preacher-admin", "/payouts", "/payouts.html", "/jup-fees", "/jup-fees.html", "/visits", "/visits.html"]
      .flatMap((p) => [p, "  Cache-Control: no-store", "  X-Robots-Tag: noindex, nofollow"]),
    // the Burn Raffle isn't open yet, and credits.html is a copy of /credits/
    ...["/raffle", "/raffle/*", "/credits.html"].flatMap((p) => [p, "  X-Robots-Tag: noindex, nofollow"]),
    "/sitemap.xml",
    "  Content-Type: application/xml; charset=utf-8",
    "  Cache-Control: public, max-age=3600",
    "",
  ].join("\n"),
);

// The store fetches thumbnails through Netlify's image CDN; it must be told which
// remote hosts it may resize, or every tile 404s on the deploy.
// Single-quoted TOML = literal string, so the regex needs no double-escaping.
writeFileSync(
  `${OUT}/netlify.toml`,
  [
    "[functions]",
    '  directory = "netlify/functions"',
    "",
    "[images]",
    "  remote_images = ['https://degendojo\\.s3\\.us-west-1\\.amazonaws\\.com/.*']",
    "",
    // TREASURY_PUBKEY / TREASURY_WALLET are PUBLIC on-chain addresses (a receive wallet is not a
    // secret), but Netlify's secrets scanner flags any env-var value that lands in built files.
    // Exempt only public-address keys (also OPERATOR_PUBKEYS and PREACHER_RESERVED_WALLETS, the owner wallets allowed
    // to claim reserved preacher codes) so the deploy stops failing; nothing sensitive is exposed.
    "[build.environment]",
    '  SECRETS_SCAN_OMIT_KEYS = "TREASURY_PUBKEY,TREASURY_WALLET,OPERATOR_PUBKEYS,PREACHER_RESERVED_WALLETS,VISITS_PASSWORD"',
    "",
  ].join("\n"),
);

// Vendor the functions' only npm dependency (@netlify/blobs) INTO the deploy — a drag-and-drop
// zip gets no `npm install`, so without this the functions crash with "Cannot find package
// '@netlify/blobs'". Installed at the deploy root so Node resolves it for every function.
console.log("Vendoring @netlify/blobs into the deploy (functions dependency)…");
// @netlify/blobs is PINNED to 10.7.13: conditional writes (onlyIfMatch/onlyIfNew, store-cas-core.mjs)
// need >= 10, setJSON only honours them from 10.7.12, and 11.x requires Node >= 22.12.
writeFileSync(`${OUT}/package.json`, JSON.stringify({ private: true, dependencies: { "@netlify/blobs": "10.7.13", "bs58": "^6.0.0", "@resvg/resvg-wasm": "2.6.2" } }, null, 2));   // dd-cosign is web3-free (Node crypto) — only bs58 needed
execSync("npm install --omit=dev --no-audit --no-fund", { cwd: OUT, stdio: "inherit" });
// owner 11-27 miner card as the link-preview picture (/og/miner/<wallet>.png): resvg's wasm + the card fonts (scripts/og-fonts,
// OFL: Dela Gothic One, Inter 600/700, Orbitron 900) as one module, so the function needs no file paths on Netlify
{ const F = `${ROOT}/scripts/og-fonts`, b64 = (f) => readFileSync(f).toString("base64");
  writeFileSync(`${OUT}/netlify/functions/og-assets.mjs`, `// generated by build-store-deploy.mjs: resvg's wasm and the card fonts, base64. Do not edit.
export const WASM = "${b64(`${OUT}/node_modules/@resvg/resvg-wasm/index_bg.wasm`)}";
export const FONTS = [${["DelaGothicOne.ttf", "Inter-600.ttf", "Inter-700.ttf", "Orbitron-900.ttf"].map((f) => `"${b64(`${F}/${f}`)}"`).join(",")}];
`); }

// The ORE miner (degen-dojo-ore) is a separate Next.js app; we fold its STATIC EXPORT
// into the store so /mine lives inside this one deploy (Seeker-ready). Build the export
// first in that project:  (in degen-dojo-ore, with output:"export" + images.unoptimized)
//   npx next build   ->   degen-dojo-ore/out/
// Its client calls /api/rpc, which the store already proxies (store-fn-rpc.mjs, allowlist
// now includes getSlot/getTransaction). We copy the shared _next chunks, the /mine pages and the
// whitelabel pages (/whitelabel pitch + /create: any collection previews its own 25-NFT branded grid)
// — NOT the miner's own index/admin (index.html would clobber the store home; admin is operator-only).
{
  const MINER_OUT = "C:/Users/sazei/Documents/DEGEN DOJO/degen-dojo-ore/out";
  if (existsSync(`${MINER_OUT}/mine.html`) && existsSync(`${MINER_OUT}/_next`)) {
    console.log("Folding the ORE miner static export into the store (/mine)…");
    cpSync(`${MINER_OUT}/_next`, `${OUT}/_next`, { recursive: true });
    copyFileSync(`${MINER_OUT}/mine.html`, `${OUT}/mine.html`);
    cpSync(`${MINER_OUT}/mine`, `${OUT}/mine`, { recursive: true });
    for (const pg of ["whitelabel", "create"]) {
      if (!existsSync(`${MINER_OUT}/${pg}.html`)) { console.log(`  ! miner export has no ${pg}.html — skipped`); continue; }
      copyFileSync(`${MINER_OUT}/${pg}.html`, `${OUT}/${pg}.html`);
      if (existsSync(`${MINER_OUT}/${pg}`)) cpSync(`${MINER_OUT}/${pg}`, `${OUT}/${pg}`, { recursive: true });
    }
    // The store top bar is rendered by the miner's React (StoreNav) so it survives Next
    // hydration (an HTML-injected bar flashes then vanishes). We only need wallet-picker.js
    // loaded so window.DojoWalletPicker exists for the wallet-bridge → ONE shared session
    // across the store. Load it in <head> so it's ready before React hydrates.
    for (const rel of ["mine.html", "mine/vault.html", "mine/lock.html", "mine/burn.html", "mine/sim.html", "mine/easy.html", "whitelabel.html", "create.html"]) {
      const p = `${OUT}/${rel}`;
      if (!existsSync(p)) continue;
      let h = readFileSync(p, "utf8");
      if (!h.includes("wallet-picker.js")) {
        h = h.replace(/<head(\s[^>]*)?>/i, (m) => m + '\n<script src="/mwa.js"></script><script src="/wallet-picker.js"></script><script src="/dojo-profile.js"></script>');
        writeFileSync(p, h);
      }
    }
    console.log("  /mine (+ burn mode) + /mine/vault + /mine/burn (→ /mine?burn=1) + /whitelabel + /create + _next chunks copied; wallet-picker.js injected (React renders the nav).");
  } else {
    console.log("  ! ORE miner export not found at degen-dojo-ore/out — /mine will 404.");
    console.log("    Build it first: in degen-dojo-ore set output:'export'+images.unoptimized, `npx next build`.");
  }
}

// Every page that offers wallets must load mwa.js BEFORE wallet-picker.js, or the Seeker's Seed Vault
// (Mobile Wallet Adapter) never registers there — no option to pick, and no silent reconnect.
{
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (["_next", "netlify", "node_modules"].includes(e.name) ? [] : walk(`${d}/${e.name}`)) : e.name.endsWith(".html") ? [`${d}/${e.name}`] : []);
  let added = 0;
  for (const p of walk(OUT)) {
    const h = readFileSync(p, "utf8");
    if (h.includes("/wallet-picker.js") && !h.includes("/mwa.js")) {
      writeFileSync(p, h.replace(/<script src="\/wallet-picker\.js"/, '<script src="/mwa.js"></script><script src="/wallet-picker.js"'));
      added++;
    }
  }
  console.log(`  mwa.js added to ${added} page(s) that loaded the wallet picker without it.`);
  // Cracked / Faded cards (Nov 2 on): every page that shows Degen Dojo card pictures loads dd-states.js in <head>,
  // which swaps the picture of a piece that is not a card to its plain art (degen/card-states.json).
  // 11-30: dd-states.js carries the 420 card set (frames.mjs in the browser), so every store page decides card vs plain art by mint
  { const ds = readFileSync(`${ROOT}/scripts/dd-states.js`, "utf8"); if (!ds.includes("/*__DD_FRAME__*/null")) throw new Error("dd-states.js lost its /*__DD_FRAME__*/ placeholder");
    writeFileSync(`${OUT}/dd-states.js`, ds.replace("/*__DD_FRAME__*/null", () => frameScript())); }
  let st = 0;
  for (const p of walk(OUT)) {
    const h = readFileSync(p, "utf8");
    if (/degen\/card\/|card\/'\s*\+|\/dd-case\.js|DDStates\./.test(h) && !h.includes("/dd-states.js")) {   // 11-30: + pages that call DDStates
      const tag = '<script src="/dd-states.js"></script>';
      // some pages (List, Repair) are bare fragments with no <head> — put it at the very top there
      writeFileSync(p, /<head(\s[^>]*)?>/i.test(h) ? h.replace(/<head(\s[^>]*)?>/i, (m) => m + tag) : h.replace(/^(\s*<!doctype[^>]*>)?/i, (m) => m + tag));
      st++;
    }
  }
  console.log(`  dd-states.js (not a card → plain art) added to ${st} page(s).`);
  // hidden visit counter (owner 2026-11-28) on every visitor page; operator pages (admin, payouts, fees, visits) are left out
  copyFileSync(`${ROOT}/scripts/dd-v.js`, `${OUT}/dd-v.js`);
  const OPS = /\/(admin|miner-admin|preacher-admin|payouts|jup-fees|visits|404)\.html$/;
  let dv = 0;
  for (const p of walk(OUT)) {
    if (OPS.test(p)) continue;
    const h = readFileSync(p, "utf8");
    if (h.includes("/dd-v.js")) continue;
    const tag = '<script src="/dd-v.js" defer></script>';
    writeFileSync(p, /<\/body>/i.test(h) ? h.replace(/<\/body>(?![\s\S]*<\/body>)/i, tag + "</body>") : h + tag);
    dv++;
  }
  console.log(`  dd-v.js (hidden visit counter) added to ${dv} page(s).`);
}

// ── Search + link previews: canonical, description and preview tags on every public page, plus sitemap.xml. A shared link
// shows that page's own card from scripts/page-og (gen-page-og.mjs), or the Seeker banner (scripts/store-og.png) where OG_CARD
// has none. /rescue/ is left out: its tags point at degendojo.xyz/rescue/.
// [file, public path, title, description]; null = keep the page's own. ──
{
  const BASE = "https://store.degendojo.xyz", OG_IMG = `${BASE}/store-og.png`;
  const OG_CARD = { "/jpeg-dojo/": "jpeg-dojo", "/market": "market", "/list/": "list", "/mine": "mine", "/whitelabel": "whitelabel", "/create": "whitelabel", "/play/": "play", "/play/degen-duel/": "degen-duel", "/dojo-flip/": "dojo-flip", "/play/teto-wars/": "teto-wars", "/play/cluck-fu/": "cluck-fu", "/play/cock-brawl/": "cock-brawl", "/credits": "credits", "/pot/": "pot", "/draw": "draw", "/economy/": "economy", "/repair/": "repair", "/sweep/": "sweep", "/orewizard/": "orewizard", "/tools/ore-party/": "oreparties", "/stats/": "oresolos", "/launch": "launch", "/launch/apply/": "launch", "/become-a-preacher": "preacher", "/reserve/": "reserve" };
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  copyFileSync(`${ROOT}/scripts/store-og.png`, `${OUT}/store-og.png`);
  mkdirSync(`${OUT}/og`, { recursive: true });
  for (const c of new Set(Object.values(OG_CARD))) copyFileSync(`${ROOT}/scripts/page-og/${c}.jpg`, `${OUT}/og/${c}.jpg`);
  // owner 11-26 "the embeds for oredojo need to show OREDOJO, not DEGEN DOJO": ORE DOJO pages get the ORE DOJO name, an
  // oredojo.com link and their own card from gen-ore-og.mjs (page-og/ore-<card>.jpg). [card, title or null, description or null]
  const ORE_BASE = "https://oredojo.com";
  const ORE_PAGE = {
    "/mine": ["mine", "Full board · ORE DOJO", "Every ORE tile, live: miners and SOL on all 25 tiles, solo or split, and last round's winner. With the calculator and 5 mining strategies."],
    "/mine/vault": ["vault", "The Vault · ORE DOJO", "Your mined uORE waits in the Vault. Open it when you like."],
    "/mine/lock": ["lock", "Lock ORE · ORE DOJO", "Lock your ORE or stORE to your own wallet until a date, with Jupiter Lock. No early unlock, no fee from us."],
    "/mine/sim": ["mine", "ORE simulator · ORE DOJO", "Practice ORE mining with paper SOL on real rounds before you use real SOL."],
    "/orewizard/": ["wizard", "ORE Wizard: plan your ORE mining · ORE DOJO", null],
    "/stats/": ["stats", null, null],
    "/gridland/": ["world", "GRIDLAND · ORE DOJO", "Fly, drive and dive across 9 worlds. Reach each live ORE round's winning tile in 13 seconds. Free to play, no wallet."],   // owner 12-08: its own card (page-og/ore-world.jpg)
    "/tools/": ["solutions", null, null], "/tools/ore-party/": ["party", null, null], "/tools/orestack/": ["solutions", null, null],
    "/tools/rubypool/": ["solutions", null, null], "/tools/refinore/": ["solutions", null, null],
    "/tools/nabla/": ["solutions", null, null], "/tools/justmineore/": ["solutions", null, null], "/tools/hawg/": ["solutions", null, null], "/tools/ore-wtf/": ["solutions", null, null],
    "/whitelabel": ["whitelabel", "Your ORE Grid · ORE DOJO", null], "/create": ["whitelabel", "Put your collection on an ORE grid · ORE DOJO", null],
  };
  for (const c of new Set(Object.values(ORE_PAGE).map((v) => v[0]))) copyFileSync(`${ROOT}/scripts/page-og/ore-${c}.jpg`, `${OUT}/og/ore-${c}.jpg`);
  const pages = [
    ["index.html", "/", "The Pagoda — Degen Dojo Store, buy NFTs in ORE", null],
    ["market.html", "/market", null, "Buy Solana NFTs with ORE: Degen Dojo fighters plus other top collections."],
    ["list/index.html", "/list/", null, "List your NFT on Degen Dojo and get paid in ORE. It stays in your wallet until it sells."],
    ["mine.html", "/mine", "Mine ORE on the Degen Dojo Grid", "Mine ORE on a 25-tile grid of Degen Dojo fighters. Auto-mine from your wallet, or burn junk NFTs to fund it."],
    ["whitelabel.html", "/whitelabel", null, null],
    ["create.html", "/create", "Put Your Collection on the ORE Grid — Degen Dojo", "Paste 25 NFTs from your collection and preview your own branded ORE miner."],
    ["play/index.html", "/play/", null, null],
    ["play/degen-duel/index.html", "/play/degen-duel/", null, "Stat-card duel with the real Degen Dojo cards. Strike meets Guard, first to 5 knock-outs beats the Dojo."],
    ["dojo-flip/index.html", "/dojo-flip/", null, null],
    ["play/teto-wars/index.html", "/play/teto-wars/", null, "Roll the dice, grab TETO and outlast the Dojo on a crumbling board."],
    ["play/cluck-fu/index.html", "/play/cluck-fu/", null, "Eight chickens, one winner. Back a bird in the Dojo Derby and earn chances in the Dojo Pot."],
    ["play/cock-brawl/index.html", "/play/cock-brawl/", null, null],
    ["credits.html", "/credits", null, null],   // the copy Netlify serves, and the one with the /api/rpc patch
    ["pot/index.html", "/pot/", null, null],
    ["draw.html", "/draw", null, null],
    ["economy/index.html", "/economy/", null, null],
    ["jpeg-dojo/index.html", "/jpeg-dojo/", "JPEG DOJO — Outside the Gate · Degen Dojo", null],
    ["sweep/index.html", "/sweep/", null, null],
    ["orewizard/index.html", "/orewizard/", null, "Plan an ORE mining run: solo odds, split drip, Motherlode share and the real SOL cost, with live market numbers and five mining strategies."],
    ["tools/index.html", "/tools/", null, null],
    ["tools/ore-party/index.html", "/tools/ore-party/", null, null],
    ["tools/orestack/index.html", "/tools/orestack/", null, null],
    ["tools/rubypool/index.html", "/tools/rubypool/", null, null],
    ["tools/refinore/index.html", "/tools/refinore/", null, null],
    ["tools/nabla/index.html", "/tools/nabla/", null, null],
    ["tools/justmineore/index.html", "/tools/justmineore/", null, null],
    ["tools/hawg/index.html", "/tools/hawg/", null, null],
    ["tools/ore-wtf/index.html", "/tools/ore-wtf/", null, null],
    ["stats/index.html", "/stats/", null, null],
    ["gridland/index.html", "/gridland/", null, null],
    ["mine/vault.html", "/mine/vault", null, null],
    ["mine/lock.html", "/mine/lock", null, null],   // owner 11-28 Lock ORE   // owner 11-26: ORE DOJO pages that had no preview at all (ORE_PAGE fills them in)
    ["mine/sim.html", "/mine/sim", null, null],
    ["launch.html", "/launch", null, "Launch your NFT collection with Degen Dojo, priced in ORE."],
    ["launch/apply/index.html", "/launch/apply/", null, "Apply to launch your NFT collection with Degen Dojo."],
    ["become-a-preacher.html", "/become-a-preacher", null, null],
    ["reserve/index.html", "/reserve/", null, "What the Degen Dojo Reserve holds, read live from the chain."],
    ["privacy/index.html", "/privacy/", null, null],
    ["terms/index.html", "/terms/", null, null],
  ];
  const urls = [];
  for (const [rel, path, title0, desc0] of pages) {
    const ore = ORE_PAGE[path], title = ore?.[1] ?? title0, desc = ore?.[2] ?? desc0;
    const fp = `${OUT}/${rel}`;
    if (!existsSync(fp)) { console.log(`  ! ${rel} missing — left out of the sitemap`); continue; }
    // pot + duel carry their own noindex, Flip's preview tags point at the main site
    let h = readFileSync(fp, "utf8").replace(/<meta name="robots"[^>]*>\s*/gi, "").replace(/<meta (?:property="og:|name="twitter:)[^>]*>\s*/gi, "");
    if (title) h = h.replace(/<title>[^<]*<\/title>/i, () => `<title>${esc(title)}</title>`);
    if (desc) h = h.replace(/<meta name="description"[^>]*>\s*/i, "");
    const T = title ? esc(title) : h.match(/<title>([^<]*)<\/title>/i)[1].replace(/"/g, "&quot;");
    const D = desc ? esc(desc) : h.match(/<meta name="description" content="([^"]*)"/i)?.[1];
    if (!D) throw new Error(`${rel} has no description`);
    const url = (ore ? ORE_BASE : BASE) + path, img = ore ? `${ORE_BASE}/og/ore-${ore[0]}.jpg${ore[0] === "stats" ? "?v=1128" : ""}` : OG_CARD[path] ? `${BASE}/og/${OG_CARD[path]}.jpg` : OG_IMG;
    const tags = `<link rel="canonical" href="${url}">${desc ? `<meta name="description" content="${D}">` : ""}` +
      `<meta property="og:type" content="website"><meta property="og:site_name" content="${ore ? "ORE DOJO" : "Degen Dojo"}">${ore ? '<meta name="theme-color" content="#d0141f">' : ""}<meta property="og:title" content="${T}"><meta property="og:description" content="${D}">` +
      `<meta property="og:url" content="${url}"><meta property="og:image" content="${img}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="600">` +
      `<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${T}"><meta name="twitter:description" content="${D}"><meta name="twitter:image" content="${img}">`;
    writeFileSync(fp, h.replace(/<\/title>/i, () => `</title>\n${tags}`));
    urls.push(url);
  }
  // oredojo.com (owner 11-24 "need a better embed when pasting the url"): the page oredojo.com serves (/mine/easy.html) gets
  // its own ORE DOJO preview: title, description, the 1200×600 card (page-og/oredojo.jpg, made from the X banner scene) and
  // a red theme colour for Discord's side bar. Its links point at oredojo.com, not the store.
  {
    const fp = `${OUT}/mine/easy.html`;
    if (existsSync(fp)) {
      // owner 11-28: the home page's first box with the MiNE button (gen-ore-og.mjs home), replacing the banner scene
      copyFileSync(`${ROOT}/scripts/page-og/ore-home.jpg`, `${OUT}/og/oredojo.jpg`);
      const T = "ORE DOJO · Mine ORE every round", D = "Tap MiNE, pick your SOL and ORE DOJO mines ORE on Solana every round for you. Practice first with paper SOL. Stop anytime.";
      const url = "https://oredojo.com/", img = "https://oredojo.com/og/oredojo.jpg?v=1128";
      let h = readFileSync(fp, "utf8").replace(/<meta (?:property="og:|name="twitter:|name="description"|name="theme-color")[^>]*>\s*/gi, "").replace(/<link rel="canonical"[^>]*>\s*/gi, "")
        // owner 11-24 "change favicon for oredojo": the ORE DOJO logo as the tab / home-screen icon (scripts/ore-icons, cut by ore-favicon.cjs)
        .replace(/<link rel="(?:icon|shortcut icon|apple-touch-icon)"[^>]*>\s*/gi, "")
        // Next puts the layout's icon back from its page data after load, so point that one at the ORE DOJO icon too
        .replaceAll("/icon-192.png", "/ore-icons/oredojo-192.png");
      h = h.replace(/<title>[^<]*<\/title>/i, () => `<title>${T}</title>`);
      const tags = `<link rel="icon" type="image/png" sizes="32x32" href="/ore-icons/oredojo-32.png"><link rel="icon" type="image/png" sizes="48x48" href="/ore-icons/oredojo-48.png"><link rel="apple-touch-icon" href="/ore-icons/oredojo-180.png">` +
        `<link rel="canonical" href="${url}"><meta name="description" content="${D}"><meta name="theme-color" content="#d0141f">` +
        `<meta property="og:type" content="website"><meta property="og:site_name" content="ORE DOJO"><meta property="og:title" content="${T}"><meta property="og:description" content="${D}">` +
        `<meta property="og:url" content="${url}"><meta property="og:image" content="${img}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="600"><meta property="og:image:alt" content="ORE DOJO: a 5×5 grid of gold and blue diamonds under a rising sun">` +
        `<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${T}"><meta name="twitter:description" content="${D}"><meta name="twitter:image" content="${img}">`;
      writeFileSync(fp, h.replace(/<\/title>/i, () => `</title>
${tags}`));
      console.log("  oredojo.com preview card on mine/easy.html");
    }
  }
  // owner 11-28 "the transaction shows DD logo and not OOO logo": wallets (Phantom etc.) show the PAGE's icon in their
  // approve popup, so every ORE DOJO page (mine/*, stats, wizard, tools, whitelabel) carries the ORE DOJO icon, not DD's.
  {
    const ICONS = `<link rel="icon" type="image/png" sizes="32x32" href="/ore-icons/oredojo-32.png"><link rel="icon" type="image/png" sizes="48x48" href="/ore-icons/oredojo-48.png"><link rel="apple-touch-icon" href="/ore-icons/oredojo-180.png">`;
    let n = 0;
    for (const k of Object.keys(ORE_PAGE)) {
      const fp = `${OUT}${k}${k.endsWith("/") ? "index.html" : ".html"}`;
      if (!existsSync(fp)) continue;
      let h = readFileSync(fp, "utf8").replace(/<link rel="(?:icon|shortcut icon|apple-touch-icon)"[^>]*>\s*/gi, "").replaceAll("/icon-192.png", "/ore-icons/oredojo-192.png");
      h = /<\/title>/i.test(h) ? h.replace(/<\/title>/i, () => `</title>${ICONS}`) : h.replace(/<head[^>]*>/i, (m) => m + ICONS);
      writeFileSync(fp, h); n++;
    }
    console.log(`  ORE DOJO icon on ${n} ORE pages`);
  }
  writeFileSync(`${OUT}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${u}</loc></url>`).join("\n")}\n</urlset>\n`);
  console.log(`  Search + preview tags on ${urls.length} pages, sitemap.xml written.`);
}

writeFileSync(`${OUT}/404.html`, '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not found · Degen Dojo</title><body style="background:#0a0a0f;color:#e8e0d0;font:16px Inter,system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0"><div style="text-align:center"><h1 style="color:#e8b84b">Not found</h1><a href="/" style="color:#e8b84b">← Back to the store</a></div>');
// SKIN v2 (owner 11-14): every page takes the new site's look (site-v2) — top menu, Teko/Archivo, warm blacks.
// CSS + colour values only (apply-skin.mjs); --old-skin builds the store exactly as before.
// The miner's React menu (degen-dojo-ore StoreNav.tsx) points at /dd-logo-v2.png, so that file ships either way.
copyFileSync(`${ROOT}/scripts/site-v2/img/dd-logo-240.png`, `${OUT}/dd-logo-v2.png`);
if (!process.argv.includes("--old-skin")) {
  const { applySkin } = await import("./apply-skin.mjs");
  applySkin(OUT, { games: ["dojo-flip/index.html", "play/cluck-fu/index.html", "play/teto-wars/index.html", "play/degen-duel/index.html", "play/cock-brawl/index.html"], light: !process.argv.includes("--dark-store") });   // light Washi paper too (11-14); --dark-store = dark only
}
assertNoSecrets(OUT);   // never ship a key
if (process.argv.includes("--nozip")) { console.log(`\n[3/4] --nozip: folder only, no zip → ${OUT}`); process.exit(0); }
console.log("[3/4] Zipping for drag-and-drop…");
// PowerShell 5.1 writes backslash paths into zips, which Netlify then serves as
// 404s. The helper writes forward slashes (same one build-all.mjs uses).
const zps = `${ROOT}/scripts/zip-forward.ps1`.replaceAll("/", "\\");
execSync(
  `powershell -NoProfile -ExecutionPolicy Bypass -File "${zps}" -Src "${OUT.replaceAll("/", "\\")}" -Zip "${ZIP.replaceAll("/", "\\")}"`,
  { stdio: "inherit" },
);
assertZipClean(ZIP);   // scan what Netlify will actually receive (deletes the zip on a hit)

const kb = (p) => (readFileSync(p).length / 1024).toFixed(0);
console.log(`\n[4/4] ===== STORE READY FOR NETLIFY =====`);
console.log(`  index.html   ${kb(`${OUT}/index.html`)} KB`);
console.log(`  deploy zip   ${ZIP}  (${kb(ZIP)} KB)`);
console.log(`\n  Drag the zip onto https://app.netlify.com/drop (or a new site's Deploys tab).`);
console.log(`
  BEFORE CHECKOUT WORKS: set the env var SOLANA_RPC to your Helius URL in`);
console.log(`  Site configuration → Environment variables. The page calls /api/rpc, so the`);
console.log(`  key is never served to visitors.`);

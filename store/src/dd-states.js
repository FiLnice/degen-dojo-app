// Degen Dojo card states for the store pages that build a card picture from its mint alone (store cases, market
// shelves + drawer, List page, profile). degen/card-states.json — written by crack-batch.mjs and
// keeper-apply-repairs.mjs — lists the Cracked / Faded cards by the first 8 characters of the mint.
// 11-30: DDStates.card(mint) = the first card of one of the 420 or the plain art; DDStates.cardOf(mint) = frames.mjs cardOf;
//   DDStates.slides(mint, art) = drawer slides. (Before 11-30:) DDStates.cond(mint) → "Mint" | "Cracked" | "Faded"        DDStates.card(mint) → the picture to show: the card, or for a
//   cracked piece (in card-states "c": not a card) its PLAIN ORIGINAL ART, degen/img/<mint>.png (11-18: no belts, no torn
//   card — a piece that is not a card shows as plain art)
//   DDStates.ok() → true once the list arrived (until then, and if it fails, cond() says "Mint" for every card — the Pagoda
//   only trusts cond() when ok() is true)
//   DDStates.no(mint) → the card number (display only)        DDStates.path(mint, id) → "/<no>" (or "/old/<id>")
// Any <img> showing degen/card/<mint>.png or an old torn picture (directly or through the wsrv.nl resizer) of a piece that is not a
// card is switched to its plain art once the list arrives, and a torn picture of a repaired card to the card; so is every image
// added later — pages don't have to wait for it.
(function () {
  // 11-30 THE CARD SET (owner): only the 420 card NFTs are cards, and their NFT images ARE the cards (degen/playing/, degen/stat/),
  // then the original art. DDF = frames.mjs in the browser (build-store-deploy.mjs fills it in when it copies this file): cardOf
  // decides by MINT, so a stale Helius/DAS copy of the JSON never matters. Nothing cracks any more: card-states.json no longer
  // changes a picture. Any <img> still pointing at an old degen/card/ or card-cracked/ picture is switched to the fighter's
  // first card (one of the 420) or its plain original art (everyone else), here and on every image added later.
  var DDF = /*__DD_FRAME__*/null;
  var S3 = "https://degendojo.s3.us-west-1.amazonaws.com/degen/";
  var c = {}, m = {}, loaded = false, okList = false;
  function cond(mint) { var k = String(mint || "").slice(0, 8); return m[k] ? "Faded" : c[k] ? "Cracked" : "Mint"; }
  function cardOf(mint) { return DDF && DDF.cardOf ? DDF.cardOf(String(mint || "")) : null; }
  // the picture to show from the mint alone: its first card (playing card, else stat card), or the plain original art
  function card(mint) { var k = cardOf(mint); return k && k.imgs.length ? k.imgs[0] : S3 + "img/" + mint + ".png"; }
  // drawer / page slides: [[url, label], ...] = the cards in the NFT's own order, then the original art
  function slides(mint, art) {
    var k = cardOf(mint), out = [];
    if (k) { if (k.play) out.push([k.imgs[0], "Playing card"]); if (k.stat) out.push([k.imgs[k.play ? 1 : 0], "Stat card"]); }
    out.push([art || S3 + "img/" + mint + ".png", "Original art"]);
    return out;
  }
  var CARD_RE = /degen\/card(-cracked)?\/([1-9A-HJ-NP-Za-km-z]{32,44})\.png/;
  function fix(img) {
    var src = img.getAttribute("src") || "", plain = src;
    try { plain = decodeURIComponent(src); } catch (e) {}
    var hit = CARD_RE.exec(plain); if (!hit) return;
    var want = card(hit[2]);   // 11-30: an old collectible card picture → the fighter's new card, or its plain art
    // through the resizer: swap the inner url, keep its size options. Already right → leave it (no endless src rewrites)
    var next = plain === src ? want : src.replace(/([?&]url=)[^&]*/, "$1" + encodeURIComponent(want));
    if (next !== src && plain.indexOf(want) < 0) img.setAttribute("src", next);
  }
  // 11-30: no wait for card-states.json, the card set is built in
  function sweep(root) { (root.querySelectorAll ? root.querySelectorAll("img") : []).forEach(fix); if (root.tagName === "IMG") fix(root); }
  var ready = fetch(S3 + "card-states.json", { cache: "no-cache" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) {
      ((j && j.c) || []).forEach(function (k) { c[k] = 1; }); ((j && j.m) || []).forEach(function (k) { m[k] = 1; });
      okList = !!(j && j.c && j.c.length); loaded = true;
    })
    .catch(function () { loaded = true; });
  sweep(document);
  new MutationObserver(function (list) {
    list.forEach(function (x) {
      if (x.type === "attributes") fix(x.target);
      else x.addedNodes.forEach(function (n) { if (n.nodeType === 1) sweep(n); });
    });
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });
  // CARD NUMBERS (owner 2026-10-29): Framed #1–#42, Mint #43–#597, cracked the rest — degen/card-numbers.json (card-numbers.mjs).
  // DISPLAY + LINKS ONLY: pages keep every data lookup on the old fighter number (id). A page may inline a build-time
  // fallback as window.DD_CARD_NO (mint → no); the live map overrides it, so a repair shows without a rebuild.
  var nos = window.DD_CARD_NO || {};
  var numbersReady = fetch(S3 + "card-numbers.json", { cache: "no-cache" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) {
      var b = (j && j.byMint) || {};
      for (var k in b) if (b[k] && b[k].no != null) nos[k] = b[k].no;
      try { window.dispatchEvent(new Event("dd-cardno")); } catch (e) {}
    })
    .catch(function () {});
  function no(mint) { var v = nos[mint]; return v == null ? null : v; }
  // the link a card prints / opens: /<no>, or /old/<id> for a card that has no number yet (the old id route never moves)
  function hasNumbers() { for (var k in nos) return true; return false; }   // false until the renumbering is published
  function path(mint, id) { var n = no(mint); if (n != null) return "/" + n; if (id == null || id === "") return ""; return hasNumbers() ? "/old/" + id : "/" + id; }
  window.DDStates = { ready: ready, ok: function () { return okList; }, cond: cond, card: card, cardOf: cardOf, slides: slides, no: no, path: path, hasNumbers: hasNumbers, numbersReady: numbersReady };
})();

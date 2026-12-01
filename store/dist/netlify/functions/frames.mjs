// CARD FRAMES (owner 2026-11-18): the belts are gone. Every Degen Dojo card wears ONE frame by its TYPE — a single-colour border
// (no cream rim), the thin art lines in the same colour, corners concentric with the 4.73% outer curve:
//   Framed = the gold metal gradient (the 42 Framed, ex Belt "Red") · Mythic = black #151515 (the mythic races + the 1/1
//   characters, ex Belt "Black", 19) · Demon = green #2f8a2e · Degen = red #c0392b (everyone else).
// There is NO "Frame" trait: the Belt trait is simply removed from the cards' JSON, so the frame is worked out here:
//   gold   = FRAMED_MINTS (the 42, listed from the live Belt "Red" on 2026-11-18), or an old Belt "Red" / Condition "Framed"
//   mythic = a mythic Race or a 1/1 Character (or an old Belt "Black")      — the same rule belts.mjs used for Black
//   demon  = Race Demon(s)
//   degen  = every other card
// A piece is a CARD only when its metadata carries stats (Attack / Defence / Hitpoints / Power). The Rugged Dojo pieces coming
// back (plain original art, no stats) and any old Belt "Torn"/"None" piece are NOT cards: frameOf → null, shown as plain art.
// Race values are SINGULAR from 11-18 (Degen, Demon, Sensei, Oni Sensei, God, Rugger, Mutant …); raceName() maps the old
// plural values so code works with both during the switch. belts.mjs stays for the old one-off/keeper scripts only.
import { jsonForScript } from "./html-safe.mjs";
import { CARD420, CARD_V } from "./card-420.mjs";   // 11-30: the 420 card NFTs (gen-card-420.mjs)

export const GOLD = "linear-gradient(150deg,#f4e2b4 0%,#e8b84b 22%,#8b6020 55%,#e8b84b 82%,#f4e2b4 100%)";
// highest first (the order of the store's tower and of the legends)
export const FRAMES = [
  { key: "gold",   name: "Framed", who: "the 42 Framed",                              bg: GOLD,      rule: GOLD,      ink: "#e8b84b" },
  { key: "mythic", name: "Mythic", who: "the mythic races and the 1/1 characters", bg: "#151515", rule: "#151515", ink: "#151515" },
  { key: "demon",  name: "Demon",  who: "the Demons",                              bg: "#2f8a2e", rule: "#2f8a2e", ink: "#2f8a2e" },
  { key: "degen",  name: "Degen",  who: "every other fighter",                     bg: "#c0392b", rule: "#c0392b", ink: "#c0392b" },
];
export const FRAME = Object.fromEntries(FRAMES.map((f) => [f.key, f]));
export const frameRank = (key) => (FRAME[key] ? FRAMES.length - FRAMES.indexOf(FRAME[key]) : 0);   // gold 4 … degen 1, not a card 0

// the 42 Framed (live Belt "Red" on 2026-11-18, all Race Degen)
export const FRAMED_MINTS = ["23Syzsa1UwYEDxSZHTCr6dbguJ2zEPQvqd3jZWRAshsX","2AUAggmjjSTnLoLJqgZQhwgiH9TPBwEz7maTHZSgfdaN","2E4RuXkHycyCygoayHBc64jEdFRQLLYVVmNDLhwf26Tw","2rbfZykAtYrbA22j34Agxqpe1LMYhDjhsDMZrXs6CfzR","3Y6J19DWzvTVT5Fzh1QMraSdTuPVassDfH4ukT79CXW9","3cxDFCBxcRmskvZNkk3zJexijJeDSiPybd3gkra7TdBR","48ozo7tZgoYhHNRp1fSbNzgvUP3jC7NciyWJWVRZVeTr","4MZHb3FcTVvsRiavTfBtnmXnEzkjKRPYLUzYeK3EtSp4","4Tkx3Dx6zG5DXNckeXkUhYHAL5bMjMAxJ5QyLzyxVXXZ","4iN32LoeruzDVuHKWC3VxEpExD6fPb1GvNGQ2wCkK6y8","56Z1w94MJXCXrFSdYWuBs3Mmq2uRUsgEYzHCp6WNqYDD","5Xm1BWgd1XjtdMz4dsGWpcYeYzmsJvvzhhrsbMFkWadh","5beLMxYMYf4F1f47xZU5LA6JBjotGZeiekM2dNfRSuA8","5gYSVXQcPGhcFGvpbE8bUFEBmjmudRYiCjHqDkzdf715","5mMMaDGsKcngdUjye5nK7bHCKRKxH4VoViWiuMCKvTjg","6K4yfccHwnPLVZ8iwxsQWMCW3vdi8Aa7DQimbWCwkLh2","6inG6QAsuBbB1rkCDtDonJ3BsEphjjLxRjZpJfRjLiWv","6jTpKxdeEooRzDybjxBWTsMkCwsF1rSwiD61t5GWfFak","6otL9RNLYqfVASyvMc5UgAzyo6CBgnFr7Fxj1EMEjB9U","7UTc9ft8K6AqriHJZKUf5EjmvoAqVu91pLDPFThCbeos","7hjVuB2ERN4rtSTio1jMP96girQad37RHeszd6VMwJMA","7stZQyv3X6KKhzqKoPBAX8YwLnJQxam5i4mEuB69c8U8","7uNMUHUtuPuVG6CzDJAHNGtZ2cBjHwzs6CJUvLxn9NBE","7xXXqbuL1MmsnheGkga82kqKY9F9iR2WpRqQYW4ehghu","8v9ZLANWVWftyoBqaJ3cwENfoSUEaHoJBMNzSiQChFuy","9XgSneab4EZfDTDzdFZi3P8gFqnYXdVoJvtr2jtCThAs","9nCdnqL7jgENUibfE8ejsWhsnbu2uFGE6foVS8fY4eVb","AiYG3Kcm3bhcWeHaove85dscn84JUqFbkrY2FT4Bg1rz","C83TefFVMgYCnJ7BW4rkZAzD8NfMvNcPCjRgjvJT4HbA","CXPRd5PEfQg7eJ7qxo7LiwM3CX6sjVM9172KQ1tJbWNT","D1aZWfeRJ7B3nEdyt5hYA7vgbRvRjbir6YnbEnSTej3p","DKeSJZaTo2at4zjxKszvEb6cXucVBmkpnrknpVrzV4gM","EaEWvBN4xaRwjGkhagHHRBLQPzhr8CMNUEyGhA2xRDyA","Ej985YcRVki9AE6QZVAAZABTnMWhQn2fevJdKBSomnBp","FL3mE47WViFkVv2F7AVPN5FK3Wz1dUbiSs7eFhB5xA1c","FRQs6qeZLbcKXmiirhNxv9hNoWK5vQDsu2mG5LHQo48s","GX9FHDpTmZDN8SJ96NwXJaUEsUe9obQiq33L8sjcVd6k","GuYWa1TbY1DxK27fPM8dT6u2K4Di1da38qe2t6MuoeQo","H8N5pMeR6Q7mUd3KCQ6gJsbJhvL2uWo1mSUDCrpoV5kD","HiH654SVC4Y64UHW3q1kWWfW8MsaLn2179qi6WKkZEFy","J6vdiicx82Wr2GEaDKa36288zoo11ixYUudSsSdCSXfU","waVcqRhLC1KZfqKJ7i3xyptMJhYSp6d3W7as15TSv2x"];

// old plural Race values → the singular ones (11-18)
export const SINGULAR = { Degens: "Degen", Demons: "Demon", Senseis: "Sensei", "Oni Senseis": "Oni Sensei", Gods: "God", Ruggers: "Rugger", Mutants: "Mutant" };
export const raceName = (v) => (Object.prototype.hasOwnProperty.call(SINGULAR, v) ? SINGULAR[v] : v);
// an attributes array with Race singular (a new array; other entries are the same objects)
export const singularAttrs = (attrs) => (attrs || []).map((a) => (a && a.trait_type === "Race" && Object.prototype.hasOwnProperty.call(SINGULAR, a.value) ? { ...a, value: SINGULAR[a.value] } : a));

export const MYTHIC_RACE = /^(gods?|devil|ruggers?|derugger|oni senseis?|senseis?|mutants?|rowdy sensei|pirate)$/i;
export const DEMON_RACE = /^demons?$/i;
export const ONE_OF_ONE = /^(shigusa azuma|fever azuma|hakari|mao fuzen|melting goro|snakey oleg|bbq ben)$/i;   // the 1/1 characters (belts.mjs)
export const STAT_TRAITS = ["Attack", "Defence", "Defense", "Hitpoints", "Power", "Special Move Damage"];
export const FRAMED_SET = new Set(FRAMED_MINTS);

// attrs: [{trait_type, value}] · mint: the NFT's mint. → "gold" | "mythic" | "demon" | "degen", or null when it is not a card.
// 11-30 THE CARD SET (owner): ONLY the 420 in card-420.mjs are cards (or a JSON that carries a "Playing Card" / "Stat Card" trait).
// Their NFT images ARE the cards (degen/playing/, degen/stat/), then the original art. Gold = the 55 gold of the set. Everything
// else is plain art with no stats (the old Attack/Defence stats no longer make a card). Gold frame = the 42 Framed, as before.
function frameOf(attrs, mint) {
  const at = {}; for (const a of attrs || []) if (a && a.trait_type != null) at[String(a.trait_type)] = String(a.value);
  const c = CARD420[mint];
  if (!c && !("Playing Card" in at) && !("Stat Card" in at)) return null;
  if (FRAMED_SET.has(mint)) return "gold";   // the 42 Framed, as before (no printed card has a gold border)
  const race = at.Race || "";
  if (MYTHIC_RACE.test(race) || ONE_OF_ONE.test(at.Character || "")) return "mythic";
  if (DEMON_RACE.test(race)) return "demon";
  return "degen";
}
// the card of a mint: { play: "Deck A · 6♠" | null, stat: "STAT A" | null, gold, s: {strike,guard,spirit,chaos} | null,
//   imgs: [playing card?, stat card?] (S3, in the NFT's own order; the original art comes after them) } or null
function cardOf(mint) {
  const c = CARD420[mint]; if (!c) return null;
  const S = "https://degendojo.s3.us-west-1.amazonaws.com/degen/", imgs = [];
  if (c[0]) imgs.push(S + "playing/" + mint + ".png?v=" + CARD_V);
  if (c[1]) imgs.push(S + "stat/" + mint + ".png?v=" + CARD_V);
  return { play: c[0] || null, stat: c[1] || null, gold: !!c[6], s: c[1] ? { strike: c[2], guard: c[3], spirit: c[4], chaos: c[5] } : null, imgs: imgs };
}
// an NFT image that is a card picture (new playing / stat card, or an old collectible card), never the original art
const CARD_PIC = /\/degen\/(playing|stat|card|card-cracked)\//;
export { frameOf, cardOf, CARD_PIC };
export const isCard = (attrs, mint) => frameOf(attrs, mint) !== null;
export { CARD420, CARD_V };

// The border CSS, one class per frame: the card's background (shows as the border ring) + the thin rules in the same colour.
//   card: the card selector · rule: its thin rules · prefix: frame class prefix
export function frameCSS({ card, rule, prefix }) {
  return "\n" + FRAMES.map((f) => `${card}.${prefix}${f.key}{background:${f.bg};}\n.${prefix}${f.key} ${rule}{background:${f.rule};}`).join("\n") + "\n";
}

// The browser copy: a JS expression → { FRAMES, FRAME, frameOf(attrs, mint), isCard(attrs, mint), raceName(v), rank(key) }.
export function frameScript() {
  const fn = frameOf.toString() + "\n" + cardOf.toString();
  if (/<\/script|<!--/i.test(fn)) throw new Error("frames.mjs frameOf can't be inlined in a <script>");
  return `(function(){var FRAMES=${jsonForScript(FRAMES)},FRAME={},FRAMED_SET=new Set(${jsonForScript(FRAMED_MINTS)}),SINGULAR=${jsonForScript(SINGULAR)},`
    + `MYTHIC_RACE=${MYTHIC_RACE},DEMON_RACE=${DEMON_RACE},ONE_OF_ONE=${ONE_OF_ONE},STAT_TRAITS=${jsonForScript(STAT_TRAITS)},CARD420=${jsonForScript(CARD420)},CARD_V=${jsonForScript(CARD_V)},CARD_PIC=${CARD_PIC};`
    + `FRAMES.forEach(function(f){FRAME[f.key]=f;});\n${fn}\n`
    + `function raceName(v){return Object.prototype.hasOwnProperty.call(SINGULAR,v)?SINGULAR[v]:v;}`
    + `function rank(k){var i=FRAMES.indexOf(FRAME[k]);return i<0?0:FRAMES.length-i;}`
    + `return {FRAMES:FRAMES,FRAME:FRAME,frameOf:frameOf,cardOf:cardOf,CARD_PIC:CARD_PIC,isCard:function(a,m){return frameOf(a,m)!==null;},raceName:raceName,rank:rank};})()`;
}

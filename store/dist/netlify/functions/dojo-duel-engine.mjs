/* Degen Duel — the ONE deterministic engine, shared by the browser (to deal &
 * animate) and the server (to verify the winner). Both run this from the same
 * committed seed, so they agree.
 *
 * Duel is a best-of-8 card game: from a seeded shuffle you and the Dojo each get 8
 * fighters (both hands visible); each round a seeded battle-stat is chosen; YOU pick
 * which of your cards to play, the Dojo always plays its best card for that stat;
 * higher value wins the round. The only player input is the ORDER you play your 8
 * cards — a permutation of [0..7] — so the outcome is a pure function of (seed, picks).
 *
 *   import { simulate, makeRng } from './dojo-duel-engine.mjs'
 *   simulate(pool, seedHex, [2,0,3,1,7,4,6,5])  → 'me' | 'dojo' | 'draw'
 *
 * `pool` is [atk,def,hp,dmg] per fighter in the FIXED buildPool order (see
 * duel-pool.mjs). `picks[r]` = index (0..7) of the hand card you played in round r.
 */
const ROUNDS = 8, HAND = 8, STATS = 4;   // 8 rounds, 8 cards each side, 4 battle stats

export function makeRng(seedHex) {
  let h = 2166136261 >>> 0;
  const s = String(seedHex);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// Reproduce the page's draw order EXACTLY: pickHands() shuffles the whole pool then
// takes 16 (8 each); then one battle-stat is drawn per round. Same rng → same game.
export function deal(pool, rng) {
  const n = pool.length;
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = rng() * (i + 1) | 0; const t = idx[i]; idx[i] = idx[j]; idx[j] = t; }  // Fisher-Yates == page's pickHands
  const hand = idx.slice(0, 16);
  const you = hand.slice(0, 8).map((i) => pool[i]);
  const dojo = hand.slice(8, 16).map((i) => pool[i]);
  const stats = [];
  for (let r = 0; r < ROUNDS; r++) stats.push(rng() * STATS | 0);   // Math.floor(rng()*4)
  return { you, dojo, stats };
}

// Play it out. picks = a permutation of [0..3]: which hand card you played each round.
export function simulate(pool, seedHex, picks) {
  const { you, dojo, stats } = deal(pool, makeRng(seedHex));
  const usedY = [false, false, false, false], usedD = [false, false, false, false];
  let sY = 0, sD = 0;
  for (let r = 0; r < ROUNDS; r++) {
    const k = stats[r];
    const yi = picks[r];
    if (yi < 0 || yi >= HAND || usedY[yi]) throw new Error("illegal pick");
    // the Dojo plays its BEST unused card for this stat (first max on ties — matches reduce)
    let di = -1;
    for (let i = 0; i < HAND; i++) { if (!usedD[i] && (di < 0 || dojo[i][k] > dojo[di][k])) di = i; }
    const yv = you[yi][k], dv = dojo[di][k];
    if (yv > dv) sY++; else if (yv < dv) sD++;   // tie → no point to either (matches the page)
    usedY[yi] = true; usedD[di] = true;
  }
  return sY > sD ? "me" : sY < sD ? "dojo" : "draw";
}

/* ── v2: SERVER-LOCKED ROUNDS (security audit DD-02) ─────────────────────────────────────────
 * v1 revealed the seed at start, and the seed fixed all 8 battle stats — so a player could try
 * all 40,320 card orders offline and submit a guaranteed win. In v2 the seed stays on the server
 * until the duel is over:
 *   • the HANDS still come from makeRng(seed) (both hands are shown to the player anyway — and
 *     that 32-bit rng state reveals nothing about the stats below);
 *   • the 8 battle stats come from SHA-256(seed + ":duel-stats") — unknowable without the seed;
 *   • the player sees round r's stat, submits ONE card, the server resolves it and only then
 *     reveals round r+1's stat. After round 8 the seed is revealed; anyone can check
 *     sha256(seed) == the commitment published at start and replay the whole duel.
 */
export const DUEL_V2 = 2;
export const STATS_TAG = ":duel-stats";

// pool indices of both hands (same shuffle as deal())
export function dealHands(pool, seedHex) {
  const rng = makeRng(seedHex), n = pool.length;
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = rng() * (i + 1) | 0; const t = idx[i]; idx[i] = idx[j]; idx[j] = t; }
  return { you: idx.slice(0, HAND), dojo: idx.slice(HAND, HAND * 2) };
}

// the 8 battle stats from the SHA-256 digest of (seedHex + STATS_TAG): one byte per round, % 4
// (256 is a multiple of 4, so every stat is equally likely)
export function statsFromDigest(digest) {
  const b = digest instanceof Uint8Array ? digest : new Uint8Array(digest);
  return Array.from({ length: ROUNDS }, (_, r) => b[r] % STATS);
}
export async function roundStats(seedHex) {   // browser + Node 18+ (Web Crypto)
  const d = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(seedHex) + STATS_TAG));
  return statsFromDigest(new Uint8Array(d));
}

// One round. state = { round, usedY:[8], usedD:[8], sY, sD }; hands hold pool indices; pick = hand slot 0..7.
// The Dojo plays its BEST unused card for the stat (first max on ties), exactly as in v1.
export function playRound(pool, hands, stats, state, pick) {
  const r = state.round;
  if (r < 0 || r >= ROUNDS) throw new Error("duel is over");
  if (!Number.isInteger(pick) || pick < 0 || pick >= HAND || state.usedY[pick]) throw new Error("illegal pick");
  const k = stats[r];
  let di = -1;
  for (let i = 0; i < HAND; i++) { if (!state.usedD[i] && (di < 0 || pool[hands.dojo[i]][k] > pool[hands.dojo[di]][k])) di = i; }
  const yv = pool[hands.you[pick]][k], dv = pool[hands.dojo[di]][k];
  const res = yv > dv ? "w" : yv < dv ? "l" : "t";
  const usedY = state.usedY.slice(), usedD = state.usedD.slice();
  usedY[pick] = true; usedD[di] = true;
  return { k, yi: pick, di, r: res,
    state: { round: r + 1, usedY, usedD, sY: state.sY + (res === "w" ? 1 : 0), sD: state.sD + (res === "l" ? 1 : 0) } };
}
export const freshState = () => ({ round: 0, usedY: Array(HAND).fill(false), usedD: Array(HAND).fill(false), sY: 0, sD: 0 });
export const winnerOf = (st) => (st.sY > st.sD ? "me" : st.sY < st.sD ? "dojo" : "draw");

// Replay a whole v2 duel (verification): picks = the 8 hand slots played, in order.
export function simulateV2(pool, seedHex, stats, picks) {
  const hands = dealHands(pool, seedHex);
  let st = freshState();
  for (let r = 0; r < ROUNDS; r++) st = playRound(pool, hands, stats, st, picks[r]).state;
  return winnerOf(st);
}

/* ── v3: STAT-CARD DUEL (11-30, the 240 stat cards of the 420) ──────────────────────────────────
 * Cards are [strike, guard, spirit, chaos] in the FIXED duel-pool.mjs order (sorted by mint).
 *   • Seeded shuffle: you get pool cards deck[0..20], the Dojo deck[20..40]. Each side holds 3.
 *   • Turns alternate, you attack first. The attacker plays 1 card's STRIKE (or, once per game,
 *     its CHAOS); the defender answers with 1 card's GUARD. Guard higher = blocked, lower = KO
 *     (attacker scores 1), equal = higher SPIRIT wins (equal Spirit = blocked).
 *   • Both played cards leave; each side draws back to 3. First to 5 KOs wins; if the cards run
 *     out, more KOs wins (equal = draw).
 * Security (audit DD-02, same model as v2): the seed stays on the server until the duel is over.
 * The shuffle comes from SHA-256(seed + ":duel-v3:" + block), so seeing your own cards tells you
 * nothing about the Dojo's hidden hand or the draws to come (a 32-bit rng state could be
 * brute-forced from a few cards). The server keeps the full state, sends viewV3() only, resolves
 * every move with stepV3(), and reveals the seed at the end so anyone can replay simulateV3().
 */
export const DUEL_V3 = 3;
export const V3_TAG = ":duel-v3:";
const V3_DECK = 20, V3_HAND = 3, V3_WIN = 5, CHAOS_EDGE = 10;
const S_STRIKE = 0, S_GUARD = 1, S_SPIRIT = 2, S_CHAOS = 3;

// small synchronous SHA-256 (the engine must be sync and identical in browser and Node)
const SHA_K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
export function sha256Words(str) {   // → 8 big-endian uint32 words
  const msg = new TextEncoder().encode(String(str)), len = msg.length;
  const nb = ((len + 9 + 63) >> 6) << 6, b = new Uint8Array(nb);
  b.set(msg); b[len] = 0x80;
  const bits = len * 8; b[nb - 4] = bits >>> 24; b[nb - 3] = bits >>> 16; b[nb - 2] = bits >>> 8; b[nb - 1] = bits;
  b[nb - 5] = Math.floor(bits / 4294967296);
  const H = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  const W = new Uint32Array(64), ror = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < nb; o += 64) {
    for (let i = 0; i < 16; i++) W[i] = (b[o + 4 * i] << 24) | (b[o + 4 * i + 1] << 16) | (b[o + 4 * i + 2] << 8) | b[o + 4 * i + 3];
    for (let i = 16; i < 64; i++) {
      const s0 = ror(W[i - 15], 7) ^ ror(W[i - 15], 18) ^ (W[i - 15] >>> 3), s1 = ror(W[i - 2], 17) ^ ror(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
    }
    let a = H[0], bb = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + W[i]) | 0;
      const t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
    }
    H[0] += a; H[1] += bb; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return Array.from(H);
}

// the shuffled pool indices from a SHA-256 counter stream of the seed
function shuffleV3(n, seedHex) {
  let block = 0, buf = [], k = 0;
  const next = () => { if (k >= buf.length) { buf = sha256Words(String(seedHex) + V3_TAG + block++); k = 0; } return buf[k++]; };
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(next() / 4294967296 * (i + 1)); const t = idx[i]; idx[i] = idx[j]; idx[j] = t; }
  return idx;
}

// does a GUARD card stop this attack? higher Guard blocks; equal Guard → higher Spirit wins, equal Spirit = blocked
export function blocksV3(pool, defIdx, atkIdx, atkVal) {
  const g = pool[defIdx][S_GUARD];
  if (g !== atkVal) return g > atkVal;
  return pool[defIdx][S_SPIRIT] >= pool[atkIdx][S_SPIRIT];
}

// Dojo AI. Defend: the LOWEST Guard that still blocks; none blocks → throw the lowest Guard (ties: first slot).
function dojoDefend(pool, hand, atkIdx, atkVal) {
  let best = -1, low = -1;
  for (let i = 0; i < hand.length; i++) {
    const g = pool[hand[i]][S_GUARD];
    if (low < 0 || g < pool[hand[low]][S_GUARD]) low = i;
    if (blocksV3(pool, hand[i], atkIdx, atkVal) && (best < 0 || g < pool[hand[best]][S_GUARD])) best = i;
  }
  return best >= 0 ? best : low;
}
// Attack: Chaos (once) when its best Chaos beats its best Strike by 10+, else the highest Strike (ties: first slot).
function dojoAttack(pool, hand, chaosUsed) {
  let s = 0, c = 0;
  for (let i = 1; i < hand.length; i++) {
    if (pool[hand[i]][S_STRIKE] > pool[hand[s]][S_STRIKE]) s = i;
    if (pool[hand[i]][S_CHAOS] > pool[hand[c]][S_CHAOS]) c = i;
  }
  if (!chaosUsed && pool[hand[c]][S_CHAOS] - pool[hand[s]][S_STRIKE] >= CHAOS_EDGE) return { slot: c, chaos: true };
  return { slot: s, chaos: false };
}

const cloneSide = (p) => ({ hand: p.hand.slice(), deck: p.deck.slice(), chaos: !!p.chaos });
const cloneV3 = (st) => ({ v: DUEL_V3, you: cloneSide(st.you), dojo: cloneSide(st.dojo), sY: st.sY, sD: st.sD, turn: st.turn,
  pending: st.pending ? { ...st.pending } : null, over: st.over, n: st.n });

export function dealV3(pool, seedHex) {
  if (!Array.isArray(pool) || pool.length < V3_DECK * 2) throw new Error("pool too small");
  const idx = shuffleV3(pool.length, seedHex);
  const side = (from) => { const deck = idx.slice(from, from + V3_DECK); return { hand: deck.slice(0, V3_HAND), deck: deck.slice(V3_HAND), chaos: false }; };
  return { v: DUEL_V3, you: side(0), dojo: side(V3_DECK), sY: 0, sD: 0, turn: "you", pending: null, over: null, n: 0 };
}

// one exchange (mutates the CLONE st): attacker slot vs defender slot → { by, atk, chaos, val, def, guard, ko, sY, sD }
function exchange(pool, st, by, aSlot, chaos, dSlot) {
  const A = st[by], D = st[by === "you" ? "dojo" : "you"];
  const atk = A.hand[aSlot], def = D.hand[dSlot];
  const val = pool[atk][chaos ? S_CHAOS : S_STRIKE], guard = pool[def][S_GUARD];
  const ko = !blocksV3(pool, def, atk, val);
  if (chaos) A.chaos = true;
  if (ko) { if (by === "you") st.sY++; else st.sD++; }
  A.hand.splice(aSlot, 1); D.hand.splice(dSlot, 1);
  for (const P of [A, D]) while (P.hand.length < V3_HAND && P.deck.length) P.hand.push(P.deck.shift());
  st.n++;
  if (st.sY >= V3_WIN || st.sD >= V3_WIN || !st.you.hand.length || !st.dojo.hand.length)
    st.over = st.sY > st.sD ? "me" : st.sY < st.sD ? "dojo" : "draw";
  return { by, atk, chaos: !!chaos, val, def, guard, ko, sY: st.sY, sD: st.sD };
}

// The player's move = { card: hand slot, chaos?: true (attack only, once per game) }. Pure: returns a NEW state.
// When it becomes the Dojo's turn it attacks at once (state.pending); the player's next move defends it.
export function stepV3(pool, state, move) {
  if (!state || state.v !== DUEL_V3) throw new Error("not a v3 duel");
  if (state.over) throw new Error("duel is over");
  const st = cloneV3(state), card = move && move.card, chaos = !!(move && move.chaos);
  if (!Number.isInteger(card) || card < 0 || card >= st.you.hand.length) throw new Error("illegal card");
  const events = [];
  if (st.turn === "you") {
    if (chaos && st.you.chaos) throw new Error("chaos already used");
    const v = pool[st.you.hand[card]][chaos ? S_CHAOS : S_STRIKE];
    events.push(exchange(pool, st, "you", card, chaos, dojoDefend(pool, st.dojo.hand, st.you.hand[card], v)));
  } else {
    if (chaos) throw new Error("chaos is for attacking");
    const p = st.pending; if (!p) throw new Error("no attack to defend");
    events.push(exchange(pool, st, "dojo", p.slot, p.chaos, card));
  }
  st.pending = null;
  st.turn = st.turn === "you" ? "dojo" : "you";
  if (!st.over && st.turn === "dojo") {
    const a = dojoAttack(pool, st.dojo.hand, st.dojo.chaos), atk = st.dojo.hand[a.slot];
    st.pending = { slot: a.slot, card: atk, chaos: a.chaos, val: pool[atk][a.chaos ? S_CHAOS : S_STRIKE] };
  }
  return { state: st, events };
}

// What the player may see: own hand + deck count, the Dojo's hand COUNT, scores, whose turn, and the
// Dojo's attack card when the player must defend. Never the Dojo's hand or either deck order.
export function viewV3(st) {
  return { v: DUEL_V3, hand: st.you.hand.slice(), deck: st.you.deck.length, chaos: st.you.chaos,
    dojoHand: st.dojo.hand.length, dojoDeck: st.dojo.deck.length, dojoChaos: st.dojo.chaos,
    sY: st.sY, sD: st.sD, turn: st.turn, win: V3_WIN, n: st.n,
    attack: st.pending ? { card: st.pending.card, chaos: st.pending.chaos, val: st.pending.val } : null,
    over: st.over };
}

// Replay a whole v3 duel (verification): moves = the player's moves in order → { winner, state }
export function simulateV3(pool, seedHex, moves) {
  let st = dealV3(pool, seedHex);
  for (const m of moves) st = stepV3(pool, st, m).state;
  if (!st.over) throw new Error("duel not finished");
  return { winner: st.over, state: st };
}

if (typeof window !== "undefined") window.DuelEngine = { simulate, makeRng, deal, dealHands, roundStats, statsFromDigest, playRound, freshState, winnerOf, simulateV2, DUEL_V2, DUEL_V3, dealV3, stepV3, viewV3, simulateV3, blocksV3, sha256Words };

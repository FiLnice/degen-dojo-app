// Which tiles are SOLO and which are SPLIT in a round (owner 11-15, Practice mode). ORE's round.rs distribution_mask():
// keccak256(round id, u64 LE) seeds a Fisher-Yates shuffle of tiles 0..24; the first 10 shuffled tiles are solo, the
// other 15 split. It depends only on the round id, so it is known as soon as the round exists.
// keccak256 here is the original Keccak (Solana's keccak::hashv), written out so the store needs no extra package.

const RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n, 0x000000000000808bn, 0x0000000080000001n,
  0x8000000080008081n, 0x8000000000008009n, 0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n,
  0x000000000000800an, 0x800000008000000an, 0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
const M64 = (1n << 64n) - 1n;
const rotl = (x: bigint, n: number) => (n === 0 ? x : ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M64);

function keccakF(s: bigint[]) {
  for (let r = 0; r < 24; r++) {
    const c = [0, 1, 2, 3, 4].map((x) => s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20]);
    for (let x = 0; x < 5; x++) {
      const d = c[(x + 4) % 5] ^ rotl(c[(x + 1) % 5], 1);
      for (let y = 0; y < 25; y += 5) s[x + y] ^= d;
    }
    const b: bigint[] = Array(25).fill(0n);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) b[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(s[x + 5 * y], ROT[x + 5 * y]);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) s[x + 5 * y] = b[x + 5 * y] ^ (~b[((x + 1) % 5) + 5 * y] & M64 & b[((x + 2) % 5) + 5 * y]);
    s[0] ^= RC[r];
  }
}

/** keccak256 of a short message (under one 136-byte block, which is all this needs). */
export function keccak256(msg: Uint8Array): Uint8Array {
  if (msg.length >= 136) throw new Error("keccak256: message too long for this helper");
  const block = new Uint8Array(136);
  block.set(msg);
  block[msg.length] ^= 0x01; // Keccak padding (not SHA3's 0x06)
  block[135] ^= 0x80;
  const s: bigint[] = Array(25).fill(0n);
  for (let i = 0; i < 17; i++) {
    let w = 0n;
    for (let k = 7; k >= 0; k--) w = (w << 8n) | BigInt(block[i * 8 + k]);
    s[i] ^= w;
  }
  keccakF(s);
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++) for (let k = 0; k < 8; k++) out[i * 8 + k] = Number((s[i] >> BigInt(8 * k)) & 0xffn);
  return out;
}

/** The round's solo tiles as a bit mask (bit i set = tile i is SOLO; clear = SPLIT). Exactly 10 bits set. */
export function distributionMask(roundId: bigint): number {
  const id = new Uint8Array(8);
  new DataView(id.buffer).setBigUint64(0, roundId, true);
  let rnd = keccak256(id), off = 0;
  const idx = Array.from({ length: 25 }, (_, i) => i);
  for (let i = 24; i >= 1; i--) {
    if (off + 2 > rnd.length) { rnd = keccak256(rnd); off = 0; }
    const r = rnd[off] | (rnd[off + 1] << 8);
    const j = r % (i + 1);
    [idx[i], idx[j]] = [idx[j], idx[i]];
    off += 2;
  }
  let mask = 0;
  for (const t of idx.slice(0, 10)) mask |= 1 << t;
  return mask;
}

/** true for each of the 25 tiles that is SOLO this round. */
export const soloTiles = (roundId: bigint) => {
  const m = distributionMask(roundId);
  return Array.from({ length: 25 }, (_, i) => (m & (1 << i)) !== 0);
};

/** owner 11-30: an automation's FIRST deploy funds its stored start squares (ORE deploy.rs: total_sol_spent == 0 → mask);
 *  only later rounds use the solo / split groups. So the start squares are taken from the solo / split groups of the round
 *  the first deploy will most likely land in (null → no round known, keep the old squares). */
export const firstSquares = (roundId: bigint | null | undefined, solo: number, split: number): boolean[] | null => {
  if (roundId == null) return null;
  const m = soloTiles(roundId);
  let so = solo, sp = split;
  return m.map((isSolo) => (isSolo ? so-- > 0 : sp-- > 0));
};
/** this round while it has more than 12 s to go, else the next one (where a deploy sent now will land) */
export const firstRoundId = (round: { id: bigint } | null | undefined, phase?: string | null, secondsLeft?: number): bigint | null =>
  !round ? null : phase == null || (phase === "mining" && (secondsLeft ?? 0) > 12) ? round.id : round.id + 1n;

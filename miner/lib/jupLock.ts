// owner 11-28 "a Jupiter lock in the Vault": lock ORE or stORE to your OWN wallet until a date, with Jupiter Lock
// (LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn: open source, audited by OtterSec + Sec3, no fee). The tokens sit in
// Jupiter Lock's escrow, never with ORE DOJO, and can be claimed here or on lock.jup.ag even if ORE DOJO is gone.
// Instruction layouts are from the program's own on-chain Anchor IDL (v0.4.0 "locker").
//
// Safety, enforced HERE (not left to the page):
//   - recipient is always the signer (sender): a lock can only ever come back to the wallet that made it
//   - cancel_mode 0 and update_recipient_mode 0: nobody (not us, not Jupiter, not the user) can cancel or redirect it
//   - only the ORE and stORE mints, only the classic Token program, only Jupiter Lock's program id
//   - one cliff at the unlock time for the whole amount (no vesting schedule to get wrong)
import { PublicKey, SystemProgram, TransactionInstruction, type AccountInfo } from "@solana/web3.js";

export const LOCK_PROGRAM = new PublicKey("LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn");
export const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

/** The two tokens the Vault can lock (both 11 decimals, classic Token program). */
export const LOCK_TOKENS = {
  ORE: { mint: new PublicKey("oreoU2P8bN6jkk3jbaiVxYnG1dCXcYxwhwyK9jSybcp"), decimals: 11, label: "ORE" },
  // ORE's own liquid staking (ore-lst-api STORE_MINT_ADDRESS); NOT sTorERYB…, which is a different program's token
  stORE: { mint: new PublicKey("storenSbvkfzircixnaosc5CbzNZVrHJ6S3EKrS1yqR"), decimals: 11, label: "stORE" },
} as const;
export type LockToken = keyof typeof LOCK_TOKENS;
export const tokenOfMint = (mint: PublicKey): LockToken | null =>
  mint.equals(LOCK_TOKENS.ORE.mint) ? "ORE" : mint.equals(LOCK_TOKENS.stORE.mint) ? "stORE" : null;

const CREATE_V2 = Uint8Array.from([181, 155, 104, 183, 182, 128, 35, 47]);
const CLAIM_V2 = Uint8Array.from([229, 87, 46, 162, 21, 157, 231, 114]);
const CLOSE = Uint8Array.from([221, 185, 95, 135, 136, 67, 252, 87]);   // close_vesting_escrow
export const ESCROW_DISC = Uint8Array.from([244, 119, 183, 4, 73, 116, 135, 195]);

export const ata = (owner: PublicKey, mint: PublicKey) =>
  PublicKey.findProgramAddressSync([owner.toBuffer(), TOKEN_PROGRAM.toBuffer(), mint.toBuffer()], ATA_PROGRAM)[0];
export const escrowPda = (base: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("escrow"), base.toBuffer()], LOCK_PROGRAM)[0];
const eventAuthority = () => PublicKey.findProgramAddressSync([Buffer.from("__event_authority")], LOCK_PROGRAM)[0];

/** Associated token account, created only if missing (ATA program "CreateIdempotent" = 1). */
export function createAtaIdempotent(payer: PublicKey, owner: PublicKey, mint: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: ATA_PROGRAM,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata(owner, mint), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
}

const u64 = (v: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(v); return b; };

/**
 * The lock: [create the escrow's token account if needed, create_vesting_escrow_v2]. `base` is a fresh keypair's
 * public key (it only seeds the escrow address and signs once; it has no power over the lock afterwards).
 * `amount` is in base units (11 decimals). The whole amount unlocks at `unlockAt` (unix seconds).
 */
export function lockIxs(owner: PublicKey, base: PublicKey, token: LockToken, amount: bigint, unlockAt: number, now: number): TransactionInstruction[] {
  const mint = LOCK_TOKENS[token].mint;
  if (amount <= 0n) throw new Error("Nothing to lock");
  if (!Number.isInteger(unlockAt) || unlockAt <= now + 60) throw new Error("The unlock date must be in the future");
  if (unlockAt > now + 10 * 366 * 86400) throw new Error("Pick a date within 10 years");
  const escrow = escrowPda(base);
  const params = Buffer.concat([
    // the same settings lock.jup.ag uses for a plain "until a date" lock (checked on a real escrow 11-28), so ours show
    // the same there: start = cliff = the unlock time, the whole amount at the cliff, one empty daily period after it
    u64(BigInt(unlockAt)), // vesting_start_time
    u64(BigInt(unlockAt)), // cliff_time: everything unlocks here
    u64(86400n),           // frequency (must not be 0)
    u64(amount),           // cliff_unlock_amount = the whole amount
    u64(0n),               // amount_per_period: nothing more after the cliff
    u64(1n),               // number_of_period
    Buffer.from([0]),      // update_recipient_mode 0: nobody can change who gets it back
    Buffer.from([0]),      // cancel_mode 0: nobody can cancel it
    Buffer.from([0]),      // remaining_accounts_info: None (no transfer hook)
  ]);
  const create = new TransactionInstruction({
    programId: LOCK_PROGRAM,
    keys: [
      { pubkey: base, isSigner: true, isWritable: true },
      { pubkey: escrow, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: ata(escrow, mint), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: true },                // sender
      { pubkey: ata(owner, mint), isSigner: false, isWritable: true },    // sender_token
      { pubkey: owner, isSigner: false, isWritable: false },              // recipient = the same wallet, always
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: eventAuthority(), isSigner: false, isWritable: false },
      { pubkey: LOCK_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([Buffer.from(CREATE_V2), params]),
  });
  return [createAtaIdempotent(owner, escrow, mint), create];
}

/**
 * Close a fully claimed lock: the lock's account and its token account are closed and their rent (about 0.005 SOL)
 * goes back to the creator, who must sign. For our locks creator = recipient = the owner. The program refuses
 * (ClaimingIsNotFinished) while anything is still unclaimed, so this can never lose tokens.
 */
export function closeIx(owner: PublicKey, escrow: PublicKey, mint: PublicKey): TransactionInstruction {
  if (!tokenOfMint(mint)) throw new Error("Not an ORE or stORE lock");
  const metadata = PublicKey.findProgramAddressSync([Buffer.from("escrow_metadata"), escrow.toBuffer()], LOCK_PROGRAM)[0];
  return new TransactionInstruction({
    programId: LOCK_PROGRAM,
    keys: [
      { pubkey: escrow, isSigner: false, isWritable: true },
      { pubkey: metadata, isSigner: false, isWritable: true },             // empty for our locks (none is made)
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: ata(escrow, mint), isSigner: false, isWritable: true },
      { pubkey: ata(owner, mint), isSigner: false, isWritable: true },     // creator_token: any dust left goes here
      { pubkey: owner, isSigner: true, isWritable: true },                 // creator: gets the rent back
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
      { pubkey: MEMO_PROGRAM, isSigner: false, isWritable: false },
      { pubkey: eventAuthority(), isSigner: false, isWritable: false },
      { pubkey: LOCK_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([Buffer.from(CLOSE), Buffer.from([0])]),   // remaining_accounts_info: None
  });
}

/** Claim what has unlocked back to the owner's wallet (its token account is created first if it was closed).
 *  With `close` (only when this claim takes the lock to fully claimed, and the owner made it) the rent comes back too. */
export function claimIxs(owner: PublicKey, escrow: PublicKey, mint: PublicKey, close = false): TransactionInstruction[] {
  if (!tokenOfMint(mint)) throw new Error("Not an ORE or stORE lock");
  const claim = new TransactionInstruction({
    programId: LOCK_PROGRAM,
    keys: [
      { pubkey: escrow, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: ata(escrow, mint), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: true },               // recipient
      { pubkey: ata(owner, mint), isSigner: false, isWritable: true },   // recipient_token
      { pubkey: MEMO_PROGRAM, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
      { pubkey: eventAuthority(), isSigner: false, isWritable: false },
      { pubkey: LOCK_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([Buffer.from(CLAIM_V2), u64(18446744073709551615n), Buffer.from([0])]),   // max_amount: all of it
  });
  return close ? [createAtaIdempotent(owner, owner, mint), claim, closeIx(owner, escrow, mint)] : [createAtaIdempotent(owner, owner, mint), claim];
}

export type MyLock = {
  escrow: PublicKey; token: LockToken; mint: PublicKey;
  total: bigint; claimed: bigint; unlockAt: number; cancelled: boolean; cancelMode: number;
  mine: boolean;   // the owner also made it (creator), so the owner gets the rent back when it is closed
};

/** Decode a VestingEscrow (8 disc + recipient, mint, creator, base + bump/modes/flag/pad + u64s). Null if not ours. */
export function decodeLock(pubkey: PublicKey, info: AccountInfo<Buffer> | { data: Buffer }, owner: PublicKey): MyLock | null {
  const d = info.data;
  if (d.length < 8 + 128 + 8 + 80 || !Buffer.from(d.subarray(0, 8)).equals(Buffer.from(ESCROW_DISC))) return null;
  const recipient = new PublicKey(d.subarray(8, 40)), mint = new PublicKey(d.subarray(40, 72));
  const token = tokenOfMint(mint);
  if (!token || !recipient.equals(owner)) return null;
  const cancelMode = d[8 + 128 + 2];
  const o = 8 + 128 + 8;   // after the 4 keys and the 8 bytes of bump / modes / flag / padding
  const r = (i: number) => d.readBigUInt64LE(o + i * 8);
  const cliffTime = r(0), cliffAmt = r(2), perPeriod = r(3), periods = r(4), claimed = r(5), cancelledAt = r(7);
  const freq = r(1);
  const total = cliffAmt + perPeriod * periods;
  const unlockAt = Number(cliffTime + (perPeriod > 0n && periods > 0n ? freq * periods : 0n));   // the last unlock (just the cliff for date locks)
  const mine = new PublicKey(d.subarray(72, 104)).equals(owner);
  return { escrow: pubkey, token, mint, total, claimed, unlockAt, cancelled: cancelledAt > 0n, cancelMode, mine };
}

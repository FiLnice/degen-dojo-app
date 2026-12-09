"use client";

import { useState } from "react";
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { useWallet } from "@/lib/wallet-bridge";
import { toast } from "sonner";

/**
 * Builds, simulates, signs and confirms an ORE transaction. Nothing is signed
 * or sent unless the on-chain simulation passes first (no wasted SOL on reverts).
 * `submit` resolves to the CONFIRMED signature, or null if it was skipped/failed
 * (errors are toasted, never thrown — existing callers can keep ignoring the result).
 *
 * owner 12-07: Phantom kept showing "Request blocked · This dApp could be malicious" on oredojo.com. Phantom's docs
 * (Domain and transaction warnings) say that message means Phantom couldn't predict the transaction, and list the fix:
 *   1. set the compute-unit AND loaded-account-data limits explicitly (we size both from a simulation),
 *   2. simulate with sigVerify:false before asking to sign,
 *   3. one signer (the user's wallet, already true here),
 *   4. let Phantom only SIGN (signTransaction) and send it ourselves through our RPC with preflight on.
 * A wallet without signTransaction falls back to the old sign-and-send.
 */
const COMPUTE_BUDGET = new PublicKey("ComputeBudget111111111111111111111111111111");
const MAX_CU = 1_400_000;
const MAX_LOADED = 64 * 1024 * 1024; // the runtime's ceiling (64 MiB)
const PRIORITY_MICROLAMPORTS = 20_000; // a small tip so it lands: ~0.000004 SOL at 200k CU

// web3.js 1.x has no helper for this one: ComputeBudget instruction 4 = SetLoadedAccountsDataSizeLimit(u32)
function loadedDataLimitIx(bytes: number) {
  const data = new Uint8Array(5);
  data[0] = 4;
  new DataView(data.buffer).setUint32(1, bytes, true);
  return new TransactionInstruction({ programId: COMPUTE_BUDGET, keys: [], data: Buffer.from(data) });
}

export function useOreSubmit(connection: Connection, refresh: () => Promise<void>) {
  const { publicKey, sendTransaction, signTransaction } = useWallet();
  const [busy, setBusy] = useState<string | null>(null);

  async function submit(label: string, ixs: TransactionInstruction[]): Promise<string | null> {
    if (!publicKey) return null;
    setBusy(label);
    const t = toast.loading(`${label}: simulating…`);
    try {
      // callers pass only program instructions; drop any compute-budget ones so ours are the only limits
      const body = ixs.filter((i) => !i.programId.equals(COMPUTE_BUDGET));
      const { blockhash } = await connection.getLatestBlockhash("confirmed");
      const build = (cu: number, loaded: number) =>
        new VersionedTransaction(
          new TransactionMessage({
            payerKey: publicKey,
            recentBlockhash: blockhash,
            instructions: [
              ComputeBudgetProgram.setComputeUnitLimit({ units: cu }),
              ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_MICROLAMPORTS }),
              loadedDataLimitIx(loaded),
              ...body,
            ],
          }).compileToV0Message(),
        );
      const simulate = async (tx: VersionedTransaction) => {
        const sim = await connection.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: false, commitment: "confirmed" });
        if (sim.value.err) {
          const logs = (sim.value.logs || []).slice(-3).join(" | ");
          throw new Error(`simulation reverted: ${JSON.stringify(sim.value.err)} — ${logs}`);
        }
        return sim.value as typeof sim.value & { loadedAccountsDataSize?: number };
      };

      // 1) measure with the ceilings, 2) set the real limits from what it used (+ headroom), 3) simulate that exact tx
      const probe = await simulate(build(MAX_CU, MAX_LOADED));
      const used = probe.unitsConsumed ?? 0;
      // owner 12-07: Phantom adds its own guard instructions (Lighthouse, ~424 KB program + a few k CU) when it signs, so a
      // tight cap made Claim uORE fail with "exceeded max loaded accounts data size cap". Leave room for that.
      const cu = used > 0 ? Math.min(MAX_CU, Math.ceil(used * 1.2) + 40_000) : 700_000;
      const loadedUsed = typeof probe.loadedAccountsDataSize === "number" ? probe.loadedAccountsDataSize : 0;
      const loaded = loadedUsed > 0 ? Math.min(MAX_LOADED, Math.ceil(loadedUsed * 1.25) + 1024 * 1024) : MAX_LOADED;
      const tx = build(cu, loaded);
      await simulate(tx);

      toast.loading(`${label}: approve in your wallet…`, { id: t });
      let sig: string;
      if (signTransaction) {
        // Phantom signs only; we send what it returns through our RPC (/api/rpc relays a wallet-signed tx) with preflight
        const signed = await signTransaction(tx);
        sig = await connection.sendRawTransaction(signed.serialize(), { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 });
      } else {
        sig = await sendTransaction(tx, connection);
      }
      toast.loading(`${label}: confirming…`, { id: t });
      // Confirm by polling status (HTTP only — works through the proxy; no websocket).
      const deadline = Date.now() + 45_000;
      for (;;) {
        const { value } = await connection.getSignatureStatus(sig);
        if (value?.err) throw new Error(`transaction failed: ${JSON.stringify(value.err)}`);
        if (value?.confirmationStatus === "confirmed" || value?.confirmationStatus === "finalized") break;
        if (Date.now() > deadline) throw new Error("confirmation timed out — check your wallet history");
        await new Promise((r) => setTimeout(r, 1500));
      }
      toast.success(`${label} confirmed`, { id: t });
      // The tx is confirmed at this point — a failed board refresh must not make it look failed.
      await refresh().catch(() => {});
      return sig;
    } catch (e) {
      toast.error(`${label} failed — ${e instanceof Error ? e.message : String(e)}`, { id: t });
      return null;
    } finally {
      setBusy(null);
    }
  }

  return { busy, submit };
}

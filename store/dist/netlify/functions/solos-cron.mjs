// Scheduled Netlify Function: every 2 minutes (owner 11-29: a Motherlode took ~10 min to show; was every 10), read ORE's newly finished rounds and keep the solos for /oresolos/
// (owner 2026-11-22). All the work is in store-solos-core.mjs; this only hands it the Blobs store.
// ORE's round accounts are closed after about a day, so this running copy is what keeps the daily board.
import { getStore } from "@netlify/blobs";
import { refreshSolos } from "./store-solos-core.mjs";
import { snapApr } from "./store-ore-apr.mjs";

export default async () => {
  try {
    const r = await refreshSolos(getStore({ name: "ore-solos", consistency: "strong" }), { budgetMs: 22000 });
    console.log("solos-cron:", JSON.stringify(r));
  } catch (e) { console.log("solos-cron error:", String(e?.message || e)); }
  // owner 11-27: a Treasury reading for the live refining APR (/api/solos?apr=1)
  try {
    const a = await snapApr(getStore({ name: "ore-solos", consistency: "strong" }), process.env.SOLANA_RPC || process.env.HELIUS_RPC || "https://api.mainnet-beta.solana.com");
    console.log("apr:", JSON.stringify(a));
  } catch (e) { console.log("apr error:", String(e?.message || e)); }
};

export const config = { schedule: "*/2 * * * *" };

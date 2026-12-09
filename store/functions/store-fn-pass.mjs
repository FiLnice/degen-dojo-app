// Netlify Function: /api/pass — the DOJO PASS (owner 2026-12-10, see store-pass-core.mjs).
//   GET                         → { price, receiver, mint, days, …, wallet, active, until }   (Bearer = /api/auth session; optional)
//   POST { action:"claim", sig } (Bearer required) → reads that transaction and adds 30 days per 0.1 ORE paid
// The wallet sends the payment itself; this only reads the chain. Answers are private (never cached by a CDN).
import { getStore } from "@netlify/blobs";
import { limited } from "./store-ratelimit-core.mjs";
import { sessionReady } from "./store-session-core.mjs";
import { PASS_INFO, claimPayment, passOfRequest, walletOf } from "./store-pass-core.mjs";

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "private, no-store", vary: "authorization" } });

async function rpc(method, params) {
  const url = process.env.SOLANA_RPC || process.env.HELIUS_RPC;
  if (!url) throw new Error("SOLANA_RPC is not set");
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(8000) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message || "rpc error");
  return j.result;
}

export default async (request) => {
  const blocked = limited(request, "pass", 30); if (blocked) return blocked;
  const store = getStore({ name: "dojo-pass", consistency: "strong" });
  if (request.method === "GET") return json({ ...PASS_INFO, ready: sessionReady(), ...(await passOfRequest(store, request)) });
  if (request.method !== "POST") return json({ error: "GET or POST" }, 405);
  if (!sessionReady()) return json({ error: "sign-in is not set up yet" }, 503);
  const wallet = walletOf(request);
  if (!wallet) return json({ error: "sign in with your wallet first" }, 401);
  let b; try { b = await request.json(); } catch { return json({ error: "bad json" }, 400); }
  if (b?.action !== "claim") return json({ error: "unknown action" }, 400);
  const slow = limited(request, "pass-claim", 6); if (slow) return slow;
  const out = await claimPayment(store, rpc, wallet, String(b.sig || ""));
  return json(out, out.ok ? 200 : 400);
};

export const config = { path: "/api/pass" };

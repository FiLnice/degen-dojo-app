"use client";

import { VaultDoor } from "@/components/VaultDoor";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@/lib/wallet-bridge";
import { StoreNav } from "@/components/StoreNav";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { ArrowLeft, Loader2 } from "lucide-react";
import { OreIcon } from "@/components/OreIcon";
import { useOreGame } from "@/hooks/useOreGame";
import { useOreSubmit } from "@/hooks/useOreSubmit";
import { claimOreIx, createAtaIdempotentIx } from "@/lib/ore";

const ore = (grams: bigint) => Number(grams) / 1e11;

export default function VaultPage() {
  const { publicKey, connected, embedded, select } = useWallet();
  const { connection, miner, error, refresh } = useOreGame();
  const { busy, submit } = useOreSubmit(connection, refresh);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // ?c=<slug>: opened from a collection's branded miner, so no Degen Dojo menu, and back goes to their miner.
  const slug = mounted ? new URLSearchParams(window.location.search).get("c") : null;

  const claimableOre = miner ? ore(miner.claimableOre) : 0;
  const unrefined = miner ? ore(miner.unrefinedOre) : 0;
  const refined = miner ? ore(miner.refinedOre) : 0;

  // owner 11-23: claim a share, like ore.com, from 0.01% (ore.com stops at 1%; owner 11-23 wanted lower). ORE's ClaimORE takes bps (0.01% steps) and applies the SAME share to the
  // uORE and the rORE (miner.rs claim_ore), with the 10% fee on the uORE part only (at least 1 gram). An amount of uORE
  // is turned into the nearest 0.01%, so the rORE comes along at that share too.
  const [bps, setBps] = useState(0); // owner 11-30: the vault opens at 0% claim; the holder picks a share
  const [uStr, setUStr] = useState("");
  const [kStr, setKStr] = useState(""); // owner 11-23: "keep this much uORE in the vault"
  const [pStr, setPStr] = useState<string | null>(null); // the % box while someone is typing in it
  const B = BigInt(bps);
  const cRef = miner ? (miner.refinedOre * B) / 10_000n : 0n;
  const cU = miner ? (miner.unrefinedOre * B) / 10_000n : 0n;
  const fee = cU > 0n ? (cU / 10n > 1n ? cU / 10n : 1n) : 0n;
  const receive = ore(cRef + cU - fee);
  const pctLabel = `${bps % 100 === 0 ? bps / 100 : (bps / 100).toFixed(2)}%`;
  const pickPct = (p: number) => { setBps(p * 100); setUStr(""); setKStr(""); setPStr(null); };
  const onPctType = (v: string) => {
    setPStr(v); setUStr(""); setKStr("");
    const n = Number(v);
    if (n > 0) setBps(Math.max(1, Math.min(10_000, Math.round(n * 100)))); // 0.01% to 100% (owner 11-23: allow under 1%)
  };
  const onAmount = (v: string) => {
    setUStr(v); setKStr(""); setPStr(null);
    const n = Number(v);
    if (unrefined > 0 && n > 0) setBps(Math.max(1, Math.min(10_000, Math.round((n / unrefined) * 10_000)))); // 0.01% floor
  };
  // Keep K uORE: claim the rest. ORE takes a share in 0.01% steps, so what stays is K to within 0.01% of the vault.
  const onKeep = (v: string) => {
    setKStr(v); setUStr(""); setPStr(null);
    const k = Number(v);
    if (unrefined > 0 && v !== "" && k >= 0 && k < unrefined) setBps(Math.max(1, Math.min(10_000, Math.round(((unrefined - k) / unrefined) * 10_000))));
  };

  // owner 11-28: what claiming costs against what staying gets (for the share picked; shown a month and a year, not a day). The 10% fee on the uORE claimed vs the refining that
  // uORE gets while it stays (live refining APR from ORE's Treasury, /api/solos?apr=1; plain maths, no promise).
  const [apr, setApr] = useState<number | null>(null);
  useEffect(() => {
    fetch("/api/solos?apr=1").then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && typeof j.apr === "number" && j.apr > 0 && j.apr < 1000) setApr(j.apr); }).catch(() => {});
  }, []);
  const perDay = apr != null ? (ore(cU) * apr) / 100 / 365 : 0;
  const f4 = (n: number) => (n >= 0.01 ? n.toFixed(4) : n.toPrecision(2));

  const onClaim = () =>
    publicKey &&
    submit("Claim uORE", [createAtaIdempotentIx(publicKey, publicKey), claimOreIx(publicKey, B)]);

  return (
    <>
      {!slug && <StoreNav />}
      <main className="mine-cave min-h-screen px-4 py-6 sm:px-5 sm:py-10">
      <div className="mx-auto max-w-lg space-y-4 sm:space-y-6">
        {/* Plain <a>: a full load, because /m/<slug> is a store rewrite the client router doesn't know. */}
        <a
          href={slug ? `/m/${encodeURIComponent(slug)}` : "/mine"}
          className="inline-flex items-center gap-1.5 text-xs text-stone-400 hover:text-amber-200 sm:text-sm"
        >
          <ArrowLeft className="size-4" /> Back to mining
        </a>

        {/* owner 11-23 picked mockup A: a safe door. The door shows what's inside (uORE, and rORE as ORE); what you'd
            receive is on the button and in the rows under the % controls. */}
        <header className="space-y-1.5 text-center">
          <h1 className="text-xl tracking-wide text-stone-100 sm:text-3xl" style={{ fontFamily: '"DD Display","Archivo",system-ui,sans-serif' }}>THE VAULT</h1>
          <p className="mx-auto max-w-sm text-xs text-stone-400 sm:text-sm">Your mined uORE is locked in here. Open it when you like.</p>
        </header>

        {error && (
          <div className="rounded-md border border-amber-700/40 bg-amber-950/20 p-3 text-xs text-amber-300">
            RPC issue: {error}. Retrying…
          </div>
        )}

        <VaultDoor uOre={unrefined} oreRefined={refined} dialAmount={miner ? unrefined : undefined} />

        {/* owner 11-28: what the uORE in the vault gets from refining, a year and 5 years out, at today's live rate. Refined ORE
            itself doesn't refine again, so it adds up in a straight line (uORE × rate × years), as long as the uORE stays in. */}
        {unrefined > 0 && apr != null && (
          <div className="rounded-xl border border-sky-500/25 bg-sky-500/5 p-3 text-center sm:p-4">
            <div className="text-[10px] font-semibold uppercase tracking-[.18em] text-stone-400">Refining on your {f4(unrefined)} uORE</div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-stone-950/60 px-2 py-2">
                <div className="text-[18px] font-bold tabular-nums text-sky-400 sm:text-[20px]">+{f4((unrefined * apr) / 100)}</div>
                <div className="text-[11px] text-stone-400">rORE a year</div>
              </div>
              <div className="rounded-lg bg-stone-950/60 px-2 py-2">
                <div className="text-[18px] font-bold tabular-nums text-sky-400 sm:text-[20px]">+{f4((unrefined * apr * 5) / 100)}</div>
                <div className="text-[11px] text-stone-400">rORE in 5 years</div>
              </div>
            </div>
            <p className="mt-2 text-[10.5px] leading-snug text-stone-500">At today&apos;s ~{Math.round(apr)}% a year. The rate moves every day with other miners&apos; claims, so these numbers move with it. Claiming uORE stops its refining.</p>
          </div>
        )}

        {/* How much to claim: a share (25 · 50 · 75 · 100%, or the slider) or an amount of uORE */}
        {claimableOre > 0 && (
          <div className="space-y-2.5 rounded-xl border border-stone-800 bg-stone-900/40 p-3 sm:space-y-3 sm:p-4">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-medium text-stone-200 sm:text-sm">How much to claim</span>
              <label className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2 py-1 focus-within:border-amber-500">
                <input
                  value={pStr ?? pctLabel.replace("%", "")}
                  onChange={(e) => onPctType(e.target.value.replace(/[^\d.]/g, ""))}
                  onBlur={() => setPStr(null)}
                  inputMode="decimal"
                  aria-label="Percent to claim"
                  className="w-12 bg-transparent text-right text-base font-semibold sm:w-14 sm:text-lg tabular-nums text-amber-300 outline-none"
                />
                <span className="text-base font-semibold text-amber-300 sm:text-lg">%</span>
              </label>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {[25, 50, 75, 100].map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={bps === p * 100}
                  onClick={() => pickPct(p)}
                  className={`h-8 rounded-lg border text-xs font-semibold sm:h-10 sm:text-sm transition-colors ${
                    bps === p * 100 ? "border-amber-400 bg-amber-500/20 text-amber-200" : "border-amber-600/60 text-amber-300 hover:bg-amber-900/30"
                  }`}
                >
                  {p}%
                </button>
              ))}
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(bps / 100)}
              onChange={(e) => pickPct(Number(e.target.value))}
              aria-label="Share to claim"
              className="w-full accent-amber-500"
            />
            {unrefined > 0 && (
              <div className="grid grid-cols-2 gap-2">
                <label className="flex min-w-0 items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 focus-within:border-amber-500 sm:py-2">
                  <span className="whitespace-nowrap text-[11px] text-stone-400 sm:text-xs">claim</span>
                  <input
                    value={uStr}
                    onChange={(e) => onAmount(e.target.value.replace(/[^\d.]/g, ""))}
                    inputMode="decimal"
                    placeholder={ore(cU).toFixed(4) /* owner 12-04: follows the share picked (was always the whole vault) */}
                    className="w-full min-w-0 bg-transparent text-right text-sm font-semibold tabular-nums text-stone-100 outline-none sm:text-base"
                  />
                  <span className="text-[11px] text-stone-400 sm:text-xs">uORE</span>
                </label>
                <label className="flex min-w-0 items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 focus-within:border-amber-500 sm:py-2">
                  <span className="whitespace-nowrap text-[11px] text-stone-400 sm:text-xs">keep</span>
                  <input
                    value={kStr}
                    onChange={(e) => onKeep(e.target.value.replace(/[^\d.]/g, ""))}
                    inputMode="decimal"
                    placeholder={Math.max(0, unrefined - ore(cU)).toFixed(4) /* owner 12-04: what stays (was always 0) */}
                    className="w-full min-w-0 bg-transparent text-right text-sm font-semibold tabular-nums text-stone-100 outline-none sm:text-base"
                  />
                  <span className="text-[11px] text-stone-400 sm:text-xs">uORE</span>
                </label>
              </div>
            )}
            <div className="space-y-1 rounded-md bg-stone-950/60 p-2.5 text-[11px] sm:p-3 sm:text-xs">
              <div className="flex justify-between gap-3 pb-1 text-xs sm:text-sm"><span className="font-medium text-stone-200">You&apos;ll receive</span><span className="font-semibold tabular-nums text-amber-300">{receive.toFixed(4)} ORE</span></div>
              <div className="flex justify-between gap-3"><span className="text-stone-400">uORE claimed</span><span className="tabular-nums text-stone-100">{ore(cU).toFixed(4)} <span className="text-stone-500">(−10%: {ore(fee).toFixed(4)})</span></span></div>
              <div className="flex justify-between gap-3"><span className="text-stone-400">rORE claimed</span><span className="tabular-nums text-stone-100">{ore(cRef).toFixed(4)}</span></div>
              <div className="flex justify-between gap-3"><span className="text-stone-400">Stays in the vault</span><span className="tabular-nums text-stone-100">{(unrefined - ore(cU)).toFixed(4)} uORE · {(refined - ore(cRef)).toFixed(4)} rORE</span></div>
            </div>
            {cU > 0n && perDay > 0 && (
              <div className="rounded-md border border-sky-500/25 bg-sky-500/5 p-2.5 text-[11px] leading-snug text-stone-300 sm:text-xs">
                Claiming {pctLabel} now costs <b className="text-amber-300">{f4(ore(fee))} ORE</b> (10%). Keeping that {f4(ore(cU))} uORE in the vault gets about <b className="text-sky-400">{f4(perDay * 365 / 12)} ORE a month</b> · <b className="text-sky-400">{f4(perDay * 365)} ORE a year</b> from refining
                <span className="text-stone-500"> (~{Math.round(apr!)}% a year right now, it moves with other miners&apos; claims).</span>
              </div>
            )}
            {bps < 10_000 && (
              <p className="text-[11px] leading-snug text-stone-500">
                The same share comes out of your uORE and your rORE. uORE left in the vault keeps getting rORE.
              </p>
            )}
          </div>
        )}

        {!mounted ? (
          <div className="h-12" />
        ) : !connected ? (
          <div className="flex flex-col items-center gap-2">
            <p className="text-xs text-stone-400 sm:text-sm">Connect your wallet to view and claim your uORE.</p>
            {embedded ? (
              <button
                onClick={select}
                className="rounded-lg bg-gradient-to-br from-amber-500 to-amber-700 px-5 py-2.5 text-sm font-semibold text-black transition hover:brightness-110"
              >
                Select Wallet
              </button>
            ) : (
              <WalletMultiButton />
            )}
          </div>
        ) : (
          <button
            onClick={onClaim}
            disabled={!!busy || receive <= 0}
            className={`inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-medium transition-colors sm:px-5 sm:py-3 sm:text-sm ${
              busy || receive <= 0
                ? "cursor-not-allowed bg-stone-800 text-stone-500"
                : "bg-gradient-to-br from-amber-500 to-amber-700 font-semibold text-black hover:brightness-110"
            }`}
          >
            {busy && <Loader2 className="size-4 animate-spin" />}
            {claimableOre <= 0 ? "Nothing to claim yet" : bps === 0 ? "Pick how much to claim" : bps === 10_000 ? `Open the vault · ${receive.toFixed(4)} ORE` : `Open the vault · ${receive.toFixed(4)} ORE (${pctLabel})`}
          </button>
        )}

        <p className="text-center text-[10px] text-stone-500 sm:text-[11px]">
          Claiming charges a small ORE protocol fee (a 10% cut on unrefined ORE, shared with other miners).
        </p>
      </div>
      </main>
    </>
  );
}

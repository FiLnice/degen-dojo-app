"use client";

// owner 11-28 "Lock ORE": lock ORE or stORE to your OWN wallet until a date, with Jupiter Lock (lib/jupLock.ts has the
// instructions and the safety rules). The page only builds the transaction; the wallet signs it. The tokens sit in Jupiter
// Lock's escrow and can be claimed here or on lock.jup.ag after the date, even if ORE DOJO is offline.
import { useCallback, useEffect, useMemo, useState } from "react";
import { ComputeBudgetProgram, Connection, Keypair, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { StoreNav } from "@/components/StoreNav";
import { useWallet } from "@/lib/wallet-bridge";
import { ESCROW_DISC, LOCK_PROGRAM, LOCK_TOKENS, ata, claimIxs, closeIx, createAtaIdempotent, decodeLock, lockIxs, type LockToken, type MyLock } from "@/lib/jupLock";

const DISPLAY = { fontFamily: '"DD Display","Archivo",system-ui,sans-serif' } as const;
const GOLD_WORD = { ...DISPLAY, backgroundImage: "linear-gradient(#ffe08a,#e9a82a 55%,#b9781a)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" } as const;
const GOLD_BTN = "grid h-[46px] w-full place-items-center rounded-full border-2 border-[#fde68a] text-[#1a1208] shadow-[0_0_14px_rgba(251,191,36,.45)] transition hover:brightness-110 active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none";
const GOLD_BG = { backgroundImage: "linear-gradient(#f5d26b,#c98a1c)" };
const DAY = 86400;
const PRESETS: [string, number][] = [["1 week", 7], ["1 month", 30], ["3 months", 91], ["6 months", 182], ["1 year", 365]];
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const b58 = (u: Uint8Array) => { let n = 0n; for (const x of u) n = n * 256n + BigInt(x); let s = ""; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; } for (const x of u) { if (x === 0) s = "1" + s; else break; } return s; };

/** "12.5" → base units (11 decimals); null if not a plain positive number. */
function toUnits(v: string, dec: number): bigint | null {
  if (!/^\d*\.?\d*$/.test(v) || v === "" || v === ".") return null;
  const [w, f = ""] = v.split(".");
  const u = BigInt(w || "0") * 10n ** BigInt(dec) + BigInt((f + "0".repeat(dec)).slice(0, dec) || "0");
  return u > 0n ? u : null;
}
const fromUnits = (u: bigint, dec: number, max = 4) => {
  const n = Number(u) / 10 ** dec;
  return n.toLocaleString("en-US", { maximumFractionDigits: max });
};
const when = (t: number) => new Date(t * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const dateOnly = (t: number) => new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const short = (w: string) => w.slice(0, 4) + "…" + w.slice(-4);

export default function LockPage() {
  const { publicKey, connected, embedded, select, sendTransaction } = useWallet();
  const [mounted, setMounted] = useState(false);
  useEffect(() => { void Promise.resolve().then(() => setMounted(true)); }, []);
  const connection = useMemo(() => (mounted ? new Connection(`${window.location.origin}/api/rpc`, "confirmed") : null), [mounted]);

  const [token, setToken] = useState<LockToken>("ORE");
  const [amt, setAmt] = useState("");
  const [days, setDays] = useState<number | null>(30);
  const [date, setDate] = useState("");   // yyyy-mm-dd from the date picker
  const [step, setStep] = useState<"choose" | "confirm">("choose");
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [bal, setBal] = useState<Record<LockToken, bigint | null>>({ ORE: null, stORE: null });
  const [locks, setLocks] = useState<MyLock[] | null>(null);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => { const id = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), 30_000); return () => window.clearInterval(id); }, []);

  const load = useCallback(async () => {
    if (!connection || !publicKey) return;
    const read = async (t: LockToken) => {
      try { const r = await connection.getTokenAccountBalance(ata(publicKey, LOCK_TOKENS[t].mint)); return BigInt(r.value.amount); } catch { return 0n; }
    };
    const [o, s] = await Promise.all([read("ORE"), read("stORE")]);
    setBal({ ORE: o, stORE: s });
    try {
      const accs = await connection.getProgramAccounts(LOCK_PROGRAM, { filters: [{ memcmp: { offset: 0, bytes: b58(ESCROW_DISC) } }, { memcmp: { offset: 8, bytes: publicKey.toBase58() } }] });
      const mine = accs.map((a) => decodeLock(a.pubkey, a.account, publicKey)).filter((x): x is MyLock => !!x).sort((a, b) => a.unlockAt - b.unlockAt);
      setLocks(mine);
    } catch { setLocks((l) => l ?? []); }
  }, [connection, publicKey]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const T = LOCK_TOKENS[token];
  const units = toUnits(amt, T.decimals);
  const have = bal[token];
  const unlockAt = useMemo(() => {
    if (days != null) return now + days * DAY;
    if (!date) return null;
    // the picked day, at the time of day it is now (so "pick a date" behaves like the presets)
    const d = new Date(date + "T00:00:00"), n = new Date(now * 1000);
    d.setHours(n.getHours(), n.getMinutes(), 0, 0);
    return Math.floor(d.getTime() / 1000);
  }, [days, date, now]);
  const dateOk = unlockAt != null && unlockAt > now + 3600 && unlockAt < now + 10 * 365 * DAY;
  const amtOk = units != null && have != null && units <= have;
  const canNext = connected && amtOk && dateOk && !busy;

  // build → (base signs) → simulate → wallet signs + sends → wait for confirmed. Nothing is sent if the simulation fails.
  async function run(label: string, ixs: TransactionInstruction[], extra: Keypair[] = []): Promise<boolean> {
    if (!connection || !publicKey) return false;
    setBusy(label);
    const t = toast.loading(`${label}: checking…`);
    try {
      const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }), ...ixs);
      tx.feePayer = publicKey;
      tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;
      if (extra.length) tx.partialSign(...extra);
      const sim = await connection.simulateTransaction(tx);
      if (sim.value.err) throw new Error(`the check failed: ${JSON.stringify(sim.value.err)} ${(sim.value.logs || []).slice(-2).join(" | ")}`);
      toast.loading(`${label}: approve in your wallet…`, { id: t });
      const sig = await sendTransaction(tx, connection);
      toast.loading(`${label}: confirming…`, { id: t });
      const deadline = Date.now() + 60_000;
      for (;;) {
        const { value } = await connection.getSignatureStatus(sig);
        if (value?.err) throw new Error(`the transaction failed: ${JSON.stringify(value.err)}`);
        if (value?.confirmationStatus === "confirmed" || value?.confirmationStatus === "finalized") break;
        if (Date.now() > deadline) throw new Error("not confirmed yet, check your wallet history");
        await new Promise((r) => setTimeout(r, 1500));
      }
      toast.success(`${label}: done`, { id: t });
      return true;
    } catch (e) {
      toast.error(`${label} failed: ${e instanceof Error ? e.message : String(e)}`, { id: t });
      return false;
    } finally { setBusy(null); }
  }

  const onLock = async () => {
    if (!publicKey || units == null || unlockAt == null || !ok) return;
    const base = Keypair.generate();   // only seeds the lock's address; it has no power over the lock afterwards
    const done = await run(`Lock ${amt} ${T.label}`, lockIxs(publicKey, base.publicKey, token, units, unlockAt, Math.floor(Date.now() / 1000)), [base]);
    if (done) { setAmt(""); setOk(false); setStep("choose"); await load(); }
  };
  // owner 11-28 "add the 0.005 SOL refund": once everything is claimed the lock can be closed and its two accounts'
  // rent (~0.005 SOL) goes back to whoever made it. CLAIM does both in one go when this wallet made the lock; a lock
  // that was already claimed elsewhere (lock.jup.ag) gets its own button. The program refuses to close while any
  // token is unclaimed, and only the maker can close.
  const onClaim = async (l: MyLock) => {
    if (!publicKey) return;
    const label = `Claim ${fromUnits(l.total - l.claimed, 11)} ${l.token}${l.mine ? " + SOL back" : ""}`;
    if (await run(label, claimIxs(publicKey, l.escrow, l.mint, l.mine))) await load();
  };
  const onRefund = async (l: MyLock) => {
    if (!publicKey || !l.mine) return;
    if (await run("Get your SOL back", [createAtaIdempotent(publicKey, publicKey, l.mint), closeIx(publicKey, l.escrow, l.mint)])) await load();
  };

  const left = (t: number) => { const d = Math.ceil((t - now) / DAY); return d > 1 ? `${d} days left` : t - now > 3600 ? `${Math.ceil((t - now) / 3600)} hours left` : "less than an hour"; };

  return (
    <>
      <StoreNav />
      <main className="mine-cave min-h-screen px-4 py-6 sm:px-5 sm:py-10">
        <div className="mx-auto max-w-md space-y-4 sm:space-y-5">
          <a href="/mine/vault" className="inline-flex items-center gap-1.5 text-xs text-stone-400 hover:text-amber-200 sm:text-sm">
            <ArrowLeft className="size-4" /> The Vault
          </a>
          <header className="space-y-1.5 text-center">
            <h1 className="text-2xl tracking-[.06em] sm:text-3xl" style={GOLD_WORD}>LOCK ORE</h1>
            <p className="mx-auto max-w-sm text-xs text-stone-400 sm:text-sm">Keep your hands off it. Lock ORE or stORE to your own wallet until a date. Nobody can open it before then, not even you.</p>
          </header>

          {!mounted ? <div className="h-40" /> : !connected || !publicKey ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-[#3a2c18] bg-[#121010] p-5">
              <p className="text-xs text-stone-400 sm:text-sm">Connect your wallet to lock ORE or see your locks.</p>
              {embedded ? (
                <button onClick={select} className="rounded-full border-2 border-[#fde68a] px-6 py-2 text-sm font-bold text-[#1a1208]" style={GOLD_BG}>Connect wallet</button>
              ) : <WalletMultiButton />}
            </div>
          ) : step === "choose" ? (
            <section className="space-y-3 rounded-2xl border border-[#3a2c18] bg-[#121010] p-4 sm:p-5" aria-label="Lock">
              <div role="group" aria-label="Token" className="grid grid-cols-2 gap-1.5 rounded-xl border border-stone-800 bg-[#0c0a0a] p-1">
                {(["ORE", "stORE"] as LockToken[]).map((k) => (
                  <button key={k} type="button" aria-pressed={token === k} onClick={() => { setToken(k); setAmt(""); }}
                    className={`rounded-lg py-2 text-center text-sm font-bold ${token === k ? "border border-[#c9a25a] bg-[#2a1f0c] text-amber-300" : "text-stone-400 hover:text-stone-200"}`}>
                    {k}
                    <small className={`block text-[11px] font-medium ${token === k ? "text-[#d6c08a]" : "text-stone-500"}`}>Wallet {bal[k] == null ? "…" : fromUnits(bal[k]!, 11)}</small>
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-3 rounded-xl border border-[#6b5020] px-3 py-2.5 focus-within:border-amber-400">
                <span className="text-[11px] font-bold tracking-[.14em] text-amber-300">LOCK</span>
                <input value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="0" aria-label={`How much ${T.label} to lock`}
                  className="w-full min-w-0 bg-transparent text-center text-[22px] text-stone-100 outline-none placeholder:text-stone-600" style={DISPLAY} />
                <button type="button" onClick={() => have != null && setAmt((Number(have) / 1e11).toFixed(11).replace(/\.?0+$/, ""))} disabled={!have}
                  className="rounded-full bg-[#d9b45a] px-2.5 py-1 text-[11px] font-bold text-[#1a1208] disabled:opacity-40">MAX</button>
              </label>
              {units != null && have != null && units > have && <p className="text-xs text-red-300">That is more than the {fromUnits(have, 11)} {T.label} in your wallet.</p>}
              <div>
                <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[.14em] text-stone-400">Until</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {PRESETS.map(([n, d]) => (
                    <button key={n} type="button" aria-pressed={days === d} onClick={() => { setDays(d); setDate(""); }}
                      className={`rounded-lg border py-2 text-[12.5px] font-semibold ${days === d ? "border-amber-400 bg-[#2a1f0c] text-amber-300" : "border-stone-800 text-stone-300 hover:border-stone-600"}`}>{n}</button>
                  ))}
                  <label className={`relative grid place-items-center rounded-lg border py-2 text-[12.5px] font-semibold ${days == null ? "border-amber-400 bg-[#2a1f0c] text-amber-300" : "border-stone-800 text-stone-300"}`}>
                    {days == null && date ? dateOnly(unlockAt ?? now) : "Pick a date"}
                    <input type="date" aria-label="Pick the unlock date" value={date} min={new Date((now + DAY) * 1000).toISOString().slice(0, 10)}
                      onChange={(e) => { setDate(e.target.value); setDays(null); }} className="absolute inset-0 cursor-pointer opacity-0" />
                  </label>
                </div>
              </div>
              <p className="text-center text-[13px] text-stone-300">{dateOk ? <>Unlocks <b className="text-amber-300">{when(unlockAt!)}</b></> : "Pick a date at least a day ahead"}</p>
              <button type="button" disabled={!canNext} onClick={() => { setOk(false); setStep("confirm"); }} className={GOLD_BTN} style={GOLD_BG}>
                <b className="text-[20px] tracking-[.06em]" style={DISPLAY}>LOCK</b>
              </button>
              <p className="text-center text-[11px] leading-relaxed text-stone-500">Uses <a href="https://lock.jup.ag/" target="_blank" rel="noopener" className="underline hover:text-stone-300">Jupiter Lock</a> (open source, audited, no fee). You pay the Solana network fee and about 0.005 SOL for the lock&apos;s account, which comes back to you when you claim. Claim here or on lock.jup.ag, even if ORE DOJO is offline.</p>
            </section>
          ) : (
            <section className="space-y-3 rounded-2xl border border-[#3a2c18] bg-[#121010] p-4 sm:p-5" aria-label="Check it">
              <h2 className="text-center text-xl tracking-[.06em]" style={GOLD_WORD}>CHECK IT</h2>
              <dl className="grid gap-2 rounded-xl border border-stone-800 p-3 text-[13px]">
                {([["Locking", `${amt} ${T.label}`], ["Unlocks", unlockAt ? when(unlockAt) : "—"], ["Goes back to", `${short(publicKey.toBase58())} (this wallet)`], ["Can it be cancelled?", "No"], ["Held by", "Jupiter Lock program"]] as const).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3"><dt className="text-stone-400">{k}</dt><dd className="text-right font-semibold text-stone-100">{v}</dd></div>
                ))}
              </dl>
              <p className="rounded-xl border border-red-500/50 bg-red-500/10 p-3 text-[12.5px] leading-relaxed text-red-200">There is no early unlock. Not for you, not for us, not for Jupiter.</p>
              <label className="flex cursor-pointer items-start gap-2.5 text-[12.5px] leading-snug text-stone-300">
                <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-0.5 size-4 accent-amber-400" />
                I understand I can&apos;t get these {amt} {T.label} back before {unlockAt ? dateOnly(unlockAt) : "the date"}.
              </label>
              <button type="button" disabled={!ok || !!busy} onClick={onLock} className={GOLD_BTN} style={GOLD_BG}>
                {busy ? <Loader2 className="size-5 animate-spin" /> : <b className="text-[19px] tracking-[.05em]" style={DISPLAY}>LOCK {amt} {T.label}</b>}
              </button>
              <div className="flex items-center justify-between text-[11.5px]">
                <button type="button" onClick={() => setStep("choose")} disabled={!!busy} className="text-stone-400 hover:text-stone-200">‹ Change</button>
                <span className="text-stone-500">Your wallet shows it next: {amt} {T.label} out.</span>
              </div>
            </section>
          )}

          {mounted && connected && publicKey && (
            <section className="space-y-2.5 rounded-2xl border border-[#3a2c18] bg-[#121010] p-4 sm:p-5" aria-label="Your locks">
              <h2 className="text-center text-xl tracking-[.06em]" style={GOLD_WORD}>YOUR LOCKS</h2>
              {locks == null ? <p className="text-center text-xs text-stone-500">Reading the chain…</p>
                : !locks.length ? <p className="text-center text-xs text-stone-500">No ORE or stORE locks for this wallet yet.</p>
                : locks.map((l) => {
                  const open = now >= l.unlockAt, rest = l.total - l.claimed, done = rest <= 0n;
                  return (
                    <div key={l.escrow.toBase58()} className="flex items-center gap-3 rounded-xl border border-stone-800 bg-[#0f0d0c] px-3 py-2.5">
                      <span aria-hidden="true" className="text-xl">{open ? "🔓" : "🔒"}</span>
                      <div className="min-w-0">
                        <div className="text-[17px] text-stone-100" style={DISPLAY}>{fromUnits(l.total, 11)} <small className="font-sans text-[11px] font-semibold text-stone-400">{l.token}</small></div>
                        <div className="text-[11.5px] text-stone-400">{done ? `Claimed · unlocked ${dateOnly(l.unlockAt)}` : open ? `Unlocked ${dateOnly(l.unlockAt)}` : <>Unlocks <b className="text-amber-300">{dateOnly(l.unlockAt)}</b></>}
                          {" · "}<a href={`https://solscan.io/account/${l.escrow.toBase58()}`} target="_blank" rel="noopener nofollow" className="underline hover:text-stone-200">lock</a></div>
                      </div>
                      <div className="ml-auto text-right text-[11.5px] font-bold text-stone-400">
                        {done ? (l.mine
                          ? <button type="button" disabled={!!busy} onClick={() => onRefund(l)} className="rounded-full border border-[#fde68a]/70 px-3 py-1.5 text-[11.5px] font-bold text-amber-200 hover:bg-amber-900/30 disabled:opacity-50">GET 0.005 SOL</button>
                          : "done") : open ? (
                          <button type="button" disabled={!!busy} onClick={() => onClaim(l)} className="rounded-full border border-[#fde68a] px-3.5 py-1.5 text-[12px] font-bold text-[#1a1208] disabled:opacity-50" style={GOLD_BG}>CLAIM</button>
                        ) : left(l.unlockAt)}
                      </div>
                    </div>
                  );
                })}
              <p className="pt-1 text-center text-[11px] text-stone-500">Read from the chain. Also on <a href="https://lock.jup.ag/" target="_blank" rel="noopener" className="underline hover:text-stone-300">lock.jup.ag</a> with the same wallet.</p>
            </section>
          )}
        </div>
      </main>
    </>
  );
}

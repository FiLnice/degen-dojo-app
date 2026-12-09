"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { LAMPORTS_PER_SOL, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { useWallet } from "@/lib/wallet-bridge";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { Pickaxe, Loader2, LogOut, Info, Wand2, PartyPopper, X, FlaskConical, Trophy, Flame } from "lucide-react";
import { OreIcon } from "@/components/OreIcon";
import { StoreNav } from "@/components/StoreNav";
import { useOreGame } from "@/hooks/useOreGame";
import { useOreSubmit } from "@/hooks/useOreSubmit";
import {
  automateIx,
  stopAutomationIx,
  claimSolIx,
  checkpointIx,
  minerNeedsCheckpoint,
  estimateRounds,
  SQUARES,
  EXECUTOR_FEE_LAMPORTS,
  STRATEGY_RANDOM,
  STRATEGY_PREFERRED,
} from "@/lib/ore";
import { SolIcon } from "@/components/SolIcon";
import { TIP_WALLET, DEGENS_URL, DEGENS_INLINE_JSON } from "@/lib/config";
import { recordTip, dojoFeeIxs, dojoFeeOf, partnerFeeOf, partnerPayable, feePctNow } from "@/lib/minerTip";
import { useDojoPass } from "@/lib/dojoPass";
import { estimateRun, fmtEst, fmtOdds, fmtMotherlode, PRESETS, PRESET_MAX_MOTHERLODE, STRATEGIES, SOLO_TILES, SPLIT_TILES, NO_MOTHERLODE_LIMIT, type Preset, type Strategy } from "@/lib/mineEstimate";
import { BurnMode } from "./BurnMode";
import { soloTiles as soloMaskOf, firstSquares, firstRoundId } from "@/lib/oreMask";
import { AUTOMATION_BYTES, MINER_BYTES, CHECKPOINT_FEE, TX_ALLOWANCE, SAFETY, rentFallback } from "@/lib/burnMine";

type GridDegen = { name: string; image: string; mint?: string };

const ALL_SQUARES = Array.from({ length: SQUARES }, () => true);
// SOL/round paid to the permissionless bot that auto-deploys for you (lib/ore.ts — the fee live automations pay)
const EXECUTOR_FEE = Number(EXECUTOR_FEE_LAMPORTS) / LAMPORTS_PER_SOL;
const sol = (lamports: bigint | number) => Number(lamports) / LAMPORTS_PER_SOL;
const ore = (grams: bigint) => Number(grams) / 1e11;
const fmtPct = (p: number) => (p >= 0.1 ? p.toFixed(2) : p.toFixed(4)) + "%";
// The estimate's numbers (fmtEst, fmtOdds in lib/mineEstimate): two figures at most, so they don't look more exact than they are.
const fmtSol = (lamports: number) => String(Number((lamports / LAMPORTS_PER_SOL).toFixed(6)));
const fmtTime = (s: number) => (s < 3600 ? `${Math.max(1, Math.round(s / 60))} min` : s < 172800 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} days`);
const solVal = (n: number, dp = 3) => (
  <span className="inline-flex items-center justify-center gap-1">
    {n.toFixed(dp)} <SolIcon className="size-3.5" />
  </span>
);
// small stakes need all five decimals (0.00011): no trailing zeros, and the unit named on the line
const deployLine = (n: number, unit: string) => (
  <div className="flex items-baseline justify-center gap-1 whitespace-nowrap text-xs leading-tight">
    {Number(n.toFixed(5))} <span className="text-[9px] font-normal text-stone-400">{unit}</span>
  </div>
);

// ─── Hosted branded miners ───────────────────────────────────────────────────
// The store rewrites /m/<slug> to this page (and ?c=<slug> works anywhere). A hosted miner
// loads its name and 25 NFTs from /api/miner?slug= at runtime; plain /mine is
// the Degen Dojo miner, configured at build time exactly as before.
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
function hostedSlugFromLocation(): string | null {
  const m = window.location.pathname.match(/^\/m\/([^/?#]+)\/?$/);
  let raw = m ? m[1] : new URLSearchParams(window.location.search).get("c");
  if (!raw) return null;
  try {
    raw = decodeURIComponent(raw);
  } catch {
    /* keep raw */
  }
  return raw.toLowerCase(); // validated by the caller (a bad slug shows "not found")
}
type Hosted = { slug: string; state: "loading" | "ok" | "missing" };
type HostedConfig = { name: string; degens: GridDegen[]; wallet?: string };
/** A branded miner's payout wallet from /api/miner, or null (no wallet, or not a valid wallet address). */
function payoutWallet(v: unknown): PublicKey | null {
  if (typeof v !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v)) return null;
  try {
    const k = new PublicKey(v);
    return PublicKey.isOnCurve(k.toBytes()) ? k : null;
  } catch {
    return null;
  }
}

/** A branded miner has no top bar, so it carries its own Connect. Framed on a collection's site, Connect opens the full page:
 *  Phantom doesn't load inside frames and phone wallets can't be relied on there, so a new tab works for every wallet. */
function BrandedConnect({ onConnect }: { onConnect?: () => void }) {
  const framed = window.self !== window.top;
  const button = "rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-500";
  return (
    <>
      <p className="text-sm text-stone-400">Connect your wallet to auto-mine.</p>
      {framed ? (
        <a href={window.location.href} target="_blank" rel="noopener" className={button}>
          Connect wallet
        </a>
      ) : (
        <button onClick={onConnect} className={button}>
          Connect wallet
        </button>
      )}
    </>
  );
}

/** The miner. previewDegens (/create) = the page as a branded miner will look, live round and all, with those NFTs on the
 *  grid (none yet: the default grid). Display only: nothing can be sent from it. header/footer sit above and below it. */
export function MineScreen({ previewDegens, header, footer }: { previewDegens?: GridDegen[]; header?: ReactNode; footer?: ReactNode }) {
  const preview = !!previewDegens;
  const { publicKey, connected, disconnect, embedded, select } = useWallet();
  const { board, round, prevRound, lastWinner, slotMs, miner, automation, motherlode, balance, secondsLeft, phase, error, connection, refresh } =
    useOreGame();
  const { busy, submit } = useOreSubmit(connection, refresh);

  const [mounted, setMounted] = useState(false);
  const [showHow, setShowHow] = useState(false);
  // owner 11-23 (layout C): which tab the right panel shows; null = My miner while mining, else the Calculator
  const [tabSel, setTab] = useState<"mine" | "calc" | "tools" | null>(null);
  const [degenPool, setDegenPool] = useState<GridDegen[]>([]);
  const [amountStr, setAmountStr] = useState("0.0001");
  const [depositStr, setDepositStr] = useState("1");
  // The five strategies fix the tiles and the Motherlode range; Shorter and Longer are their pace (SOL a tile).
  // Custom opens the per-tile setting, the tiles and the Motherlode range.
  const [mode, setModeRaw] = useState<Strategy | "custom">("steady");
  // owner 11-21: tap tiles on the board to pick them (Custom). ORE's autominer then mines exactly those tiles every round
  // (its Preferred strategy, the mask); their SOLO/SPLIT status still changes each round.
  const [picks, setPicks] = useState<number[]>([]);
  const setMode = (m: Strategy | "custom") => { setModeRaw(m); if (m !== "custom") setPicks([]); };
  const [pace, setPace] = useState<Preset>("shorter");
  const [soloStr, setSoloStr] = useState(String(SOLO_TILES));
  const [splitStr, setSplitStr] = useState(String(SPLIT_TILES));
  const [minMotherlodeStr, setMinMotherlodeStr] = useState("0");
  const [maxMotherlodeStr, setMaxMotherlodeStr] = useState(String(PRESET_MAX_MOTHERLODE));
  // Hosted (/m/<slug>) miners swap their art in at runtime; the default /mine keeps the build-time config.
  const [hosted, setHosted] = useState<Hosted | null>(preview ? { slug: "preview", state: "ok" } : null);
  const [hostedName, setHostedName] = useState("");
  // A collection's own miner carries no Degen Dojo menu or links: it can sit on the collection's own website (owner 2026-10-30).
  const branded = !!hosted && !preview;
  // Dojo Pass holders mine at 1.2% here (owner 12-09); branded /m/<slug> miners stay at 2.4%. Re-renders when it is known.
  const pass = useDojoPass(publicKey?.toBase58() ?? null, !hosted);
  // ?bg=RRGGBB: the colour behind a branded miner, so an embed can match the collection's website (/create builds the link).
  const [pageBg, setPageBg] = useState<string | undefined>();
  useEffect(() => {
    if (!branded) return;
    const bg = new URLSearchParams(window.location.search).get("bg");
    if (bg && /^[0-9a-f]{6}$/i.test(bg)) setPageBg(`#${bg}`);
  }, [branded]);
  // Burn to Mine is a MODE of this page (the Degen Dojo miner only): the grid becomes the wallet's burnable NFTs.
  // ?burn=1 opens it directly (/mine/burn and Dojo Sweep's "Burn & Mine ORE" land here); the URL follows the mode.
  const [burnMode, setBurnMode] = useState(false);
  // a branded miner's payout wallet (owner 2026-11-16): it gets 1.2% of every deposit, in the same transaction
  const [hostedWallet, setHostedWallet] = useState<PublicKey | null>(null);
  const showBurn = (on: boolean) => {
    setBurnMode(on);
    const u = new URL(window.location.href);
    if (on) u.searchParams.set("burn", "1");
    else u.searchParams.delete("burn");
    window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
    window.scrollTo({ top: 0 });
  };

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("burn") === "1") void Promise.resolve().then(() => setBurnMode(true));
  }, []);
  // ?sim=1&… = "Use these settings for real" from the Simulator (/mine/sim): fills the form, sends nothing. Degen Dojo's miner only.
  useEffect(() => {
    if (preview || hostedSlugFromLocation()) return;
    const q = new URLSearchParams(window.location.search);
    if (q.get("sim") !== "1") return;
    const num = (k: string, lo: number, hi: number) => {
      const v = Number(q.get(k));
      return q.has(k) && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null;
    };
    void Promise.resolve().then(() => {
      const m = q.get("mode");
      if (m === "custom" || (m && m in STRATEGIES)) setMode(m as Strategy | "custom");
      const p = q.get("pace");
      if (p && p in PRESETS) setPace(p as Preset);
      const sol = num("sol", 0, 1000), per = num("per", 0, 10), so = num("solo", 0, SOLO_TILES), sp = num("split", 0, SPLIT_TILES);
      const mn = num("min", 0, NO_MOTHERLODE_LIMIT), mx = num("max", 0, NO_MOTHERLODE_LIMIT);
      if (sol !== null) setDepositStr(String(sol));
      if (per !== null) setAmountStr(String(per));
      if (so !== null) setSoloStr(String(Math.round(so)));
      if (sp !== null) setSplitStr(String(Math.round(sp)));
      if (mn !== null) setMinMotherlodeStr(String(Math.round(mn)));
      if (mx !== null) setMaxMotherlodeStr(String(Math.round(mx)));
      // tiles=4.7.12 (1-based) = the tiles picked in the Simulator
      const tl = [...new Set((q.get("tiles") || "").split(".").map(Number).filter((t) => Number.isInteger(t) && t >= 1 && t <= SQUARES).map((t) => t - 1))];
      if (m === "custom" && tl.length) setPicks(tl);
    });
  }, [preview]);
  useEffect(() => {
    const slug = preview ? null : hostedSlugFromLocation();
    if (slug) {
      setHosted({ slug, state: "loading" });
      if (!SLUG_RE.test(slug)) {
        setHosted({ slug, state: "missing" });
        return;
      }
      let alive = true;
      fetch(`/api/miner?slug=${encodeURIComponent(slug)}`)
        .then(async (r) => {
          if (!r.ok) throw new Error(String(r.status));
          return (await r.json()) as HostedConfig;
        })
        .then((c) => {
          if (!alive) return;
          const pool = Array.isArray(c.degens) ? c.degens.filter((d) => d && typeof d.image === "string") : [];
          if (pool.length < SQUARES) throw new Error("incomplete");
          setDegenPool(pool);
          setHostedName(c.name || "ORE");
          setHostedWallet(payoutWallet(c.wallet));
          setHosted({ slug, state: "ok" });
        })
        .catch(() => alive && setHosted({ slug, state: "missing" }));
      return () => {
        alive = false;
      };
    }
    if (DEGENS_INLINE_JSON) {
      try {
        setDegenPool(JSON.parse(DEGENS_INLINE_JSON) as GridDegen[]);
        return;
      } catch {
        /* bad JSON — fall through to the URL/file */
      }
    }
    fetch(DEGENS_URL)
      .then((r) => r.json())
      .then((d: GridDegen[]) => setDegenPool(d))
      .catch(() => {});
  }, []);
  // Next writes the build-time <title> back after hydrating, so a hosted miner's name is put back whenever the head changes.
  useEffect(() => {
    if (!hostedName) return;
    const title = `${hostedName} × ORE — Grid Mining`;
    const keep = () => {
      if (document.title !== title) document.title = title;
    };
    keep();
    const head = new MutationObserver(keep);
    head.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => head.disconnect();
  }, [hostedName]);

  const roundId = board?.roundId ?? null;
  // A fixed grid: the first 25 NFTs of the collection config.
  // owner 11-23: board in the simulator's style (no art): miners + pickaxe big in the middle, SOL and the SOLO/SPLIT tag
  // at the bottom. The last round's winning tile keeps the turning sun; a solo shows one big gold diamond (owner 11-23:
  // no winner name), a split one big blue diamond on a turning golden sun (owner 11-26).
  const soloNow = useMemo(() => (round ? soloMaskOf(round.id) : null), [round?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const degens = useMemo(() => (previewDegens?.length ? previewDegens : degenPool).slice(0, SQUARES), [previewDegens, degenPool]);
  const deposit = parseFloat(depositStr) || 0;
  const depositLamports = Math.floor(deposit * LAMPORTS_PER_SOL);
  const perTileLamports = mode === "custom" ? Math.floor((parseFloat(amountStr) || 0) * LAMPORTS_PER_SOL) : PRESETS[pace];
  const amount = perTileLamports / LAMPORTS_PER_SOL;
  const strategy = mode === "custom" ? null : STRATEGIES[mode];
  const presetRun = !!strategy;
  const soloTiles = strategy ? strategy.solo : Number(soloStr);
  const splitTiles = strategy ? strategy.split : Number(splitStr);
  const picked = !strategy && picks.length > 0;
  const minedTiles = picked ? picks.length : soloTiles + splitTiles;
  // picked tiles are SOLO 10 rounds in 25 and SPLIT 15 in 25, so the estimate counts them that way on average
  const eSolo = picked ? (picks.length * SOLO_TILES) / SQUARES : soloTiles, eSplit = picked ? (picks.length * SPLIT_TILES) / SQUARES : splitTiles;
  const minMotherlode = strategy ? strategy.min : Number(minMotherlodeStr);
  // Max 0 = no limit, as on the ORE Wizard. Below ORE's own default a limit is real.
  const maxMotherlode = strategy ? strategy.max : Number(maxMotherlodeStr) || NO_MOTHERLODE_LIMIT;
  const goodRange = minMotherlode < maxMotherlode;

  const pot = round ? sol(round.deployed.reduce((a, b) => a + b, 0n)) : 0;
  const avgPerTile = pot / SQUARES;
  const motherlodeOre = motherlode ? ore(motherlode) : 0;
  const myDeployed = miner && roundId !== null && miner.roundId === roundId ? miner.deployed.filter((d) => d > 0n) : [];
  const myStake = sol(myDeployed.reduce((a, b) => a + b, 0n));
  const myPerTile = myDeployed.length ? myStake / myDeployed.length : 0;
  // Chance of taking the single uORE this round. The winning tile is random, and only on single-
  // winner rounds (SINGLE_ROUND_SHARE of them) does one miner take it, weighted by their share of
  // that tile. So average your share across your tiles, × how many of them are solo tiles of the 25.
  // Before you deploy, it previews your per-tile amount added on top of each tile.
  const myRoundMiner = myStake > 0 && miner ? miner : null;
  const tileShares = round
    ? round.deployed.map((d, i) => {
        const tile = sol(d);
        if (myRoundMiner) {
          const mine = sol(myRoundMiner.deployed[i] ?? 0n);
          return tile > 0 ? mine / tile : 0;
        }
        return amount > 0 ? amount / (tile + amount) : 0;
      })
    : [];
  const heldTiles = myRoundMiner ? myDeployed.length : SQUARES;
  const pickedTiles = !!automation && automation.soloTiles + automation.splitTiles > 0;
  const soloHeld = !myRoundMiner ? eSolo : pickedTiles ? automation.soloTiles : heldTiles * SINGLE_ROUND_SHARE;
  const winSingleUOre = tileShares.length > 0 ? (tileShares.reduce((a, b) => a + b, 0) / heldTiles) * (soloHeld / SQUARES) * 100 : 0;
  const claimableOre = miner ? ore(miner.claimableOre) : 0;
  const vaultUnrefined = miner ? ore(miner.unrefinedOre) : 0;
  const vaultRefined = miner ? ore(miner.refinedOre) : 0;
  const claimableSol = miner ? sol(miner.rewardsSol) : 0;
  const needsCheckpoint = !!miner && roundId !== null && minerNeedsCheckpoint(miner, roundId);
  const hasLeftoverSol = claimableSol > 0 || needsCheckpoint;
  const walletSol = balance != null ? sol(balance) : null;

  // The live estimate reads the fuller of the last two rounds: a new round starts near empty and fills up.
  const overLimit = goodRange && motherlodeOre > maxMotherlode;
  const underLimit = goodRange && !!motherlode && motherlodeOre < minMotherlode;
  const prevPot = prevRound ? sol(prevRound.deployed.reduce((a, b) => a + b, 0n)) : 0;
  // A strategy mines across its Motherlode range, so it's priced on the board usually seen there; Custom with today's
  // Motherlode inside its range would mine right now, so it's priced on the board as it is (owner 2026-11-02).
  const typicalBoard = presetRun || !(motherlodeOre >= minMotherlode && motherlodeOre <= maxMotherlode);
  const run = estimateRun({
    typicalBoard,
    depositLamports,
    perTileLamports,
    tiles: (prevPot >= pot ? prevRound?.deployed : round?.deployed) ?? [],
    motherlodeOre,
    soloTiles: eSolo,
    splitTiles: eSplit,
    minMotherlode,
    maxMotherlode,
    slotMs,
  });
  const autoBalance = automation ? sol(automation.balance) : 0;
  const autoPerTile = automation ? sol(automation.amount) : 0;
  const estLeftRounds = automation ? estimateRounds(automation.balance, automation.amount, automation.fee || undefined, automation.tiles) : 0;
  const autoTilesLabel = !automation ? "" : automation.soloTiles && !automation.splitTiles ? `${automation.tiles} solo` : automation.splitTiles && !automation.soloTiles ? `${automation.tiles} split` : automation.soloTiles ? `${automation.soloTiles} solo + ${automation.splitTiles} split` : automation.strategy === STRATEGY_PREFERRED && automation.tiles < SQUARES ? `${automation.tiles} picked` : String(automation.tiles);
  const autoAboveLimit = !!automation && motherlodeOre > automation.maxMotherlode;
  const autoBelowLimit = !!automation && !!motherlode && motherlodeOre < automation.minMotherlode;
  const mining = !!automation?.active && !preview;
  const tab = tabSel ?? (mining ? "mine" : "calc");
  // A hosted miner's own page must have loaded before anything can be sent.
  const hostedReady = !hosted || hosted.state === "ok";
  // The 2.4% Dojo fee on the deposit (lib/minerTip, owner 2026-11-16): every miner pays it, branded /m/<slug> ones too.
  const feeSol = dojoFeeOf(depositLamports) / LAMPORTS_PER_SOL;
  // The bot needs one full round (every tile mined) PLUS its fee in the balance — less and ORE's first deploy just closes it.
  const minDeposit = amount * minedTiles + EXECUTOR_FEE;
  // owner 12-03: keep back the new accounts' rent + the wallet's own rent minimum + tx fees (else InsufficientFundsForRent)
  const keepSol = ((automation ? 0 : rentFallback(AUTOMATION_BYTES)) + (miner ? 0 : rentFallback(MINER_BYTES) + CHECKPOINT_FEE) + 890_880 + TX_ALLOWANCE + SAFETY) / LAMPORTS_PER_SOL;
  const walletShort = walletSol != null && deposit + feeSol > walletSol - keepSol;
  // tapping tiles fills the Calculator's Custom tiles, so only while that tab is open
  const canPick = mounted && !preview && tab === "calc";
  const togglePick = (i: number) => {
    if (mode !== "custom") setModeRaw("custom");
    setPicks((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));
  };
  const canStartAuto = !preview && connected && amount > 0 && minedTiles > 0 && goodRange && deposit >= minDeposit && !walletShort && !busy && hostedReady;

  const pending = degens.length < SQUARES;

  async function onStartAuto() {
    if (!publicKey || !hostedReady || preview) return;
    // ORE picks solo and split tiles only on its Random strategy, and it takes the first round's tiles from the mask, so the mask
    // holds the same count (71 of 71 live miners set this way, 2026-11-01). All 25 needs neither.
    const pickTiles = !picked && minedTiles < SQUARES;
    const ixs: TransactionInstruction[] = [
      automateIx({
        signer: publicKey,
        amountLamports: BigInt(perTileLamports),
        depositLamports: BigInt(depositLamports),
        feeLamports: EXECUTOR_FEE_LAMPORTS,
        // owner 11-30: round one follows the solo / split plan too (see firstSquares)
        squares: picked ? ALL_SQUARES.map((_, i) => picks.includes(i)) : pickTiles ? firstSquares(firstRoundId(round, phase, secondsLeft), soloTiles ?? 0, splitTiles ?? 0) ?? ALL_SQUARES.map((_, i) => i < minedTiles) : ALL_SQUARES,
        reload: true,
        strategy: picked ? STRATEGY_PREFERRED : pickTiles ? STRATEGY_RANDOM : undefined,
        conditions: { minMotherlode, maxMotherlode, ...(pickTiles ? { soloTiles, splitTiles } : {}) },
      }),
    ];
    const buyer = publicKey.toBase58();
    // the Dojo fee rides in this same Automate transaction (+ the referring preacher's ddref memo), and the Reserve wallet's
    // part is logged for the store's minetip ledger exactly like the old tip was. A branded miner's payout wallet gets its
    // 1.2% here too, unless it's an empty account this transfer couldn't open (then that part goes to the Reserve wallet).
    let partner = branded ? hostedWallet : null;
    if (partner) {
      try {
        const [info, minRent] = await Promise.all([connection.getAccountInfo(partner, "confirmed"), connection.getMinimumBalanceForRentExemption(0)]);
        if (!partnerPayable(!!info, partnerFeeOf(depositLamports), minRent)) partner = null;
      } catch {
        partner = null;
      }
    }
    const fee = dojoFeeIxs(publicKey, depositLamports, TIP_WALLET, partner);
    ixs.push(...fee.ixs);
    const sig = await submit("Start auto-mining", ixs);
    if (sig && fee.dojoLamports > 0) void recordTip(sig, buyer, fee.dojoLamports / LAMPORTS_PER_SOL, "SOL");
  }
  const onStopAuto = () => publicKey && submit("Stop & withdraw", [stopAutomationIx(publicKey)]);
  function onClaimSol() {
    if (!publicKey || !miner) return;
    const ixs: TransactionInstruction[] = [];
    // If the last round wasn't checkpointed (auto-mining depleted), settle it first
    // so the winnings materialise, then claim the SOL — all in one transaction.
    if (needsCheckpoint) ixs.push(checkpointIx({ signer: publicKey, roundId: miner.roundId }));
    ixs.push(claimSolIx(publicKey));
    submit("Claim SOL", ixs);
  }

  if (hosted?.state === "missing") {
    return (
      <main className="min-h-screen px-5 py-16">
        <div className="mx-auto max-w-md space-y-4 rounded-xl border border-stone-800 bg-stone-900/40 p-6 text-center">
          <OreIcon className="mx-auto size-8" />
          <h1 className="text-lg font-semibold text-stone-100">Miner not found</h1>
          <p className="text-sm text-stone-400">
            There&apos;s no live miner at <span className="font-mono text-stone-300">/m/{hosted.slug}</span>. It may
            still be awaiting approval, or the link is mistyped.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            {/* New tabs: this page may be framed on another site, and these two refuse to load in a frame. */}
            <a href="/mine" target="_blank" rel="noopener" className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-500">
              Mine with Degen Dojo
            </a>
            <a href="/whitelabel" target="_blank" rel="noopener" className="rounded-lg border border-stone-700 px-4 py-2 text-sm text-stone-200 hover:bg-stone-800">
              Get your own miner
            </a>
          </div>
        </div>
      </main>
    );
  }

  return (
    <>
      {!branded && <StoreNav />}
      <main className="mine-cave min-h-screen px-5 py-6 lg:min-h-[calc(100dvh-66px)] lg:py-3" style={pageBg ? { background: pageBg } : undefined}>
      <div className={`mx-auto max-w-5xl space-y-4 ${burnMode ? "xl:max-w-6xl" : "xl:max-w-none"}`}>
        {header}
        {error && (
          <div className="rounded-md border border-amber-700/40 bg-amber-950/20 p-3 text-xs text-amber-300">
            RPC issue: {error}. Retrying…
          </div>
        )}

        {burnMode && !hosted ? (
          <BurnMode connection={connection} automation={automation} motherlode={motherlode} miner={miner} round={round} prevRound={prevRound} slotMs={slotMs} busy={busy} submit={submit} onBack={() => showBurn(false)} />
        ) : (
        /* owner 11-23 picked layout C: the board (round numbers under it) left; right, one panel with three tabs
           (My miner · Calculator · Tools); the other mining solutions sit in Tools (owner 11-23, no scrolling). The calculator
           stays open while mining, with its start button locked until the miner is stopped. */
        <div className="space-y-4 lg:grid lg:grid-cols-[auto_420px] lg:items-start lg:justify-center lg:gap-x-6 lg:space-y-0">
          {/* The 5×5 Degen grid, then the round's numbers */}
          <div className={`mx-auto w-full space-y-2 lg:col-start-1 lg:w-[min(calc(100vw-30rem),calc(100dvh-11rem))]`}>
          <div className="mine-frame w-full">
          <div className="mine-shaft grid grid-cols-5 gap-1 sm:gap-2">
            {pending
              ? Array.from({ length: SQUARES }).map((_, i) => (
                  <div key={i} className="aspect-square animate-pulse rounded-lg bg-stone-900/60" />
                ))
              : degens.map((d, i) => {
                  const isWinner = lastWinner === i;
                  // the winner tile shows LAST round's result, so its tag, colour and SOL
                  // come from last round too (the solo/split mask changes every round)
                  const showsResult = isWinner && !!prevRound;
                  const tileSolo = showsResult ? prevRound!.split === false : !!soloNow?.[i];
                  const sqSol = showsResult ? sol(prevRound!.deployed[i]) : round ? sol(round.deployed[i]) : 0;
                  const sqMiners = round ? round.miners[i] : 0;
                  const isPicked = mode === "custom" && picks.includes(i);
                  // owner 12-01 "it should show my solo blocks": the tiles your miner deployed on this round
                  const myTileSol = !showsResult && myRoundMiner ? sol(myRoundMiner.deployed[i] ?? 0n) : 0;
                  // owner 11-23: SOLO tiles gold, SPLIT tiles blue (numbers, SOL and the tag)
                  const tone = tileSolo ? "text-amber-300" : "text-sky-300";
                  return (
                    <div
                      key={d.mint || i}
                      title={`Tile #${i + 1}${soloNow || showsResult ? (tileSolo ? " (solo)" : " (split)") : ""}${showsResult ? " · last round" : ""} · ${sqSol.toFixed(3)} SOL · ${showsResult ? prevRound!.miners[i] : sqMiners} miners${canPick ? (isPicked ? " · tap to remove" : " · tap to pick") : ""}`}
                      role={canPick ? "button" : undefined}
                      tabIndex={canPick ? 0 : undefined}
                      aria-pressed={canPick ? isPicked : undefined}
                      onClick={canPick ? () => togglePick(i) : undefined}
                      onKeyDown={canPick ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); togglePick(i); } } : undefined}
                      style={{ containerType: "inline-size" }}
                      className={`group relative flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-gradient-to-br from-stone-900 to-stone-950 ring-1 transition-all duration-300 ${canPick ? "cursor-pointer " : ""}${
                        isWinner
                          ? tileSolo
                            ? "z-10 ring-2 ring-amber-400 shadow-[0_0_22px_rgba(251,191,36,0.55)]"
                            : "z-10 ring-2 ring-sky-400 shadow-[0_0_22px_rgba(56,189,248,0.55)]"
                          : isPicked
                            ? "z-10 ring-[3px] ring-red-500 shadow-[0_0_16px_rgba(239,68,68,0.55)]"
                            : myTileSol > 0   // owner 12-05: your SPLIT tiles get a blue border, SOLO stay yellow (like the tags)
                              ? tileSolo
                                ? "z-10 ring-2 ring-yellow-300 shadow-[0_0_14px_rgba(253,224,71,0.35)]"
                                : "z-10 ring-2 ring-sky-400 shadow-[0_0_14px_rgba(56,189,248,0.35)]"
                              : "ring-stone-800"
                      }`}
                    >
                      {isPicked && <span className="absolute top-0.5 right-0.5 z-10 rounded bg-red-600 px-1 text-[9px] font-bold text-white">PICKED</span>}
                      {!isPicked && myTileSol > 0 && <span className={`absolute right-1 top-0.5 z-[2] text-[clamp(6.5px,7cqw,12px)] font-bold tabular-nums ${tileSolo ? "text-yellow-200" : "text-sky-200"}`}>YOU {myTileSol >= 0.01 ? myTileSol.toFixed(3) : myTileSol.toFixed(4)} ◎</span>}
                      {/* branded collection miners keep their own art behind the numbers */}
                      {hosted && <Image src={d.image} alt={d.name} fill sizes="(max-width: 640px) 20vw, 130px" className="object-cover opacity-60" />}
                      {isWinner && prevRound?.split === false && (
                        <div className="pointer-events-none absolute inset-0 animate-pulse">
                          <div
                            className="absolute inset-[-35%] animate-[spin_9s_linear_infinite] opacity-45 mix-blend-screen"
                            style={{
                              background:
                                "repeating-conic-gradient(from 0deg at 50% 50%, rgba(239,68,68,0.9) 0deg 7deg, transparent 7deg 18deg)",
                            }}
                          />
                        </div>
                      )}
                      {isWinner && prevRound?.split === false ? (
                        <span className="relative z-[1] flex max-w-full flex-col items-center px-0.5 leading-none">
                          <span className="text-3xl [filter:sepia(1)_saturate(5)_hue-rotate(-8deg)_brightness(1.15)_drop-shadow(0_0_10px_rgba(251,191,36,0.8))] sm:text-4xl lg:text-5xl" aria-hidden>💎</span>
                        </span>
                      ) : isWinner && prevRound?.split ? (
                        // owner 11-26: a split = ONE big blue diamond on a slowly turning golden sun (was 25 small ones)
                        <span className="relative z-[1] flex max-w-full flex-col items-center px-0.5 leading-none" title={`${prevRound.miners[i] ?? 1} miners shared it`}>
                          <span
                            className="pointer-events-none absolute left-1/2 top-1/2 size-[170%] -translate-x-1/2 -translate-y-1/2 animate-[spin_9s_linear_infinite] rounded-full opacity-70"
                            style={{
                              background: "repeating-conic-gradient(rgba(253,224,71,.8) 0 9deg, transparent 9deg 30deg)",
                              WebkitMaskImage: "radial-gradient(circle, #000 30%, transparent 70%)",
                              maskImage: "radial-gradient(circle, #000 30%, transparent 70%)",
                            }}
                            aria-hidden
                          />
                          <span className="relative text-3xl [filter:drop-shadow(0_0_10px_rgba(56,189,248,0.85))] sm:text-4xl lg:text-5xl" aria-hidden>💎</span>
                        </span>
                      ) : (
                        <span className={`relative z-[1] flex items-center gap-0.5 font-semibold tabular-nums leading-none ${tone} text-[clamp(.8rem,1.7vw,1.6rem)]`} aria-hidden>
                          {sqMiners}<span className="opacity-60 grayscale">⛏️</span>
                        </span>
                      )}
                      <div className={`absolute inset-x-0 bottom-0 z-[1] flex items-center justify-between gap-1 bg-gradient-to-t from-black/85 to-transparent px-0.5 pt-2.5 pb-0.5 text-[9px] font-medium sm:px-1 lg:text-xs ${tone}`}>
                        <span className="inline-flex items-center gap-0.5 tabular-nums">
                          {sqSol.toFixed(2)}
                          <SolIcon className="size-2 lg:size-3" />
                        </span>
                        {(soloNow || showsResult) && <TileTag kind={tileSolo ? "solo" : "split"} />}
                      </div>
                    </div>
                  );
                })}
          </div>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center lg:grid-cols-6">
            <Stat label="Motherlode" value={<span className="whitespace-nowrap">{motherlodeOre.toFixed(2)}<span className="ml-0.5 text-[10px] font-medium">uORE</span></span>} accent="gold" />
            <Stat label="Total Deploy" value={solVal(pot, 3)} />
            <Stat label="Avg Deploy" value={solVal(avgPerTile, 4)} />
            <Stat
              label="Your Deploy"
              value={
                <>
                  {deployLine(myPerTile, "per tile")}
                  {deployLine(myStake, "total")}
                </>
              }
            />
            <Stat
              label="Single uORE chance"
              value={!connected ? "0%" : avgPerTile > 0 ? fmtPct(winSingleUOre) : "—"}
              hint="40% of rounds give a single uORE"
            />
            <Stat
              label="Round time"
              // owner 12-01 "seconds make green"
              value={secondsLeft > 0 ? <span className="text-emerald-400">{secondsLeft}s</span> : phase === "starting" ? "starting…" : board ? "resolving…" : "—"}
            />
          </div>
          </div>

          {/* Right: the tabs */}
          <div className="space-y-3 lg:col-start-2">
            <div role="tablist" aria-label="Miner panel" className="grid grid-cols-3 gap-1 rounded-lg border border-stone-800 bg-stone-900/50 p-1">
              {/* owner 11-26: Miner (was Calculator) first, Vault (was My miner) second, Tools third */}
              {([["calc", "Miner"], ["mine", "Vault"], ["tools", "Tools"]] as const).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={tab === k}
                  onClick={() => setTab(k)}
                  className={`h-10 rounded-md text-sm font-semibold transition-colors ${tab === k ? "bg-amber-400 text-stone-950" : "text-amber-300 hover:bg-stone-800"}`}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === "mine" && (
              <div role="tabpanel">
                {!mounted ? (
                  <div className="h-24" />
                ) : (
                  /* owner 11-23: one card, the same width and padding as the Calculator and Tools */
                  <div className="space-y-3 rounded-lg border border-stone-800 bg-stone-900/40 p-4 lg:space-y-2 lg:p-3">
                {/* Vault link, shows the uORE / rORE breakdown */}
                <Link
                  // a branded miner's holders claim in their own tab (the vault can't load in a frame), with no Degen Dojo menu
                  href={branded ? `/mine/vault?c=${encodeURIComponent(hosted?.slug ?? "")}` : "/mine/vault"}
                  target={branded ? "_blank" : undefined}
                  // the static export writes this nested route's prefetch file under a different name than the client
                  // asks for (404 in the console), a plain navigation needs no prefetch
                  prefetch={false}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-red-500/50 bg-gradient-to-r from-red-950/60 to-amber-950/50 px-3 py-2.5 text-amber-200 transition-colors hover:from-red-900/60 hover:to-amber-900/50"
                >
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                    <OreIcon className="size-3.5" /> Vault ↗
                  </span>
                  <span className="text-right text-xs leading-tight text-amber-100/80">
                    {vaultUnrefined.toFixed(2)} uORE · {vaultRefined.toFixed(2)} rORE
                  </span>
                </Link>
                    {mining ? (
                      <>
                    <div className="space-y-1 rounded-md bg-stone-950/60 p-3 text-xs">
                      <Row
                        label="Status"
                        value={
                          autoAboveLimit ? (
                            <span className="font-semibold text-stone-300">Waiting for the Motherlode to hit</span>
                          ) : autoBelowLimit ? (
                            <span className="font-semibold text-stone-300">Waiting for the Motherlode to grow</span>
                          ) : (
                            <span className="font-semibold text-amber-300">Auto-mining ✓</span>
                          )
                        }
                      />
                      <Row
                        label="Per tile"
                        value={
                          <>
                            {autoPerTile} <SolIcon className="inline size-3" /> × {autoTilesLabel}
                          </>
                        }
                      />
                      <Row
                        label="Balance left"
                        value={
                          <>
                            {autoBalance.toFixed(5)} <SolIcon className="inline size-3" />
                          </>
                        }
                      />
                      <Row label="Est. rounds left" value={`~${estLeftRounds}`} />
                    </div>
                    <ActionButton
                      variant="outline"
                      onClick={onStopAuto}
                      busy={busy === "Stop & withdraw"}
                      disabled={!!busy}
                    >
                      Stop &amp; withdraw {autoBalance.toFixed(5)} <SolIcon className="size-3.5" />
                    </ActionButton>
                      </>
                    ) : (
                      <>
                        <p className="pt-1 text-center text-sm text-stone-300">You&apos;re not mining right now.</p>
                        <button type="button" onClick={() => setTab("calc")} className="h-10 w-full rounded-lg border border-amber-500/70 bg-amber-500/10 text-sm font-semibold text-amber-200 hover:bg-amber-500/20">
                          Set it up in Miner
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {tab === "calc" && (
              <div role="tabpanel">
                {!mounted ? (
                  <div className="h-24" />
                ) : (
                  <div className="space-y-3 rounded-lg border border-stone-800 bg-stone-900/40 p-4 lg:space-y-2 lg:p-3">
                    <label htmlFor="mine-sol" className="block text-sm font-medium text-stone-200">
                      How much SOL do you want to mine with?
                    </label>
                    <div className="flex items-center gap-2 rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 focus-within:border-amber-500 lg:py-1.5">
                      <input
                        id="mine-sol"
                        value={depositStr}
                        onChange={(e) => setDepositStr(e.target.value)}
                        inputMode="decimal"
                        className="w-full min-w-0 bg-transparent text-lg font-semibold text-stone-100 tabular-nums outline-none lg:text-base"
                      />
                      <SolIcon className="size-4 shrink-0" />
                    </div>
                    {connected && (
                      <div className="flex items-center justify-between px-1 text-xs">
                        <span className="text-stone-400">Wallet balance</span>
                        <span className="inline-flex items-center gap-1 font-medium text-stone-100">
                          {walletSol != null ? walletSol.toFixed(4) : "…"} <SolIcon className="size-3" />
                        </span>
                      </div>
                    )}
                    <div className="grid grid-cols-3 gap-2">
                      {([...(Object.keys(STRATEGIES) as Strategy[]), "custom"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          aria-pressed={mode === m}
                          onClick={() => setMode(m)}
                          className={`rounded-lg border px-1 py-2 text-xs font-semibold uppercase leading-tight tracking-wide transition-colors lg:py-1.5 ${
                            mode === m
                              ? "border-amber-400 bg-amber-500/20 text-amber-200"
                              : m === "custom"
                                ? "border-stone-700 text-stone-400 hover:bg-stone-800"
                                : "border-amber-600/60 text-amber-300 hover:bg-amber-900/30"
                          }`}
                        >
                          {m === "custom" ? "Custom" : STRATEGIES[m].label}
                        </button>
                      ))}
                    </div>
                    {strategy && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] leading-snug text-stone-400">{strategy.blurb}</p>
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="text-stone-500">Pace</span>
                          {(Object.keys(PRESETS) as Preset[]).map((p) => (
                            <button
                              key={p}
                              type="button"
                              aria-pressed={pace === p}
                              onClick={() => setPace(p)}
                              className={`rounded-md border px-2 py-0.5 font-semibold transition-colors ${
                                pace === p ? "border-amber-400 bg-amber-500/20 text-amber-200" : "border-stone-700 text-stone-400 hover:bg-stone-800"
                              }`}
                            >
                              {p === "shorter" ? "Shorter" : "Longer"}
                            </button>
                          ))}
                          <span className="text-stone-500">{fmtSol(PRESETS[pace])} SOL a tile</span>
                        </div>
                      </div>
                    )}
                    {/* a store page, so Degen Dojo's own miner only, like the footer link */}
                    {!hosted && !preview && (
                      <a href="/orewizard/" className="block text-[11px] text-stone-400 hover:text-amber-300">
                        Not sure which? <span className="font-medium text-amber-300">Ask the ORE Wizard ✨</span>
                      </a>
                    )}
                    {mode === "custom" && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs text-stone-400">SOL / tile</label>
                          <input
                            value={amountStr}
                            onChange={(e) => setAmountStr(e.target.value)}
                            inputMode="decimal"
                            className="w-24 rounded border border-stone-700 bg-stone-950 px-2 py-0.5 text-right text-sm text-stone-100 tabular-nums outline-none focus:border-amber-500"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                          {!picked && <WholeField label="Solo tiles" value={soloStr} onChange={setSoloStr} max={SOLO_TILES} />}
                          {!picked && <WholeField label="Split tiles" value={splitStr} onChange={setSplitStr} max={SPLIT_TILES} />}
                          <WholeField label="Min Motherlode" value={minMotherlodeStr} onChange={setMinMotherlodeStr} max={NO_MOTHERLODE_LIMIT} />
                          <WholeField label="Max Motherlode" value={maxMotherlodeStr} onChange={setMaxMotherlodeStr} max={NO_MOTHERLODE_LIMIT} />
                        </div>
                        {picked ? (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] leading-snug text-stone-300">
                            <span><b className="text-amber-200">{picks.length} tile{picks.length === 1 ? "" : "s"} picked</b> ({[...picks].sort((a, b) => a - b).map((t) => `#${t + 1}`).join(" ")}). They get SOL every round, SOLO or SPLIT as the round decides.</span>
                            <button type="button" onClick={() => setPicks([])} className="ml-auto text-amber-300 underline-offset-2 hover:underline">Clear</button>
                          </div>
                        ) : (
                          <p className="text-[11px] leading-snug text-stone-500">
                            Up to {SOLO_TILES} solo, {SPLIT_TILES} split, or <b className="text-stone-300">tap tiles on the board</b> to pick your own. Motherlode in uORE, max 0 = no limit.
                          </p>
                        )}
                      </div>
                    )}
                    {/* owner 11-26: the numbers as a compact 2-column grid so the Calculator fits without scrolling */}
                    {run && (
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-md bg-stone-950/60 px-3 py-2 text-xs">
                        {eSplit > 0 ? (
                          <Cell label="You'd get about" value={<span className="text-sm font-semibold text-amber-300">{fmtEst(run.steady)} uORE</span>} />
                        ) : (
                          <Cell label="Chance of a solo (+1 uORE)" value={<span className="text-sm font-semibold text-amber-300">{fmtOdds(run.soloChance)}</span>} />
                        )}
                        {eSplit > 0 && eSolo > 0 && <Cell label="Chance of a solo (+1 uORE)" value={fmtOdds(run.soloChance)} />}
                        <Cell label={`Motherlodes (avg ${Math.round(run.motherlodeSize)} uORE)`} value={fmtMotherlode(run, "uORE")} />
                        <Cell label="Average with lucky hits" value={`${fmtEst(run.average)} uORE`} />
                        <Cell label="Mining time" value={`~${fmtTime(run.seconds)} · ${fmtEst(run.rounds)} rounds`} />
                        {(minMotherlode > 0 || maxMotherlode < NO_MOTHERLODE_LIMIT) && (
                          <Cell label="With Motherlode waits" value={run.secondsWithWaits < 31_536_000 ? `~${fmtTime(run.secondsWithWaits)}` : "over a year"} />
                        )}
                        <Cell label="SOL per round" value={<span className="inline-flex items-center gap-1">{fmtSol(run.stakePerRound)} <SolIcon className="size-3" /></span>} />
                        <Cell label="Cost per round" value={<span className="inline-flex items-center gap-1">~{fmtEst(run.costPerRound / LAMPORTS_PER_SOL)} <SolIcon className="size-3" /></span>} />
                        <Cell label={`${hosted ? "Miner" : "Dojo"} fee ${feePctNow()}%${pass.active ? " · Dojo Pass" : ""}`} value={<span className="inline-flex items-center gap-1">{feeSol.toFixed(6)} <SolIcon className="size-3" /></span>} />
                      </div>
                    )}
                    {!connected && amount > 0 && minedTiles > 0 && deposit < minDeposit && (
                      <p className="text-xs text-amber-300">Mine at least {(Math.ceil(minDeposit * 1e6) / 1e6).toFixed(6)} SOL.</p>
                    )}
                    {!goodRange && <p className="text-xs text-amber-300">Max Motherlode must be above Min.</p>}
                    {minedTiles === 0 && <p className="text-xs text-amber-300">Pick at least 1 tile.</p>}
                    {overLimit && (
                      <p className="text-xs text-amber-300">Motherlode above {maxMotherlode} uORE now: mining starts after it hits.</p>
                    )}
                    {underLimit && (
                      <p className="text-xs text-amber-300">Motherlode below {minMotherlode} uORE now: mining starts when it gets there.</p>
                    )}
                    <p className="text-[11px] leading-snug text-stone-500">
                      {typicalBoard ? "Estimate on the usual board, not a promise." : "Estimate from the last round, not a promise."} SOL is used up as you mine; ORE keeps 10% at claim.
                    </p>
                    {mining ? (
                      // owner 11-23: the calculator stays open while mining, but a second run can't start until this one stops
                      <button type="button" disabled className="flex h-11 w-full cursor-not-allowed items-center justify-center rounded-lg border border-dashed border-stone-600 bg-stone-900 px-3 text-center text-sm font-semibold text-stone-400">
                        Mining is on · stop it in Vault to start this run
                      </button>
                    ) : !connected ? (
                      <div className="flex flex-col items-center gap-2 pt-1">
                        {embedded && branded ? (
                          <BrandedConnect onConnect={select} />
                        ) : embedded ? (
                          // Inside the store, StoreNav already renders a Connect button (top-right).
                          // Avoid a second wallet button so mobile doesn't show "connect" twice.
                          <p className="text-xs text-stone-400 text-center">
                            <span className="text-amber-400 font-semibold">Connect wallet</span> at the top to auto-mine.
                          </p>
                        ) : (
                          <>
                            <p className="text-sm text-stone-400">Connect your wallet to auto-mine.</p>
                            <WalletMultiButton />
                          </>
                        )}
                      </div>
                    ) : (
                      <ActionButton variant="mine" onClick={onStartAuto} busy={busy === "Start auto-mining"} disabled={!canStartAuto}>
                        <Pickaxe className="size-4" />
                        {amount <= 0
                          ? "Enter SOL per tile"
                          : minedTiles === 0
                            ? "Pick at least 1 tile"
                            : !goodRange
                              ? "Max Motherlode must be above Min"
                              : deposit < minDeposit
                            ? `Mine at least ${(Math.ceil(minDeposit * 1e6) / 1e6).toFixed(6)} SOL`
                            : walletShort
                              ? "Not enough SOL in your wallet"
                              : (
                                  <>
                                    MINE ({(deposit + feeSol).toFixed(4)} <SolIcon className="size-3.5" />)
                                  </>
                                )}
                      </ActionButton>
                    )}
                    {!mining && connected && hasLeftoverSol && !preview && (
                      <ActionButton
                        variant="outline"
                        onClick={onClaimSol}
                        busy={busy === "Claim SOL"}
                        disabled={!!busy}
                      >
                        {claimableSol > 0 ? (
                          <>
                            Claim leftover SOL ({claimableSol.toFixed(5)} <SolIcon className="size-3.5" />)
                          </>
                        ) : (
                          "Collect leftover SOL"
                        )}
                      </ActionButton>
                    )}
                  </div>
                )}
              </div>
            )}

            {tab === "tools" && (
              /* owner 11-23: the tools as a 3 × 2 grid in a card, like the Calculator's strategy buttons */
              <div role="tabpanel" className="space-y-3 rounded-lg border border-stone-800 bg-stone-900/40 p-4 lg:space-y-2 lg:p-3">
                {!hosted && (
                  <>
                    {/* owner 11-24: two groups. Plan & practice (Simulator, Wizard, Solos, Parties), then the NFT ones on their own */}
                    <p className="text-sm font-medium text-stone-200">Plan &amp; practice</p>
                    <div className="grid grid-cols-4 gap-2">
                      <Link href="/mine/sim" prefetch={false} className="flex h-14 flex-col items-center justify-center gap-1 rounded-lg border px-1 text-center text-[11px] font-semibold uppercase leading-tight tracking-wide transition-colors border-amber-600/60 text-amber-300 hover:bg-amber-900/30">
                        <FlaskConical className="size-4" /> Simulator
                      </Link>
                      {/* store pages, not part of this app, and Degen Dojo's own: branded miners don't link them */}
                      <a href="/orewizard/" className="flex h-14 flex-col items-center justify-center gap-1 rounded-lg border px-1 text-center text-[11px] font-semibold uppercase leading-tight tracking-wide transition-colors border-amber-600/60 text-amber-300 hover:bg-amber-900/30">
                        <Wand2 className="size-4" /> ORE Wizard
                      </a>
                      <a href="/stats/" className="flex h-14 flex-col items-center justify-center gap-1 rounded-lg border px-1 text-center text-[11px] font-semibold uppercase leading-tight tracking-wide transition-colors border-amber-600/60 text-amber-300 hover:bg-amber-900/30">
                        <Trophy className="size-4" /> Stats
                      </a>
                      <a href="/tools/ore-party/" className="flex h-14 flex-col items-center justify-center gap-1 rounded-lg border px-1 text-center text-[11px] font-semibold uppercase leading-tight tracking-wide transition-colors border-amber-600/60 text-amber-300 hover:bg-amber-900/30">
                        <PartyPopper className="size-4" /> ORE Parties
                      </a>
                    </div>
                    <p className="pt-1 text-sm font-medium text-stone-200">Mine with NFTs</p>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => showBurn(true)} className="flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors border-red-500/60 bg-red-950/30 text-red-200 hover:bg-red-900/40">
                        <Flame className="size-5 shrink-0" />
                        <span className="leading-tight"><b className="block text-xs uppercase tracking-wide">Burn NFTs for SOL</b><span className="text-[10.5px] text-red-200/70">Old NFTs become SOL to mine with</span></span>
                      </button>
                      <Link href="/whitelabel" prefetch={false} className="flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors border-amber-600/60 text-amber-300 hover:bg-amber-900/30">
                        <Pickaxe className="size-5 shrink-0" />
                        <span className="leading-tight"><b className="block text-xs uppercase tracking-wide">Miner for your collection</b><span className="text-[10.5px] text-amber-200/70">Your NFTs on the board, your own link</span></span>
                      </Link>
                    </div>
                    {/* owner 11-23: the other mining solutions live here only (off My miner and Calculator, so /mine doesn't scroll) */}
                    {!preview && (
                      <div className="pt-1">
                        <div className="mb-2 flex items-center gap-2 text-[11px] text-stone-500">
                          <span className="h-px flex-1 bg-stone-800" />
                          <a href="/tools/" className="hover:text-amber-300">other ORE tools ›</a>
                          <span className="h-px flex-1 bg-stone-800" />
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[13px] sm:grid-cols-4 [&>*]:h-9">
                          {OTHER_MINERS.map(([name, url, border]) => (
                            <a key={url} href={url} className={`${FOOT_BTN} ${border} bg-stone-900/40 text-stone-300 hover:bg-stone-800 hover:text-white`}>
                              {name}
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
                <button type="button" onClick={() => setShowHow(true)} className="flex items-center gap-1.5 text-[11px] text-stone-400 hover:text-amber-300">
                  <Info className="size-3.5 shrink-0" /> New to ORE mining? <span className="font-medium text-amber-300">How it works</span>
                </button>
                {/* the store menu at the top has Disconnect; a branded miner has no such menu, so it keeps this one */}
                {connected && branded && (
                  <button type="button" onClick={() => disconnect()} className={`${FOOT_BTN} border-stone-800 bg-stone-900/40 text-sm text-stone-400 hover:bg-stone-800 hover:text-stone-300`}>
                    <LogOut className="size-3.5 shrink-0" /> disconnect
                  </button>
                )}
              </div>
            )}

          </div>
        </div>
        )}
        {footer}
      </div>
      <HowItWorksModal open={showHow} onClose={() => setShowHow(false)} hosted={!!hosted} wizard={!hosted && !preview} />
      </main>
    </>
  );
}

function HowStep({ n, t, d }: { n: number; t: string; d: string }) {
  return (
    <div className="flex gap-3">
      <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-amber-600/20 text-xs font-bold text-amber-300">
        {n}
      </div>
      <div>
        <div className="text-sm font-medium text-stone-200">{t}</div>
        <div className="text-xs leading-relaxed text-stone-400">{d}</div>
      </div>
    </div>
  );
}

// Mechanics from ore.com/learn (how-mining-works, rewards, refining), read 2026-11-02.
function HowItWorksModal({ open, onClose, hosted, wizard }: { open: boolean; onClose: () => void; hosted: boolean; wizard: boolean }) {
  if (!open) return null;
  return (
    <div
      onClick={onClose}
      // above the store's sticky nav (.dn-bar z 72, its menu z 80)
      className="fixed inset-0 z-[85] flex items-end justify-center bg-black/70 p-4 sm:items-center"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md space-y-3 overflow-y-auto rounded-xl border border-stone-800 bg-stone-900 p-5"
      >
        <div className="flex items-center gap-2">
          <Info className="size-4 text-amber-400" />
          <h2 className="text-sm font-medium text-stone-100">How mining works</h2>
          <button onClick={onClose} className="ml-auto text-stone-500 hover:text-stone-200">
            <X className="size-4" />
          </button>
        </div>
        <HowStep n={1} t="One shared 5×5 grid" d="Every ORE miner deploys SOL on the same 25 tiles. Here each tile is a Degen. Each round, 10 tiles are solo and 15 are split." />
        <HowStep n={2} t="Every ~80 sec, one tile wins 1 ORE" d="On-chain randomness picks it, each tile 1 in 25. On a split tile the 1 ORE is shared by SOL deployed. On a solo tile one miner takes all of it, and your chance is your share of the SOL." />
        <HowStep n={3} t="The Motherlode" d="Every round adds 0.2 ORE to it. About 1 round in 500 it pays out to the miners on the winning tile, by SOL deployed, then starts again." />
        <HowStep n={4} t="Pick a strategy" d={`Steady mines all 25 tiles and pauses while the Motherlode is above ${PRESET_MAX_MOTHERLODE} uORE. Split only mines just the 15 split tiles and pauses above 120; Solo hunter mines just the 10 solo tiles and pauses above 60. Motherlode waits until it's 100 or more. Nonstop mines every round. Shorter or Longer sets the SOL a tile (e.g. 0.0012 × 25 = 0.03 SOL a round). Custom lets you set it all. Fewer tiles cost less a round but win less often.`} />
        <HowStep n={5} t="What it costs" d={`SOL on the winning tile comes back at 99%, on the other tiles at 89.1%. ORE uses the rest to buy back ORE. That's roughly a tenth of your stake a round, plus a tiny bot fee. The ${hosted ? "miner" : "Dojo"} fee is ${feePctNow()}% of what you fund.`} />
        <HowStep n={6} t="Vault: uORE and rORE" d="What you mine lands as uORE (unrefined). Claiming it costs 10%, and that 10% goes to everyone still holding uORE as rORE (refined), which has no fee. Leave it unclaimed and it collects rORE." />
        <HowStep n={7} t="Auto-mine" d="Fund a balance and the miner enters every round for you until it runs low. Stop & withdraw takes the rest back out." />
        {wizard && (
          <div className="space-y-2">
            <a
              href="/orewizard/"
              className="flex items-center gap-2 rounded-lg border border-amber-900/60 bg-stone-950/60 px-3 py-2 text-xs text-stone-300 hover:bg-stone-800"
            >
              <Wand2 className="size-4 shrink-0 text-amber-400" />
              <span>
                Not sure which settings? <span className="font-medium text-amber-300">Ask the ORE Wizard ✨</span>
              </span>
            </a>
            <a
              href="/tools/ore-party/"
              className="flex items-center gap-2 rounded-lg border border-amber-900/60 bg-stone-950/60 px-3 py-2 text-xs text-stone-300 hover:bg-stone-800"
            >
              <PartyPopper className="size-4 shrink-0 text-amber-400" />
              <span>
                Mine with others? <span className="font-medium text-amber-300">ORE Parties</span> lists live parties and how past ones did.
              </span>
            </a>
          </div>
        )}
        <p className="rounded bg-stone-950/60 px-3 py-2 text-xs text-stone-500">
          Only 1 of 25 tiles mines ORE each round and every round costs SOL, so you can end with less SOL than you put in.
        </p>
      </div>
    </div>
  );
}

type Accent = "amber" | "emerald" | "violet" | "sky" | "gold";
const ACCENT: Record<Accent | "default", string> = {
  amber: "text-amber-300",
  emerald: "text-emerald-300",
  violet: "text-violet-300",
  sky: "text-sky-300",
  gold: "text-amber-400",
  default: "text-stone-100",
};

/** The little mark on a tile, same look as the simulator: SOLO (one miner takes the ORE), SPLIT (shared by SOL), or the last winner. */
function TileTag({ kind, text }: { kind: "solo" | "split" | "winner"; text?: string }) {
  const look = kind === "solo" ? "bg-amber-400 text-stone-950" : kind === "split" ? "bg-sky-400 text-stone-950" : "bg-amber-400 text-stone-950";
  return <span className={`rounded px-0.5 text-[7px] font-bold uppercase leading-tight tracking-wide lg:text-[9px] ${look}`}>{text ?? kind}</span>;
}

function Stat({
  label,
  value,
  accent,
  hint,
  sub,
}: {
  label: string;
  value: ReactNode;
  accent?: Accent;
  hint?: string;
  sub?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col rounded-lg border border-stone-800 bg-stone-900/50 p-2 sm:p-3 lg:p-1.5" title={hint}>
      <div className="text-[10px] uppercase leading-tight tracking-wide text-stone-500 lg:text-[9px] lg:tracking-normal">{label}</div>
      <div className={`mt-auto whitespace-nowrap pt-1 text-base font-semibold tabular-nums sm:text-lg lg:text-sm ${ACCENT[accent ?? "default"]}`}>
        {value}
      </div>
      {sub && <div className="mt-0.5 text-[8px] leading-tight text-stone-600">{sub}</div>}
    </div>
  );
}

// Share of rounds whose +1 uORE goes to a single winner (the rest split it) — matches the
// "40% of rounds give a single uORE" note on the stat box (the other 60% split it).
const SINGLE_ROUND_SHARE = 0.4;

// owner 11-26: "Other tools" = our own /tools/ pages (each explains the tool and links out)
const OTHER_MINERS = [
  ["ORE Party", "/tools/ore-party/", "border-yellow-400"],
  ["Orestack", "/tools/orestack/", "border-white"],
  ["RubyPool", "/tools/rubypool/", "border-red-600"],
  ["refinORE", "/tools/refinore/", "border-[#3fd8ec]"],   // owner 11-22: refinORE's own cyan
  ["Cross ORE", "/tools/nabla/", "border-violet-400"],
  ["JustMine ORE", "/tools/justmineore/", "border-emerald-500"],
  ["Hawg.Win", "/tools/hawg/", "border-orange-500"],
  ["ORE.WTF", "/tools/ore-wtf/", "border-stone-400"],
];
const FOOT_BTN =
  "inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border px-1.5 text-center leading-tight whitespace-nowrap transition-colors";

/** A Custom setting in whole numbers: digits only, and anything above `max` becomes `max` as it's typed. */
function WholeField({ label, value, onChange, max }: { label: string; value: string; onChange: (v: string) => void; max: number }) {
  return (
    <label className="flex items-center justify-between gap-1 text-xs text-stone-400">
      {label}
      <input
        value={value}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "");
          onChange(Number(digits) > max ? String(max) : digits);
        }}
        inputMode="numeric"
        className="w-12 rounded border border-stone-700 bg-stone-950 px-1.5 py-0.5 text-right text-sm text-stone-100 tabular-nums outline-none focus:border-amber-500"
      />
    </label>
  );
}

function Cell({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0 leading-tight">
      <span className="block truncate text-[10.5px] text-stone-500">{label}</span>
      <b className="block truncate font-semibold text-stone-100 tabular-nums">{value}</b>
    </div>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-stone-400">{label}</span>
      <span className="font-medium text-stone-200">{value}</span>
    </div>
  );
}

function ActionButton({
  children,
  onClick,
  busy,
  disabled,
  variant = "primary",
}: {
  children: ReactNode;
  onClick: () => void;
  busy?: boolean;
  disabled?: boolean;
  variant?: "primary" | "outline" | "mine";
}) {
  const enabled =
    variant === "outline"
      ? "border border-stone-700 text-stone-200 hover:bg-stone-800"
      : variant === "mine"
        ? "bg-red-600 font-semibold text-white hover:bg-red-500"
        : "bg-amber-600 text-white hover:bg-amber-500";
  return (
    <button
      onClick={onClick}
      disabled={disabled || busy}
      className={`inline-flex w-full items-center justify-center gap-2 rounded-lg px-5 py-2.5 text-sm font-medium transition-colors ${
        disabled || busy ? "cursor-not-allowed bg-stone-800 text-stone-500" : enabled
      }`}
    >
      {busy && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

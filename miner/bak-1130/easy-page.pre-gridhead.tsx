"use client";

// owner 11-23/24: the SIMPLE miner. One box + one big MINE button.
// The box: a plain 5×5 while the round runs (tiles only brighten as SOL lands, no numbers or colours), then the winner
// glows white, then it fills the box as ONE tile, gold = solo / blue = split, then back to the 5×5 for the next round.
// MINE = mine split (Split only), 0.5 SOL; "Options" opens solo / split / both, the amount and the calculator.
// Once mining, the button becomes a fuel ring with smaller Top up and Stop under it, and a plain-words log.
import { useEffect, useMemo, useRef, useState, type ReactNode, type CSSProperties } from "react";
import { LAMPORTS_PER_SOL, type TransactionInstruction } from "@solana/web3.js";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { Loader2 } from "lucide-react";
import { useWallet } from "@/lib/wallet-bridge";
import { StoreNav } from "@/components/StoreNav";
import { VaultDoor } from "@/components/VaultDoor";
import { OreMenu } from "@/components/OreMenu";
import { OreLogo } from "@/components/OreLogo";
import { SolIcon } from "@/components/SolIcon";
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
  ROUND_SLOTS,
  INTERMISSION_SLOTS,
  STRATEGY_RANDOM,
  decodeRound,
  roundPda,
  type OreRound,
} from "@/lib/ore";
import { TIP_WALLET, DEGENS_URL, DEGENS_INLINE_JSON } from "@/lib/config";
import { recordTip, dojoFeeIxs, dojoFeeOf } from "@/lib/minerTip";
import { estimateRun, fmtEst, fmtOdds, fmtMotherlode, PRESETS, STRATEGIES, SOLO_TILES, NO_MOTHERLODE_LIMIT } from "@/lib/mineEstimate";
import { finalOf, settle, averageRound, BOT_FEE, ML_GROWTH, type FinalRound } from "@/lib/paperSim";
import { soloTiles } from "@/lib/oreMask";

type GridDegen = { name: string; image: string; mint?: string };
type Mode = "solo" | "split" | "both" | "motherlode" | "nonstop" | "solomother";
type LogLine = { id: string; round: bigint; kind: "solo" | "split" | "none" | "paused" | "motherlode"; title: string; sub: string; got: number };

const DISPLAY = { fontFamily: '"DD Display","Archivo",system-ui,sans-serif' };
// owner 11-24: the three boxes are named GRiD · MiNE · VAULT in gold-bar letters on black (mockup C)
const BLUE_WORD = { ...DISPLAY, backgroundImage: "linear-gradient(#d4f1ff,#38bdf8 55%,#1679b8)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" } as const;
const fmt2 = (n: number) => n.toFixed(2);
// Refining rate of unrefined ORE, shown in the MINE box. Owner updates it from the website daily.
// owner 11-27: the refining APR is live (/api/solos?apr=1, from ORE's Treasury over the last ~24 h); this is only the
// fallback until the store has a day of readings (ore.wtf showed 33.1% on 27 Nov 2026)
const UORE_APR = 33;
const GOLD_WORD = { ...DISPLAY, backgroundImage: "linear-gradient(#ffe08a,#e9a82a 55%,#b9781a)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" } as const;
const ALL_SQUARES = Array.from({ length: SQUARES }, () => true);
const PER_TILE = PRESETS.longer; // 0.0004 SOL a tile
// owner 11-25: Advanced lets you choose the SOL on each tile (Easy and Presets stay at 0.0004)
const PER_TILE_CHOICES = [400_000, 1_000_000, 2_000_000, 5_000_000, 10_000_000] as const;
const TOPUPS = [0.25, 0.5, 1] as const;
// each choice is one of /mine's ready strategies, so the two pages always mine the same way
type Plan = { label: string; solo: number; split: number; min: number; max: number; blurb: string };
// owner 11-24: a sixth ready strategy for the Presets tab only (not on /mine): solo tiles once the Motherlode is big,
// because a Motherlode that lands on a solo tile goes to that one miner
const SOLO_MOTHERLODE: Plan = { label: "Solo Motherlode", solo: SOLO_TILES, split: 0, min: 100, max: NO_MOTHERLODE_LIMIT, blurb: "The 10 solo tiles, only once the Motherlode is 100 uORE or more. A solo win then takes the whole Motherlode. Long waits between runs." };
const PLAN: Record<Mode, Plan> = { solo: STRATEGIES.solo, split: STRATEGIES.split, both: STRATEGIES.steady, motherlode: STRATEGIES.motherlode, nonstop: STRATEGIES.nonstop, solomother: SOLO_MOTHERLODE };
// the Presets tab (owner 11-24 "6 preset mining strategies before Advanced"): name + the short rule shown on each card
const PRESET_CARDS: [Mode, string][] = [["both", "25 tiles · up to 140"], ["split", "15 split · up to 120"], ["solo", "10 solo · up to 60"], ["motherlode", "25 tiles · 100+"], ["nonstop", "25 tiles · always"], ["solomother", "10 solo · 100+"]];
const sol = (lamports: bigint | number) => Number(lamports) / LAMPORTS_PER_SOL;
const uore = (grams: bigint) => Number(grams) / 1e11;
const fmtHours = (s: number) => (s < 3600 ? `${Math.max(1, Math.round(s / 60))} min` : `${Math.round(s / 3600)} h`);
const GOLD = "#fbbf24", SKY = "#38bdf8";
// owner 11-26: Advanced GRiD picker. A fixed mixed pattern of 10 solo + 15 split (ORE changes the real one every round,
// so the picker only sets HOW MANY of each the automation mines)
const ADV_SOLO = new Set([0, 3, 6, 9, 10, 12, 16, 18, 21, 24]);
// owner 11-24: the three boxes are the logo's O's ("same size/shape as the OOO"): a rounded square with a thick red wall
// (a little thinner on top) round a squarer window, gold edge and black lines like the logo; no torii beam over them.
// 11-24 later: thinner red, shaped like the O in the logo (a bit taller than wide, round corners, rounder window).
// The window is 200 × 200; the whole O is 272 × 272 (owner 11-24: square, like the logo).
const FRAME_BOX = "relative grid h-[200px] w-[200px] flex-none place-items-center rounded-[40px] bg-[#121010]";
// owner 11-24 (later): the stopwatch is gone from GRiD: no crown on top, no gold bead, no dots on the red band. The frame
// is the same plain gold-black-red O as MiNE and VAULT. (`left` is still passed in; it no longer draws anything.)

// owner 11-24 (later): GRiD's red band is the round's stopwatch again: `left` = share of the round still to go (1 = full red);
// the time gone shows as dark sweeping clockwise from the top. --ddp is a registered number so the sweep glides between
// the once-a-second updates; going back to full red at a new round is instant.
// owner 11-26: the wallet's SOL above the MINE field, short (1.6, 0.25, 0.012)
const fmtSolShort = (v: number) => (v >= 10 ? v.toFixed(1) : v >= 1 ? (Math.floor(v * 100) / 100).toString() : v >= 0.01 ? (Math.floor(v * 1000) / 1000).toString() : v.toFixed(4));
const fmtPer = (v: number) => (v < 0.01 ? v.toFixed(4) : v.toFixed(3));
const FRAME_SWEEP_CSS = "@property --ddp{syntax:'<number>';inherits:false;initial-value:1}";
function FrameO({ children, left, fill = "#2a0b0e", below }: { children: ReactNode; left?: number; fill?: string; below?: ReactNode }) {
  const sweep = left != null;
  const p = sweep ? Math.max(0, Math.min(1, left)) : 1;
  const last = useRef(p);
  const back = p > last.current + 0.02; // refilled for a new round: no slow sweep backwards
  useEffect(() => { last.current = p; }, [p]);
  return (
    <div className="ddframe relative rounded-[78px] bg-[#c9a25a] p-[6px] shadow-[0_16px_44px_rgba(0,0,0,.5)]">
      {sweep && <style>{FRAME_SWEEP_CSS}</style>}
      <div className="rounded-[72px] bg-[#0c0a0a] p-[3px]">
        <div
          className="relative rounded-[69px] bg-[#d0141f] px-[24px] pb-[26px] pt-[22px]"
          style={sweep ? ({
            ["--ddp" as string]: p,
            background: `conic-gradient(from 0deg, ${fill} 0 calc((1 - var(--ddp)) * 1turn), #d0141f 0)`,
            transition: back ? "none" : "--ddp 1s linear",
          } as CSSProperties) : undefined}
        >
          <div className="relative rounded-[43px] bg-[#0c0a0a] p-[3px]">{children}</div>
          {/* owner 11-29: what you got this round, in gold on the red band under the box */}
          {below ? <div className="pointer-events-none absolute inset-x-0 bottom-[5px] text-center text-[12px] font-extrabold leading-none tracking-[.02em] text-[#ffd56a] [text-shadow:0_1px_2px_rgba(0,0,0,.75)]">{below}</div> : null}
        </div>
      </div>
    </div>
  );
}
// Practice (owner 11-24: "turn the below into practice mode, no reloading"): the same page with paper SOL, settled on the
// real live rounds by lib/paperSim (the /mine/sim rules). Kept in this browser only.
type PaperRun = { bal: number; start: number; a: number; s: number; p: number; min: number; max: number };
type Paper = { wallet: number; vault: number; run: PaperRun | null; lastId: string | null; last?: PaperRun | null };
const PAPER_KEY = "oredojo-practise-v1";
const PAPER_START = 5;
// the plan of the last real run (amounts as strings: localStorage has no bigint)
type LastAuto = { amount: string; fee: string; mask: string; reload: boolean; strategy: number; min: number; max: number; solo: number; split: number };
const freshPaper = (): Paper => ({ wallet: PAPER_START, vault: 0, run: null, lastId: null });

/** The live box. The 5×5 is the clock for the WHOLE cycle (the round + the pause while ORE picks the winner), so it hits 0
 *  right when the result is in: one tile goes out every 1/25 of the cycle, the last 9 seconds are drawn as a digit, then the
 *  winner glows and fills the box (gold solo / blue split) with what the round mined above it and the details left and right. */
/** the winning tile's diamond: gold on a solo tile, blue on a split tile */
function Gem({ solo, size = 15 }: { solo: boolean; size?: number }) {
  const [a, b, e] = solo ? ["#fff6c2", "#f5b60f", "#8a5a00"] : ["#e6f7ff", "#38bdf8", "#0b4f7a"];
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className="drop-shadow-[0_1px_1px_rgba(0,0,0,.5)]" aria-hidden>
      <path d="M6 3h12l4 6-10 12L2 9z" fill={b} stroke={e} strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M2 9h20M9 3 7.5 9 12 21M15 3l1.5 6L12 21M7.5 9 12 3l4.5 6" fill="none" stroke={a} strokeWidth=".9" strokeLinejoin="round" opacity=".9" />
    </svg>
  );
}


function LiveBox({
  round,
  prevRound,
  phase,
  secondsLeft,
  roundSec,
  pauseSec,
  refresh,
  you,
  mine,
  mining = false,
  myDeployed = null,
  motherlodeOre = 0,
}: {
  round: OreRound | null;
  prevRound: OreRound | null;
  phase: string | null;
  secondsLeft: number;
  roundSec: number;
  pauseSec: number;
  refresh: () => Promise<void>;
  you: string | null;
  /** owner 11-25: what you put on the board this round (practice or real), so the big GRiD can show your tiles */
  mine?: { s: number; p: number; per: number; paper: boolean } | null;
  mining?: boolean;
  /** owner 11-27: SOL your miner put on each tile this round (on chain), once its deploy has landed */
  myDeployed?: bigint[] | null;
  /** owner 11-27: the Motherlode right now (uORE), shown in the big GRiD */
  motherlodeOre?: number;
}) {
  const [tick, setTick] = useState(() => Math.floor(Date.now() / 1000));
  // owner 11-27 "the GRiD should show the tiles someone is mining" (D): the exact tiles from your miner once this round's
  // deploy has landed; before that the whole group you mine (all 10 solo / 15 split tiles, or any count in Practice).
  const yoursAt = (i: number, solo: boolean): boolean => {
    if (!mine) return false;
    if (myDeployed) return (myDeployed[i] ?? 0n) > 0n;
    return solo ? mine.s >= 10 || (mine.paper && mine.s > 0) : mine.p >= 15 || (mine.paper && mine.p > 0);
  };
  // owner 11-24: tap the GRiD to open it big, with each tile's miners, SOL and SOLO/SPLIT (like the full board)
  const [big, setBig] = useState(false);
  // owner 11-27: the WHEEL view is gone (no purpose), the GRiD only
  // owner 11-27 "the bigger GRiD should not crop the left and right boxes": on computers it is only as wide as the gap
  const [bigW, setBigW] = useState<number | null>(null);
  useEffect(() => {
    if (!big) return;
    const size = () => {
      const f = [...document.querySelectorAll<HTMLElement>(".ddstack .ddframe")].map((e) => e.getBoundingClientRect()).sort((x, y) => x.x - y.x);
      const room = window.innerWidth >= 1024 && f.length === 3 && f[0].bottom > f[2].top ? Math.floor(f[2].left - f[0].right - 16) : 0;
      setBigW(room >= 320 ? room : null);
    };
    void Promise.resolve().then(size);
    window.addEventListener("resize", size);
    return () => window.removeEventListener("resize", size);
  }, [big]);
  useEffect(() => {
    if (!big) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setBig(false); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [big]);
  // tick = wall-clock seconds, so a phone or tab that throttles timers still counts real time
  useEffect(() => {
    const t = setInterval(() => setTick(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  // when a new round shows up, its first seconds show how the last one landed
  const [openedAt, setOpenedAt] = useState<{ id: bigint | null; tick: number }>({ id: null, tick: -99 });
  useEffect(() => {
    if (round && round.id !== openedAt.id) void Promise.resolve().then(() => setOpenedAt({ id: round.id, tick: openedAt.id === null ? tick - 3 : tick }));
  }, [round, openedAt.id, tick]);
  // when this round's mining time ran out (the pause before the result starts then). Latched once per round, and only on a
  // real end: the hook's seconds can read 0 for a moment mid-round while it resyncs, which must not end the clock early.
  const [endedAt, setEndedAt] = useState<{ id: bigint | null; tick: number }>({ id: null, tick: 0 });
  const lastSecs = useRef<{ id: bigint | null; secs: number }>({ id: null, secs: 99 });
  useEffect(() => {
    if (!round) return;
    if (lastSecs.current.id !== round.id) lastSecs.current = { id: round.id, secs: 99 }; // a new round starts its own count
    const realEnd = phase === "resolving" || (phase === "mining" && secondsLeft <= 0 && lastSecs.current.secs <= 3);
    if (secondsLeft > 0) lastSecs.current.secs = secondsLeft;
    if (realEnd && endedAt.id !== round.id) void Promise.resolve().then(() => setEndedAt({ id: round.id, tick }));
  }, [phase, secondsLeft, round, endedAt.id, tick]);
  const ended = !!round && endedAt.id === round.id;
  const cycleSec = roundSec + pauseSec;
  const cycleLeft = !round || phase === "starting" ? cycleSec : !ended ? secondsLeft + pauseSec : Math.max(0, pauseSec - (endedAt.id === round.id ? tick - endedAt.tick : 0));
  // at 0 the result should be in (the pause + ~5 s for ORE to open the next round): ask the chain every 2 s until it is,
  // instead of waiting for the next 12 s poll
  const waiting = ended && cycleLeft <= 0;
  const asks = useRef<{ id: bigint | null; n: number; at: number }>({ id: null, n: 0, at: -9 });
  useEffect(() => {
    if (!waiting || !round) return;
    if (asks.current.id !== round.id) asks.current = { id: round.id, n: 0, at: -9 };
    const b = asks.current;
    if (b.n < 12 && tick - b.at >= 2) {
      asks.current = { id: round.id, n: b.n + 1, at: tick };
      void refresh();
    }
  }, [waiting, round, tick, refresh]);

  const winner = prevRound?.winningSquare ?? null;
  const winnerSolo = prevRound?.split === false;
  // owner 11-25: on a solo, the winner's ORE username (what they set on ore.com), else their wallet short like ORE shows it
  // (48B6...LBKj). The name comes from /api/solos?live=1 (ORE's own feed, cached on our side); it can lag a few seconds,
  // so it is asked a few times. Names are typed by people: shown as plain text only.
  const soloId = prevRound && prevRound.split === false && prevRound.topMiner ? prevRound.id.toString() : null;
  const [soloNames, setSoloNames] = useState<Record<string, string | null>>({});
  useEffect(() => {
    if (!soloId || soloId in soloNames) return;
    let stop = false, tries = 0, t: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      try {
        const j = (await (await fetch("/api/solos?live=1")).json()) as { solos?: { id: number; u: string | null }[] };
        const hit = j.solos?.find((x) => String(x.id) === soloId);
        if (hit) { if (!stop) setSoloNames((n) => ({ ...n, [soloId]: typeof hit.u === "string" && hit.u.trim() ? hit.u.trim().slice(0, 24) : null })); return; }
      } catch {
        /* no name then: the short wallet shows */
      }
      if (!stop && ++tries < 4) t = setTimeout(ask, 8000);
    };
    void ask();
    return () => { stop = true; if (t) clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soloId]);
  const winnerLabel = winnerSolo && prevRound?.topMiner ? (soloId && soloNames[soloId]) || `${prevRound.topMiner.slice(0, 4)}...${prevRound.topMiner.slice(-4)}` : null;
  // a round that just arrived counts as "just opened" even before openedAt catches up (no one-tick flash of the new clock)
  const since = round && openedAt.id !== null && openedAt.id !== round.id ? 0 : tick - openedAt.tick;
  const stage: "grid" | "picking" | "glow" | "winner" = waiting ? "picking" : winner !== null && since >= 0 && since < 1 ? "glow" : winner !== null && since >= 1 && since < 9 ? "winner" : "grid";
  const c = winnerSolo ? GOLD : SKY;
  const counting = stage === "grid" && !!round && phase !== "starting" && cycleLeft > 0;
  // the stopwatch on the red band: full at the round's start, empty when the result is due (full again for the result)
  // owner 11-24: the bead leaves the top as soon as the last round's result (9 s) goes away, so one lap = the rest of the cycle
  // one lap = the time left when the grid comes back (the new round can reach us late, so this is latched per round)
  const [lapStart, setLapStart] = useState<{ id: bigint | null; total: number }>({ id: null, total: 1 });
  useEffect(() => {
    // the largest time-left seen this round (the first reading can be low for a moment while the clock syncs)
    if (counting && round && (lapStart.id !== round.id || cycleLeft > lapStart.total + 0.5))
      void Promise.resolve().then(() => setLapStart({ id: round.id, total: Math.max(1, cycleLeft) }));
  }, [counting, round, lapStart.id, lapStart.total, cycleLeft]);
  // owner 11-24 "sometimes the timer sticks and then runs quickly around": when the page picks a round up late (tab was
  // hidden, a slow or failed read) the first reading is short (18 s seen) and the bead raced a whole lap in it. A lap is
  // normally the cycle less the 9 s result; a much shorter one means we came in late, so use the normal length and the
  // bead starts where it belongs instead of at the top.
  const nominalLap = Math.max(1, cycleSec - 9);
  const latched = round && lapStart.id === round.id ? lapStart.total : Math.max(1, cycleLeft);
  const lap = latched >= nominalLap * 0.6 ? latched : nominalLap;
  const clockLeft = counting ? Math.min(cycleLeft, lap) / lap : waiting ? 0 : 1;
  const ml = prevRound ? uore(prevRound.motherlode) : 0;
  // owner 11-24: straight to the big diamond when the round lands (no small winning tile flashing first)
  const showResult = (stage === "glow" || stage === "winner") && winner !== null;
  const onIt = winner !== null ? (prevRound?.miners[winner] ?? 0) : 0;
  // owner 11-28: the title says MiNiNG once you mine (GRiD before), and SOLO / SPLiT at the end of each round
  const title = showResult ? (winnerSolo ? "SOLO" : "SPLiT") : mine ? "MiNiNG" : "GRiD";
  const titleStyle = showResult && !winnerSolo ? BLUE_WORD : GOLD_WORD;
  // the winning tile is shown from the first glow through the result (the grid then shows the round that landed)
  const showWin = (stage === "glow" || stage === "winner") && winner !== null;
  const mask = useMemo(() => { const r = showWin ? prevRound : round; return r ? soloTiles(r.id) : null; }, [showWin, prevRound?.id, round?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const myCount = mine ? Array.from({ length: SQUARES }, (_, i) => yoursAt(i, mask ? mask[i] : false)).filter(Boolean).length : 0;

  return (
    <div className="mx-auto flex flex-col items-center">
      {big && (() => {
        const r = showWin ? prevRound : round;
        const sols = r ? r.deployed.map((d) => Number(d) / LAMPORTS_PER_SOL) : [];
        const totalSol = sols.reduce((a, b) => a + b, 0);
        return (
          <div className="fixed inset-0 z-[95] grid place-items-center bg-black/80 px-3" onClick={() => setBig(false)}>
            <div role="dialog" aria-label="The GRiD, enlarged" style={bigW ? { maxWidth: `min(${bigW}px, calc(100dvh - 280px))` } : undefined} className="max-h-[100dvh] w-full max-w-[min(600px,calc(100dvh-280px))] overflow-y-auto overflow-x-hidden rounded-2xl border border-[#c9a25a]/60 bg-[#121010] p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
              {/* owner 11-28: no round number or seconds up top. GRiD (MiNiNG while you mine) on the left; when a round lands,
                  who got the uORE in the middle and SOLO / SPLiT with its diamond on the right */}
              <div className="flex items-center justify-between gap-3">
                <b className="shrink-0 text-[24px] leading-none tracking-[.06em]" style={GOLD_WORD}>{mine ? "MiNiNG" : "GRiD"}</b>
                <span className="min-w-0 flex-1 text-center text-[12px] font-semibold leading-tight text-stone-300">
                  {showResult ? (
                    winnerSolo ? (
                      <>1 uORE goes to <span className="whitespace-nowrap text-amber-200">{winnerLabel ?? "one miner"}</span></>
                    ) : (
                      <>1 uORE is split amongst <span className="text-sky-300 tabular-nums">{onIt.toLocaleString("en-US")}</span> {onIt === 1 ? "miner" : "miners"}</>
                    )
                  ) : null}
                  {showResult && ml > 0 ? <span className="block text-orange-300">+ Motherlode {fmtEst(ml)} uORE!</span> : null}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {showResult && (
                    <span className="flex items-center gap-1">
                      <b className="text-[22px] leading-none tracking-[.06em]" style={winnerSolo ? GOLD_WORD : BLUE_WORD}>{winnerSolo ? "SOLO" : "SPLiT"}</b>
                      {!winnerSolo && <Gem solo={false} size={22} />}
                    </span>
                  )}
                  <button type="button" onClick={() => setBig(false)} aria-label="Close" className="rounded-full border border-stone-700 px-2.5 py-0.5 text-[13px] text-stone-300 hover:text-stone-100">✕</button>
                </span>
              </div>
              <div className="mt-3 rounded-xl border-2 p-1.5" style={{ borderColor: "#c9a25a", background: "#0c0a0a" }}>
                {/* owner 11-25: tile text scales with the grid's own width (cqw), so ◎ and SOLO / SPLIT fit when the popup is narrow */}
                {/* owner 11-28: the opened GRiD looks like the /mine board: dark tiles, miners + ⛏️ in gold (SOLO) or blue
                    (SPLIT), SOL and the SOLO / SPLIT tag at the bottom, the winner with its diamond and rays */}
                <div className="grid grid-cols-5 gap-1.5" style={{ containerType: "inline-size" }}>
                  {Array.from({ length: SQUARES }, (_, i) => {
                    const solo = mask ? mask[i] : false;
                    const won = showWin && i === winner;
                    const yours = !showWin && yoursAt(i, solo);
                    const tone = solo ? "text-amber-300" : "text-sky-300";
                    return (
                      <div
                        key={i}
                        className={`relative flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-gradient-to-br from-stone-900 to-stone-950 ring-1 ${
                          won
                            ? winnerSolo
                              ? "z-10 ring-2 ring-amber-400 shadow-[0_0_22px_rgba(251,191,36,0.55)]"
                              : "z-10 ring-2 ring-sky-400 shadow-[0_0_22px_rgba(56,189,248,0.55)]"
                            : yours
                              ? "ring-emerald-400/80"
                              : "ring-stone-800"
                        }`}
                      >
                        {yours && <span className="absolute right-1 top-0.5 z-[2] text-[clamp(6.5px,1.9cqw,10px)] font-bold tabular-nums text-emerald-300">YOU ◎{fmtPer(mine!.per)}</span>}
                        {won && winnerSolo && (
                          <span
                            className="pointer-events-none absolute inset-[-35%] animate-[spin_9s_linear_infinite] opacity-45 mix-blend-screen"
                            style={{ background: "repeating-conic-gradient(from 0deg at 50% 50%, rgba(239,68,68,0.9) 0deg 7deg, transparent 7deg 18deg)" }}
                            aria-hidden
                          />
                        )}
                        {won && !winnerSolo && (
                          <span
                            className="pointer-events-none absolute left-1/2 top-1/2 size-[170%] -translate-x-1/2 -translate-y-1/2 animate-[spin_9s_linear_infinite] rounded-full opacity-70"
                            style={{ background: "repeating-conic-gradient(rgba(253,224,71,.8) 0 9deg, transparent 9deg 30deg)", WebkitMaskImage: "radial-gradient(circle, #000 30%, transparent 70%)", maskImage: "radial-gradient(circle, #000 30%, transparent 70%)" }}
                            aria-hidden
                          />
                        )}
                        {won ? (
                          <span
                            className={`relative z-[1] text-[clamp(22px,8cqw,48px)] leading-none ${winnerSolo ? "[filter:sepia(1)_saturate(5)_hue-rotate(-8deg)_brightness(1.15)_drop-shadow(0_0_10px_rgba(251,191,36,0.8))]" : "[filter:drop-shadow(0_0_10px_rgba(56,189,248,0.85))]"}`}
                            aria-hidden
                          >
                            💎
                          </span>
                        ) : (
                          <span className={`relative z-[1] flex items-center gap-0.5 text-[clamp(12px,5cqw,28px)] font-semibold tabular-nums leading-none ${tone}`}>
                            {r ? r.miners[i] : 0}
                            <span className="opacity-60 grayscale">⛏️</span>
                          </span>
                        )}
                        <span className={`absolute inset-x-0 bottom-0 z-[1] flex items-center justify-between gap-0.5 bg-gradient-to-t from-black/85 to-transparent px-[3px] pb-0.5 pt-2.5 text-[clamp(7px,2.2cqw,12px)] font-medium ${tone}`}>
                          <span className="inline-flex items-center gap-0.5 tabular-nums">
                            <SolIcon className="size-[clamp(7px,2.2cqw,12px)]" />
                            {(sols[i] ?? 0).toFixed(2)}
                          </span>
                          <span className={`rounded px-0.5 text-[clamp(6px,1.7cqw,9px)] font-bold uppercase leading-tight tracking-wide text-stone-950 ${solo ? "bg-amber-400" : "bg-sky-400"}`}>{solo ? "solo" : "split"}</span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
              {/* owner 11-28: the /mine board's six numbers under the grid */}
              {(() => {
                // your SOL per tile this round: the miner's own deploy once it landed, else the plan's amount
                const myOn = Array.from({ length: SQUARES }, (_, i) => {
                  if (showWin || !mine) return 0;
                  if (myDeployed) return Number(myDeployed[i] ?? 0n) / LAMPORTS_PER_SOL;
                  return yoursAt(i, mask ? mask[i] : false) ? mine.per : 0;
                });
                const myTotal = myOn.reduce((a, b) => a + b, 0);
                const myTiles = myOn.filter((x) => x > 0).length;
                // the single uORE: the winning tile is 1 in 25, and on a SOLO tile one miner takes it, picked by share of the tile
                const chance = myOn.reduce((a, x, i) => {
                  if (!x || !(mask ? mask[i] : false)) return a;
                  const tile = myDeployed ? (sols[i] ?? 0) : (sols[i] ?? 0) + x;
                  return a + (tile > 0 ? x / tile : 0) / SQUARES;
                }, 0) * 100;
                const box = "flex min-w-0 flex-col rounded-lg border border-stone-800 bg-stone-900/50 p-1.5 text-center";
                const lab = "text-[9px] uppercase leading-tight tracking-wide text-stone-500";
                const val = "mt-auto whitespace-nowrap pt-1 text-sm font-semibold tabular-nums text-stone-100";
                const solV = (n: number, dp: number) => <span className="inline-flex items-center justify-center gap-1">{n.toFixed(dp)} <SolIcon className="size-3" /></span>;
                return (
                  <div className="mt-3 grid grid-cols-3 gap-1.5">
                    <div className={box}><span className={lab}>Motherlode</span><span className={val.replace("text-stone-100", "text-amber-300")}>{motherlodeOre.toFixed(2)}<span className="ml-0.5 text-[10px] font-medium">uORE</span></span></div>
                    <div className={box}><span className={lab}>Total deploy</span><span className={val}>{solV(totalSol, 3)}</span></div>
                    <div className={box}><span className={lab}>Avg deploy</span><span className={val}>{solV(totalSol / SQUARES, 4)}</span></div>
                    <div className={box}>
                      <span className={lab}>Your deploy</span>
                      <span className="mt-auto pt-1 text-[11px] leading-tight text-stone-400">
                        <b className="text-stone-100 tabular-nums">{fmtPer(myTiles ? myTotal / myTiles : 0)}</b> per tile<br />
                        <b className="text-stone-100 tabular-nums">{fmtPer(myTotal)}</b> total
                      </span>
                    </div>
                    <div className={box} title="Only a SOLO tile gives the single uORE to one miner"><span className={lab}>Single uORE chance</span><span className={val}>{chance >= 0.1 ? chance.toFixed(2) : chance.toFixed(4)}%</span></div>
                    <div className={box}><span className={lab}>Round time</span><span className={val}>{showResult ? "result" : waiting ? "picking…" : round && phase !== "starting" ? `${Math.max(0, Math.ceil(cycleLeft))}s` : "—"}</span></div>
                  </div>
                );
              })()}
            </div>
          </div>
        );
      })()}
      <FrameO left={clockLeft} fill={prevRound ? (winnerSolo ? "#b8861c" : "#1f7fab") : undefined} below={you && (showResult || (stage === "glow" && winner !== null)) ? you : null}>
      <div
        role="button"
        tabIndex={0}
        title="Tap to open"
        onClick={() => setBig(true)}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setBig(true); } }}
        className={`relative h-[200px] w-[200px] flex-none cursor-pointer rounded-[40px] transition-all duration-500 hover:brightness-110 flex flex-col items-center justify-center gap-2`}
        style={
          showResult
            ? { background: winnerSolo ? "#1d1709" : "#0b1820", boxShadow: `inset 0 0 34px ${winnerSolo ? "rgba(251,191,36,.35)" : "rgba(56,189,248,.35)"}` }
            : { background: "#121010" }
        }
      >
        {/* owner 11-24: at the result the title becomes SOLO (gold) or SPLiT (blue) */}
        <b className="block text-[22px] leading-none tracking-[.06em]" style={titleStyle}>{title}</b>
        {/* bottom (after the grid): what the round mined, or the clock */}
        <p className="order-last flex h-5 items-start justify-center text-center text-[12px] font-bold leading-tight">
          {showResult || (stage === "glow" && winner !== null) ? (
            <span style={{ color: c }}>
              {/* owner 11-24: just the miners on the tile and a pickaxe (gold head on a solo), the word is up top */}
              <span className="inline-flex items-center gap-1.5 text-[15px]" style={DISPLAY}>
                <span className="tabular-nums">{winnerSolo ? 1 : onIt}</span>
                <span aria-hidden="true" className="inline-block text-[16px] leading-none" style={{ filter: `drop-shadow(0 0 4px ${winnerSolo ? "rgba(245,182,15,.65)" : "rgba(56,189,248,.65)"})` }}>
                  {/* owner 11-24: the plain ⛏️ emoji here, with a bit of glow */}
                  ⛏️
                </span>
                {winnerSolo && winnerLabel ? <span className="max-w-[118px] truncate font-sans text-[11px] font-bold text-amber-200">{winnerLabel}</span> : null}
              </span>
              {ml > 0 ? <span className="block text-orange-400">+ Motherlode {fmtEst(ml)}!</span> : ""}
            </span>
          ) : waiting ? (
            <span className="text-stone-300">Picking the winner…</span>
          ) : round && phase !== "starting" ? (
            // owner 11-24: no "Result in X s", the frame's sweep is the clock; owner 11-27: while you mine, how many tiles are yours
            mine && myCount > 0 ? <span className="text-emerald-400">YOU · {myCount} {myCount === 1 ? "tile" : "tiles"}</span> : <span />
          ) : (
            <span className="text-stone-500">{round ? "Waiting for miners" : "Loading the board…"}</span>
          )}
        </p>
        {/* owner 11-24: the round's 10 SOLO tiles in gold and 15 SPLIT tiles in blue from the start (known from the round id),
            in a gold frame. When a round lands, its winning tile shows a diamond: gold with a yellow border on a solo tile,
            blue with a turning sun on a split tile (the uORE is spread over its miners). */}
        {/* owner 11-24: the grid stays put; at the result the big diamond sits on top of it */}
        <div className="relative">
      <div className="rounded-[10px] border-2 p-[5px]" style={{ borderColor: "#c9a25a", background: "#0c0a0a", boxShadow: "0 0 0 1px #3a2c18 inset" }}>
          <div className="grid size-[112px] grid-cols-5 grid-rows-5 gap-[4px]">
            {Array.from({ length: SQUARES }, (_, i) => {
              const solo = mask ? mask[i] : false;
              // owner 11-28: no big diamond; the winning tile shows a small flashing diamond, the rest dim
              if (showWin && i === winner) {
                return (
                  <i
                    key={i}
                    className="grid place-items-center rounded-[5px] border"
                    style={mine
                      ? { background: winnerSolo ? "#251c0d" : "#0d1d29", borderColor: winnerSolo ? "#fde047" : "#7dd3fc" }
                      : { background: winnerSolo ? "#b8861c" : "#1f7fab", borderColor: "transparent" }}
                  >
                    <span className={winnerSolo ? "ddflash-g" : "ddflash-b"}><Gem solo={winnerSolo} size={15} /></span>
                  </i>
                );
              }
              // owner 11-28: before you mine, plain tiles (gold = SOLO, blue = SPLIT, no diamonds, no border);
              // once you mine, today's look below (diamonds, your tiles with a border)
              if (!mine) {
                return (
                  <i
                    key={i}
                    className="rounded-[4px] transition-opacity duration-700"
                    // owner 11-28 later: flat, in the same gold and blue as the red band's timer sweep (not glossy)
                    style={{ background: solo ? "#b8861c" : "#1f7fab", opacity: showWin ? 0.18 : stage === "picking" ? 0.45 : 1 }}
                  />
                );
              }
              // owner 11-24: the grid stays fully lit (the red band is the clock)
              return (
                <i
                  key={i}
                  className="grid place-items-center rounded-[5px] border transition-all duration-700"
                  style={{
                    background: solo ? "#251c0d" : "#0d1d29",
                    // owner 11-27 (D): while you mine, only your tiles have a border (gold solo, blue split), the rest none
                    ...(mine && !showWin
                      ? yoursAt(i, solo)
                        ? { borderColor: solo ? "#fbbf24" : "#38bdf8", boxShadow: `inset 0 0 0 1px ${solo ? "#fbbf24" : "#38bdf8"}` }
                        : { borderColor: "transparent" }
                      : { borderColor: solo ? "#4a3816" : "#163a52" }),
                    opacity: showWin ? 0.18 : stage === "picking" ? 0.45 : 1,
                  }}
                >
                  <Gem solo={solo} size={14} />
                </i>
              );
            })}
          </div>
        </div>
        </div>
      </div>
      </FrameO>
      {/* owner 11-24: "Open the GRiD" under the box (like "Open the Vault"), the round number lives in the big GRiD */}
      <p className="mt-1.5 h-5 text-center text-[12px] font-bold text-amber-300 lg:mt-4">
        <button type="button" onClick={() => setBig(true)} className="hover:text-amber-200">Open</button>
      </p>
      <style>{`@keyframes ddgrow{from{transform:scale(.3)}to{transform:none}}@keyframes ddspin{to{transform:rotate(360deg)}}@keyframes ddglowk{0%,100%{box-shadow:0 0 8px 1px rgba(253,224,71,.55)}50%{box-shadow:0 0 22px 7px rgba(253,224,71,.95)}}.ddglow{animation:ddglowk 1.4s ease-in-out infinite}@keyframes ddflg{0%,100%{opacity:1;filter:drop-shadow(0 0 5px rgba(253,224,71,1))}50%{opacity:.2;filter:none}}@keyframes ddflb{0%,100%{opacity:1;filter:drop-shadow(0 0 5px rgba(125,211,252,1))}50%{opacity:.2;filter:none}}.ddflash-g,.ddflash-b{display:grid;place-items:center;animation:ddflg .8s ease-in-out infinite}.ddflash-b{animation-name:ddflb}@keyframes ddgemk{0%,100%{filter:drop-shadow(0 0 6px rgba(253,224,71,.55))}50%{filter:drop-shadow(0 0 18px rgba(253,224,71,1))}}.ddgemglow{animation:ddgemk 1.4s ease-in-out infinite}.ddsun{background:repeating-conic-gradient(rgba(253,224,71,.8) 0 9deg,transparent 9deg 30deg);-webkit-mask:radial-gradient(circle,#000 30%,transparent 70%);mask:radial-gradient(circle,#000 30%,transparent 70%);animation:ddspin 5s linear infinite}`}</style>
    </div>
  );
}

export default function EasyMinePage() {
  const { publicKey, connected, embedded, select, disconnect } = useWallet();
  const { round, prevRound, slotMs, miner, automation, motherlode, balance, connection, refresh, phase, secondsLeft, board } = useOreGame();
  const { busy, submit } = useOreSubmit(connection, refresh);

  const [mounted, setMounted] = useState(false);
  // owner 11-24: MINE = the 15 split tiles by default (steady drops, so the forecast is what most people get)
  const [mode, setMode] = useState<Mode>("split");
  // owner 11-26: no preset amounts; the box starts empty and the person types how much
  const [amount, setAmount] = useState<number>(0);
  // owner 11-24: MINE asks how much SOL first (connecting the wallet before that if needed)
  const [askAmount, setAskAmount] = useState(false);
  // owner 11-26: on computers the popup fits in the gap between the MINE and VAULT boxes (over the GRiD), so those two stay whole
  // owner 11-27 "mORE options should appear above the 1st box, not in the centre": on computers it sits over the MINE box
  const [popW, setPopW] = useState<number | null>(null);
  const [popX, setPopX] = useState<number | null>(null);
  useEffect(() => {
    if (!askAmount) return;
    const size = () => {
      const f = [...document.querySelectorAll<HTMLElement>(".ddstack .ddframe")].map((e) => e.getBoundingClientRect()).sort((a, b) => a.x - b.x);
      if (!(window.innerWidth >= 1024 && f.length === 3 && f[0].bottom > f[2].top)) { setPopW(null); setPopX(null); return; }
      const w = Math.floor(Math.min(420, Math.max(360, f[0].width)));
      setPopW(w); setPopX(Math.max(8, Math.round(f[0].left + (f[0].width - w) / 2)));
    };
    void Promise.resolve().then(size);
    window.addEventListener("resize", size);
    return () => window.removeEventListener("resize", size);
  }, [askAmount]);
  const [custom, setCustom] = useState("");
  const wantAsk = useRef(false);
  const [practice, setPractice] = useState(false);
  const [uoreApr, setUoreApr] = useState(UORE_APR);
  useEffect(() => {
    fetch("/api/solos?apr=1").then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && typeof j.apr === "number" && j.apr > 0 && j.apr < 1000) setUoreApr(Math.round(j.apr)); }).catch(() => {});
  }, []);
  // owner 11-28 (mockup A): the yearly line fades between the % and the amount it means for what you typed, every 3 s
  const [yrAmt, setYrAmt] = useState(false), [yrFade, setYrFade] = useState(false);
  useEffect(() => {
    let t2: ReturnType<typeof setTimeout> | undefined;
    const t = setInterval(() => { setYrFade(true); t2 = setTimeout(() => { setYrAmt((v) => !v); setYrFade(false); }, 400); }, 3000);
    return () => { clearInterval(t); if (t2) clearTimeout(t2); };
  }, []);
  const [paper, setPaperState] = useState<Paper>(freshPaper);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(PAPER_KEY) || "null") as Paper | null;
      if (v && typeof v.wallet === "number") void Promise.resolve().then(() => setPaperState(v));
    } catch {
      /* storage blocked */
    }
  }, []);
  const setPaper = (f: (p: Paper) => Paper) =>
    setPaperState((old) => {
      const n = f(old);
      try {
        localStorage.setItem(PAPER_KEY, JSON.stringify(n));
      } catch {
        /* storage blocked */
      }
      return n;
    });
  const [tab, setTab] = useState<"easy" | "presets" | "advanced">("easy");
  // owner 11-24: Easy mining (and its Practice run) has its own Max Motherlode: pause while the Motherlode is above it
  const [easyMax, setEasyMax] = useState<number>(STRATEGIES.split.max);
  const [advPer, setAdvPer] = useState<number>(PER_TILE);
  const [advOn, setAdvOn] = useState<boolean[]>(() => Array(25).fill(true));
  const advS = advOn.filter((v, i) => v && ADV_SOLO.has(i)).length;
  const advP = advOn.filter((v, i) => v && !ADV_SOLO.has(i)).length;
  const [showTopUp, setShowTopUp] = useState(false);
  const [topStr, setTopStr] = useState(""); // owner 11-26: type the top-up amount inside the MINE box
  const [vaultSpin, setVaultSpin] = useState(false);
  const [pool, setPool] = useState<GridDegen[]>([]);
  const [pick, setPick] = useState(0);
  const [showHow, setShowHow] = useState(false);

  useEffect(() => {
    setMounted(true);
    const load = (d: GridDegen[]) => {
      const list = d.filter((x) => x && typeof x.image === "string");
      setPool(list);
      let saved = -1;
      try {
        saved = Number(localStorage.getItem("dd-easy-fighter") ?? -1);
      } catch {
        /* storage blocked */
      }
      setPick(saved >= 0 && saved < list.length ? saved : Math.floor(Math.random() * Math.max(1, list.length)));
    };
    if (DEGENS_INLINE_JSON) {
      try {
        load(JSON.parse(DEGENS_INLINE_JSON) as GridDegen[]);
        return;
      } catch {
        /* fall through */
      }
    }
    fetch(DEGENS_URL)
      .then((r) => r.json())
      .then((d: GridDegen[]) => load(d))
      .catch(() => {});
  }, []);
  const nextFighter = () => {
    if (pool.length < 2) return;
    let n = pick;
    while (n === pick) n = Math.floor(Math.random() * pool.length);
    setPick(n);
    try {
      localStorage.setItem("dd-easy-fighter", String(n));
    } catch {
      /* storage blocked */
    }
  };
  const fighter = pool[pick];

  const secPerRound = ((ROUND_SLOTS + INTERMISSION_SLOTS) * slotMs) / 1000 || 60;
  const motherlodeOre = motherlode ? uore(motherlode) : 0;
  const prevPot = prevRound ? prevRound.deployed.reduce((a, b) => a + b, 0n) : 0n;
  const pot = round ? round.deployed.reduce((a, b) => a + b, 0n) : 0n;
  const boardTiles = (prevPot >= pot ? prevRound?.deployed : round?.deployed) ?? [];

  const perTile = tab === "advanced" ? advPer : PER_TILE;
  const planFor = (m: Mode): Plan =>
    tab === "advanced"
        ? { ...PLAN[advS && advP ? "both" : advS ? "solo" : "split"], label: "Advanced", solo: advS, split: advP }
        : PLAN[m];
  const plan = planFor(mode);
  const minedTiles = plan.solo + plan.split;
  const deposit = Math.round(amount * LAMPORTS_PER_SOL);
  const total = sol(deposit + dojoFeeOf(deposit));
  const estFor = (m: Mode, dep: number) =>
    estimateRun({
      typicalBoard: true,
      depositLamports: dep,
      perTileLamports: perTile,
      tiles: boardTiles,
      motherlodeOre,
      soloTiles: planFor(m).solo,
      splitTiles: planFor(m).split,
      minMotherlode: planFor(m).min,
      maxMotherlode: planFor(m).max,
      slotMs,
    });
  const est = estFor(mode, deposit);
  // owner 11-26: the Simple way = the MINE box itself: type the SOL, see the uORE, tap MiNE. Always Split only, 0.0004 a tile
  const simpleEst = estimateRun({
    typicalBoard: true,
    depositLamports: deposit,
    perTileLamports: PER_TILE,
    tiles: boardTiles,
    motherlodeOre,
    soloTiles: PLAN.split.solo,
    splitTiles: PLAN.split.split,
    minMotherlode: PLAN.split.min,
    maxMotherlode: PLAN.split.max,
    slotMs,
  });
  const hasAmt = amount >= 0.05;
  const dash = (v: string) => (hasAmt ? v : "—");

  const realWalletSol = balance != null ? sol(balance) : null;
  const walletSol = practice ? paper.wallet : realWalletSol;
  const walletShort = walletSol != null && total > walletSol + 1e-9;
  const run = practice ? paper.run : null;
  const mining = practice ? !!run : !!automation?.active;
  // right after MINE confirms, the board may not show the autopilot until the next poll: go dark straight away (no red),
  // and ask the chain again a few times instead of waiting
  const [justStarted, setJustStarted] = useState(false);
  useEffect(() => {
    if (!justStarted) return;
    const ts = [3000, 8000, 15000, 25000].map((ms) => setTimeout(() => void refresh(), ms));
    const done = setTimeout(() => setJustStarted(false), 40000);
    return () => { ts.forEach(clearTimeout); clearTimeout(done); };
  }, [justStarted, refresh]);
  useEffect(() => {
    if (connected && wantAsk.current) {
      wantAsk.current = false; // owner 11-26: no popup after connecting, the MINE box turns into the Simple miner
    }
  }, [connected]);
  useEffect(() => {
    if (!askAmount) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAskAmount(false);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [askAmount]);
  const tapMine = () => {
    if (practice || connected) setAskAmount(true);
    else {
      wantAsk.current = true;
      select?.();
    }
  };
  const roundId = board?.roundId ?? null;
  const claimableSol = miner ? sol(miner.rewardsSol) : 0;
  const needsCheckpoint = !!miner && roundId !== null && minerNeedsCheckpoint(miner, roundId);
  const autoBalance = run ? run.bal : automation ? sol(automation.balance) : 0;
  // rounds a balance lasts on the running plan (paper or real)
  const roundsFor = (lamports: number | bigint) =>
    run
      ? estimateRounds(BigInt(Math.round(Number(lamports))), BigInt(Math.round(run.a * LAMPORTS_PER_SOL)), undefined, run.s + run.p)
      : automation
        ? estimateRounds(BigInt(lamports), automation.amount, automation.fee || undefined, automation.tiles)
        : 0;
  const leftRounds = run ? roundsFor(run.bal * LAMPORTS_PER_SOL) : automation ? roundsFor(automation.balance) : 0;
  const mlMax = run ? run.max : automation ? automation.maxMotherlode : 0;
  const mlMin = run ? run.min : automation ? automation.minMotherlode : 0;
  // owner 11-25: the running plan in one line inside the MINE box (practice and real), e.g. "Split · 15 tiles · ML ≤140"
  const planSolo = run ? run.s : automation ? automation.soloTiles : 0;
  const planSplit = run ? run.p : automation ? automation.splitTiles : 0;
  const planPer = run ? run.a : automation ? sol(automation.amount) : 0;
  const planLine = `${planSolo && planSplit ? "Solo + Split" : planSplit ? "Split" : "Solo"} · ${planSolo + planSplit} tiles · ${mlMin > 0 ? `ML ${mlMin}+` : mlMax > 0 && mlMax < NO_MOTHERLODE_LIMIT ? `ML ≤${mlMax}` : "any ML"}`;
  const paused = (!!run || (!practice && !!automation)) && ((mlMax > 0 && motherlodeOre > mlMax) || (!!motherlode && motherlodeOre < mlMin));

  // the fuel ring: what's left against what was put in (remembered on this device; a top-up adds to it)
  const [started, setStarted] = useState(0);
  useEffect(() => {
    try {
      const v = Number(localStorage.getItem("dd-easy-deposit") || 0);
      if (v > 0) void Promise.resolve().then(() => setStarted(v));
    } catch {
      /* storage blocked */
    }
  }, []);
  const remember = (v: number) => {
    setStarted(v);
    try {
      localStorage.setItem("dd-easy-deposit", String(v));
    } catch {
      /* storage blocked */
    }
  };
  // the running plan, saved per wallet while it mines, so an ended run can restart with one tap
  const lastKey = publicKey ? `oredojo-last-run:${publicKey.toBase58()}` : null;
  const [lastAuto, setLastAuto] = useState<LastAuto | null>(null);
  const saveLastAuto = (v: LastAuto | null) => {
    setLastAuto(v);
    try {
      if (lastKey) {
        if (v) localStorage.setItem(lastKey, JSON.stringify(v));
        else localStorage.removeItem(lastKey);
      }
    } catch {
      /* storage blocked */
    }
  };
  useEffect(() => {
    let v: LastAuto | null = null;
    try {
      v = lastKey ? (JSON.parse(localStorage.getItem(lastKey) || "null") as LastAuto | null) : null;
    } catch {
      v = null;
    }
    void Promise.resolve().then(() => setLastAuto(v));
  }, [lastKey]);
  useEffect(() => {
    if (!lastKey || !automation?.active) return;
    const v: LastAuto = { amount: automation.amount.toString(), fee: automation.fee.toString(), mask: automation.mask.toString(), reload: automation.reload, strategy: automation.strategy, min: automation.minMotherlode, max: automation.maxMotherlode, solo: automation.soloTiles, split: automation.splitTiles };
    try {
      localStorage.setItem(lastKey, JSON.stringify(v));
    } catch {
      /* storage blocked */
    }
    void Promise.resolve().then(() => setLastAuto((o) => (JSON.stringify(o) === JSON.stringify(v) ? o : v)));
  }, [lastKey, automation]);
  // ended = no run now, but the last one ran out (not stopped by hand)
  const ended = mounted && !mining && !justStarted && (practice ? !!paper.last : connected && !!lastAuto);
  // running low = about an hour of mining left: the top-up buttons open by themselves
  const low = mining && !paused && leftRounds * secPerRound <= 3600;
  const fuel = Math.max(0.03, Math.min(1, run ? autoBalance / run.start : started > 0 ? autoBalance / started : 1));

  // Each finished round while this page is open becomes one plain line. What came in = the vault's growth; ORE credits
  // it at the next checkpoint, so a line can read 0 for a round that pays a moment later.
  const [log, setLog] = useState<LogLine[]>([]);
  const lastSeen = useRef<{ id: bigint | null; vault: number | null }>({ id: null, vault: null });
  useEffect(() => {
    if (practice || !mining || !prevRound || !miner) return;
    const seen = lastSeen.current;
    if (seen.id === prevRound.id) return;
    const v = uore(miner.unrefinedOre);
    if (seen.id !== null && seen.vault !== null) {
      const got = Math.max(0, v - seen.vault);
      const w = prevRound.winningSquare;
      const isSolo = prevRound.split === false;
      const ml = uore(prevRound.motherlode);
      // owner 11-29 "it counts uORE for me on splits but i am not mining splits": a small rise only counts as YOUR split share
      // when you had SOL on the winning tile (the miner account still holds that round until the next deploy; else your plan)
      const onTile = w === null ? false : miner.roundId === prevRound.id ? (miner.deployed[w] ?? 0n) > 0n : isSolo ? planSolo > 0 : planSplit > 0;
      const lines: LogLine[] = [];
      if (paused) {
        lines.push({ id: `${prevRound.id}p`, round: prevRound.id, kind: "paused", title: `Paused · Motherlode at ${Math.round(motherlodeOre)}`, sub: motherlodeOre < mlMin ? "Waiting for a bigger Motherlode, so this round cost nothing" : "Above your limit, so this round cost nothing", got: 0 });
      } else if (w !== null) {
        if (ml > 0) lines.push({ id: `${prevRound.id}m`, round: prevRound.id, kind: "motherlode", title: `Motherlode! ${fmtEst(ml)} uORE on tile ${w + 1}`, sub: "Shared by SOL among everyone on that tile", got: 0 });
        lines.push({
          id: `${prevRound.id}`,
          round: prevRound.id,
          kind: got >= 0.5 ? "solo" : got > 0 && onTile ? "split" : "none",
          title: `Tile ${w + 1} won · ${isSolo ? "solo" : "split"} tile`,
          sub: got >= 0.5 ? "You were picked!" : got > 0 && onTile ? `Shared by ${prevRound.miners[w]} miners` : !onTile ? "Not on your tiles this time" : isSolo ? "Another miner was picked" : "Not on your tiles this time",
          got: got >= 0.5 || onTile ? got : 0,
        });
      }
      void Promise.resolve().then(() => setLog((s) => [...lines.reverse(), ...s].slice(0, 30)));
    }
    lastSeen.current = { id: prevRound.id, vault: v };
  }, [practice, mining, prevRound, miner, paused, motherlodeOre, planSolo, planSplit]);

  // owner 11-25: "practice should accumulate even if the tab is closed". When the page comes back (open again, or the tab
  // visible again) after missed rounds, read them from the chain (100 a call; round accounts are closed about a day after
  // they end, so only the newest ~1,000 are tried) and settle each on the real result. Older ones count at the average.
  // The Motherlode level each round is walked back from today's (it grows 0.2 a round and drops to 0 when it hits).
  const catching = useRef(false);
  const paperRef = useRef(paper);
  paperRef.current = paper;
  async function catchUp(last: bigint, f: FinalRound) {
    const ids: bigint[] = [];
    for (let id = last + 1n; id <= BigInt(f.id); id++) ids.push(id);
    if (ids.length > 20000) ids.splice(0, ids.length - 20000);
    const got = new Map<string, FinalRound>();
    const tryIds = ids.slice(-1000);
    for (let i = 0; i < tryIds.length; i += 100) {
      const chunk = tryIds.slice(i, i + 100);
      try {
        const accs = await connection.getMultipleAccountsInfo(chunk.map((id) => roundPda(id)), "confirmed");
        accs.forEach((acc) => {
          if (!acc) return;
          const r = finalOf(decodeRound(acc.data));
          if (r) got.set(r.id, r);
        });
      } catch {
        /* a failed read: those rounds count at the average */
      }
    }
    got.set(f.id, f);
    const level = new Map<string, number>();
    let L = motherlodeOre;
    for (let k = ids.length - 1; k >= 0; k--) {
      const r = got.get(ids[k].toString());
      if (r && r.ml > 0) L = r.ml;
      level.set(ids[k].toString(), L);
      L = Math.max(0, L - ML_GROWTH);
    }
    const p0 = paperRef.current;
    if (!p0.run || p0.lastId !== last.toString()) return; // changed meanwhile (stopped, reset or already settled)
    const avgTile = f.d.reduce((x, c) => x + c, 0) / 25;
    let p: Paper = p0, n = 0, avgN = 0, paused = 0, ore = 0;
    const lines: LogLine[] = [];
    for (const id of ids) {
      const run = p.run;
      if (!run) break;
      const lv = level.get(id.toString()) ?? motherlodeOre;
      if ((run.max > 0 && lv > run.max) || lv < run.min) { paused++; continue; }
      if (run.bal < run.a * (run.s + run.p) + BOT_FEE) {
        lines.push({ id: `${id}e`, round: id, kind: "none", title: "Out of paper SOL · run ended", sub: `${run.bal.toFixed(3)} paper SOL went back to your practice wallet`, got: 0 });
        p = { ...p, wallet: p.wallet + run.bal, run: null, last: run };
        break;
      }
      const r = got.get(id.toString());
      const res = r ? settle(r, { g: { s: run.s, p: run.p }, a: run.a, fee: BOT_FEE }) : averageRound(avgTile, run.a, run.s, run.p, BOT_FEE);
      if (!r) avgN++;
      if (r && res.solo) lines.push({ id: id.toString(), round: id, kind: "solo", title: `Tile ${r.w + 1} won · solo tile`, sub: "You were picked!", got: res.ore });
      n++;
      ore += res.ore;
      p = { ...p, vault: p.vault + res.ore, run: { ...run, bal: Math.max(0, run.bal + res.back - res.dep) } };
    }
    p = { ...p, lastId: f.id };
    lines.push({
      id: `${f.id}c`,
      round: BigInt(f.id),
      kind: ore > 0 ? "split" : "none",
      title: `Caught up ${n.toLocaleString("en-US")} rounds while you were away`,
      sub: [`+${ore.toFixed(4)} paper uORE`, avgN ? `${avgN.toLocaleString("en-US")} too old to read, counted at the average` : "", paused ? `${paused.toLocaleString("en-US")} paused by your Motherlode limit` : ""].filter(Boolean).join(" · "),
      got: ore,
    });
    setPaper(() => p);
    setLog((s) => [...lines.reverse(), ...s].slice(0, 30));
  }

  // Practice: settle the paper run on each real round that finishes while it runs
  useEffect(() => {
    if (!paper.run) return;
    const f = finalOf(prevRound);
    if (!f || f.id === paper.lastId) return;
    // owner 11-25: Practice keeps going with the tab closed or hidden: rounds missed since the last one counted are read
    // back from the chain and settled in order (see catchUp)
    if (paper.lastId && BigInt(f.id) - BigInt(paper.lastId) > 1n) {
      if (!catching.current) { catching.current = true; void catchUp(BigInt(paper.lastId), f).finally(() => { catching.current = false; }); }
      return;
    }
    const r0 = paper.run;
    const lines: LogLine[] = [];
    let next: Paper;
    const id = BigInt(f.id);
    if ((r0.max > 0 && motherlodeOre > r0.max) || motherlodeOre < r0.min) {
      lines.push({ id: `${f.id}p`, round: id, kind: "paused", title: `Paused · Motherlode at ${Math.round(motherlodeOre)}`, sub: motherlodeOre < r0.min ? "Waiting for a bigger Motherlode, so this round cost nothing" : "Above your limit, so this round cost nothing", got: 0 });
      next = { ...paper, lastId: f.id };
    } else if (r0.bal < r0.a * (r0.s + r0.p) + BOT_FEE) {
      lines.push({ id: `${f.id}e`, round: id, kind: "none", title: "Out of paper SOL · run ended", sub: `${r0.bal.toFixed(3)} paper SOL went back to your practice wallet`, got: 0 });
      next = { ...paper, wallet: paper.wallet + r0.bal, run: null, last: r0, lastId: f.id };
    } else {
      const r = settle(f, { g: { s: r0.s, p: r0.p }, a: r0.a, fee: BOT_FEE });
      if (f.ml > 0) lines.push({ id: `${f.id}m`, round: id, kind: "motherlode", title: `Motherlode! ${fmtEst(f.ml)} uORE on tile ${f.w + 1}`, sub: "Shared by SOL among everyone on that tile", got: 0 });
      lines.push({
        id: f.id,
        round: id,
        kind: r.solo ? "solo" : r.ore > 0 ? "split" : "none",
        title: `Tile ${f.w + 1} won · ${f.split ? "split" : "solo"} tile`,
        sub: r.solo ? "You were picked!" : r.ore > 0 ? `Shared by ${f.miners[f.w]} miners` : !f.split && r.won ? "Another miner was picked" : "Not on your tiles this time",
        got: r.ore,
      });
      next = { ...paper, vault: paper.vault + r.ore, run: { ...r0, bal: Math.max(0, r0.bal + r.back - r.dep) }, lastId: f.id };
    }
    void Promise.resolve().then(() => {
      setPaper(() => next);
      setLog((s) => [...lines.reverse(), ...s].slice(0, 30));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prevRound, paper.run, paper.lastId]);
  const togglePractice = () => {
    setPractice((v) => !v);
    setLog([]);
    lastSeen.current = { id: null, vault: null };
    setAskAmount(false);
    setShowTopUp(false);
  };
  const solos = log.filter((l) => l.kind === "solo").length;
  const lastMine = prevRound ? log.find((l) => l.round === prevRound.id && (l.kind === "solo" || l.kind === "split")) : undefined;
  const you = !mining || !lastMine ? null : lastMine.kind === "solo" ? "SOLO! You took +1 uORE" : `You +${lastMine.got.toFixed(4)} uORE`;

  async function onMine(simple = false) {
    // the Simple box always mines Split only at 0.0004 a tile, whatever the popup was last set to
    const P = simple ? PLAN.split : plan, per = simple ? PER_TILE : perTile, tiles = P.solo + P.split;
    if (practice) {
      if (walletShort) return;
      setPaper((p) => ({
        ...p,
        wallet: p.wallet - total,
        run: { bal: amount, start: amount, a: per / LAMPORTS_PER_SOL, s: P.solo, p: P.split, min: P.min, max: P.max },
        last: null,
        lastId: prevRound ? prevRound.id.toString() : null,
      }));
      setLog([]);
      setAskAmount(false);
      return;
    }
    // owner 11-27: MiNE with no wallet in opens the wallet picker (it used to do nothing)
    if (!publicKey) { select?.(); return; }
    // ORE picks solo or split tiles only on its Random strategy (same as /mine's Solo hunter / Split only); all 25 needs neither
    const pickTiles = tiles < SQUARES;
    const ixs: TransactionInstruction[] = [
      automateIx({
        signer: publicKey,
        amountLamports: BigInt(per),
        depositLamports: BigInt(deposit),
        feeLamports: EXECUTOR_FEE_LAMPORTS,
        squares: pickTiles ? ALL_SQUARES.map((_, i) => i < tiles) : ALL_SQUARES,
        reload: true,
        strategy: pickTiles ? STRATEGY_RANDOM : undefined,
        conditions: { minMotherlode: P.min, maxMotherlode: P.max, ...(pickTiles ? { soloTiles: P.solo, splitTiles: P.split } : {}) },
      }),
    ];
    const feeIx = dojoFeeIxs(publicKey, deposit, TIP_WALLET, null);
    ixs.push(...feeIx.ixs);
    const sig = await submit("Start auto-mining", ixs);
    if (sig) {
      setAskAmount(false);
      setJustStarted(true);
      remember(amount);
      if (feeIx.dojoLamports > 0) void recordTip(sig, publicKey.toBase58(), feeIx.dojoLamports / LAMPORTS_PER_SOL, "SOL");
    }
  }
  // Top up: ORE's Automate adds the deposit to the balance (automate.rs: balance += deposit), so the same settings are
  // sent again with the extra SOL. Nothing else about the run changes.
  async function onTopUp(add: number) {
    if (practice) {
      const cost = sol(Math.round(add * LAMPORTS_PER_SOL) + dojoFeeOf(Math.round(add * LAMPORTS_PER_SOL)));
      setPaper((p) => (p.run && p.wallet >= cost ? { ...p, wallet: p.wallet - cost, run: { ...p.run, bal: p.run.bal + add, start: p.run.start + add } } : p));
      setShowTopUp(false);
      return;
    }
    if (!publicKey || !automation) return;
    const dep = Math.round(add * LAMPORTS_PER_SOL);
    const ixs: TransactionInstruction[] = [
      automateIx({
        signer: publicKey,
        amountLamports: automation.amount,
        depositLamports: BigInt(dep),
        feeLamports: automation.fee || EXECUTOR_FEE_LAMPORTS,
        squares: ALL_SQUARES.map((_, i) => (automation.mask & (1n << BigInt(i))) !== 0n),
        reload: automation.reload,
        strategy: automation.strategy,
        conditions: { minMotherlode: automation.minMotherlode, maxMotherlode: automation.maxMotherlode, soloTiles: automation.soloTiles, splitTiles: automation.splitTiles },
      }),
    ];
    const feeIx = dojoFeeIxs(publicKey, dep, TIP_WALLET, null);
    ixs.push(...feeIx.ixs);
    const sig = await submit("Top up", ixs);
    if (sig) {
      remember(autoBalance + add);
      setShowTopUp(false);
      if (feeIx.dojoLamports > 0) void recordTip(sig, publicKey.toBase58(), feeIx.dojoLamports / LAMPORTS_PER_SOL, "SOL");
    }
  }
  const onStop = async () => {
    if (practice) {
      setPaper((p) => (p.run ? { ...p, wallet: p.wallet + p.run.bal, run: null, last: null } : p));
      return;
    }
    if (publicKey && (await submit("Stop & withdraw", [stopAutomationIx(publicKey)]))) saveLastAuto(null);
  };
  // owner 11-24: when a run has ended (out of SOL), one tap restarts it with the same plan (ORE closes an empty auto-miner,
  // so this is a fresh Automate with the saved settings: same tiles, SOL a tile, Motherlode limits)
  async function onKeepMining(add: number) {
    if (practice) {
      const l = paper.last;
      const cost = sol(Math.round(add * LAMPORTS_PER_SOL) + dojoFeeOf(Math.round(add * LAMPORTS_PER_SOL)));
      if (!l || paper.wallet < cost) return;
      setPaper((p) => ({ ...p, wallet: p.wallet - cost, run: { ...l, bal: add, start: add }, last: null, lastId: prevRound ? prevRound.id.toString() : p.lastId }));
      setLog([]);
      return;
    }
    if (!publicKey || !lastAuto) return;
    const dep = Math.round(add * LAMPORTS_PER_SOL);
    const mask = BigInt(lastAuto.mask);
    const ixs: TransactionInstruction[] = [
      automateIx({
        signer: publicKey,
        amountLamports: BigInt(lastAuto.amount),
        depositLamports: BigInt(dep),
        feeLamports: BigInt(lastAuto.fee) || EXECUTOR_FEE_LAMPORTS,
        squares: ALL_SQUARES.map((_, i) => (mask & (1n << BigInt(i))) !== 0n),
        reload: lastAuto.reload,
        strategy: lastAuto.strategy,
        conditions: { minMotherlode: lastAuto.min, maxMotherlode: lastAuto.max, soloTiles: lastAuto.solo, splitTiles: lastAuto.split },
      }),
    ];
    const feeIx = dojoFeeIxs(publicKey, dep, TIP_WALLET, null);
    ixs.push(...feeIx.ixs);
    const sig = await submit("Keep mining", ixs);
    if (sig) {
      setJustStarted(true);
      remember(add);
      if (feeIx.dojoLamports > 0) void recordTip(sig, publicKey.toBase58(), feeIx.dojoLamports / LAMPORTS_PER_SOL, "SOL");
    }
  }
  function onClaimSol() {
    if (!publicKey || !miner) return;
    const ixs: TransactionInstruction[] = [];
    if (needsCheckpoint) ixs.push(checkpointIx({ signer: publicKey, roundId: miner.roundId }));
    ixs.push(claimSolIx(publicKey));
    submit("Claim SOL", ixs);
  }

  const canTapMine = practice || connected || !!(embedded && select);
  const headline =
    !est ? null : !hasAmt ? (
      <>
        <b className="block text-[24px] leading-none text-stone-500" style={DISPLAY}>— uORE</b>
        <span className="text-[11px] text-stone-400">type how much {practice ? "paper SOL" : "SOL"} above</span>
      </>
    ) : plan.split === 0 ? (
      <>
        <b className="block text-[24px] leading-none text-amber-300" style={DISPLAY}>{fmtOdds(est.soloChance)} chance</b>
        <span className="text-[11px] text-stone-400">to win at least one whole uORE</span>
      </>
    ) : plan.solo === 0 ? (
      <>
        <b className="block text-[24px] leading-none text-sky-300" style={DISPLAY}>about {fmtEst(est.steady)} uORE</b>
        <span className="text-[11px] text-stone-400">in small drops, about 6 rounds in 10</span>
      </>
    ) : (
      <>
        <b className="block text-[22px] leading-none" style={DISPLAY}>
          <span className="text-sky-300">~{fmtEst(est.steady)} uORE</span> <span className="text-base text-stone-500">+</span> <span className="text-amber-300">{fmtOdds(est.soloChance)}</span>
        </b>
        <span className="text-[11px] text-stone-400">small drops + a chance at a whole uORE</span>
      </>
    );

  // the numbers under Presets and Advanced
  // owner 11-26: a compact 2×2 so Presets and Advanced fit without scrolling
  const estTable = est && (
    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 rounded-xl border border-stone-800 bg-stone-950/60 px-3 py-1">
      {(
        [
          [practice ? "Paper SOL a round" : "SOL a round", `${sol(est.stakePerRound).toFixed(4)} (${minedTiles} tiles)`, "", true],
          ["Rounds", `${est.rounds.toLocaleString()} · ~${fmtHours(est.seconds)}`, "", true],
          ["Expected uORE (split)", `${fmt2(est.steady)} uORE`, "text-sky-300", plan.split > 0],
          ["Solo hit, whole run", `about ${fmtOdds(est.soloChance)}`, "text-amber-300", plan.solo > 0],
        ] as const
      )
        .filter((r) => r[3])
        .map(([k, v, c]) => (
          <div key={k} className="min-w-0 leading-tight">
            <span className="block text-[10.5px] text-stone-500">{k}</span>
            <b className={`block truncate text-[12.5px] ${hasAmt ? c || "text-stone-100" : "text-stone-500"}`}>{dash(v)}</b>
          </div>
        ))}
    </div>
  );

  // owner 11-24: on phones the three boxes stack and shrink together so all three fit the first screen (no scrolling to
  // reach the Vault); the footer sits just under them. Computers get a slightly bigger row when there is room.
  const stackRef = useRef<HTMLDivElement>(null);
  const [stackZoom, setStackZoom] = useState(1);
  // the ☰ menu's links point at the local copy (?site=ore) on localhost
  const [oreLocal, setOreLocal] = useState(false);
  useEffect(() => { if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) void Promise.resolve().then(() => setOreLocal(true)); }, []);
  // owner 11-26: on phones the address bar hides while scrolling, the screen gets taller and the boxes grew. Size them by the
  // SMALLEST height seen at this width (bar showing), so scrolling never changes them; turning the phone starts again.
  const phoneH = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  useEffect(() => {
    const fit = () => {
      const g = stackRef.current;
      if (!g) return setStackZoom(1);
      // owner 11-25: on computers the row grows into the free space under it (up to 1.3x): try sizes from the biggest down
      // and keep the first one that leaves the page without a scrollbar (the footer stays on the first screen)
      if (window.innerWidth >= 1024) {
        const byWidth = (g.clientWidth / 3 - 16) / 272; // a box is about 272px wide at full size
        const root = document.documentElement;
        // owner 11-26: Practice must not get smaller boxes than mining: the intro text under them doesn't count (it may scroll)
        const skip = [...document.querySelectorAll<HTMLElement>("[data-fitskip]")];
        skip.forEach((e) => { e.style.display = "none"; });
        g.style.setProperty("--ddz", "1");
        const base = Math.max(window.innerHeight, root.scrollHeight); // the page height at full size (never add a scrollbar)
        let z = Math.max(1, Math.min(1.3, byWidth));
        for (; z > 1; z = Math.round((z - 0.02) * 100) / 100) {
          g.style.setProperty("--ddz", String(z));
          if (root.scrollHeight <= base) break;
        }
        z = Math.max(1, z);
        skip.forEach((e) => { e.style.display = ""; });
        g.style.setProperty("--ddz", String(z));
        return setStackZoom(z);
      }
      const top = g.getBoundingClientRect().top + window.scrollY;
      // each box is 266px tall at full size; under each a 26px caption, 8px between boxes, 16px spare at the bottom
      const ph = phoneH.current;
      if (ph.w !== window.innerWidth || !ph.h) phoneH.current = { w: window.innerWidth, h: window.innerHeight };
      else ph.h = Math.min(ph.h, window.innerHeight);
      const room = phoneH.current.h - top - 3 * 26 - 2 * 8 - 16;
      setStackZoom(Math.max(0.45, Math.min(1, room / (3 * 266))));
    };
    fit();
    const late = setTimeout(fit, 800);
    window.addEventListener("resize", fit);
    return () => { clearTimeout(late); window.removeEventListener("resize", fit); };
  }, [mounted, mining, practice, connected]);

  // owner 11-24: the dial spins right, left, right like a safe, then the Vault opens (the box and its caption both do this)
  const openVault = (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; preventDefault(): void; currentTarget: HTMLAnchorElement }) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || vaultSpin) return;
    e.preventDefault();
    const to = e.currentTarget.href;
    setVaultSpin(true);
    setTimeout(() => window.location.assign(to), 1550);
  };

  const practiceBtn = (
    <button
      type="button"
      onClick={togglePractice}
      className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${practice ? "border-amber-400 bg-amber-400 text-stone-950 hover:brightness-110" : "border-stone-700 text-amber-300 hover:bg-stone-800"}`}
    >
      {practice ? "Exit practice" : "Practice"}
    </button>
  );

  return (
    <>
      {/* on oredojo.com the page is its own site: no Degen Dojo menu, avatar or "DD" title. Set before paint, so nothing flashes. */}
      <script dangerouslySetInnerHTML={{ __html: 'if(/(^|\.)oredojo\.com$/.test(location.hostname))document.documentElement.dataset.site="ore"' }} />
      <style>{`.ore-only{display:none!important}html[data-site=ore] .ore-only{display:flex!important}html[data-site=ore] .dd-only,html[data-site=ore] header.v2n{display:none!important}.ddstack .ddframe{zoom:var(--ddz,1)}`}</style>
      <StoreNav />
      {/* owner 11-24: on oredojo.com the page and its footer fit one screen, no scrolling on a computer */}
      <div className="flex min-h-[100dvh] flex-col">
      {/* owner 11-24: pinned to the top, not centred, so Practice / mining / paused never shift the boxes */}
      <main className="flex flex-1 flex-col px-4 pb-6 pt-[max(16px,6vh)]" style={{ background: "radial-gradient(120% 40% at 50% 0%, rgba(120,20,30,.35) 0%, transparent 60%)" }}>
        <div className="mx-auto w-full max-w-[420px] lg:max-w-[1100px]">
          {/* oredojo.com: logo centred, Practice + Connect under it (no store menu there) */}
          <div className="ore-only flex-col items-center gap-3">
            {/* owner 11-26 "B": on a phone the ☰ menu sits right beside the logo; on a computer it sits after Practice | Connect */}
            <div className="flex items-center gap-3">
              <h1 className="flex flex-col items-center gap-3 text-[34px] leading-none tracking-wide" style={DISPLAY}>
                {/* owner 11-24: the logo back up top, smaller (132 felt too big, none felt empty) */}
                <OreLogo size={72} className="drop-shadow-[0_6px_14px_rgba(0,0,0,.5)]" />
                {/* owner 11-24: no wordmark up top; the name stays for screen readers and search */}
                <span className="sr-only">ORE DOJO</span>
              </h1>
              <span className="lg:hidden"><OreMenu local={oreLocal} path="/" /></span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {/* owner 11-24: Practice | Connect is one toggle (paper mode or your real wallet), Practice red when on, Connect gold; oredojo.com has no store menu,
                  so Connect / Disconnect live here */}
              <div role="group" aria-label="Practice or your wallet" className="inline-flex rounded-full border border-stone-700 bg-stone-950/80 p-[3px] text-[11.5px] font-bold">
                <button type="button" aria-pressed={practice} onClick={practice ? undefined : togglePractice} className={`rounded-full px-3.5 py-1 transition ${practice ? "bg-[#d0141f] text-white" : "text-stone-300 hover:text-stone-100"}`}>
                  Practice
                </button>
                <button
                  type="button"
                  aria-pressed={!practice}
                  onClick={() => (practice ? togglePractice() : !(connected && publicKey) ? select?.() : undefined)}
                  className={`rounded-full px-3.5 py-1 transition ${!practice ? "bg-amber-400 text-stone-950" : "text-stone-300 hover:text-stone-100"}`}
                  title={connected && publicKey ? `Wallet ${publicKey.toBase58()}` : undefined}
                >
                  {/* owner 11-24: the real side reads MiNE once a wallet is in, not the address (the address is in the tooltip) */}
                  {connected && publicKey ? "MiNE" : "Connect"}
                </button>
              </div>
              {!practice && connected && publicKey && (
                <button type="button" onClick={() => void disconnect()} className="text-[11px] font-semibold text-stone-500 underline-offset-2 hover:text-stone-200 hover:underline">
                  Disconnect
                </button>
              )}
              {mining && <span className={`rounded-full border border-stone-700 px-3 py-1 text-[11px] font-semibold ${paused ? "text-amber-300" : "text-emerald-400"}`}>● {paused ? "Paused" : "Mining"}</span>}
              <span className="hidden lg:inline-flex"><OreMenu local={oreLocal} path="/" /></span>
            </div>
          </div>
          <div className="dd-only flex items-center justify-between">
            <div className="dd-only flex items-center gap-2">
              <button type="button" onClick={mining ? undefined : nextFighter} aria-label="Change fighter" title={mining ? fighter?.name : "Tap to change your fighter"}>
                {fighter ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={fighter.image} alt={fighter.name} className="size-9 rounded-full border-2 border-amber-400 object-cover" />
                ) : (
                  <span className="block size-9 animate-pulse rounded-full border-2 border-stone-700 bg-stone-900" />
                )}
              </button>
              <h1 className="text-lg tracking-wide text-stone-100" style={DISPLAY}>
                <span className="text-red-500">DD</span> DOJO MINE
              </h1>
            </div>
            <div className="flex items-center gap-2">
              {mining && <span className={`rounded-full border border-stone-700 px-3 py-1 text-[11px] font-semibold ${paused ? "text-amber-300" : "text-emerald-400"}`}>● {paused ? "Paused" : "Mining"}</span>}
              {practiceBtn}
            </div>
          </div>

          {/* owner 11-24: no Practice banner (it pushed the boxes down); its info sits in the boxes: paper SOL in the middle, reset by the vault */}
          {/* the stage: the live 5x5 on the left, MINE (or the fuel ring while mining) in the middle, uORE gathered on the right; stacked on phones */}
          <div ref={stackRef} className="ddstack mt-4 grid grid-cols-1 items-start justify-items-center gap-y-2 md:mt-8 lg:grid-cols-3 lg:gap-4" style={{ ["--ddz" as string]: stackZoom } as CSSProperties}>
            <LiveBox round={round} prevRound={prevRound} phase={phase} secondsLeft={secondsLeft} roundSec={(ROUND_SLOTS * slotMs) / 1000 || 60} pauseSec={(INTERMISSION_SLOTS * slotMs) / 1000 + 5 || 18} refresh={refresh} you={you} motherlodeOre={motherlodeOre} mine={mining && !paused && (run || automation) ? { s: planSolo, p: planSplit, per: planPer, paper: practice } : null} mining={mining} myDeployed={!practice && miner && round && miner.roundId === round.id && miner.deployed.some((x) => x > 0n) ? miner.deployed : null} />
            {/* owner 11-24: MINE first, GRiD in the middle, VAULT last (phones too) */}
            <div className="order-first flex w-[290px] flex-col items-center">
              {/* while mining, the MINE button's spot shows what's left (the gold bar = fuel) */}
              {!mounted ? null : !practice && !mining && justStarted ? (
                <FrameO>
                <div className={FRAME_BOX}>
                  <div className="relative text-center">
                    <span className="block text-[11px] font-bold tracking-[.16em] text-emerald-400">● MINING</span>
                    <b className="mt-1 block text-[22px] leading-none text-stone-100" style={DISPLAY}>STARTED</b>
                    <span className="mt-1.5 block text-[11px] text-stone-400">first round in a moment</span>
                  </div>
                </div>
                </FrameO>
              ) : mining ? (
                <FrameO>
                <div className={FRAME_BOX}>
                  {showTopUp ? (
                    // owner 11-26: top up INSIDE the box (not under it): wallet balance + type how much, same plan
                    (() => {
                      const add = parseFloat(topStr) || 0;
                      const maxAdd = walletSol != null ? Math.max(0, Math.floor(((walletSol - (practice ? 0 : 0.002)) / 1.024) * 1e4) / 1e4) : 0;
                      const tooMuch = walletSol != null && add * 1.024 > walletSol;
                      return (
                        <div className="relative flex w-full flex-col items-center px-4 text-center">
                          <button type="button" onClick={() => setShowTopUp(false)} aria-label="Close top up" className="absolute -top-2 right-3 text-[15px] leading-none text-stone-500 hover:text-stone-200">×</button>
                          <span className="block text-[11px] font-bold tracking-[.2em] text-amber-300">TOP UP</span>
                          <button type="button" onClick={() => setTopStr(maxAdd > 0 ? String(maxAdd) : "")} className="mt-1 text-[10.5px] text-stone-400 hover:text-amber-200" title="Use the most you can">
                            {practice ? "Paper wallet" : "Wallet"} <b className="font-semibold text-stone-200 tabular-nums">{walletSol != null ? walletSol.toFixed(4) : "…"}</b> SOL · <span className="underline decoration-dotted">max</span>
                          </button>
                          <label className="mt-1.5 flex w-full items-center rounded-lg border border-[#c9a25a]/70 bg-[#0c0a0a] px-2 focus-within:border-amber-300">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={topStr}
                              onChange={(ev) => setTopStr(ev.target.value.replace(",", ".").replace(/[^0-9.]/g, ""))}
                              placeholder="0.25"
                              aria-label="SOL to add"
                              className="w-full min-w-0 bg-transparent py-1.5 text-[16px] font-bold text-stone-100 tabular-nums outline-none placeholder:text-stone-600"
                            />
                            <span className="text-[11px] font-semibold text-stone-400">SOL</span>
                          </label>
                          <div className="mt-1 flex gap-1">
                            {TOPUPS.map((a) => (
                              <button key={a} type="button" onClick={() => setTopStr(String(a))} className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${add === a ? "border-amber-300 text-amber-200" : "border-stone-700 text-stone-300 hover:border-amber-400"}`}>
                                {a}
                              </button>
                            ))}
                          </div>
                          <span className={`mt-1 block text-[10px] ${tooMuch ? "text-red-400" : "text-stone-500"}`}>
                            {tooMuch ? "More than your wallet has" : add > 0 ? `~${fmtHours(roundsFor(Math.round(add * LAMPORTS_PER_SOL)) * secPerRound)} more · incl. 2.4% fee` : "same plan, runs longer"}
                          </span>
                          <button
                            type="button"
                            onClick={() => onTopUp(add)}
                            disabled={!!busy || add <= 0 || tooMuch}
                            className="mt-1.5 w-full rounded-lg bg-amber-400 py-1.5 text-[12px] font-bold text-stone-950 transition hover:bg-amber-300 disabled:opacity-40"
                          >
                            {busy === "Top up" ? <Loader2 className="inline size-3.5 animate-spin" /> : add > 0 ? `Add ${add} SOL` : "Add SOL"}
                          </button>
                        </div>
                      );
                    })()
                  ) : (
                  <>
                  <div className="relative text-center">
                    <span className={`mb-1.5 block text-[11px] font-bold tracking-[.2em] ${paused || low ? "text-amber-300" : "text-emerald-400"}`}>{paused ? "❚❚ PAUSED" : low ? "● RUNNING LOW" : "● MINING"}</span>
                    <span className="-mt-0.5 mb-1.5 block text-[10.5px] font-semibold text-stone-400" >{planLine}</span>
                    <span className="-mt-1 mb-1.5 block whitespace-nowrap text-[10px] font-semibold text-stone-400">{fmtPer(planPer)} a tile · <b className="text-stone-200">{fmtPer(planPer * (planSolo + planSplit))}</b> {practice ? "paper SOL" : "SOL"}/round</span>
                    {/* owner 11-24: a pickaxe instead of the SOL left; it swings while mining and rests while paused.
                        Rounds / hours left only while it actually mines (a paused run can't say when it will go again) */}
                    {/* owner 11-24: just the pickaxe with a mild glow that breathes while mining (the strike + rock felt childish);
                        grey, still and unlit while paused */}
                    <style>{`@keyframes ddglow{0%,100%{filter:drop-shadow(0 0 6px rgba(245,182,15,.35)) drop-shadow(0 0 14px rgba(56,189,248,.18))}50%{filter:drop-shadow(0 0 10px rgba(245,182,15,.55)) drop-shadow(0 0 22px rgba(56,189,248,.3))}}`}</style>
                    {paused ? (
                      // owner 11-24: while paused, the plain ⛏️ emoji with a bit of glow (not a greyed pickaxe)
                      <span aria-hidden="true" className="mx-auto block w-fit text-[46px] leading-none" style={{ filter: "drop-shadow(0 0 8px rgba(245,182,15,.35))" }}>
                        ⛏️
                      </span>
                    ) : (
                      <span
                        aria-hidden="true"
                        className="mx-auto block w-fit motion-safe:animate-[ddglow_2.4s_ease-in-out_infinite]"
                        style={{ filter: "drop-shadow(0 0 8px rgba(245,182,15,.45)) drop-shadow(0 0 18px rgba(56,189,248,.24))" }}
                      >
                        {/* owner 11-25: the plain ⛏️ emoji while mining too (the coloured one was wrong), with the breathing glow */}
                        <span className="block text-[46px] leading-none">⛏️</span>
                      </span>
                    )}
                    {paused ? (
                      <span className="mt-2 block text-[11px] text-amber-300">{motherlodeOre < mlMin ? `waiting: Motherlode under ${mlMin}` : `paused: Motherlode above ${mlMax}`}</span>
                    ) : (
                      <span className="mt-2 block text-[11px] text-stone-200">~{leftRounds.toLocaleString()} rounds left · ~{fmtHours(leftRounds * secPerRound)}</span>
                    )}
                    {solos > 0 && <span className="mt-0.5 block text-[10.5px] font-bold text-amber-300">{solos} solo{solos > 1 ? "s" : ""}!</span>}
                  </div>
                  <span className="absolute inset-x-10 bottom-6 h-1 overflow-hidden rounded-full bg-stone-800" title="SOL left">
                    <span className="block h-full rounded-full bg-amber-400" style={{ width: `${fuel * 100}%` }} />
                  </span>
                  {/* owner 11-24: top up sits inside the box, under the SOL bar */}
                  <button type="button" onClick={() => setShowTopUp((v) => !v)} disabled={!!busy} className={`absolute bottom-[7px] left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-semibold hover:text-amber-200 disabled:opacity-50 ${showTopUp ? "text-amber-300" : "text-stone-400"}`}>
                    {busy === "Top up" ? <Loader2 className="inline size-3 animate-spin" /> : "+"} top up
                  </button>
                  </>
                  )}
                </div>
                </FrameO>

              ) : ended ? (
                <FrameO>
                <div className={FRAME_BOX}>
                  <div className="relative px-3 text-center">
                    <span className="block text-[11px] font-bold tracking-[.16em] text-amber-300">● OUT OF SOL</span>
                    <b className="mt-1.5 block text-[21px] leading-[1.05]" style={GOLD_WORD}>KEEP MiNiNG</b>
                    <span className="mt-1 block text-[10.5px] text-stone-400">top up, same plan</span>
                    <div className="mt-2.5 grid grid-cols-3 gap-1">
                      {TOPUPS.map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => onKeepMining(a)}
                          disabled={!!busy || (walletSol != null && a * 1.024 > walletSol)}
                          className="rounded-lg border border-[#c9a25a]/70 bg-[#1a1410] py-1.5 text-[11.5px] font-bold text-amber-200 transition hover:bg-[#2a1f12] disabled:opacity-40"
                        >
                          {busy === "Keep mining" ? <Loader2 className="mx-auto size-3.5 animate-spin" /> : `+${a}`}
                        </button>
                      ))}
                    </div>
                    <span className="mt-1.5 block text-[9.5px] text-stone-500">{practice ? "paper SOL" : "SOL · includes the 2.4% fee"}</span>
                  </div>
                </div>
                </FrameO>
              ) : mounted && canTapMine && !(!practice && justStarted) ? (
              <FrameO>
                <div
                  className={`${FRAME_BOX} cursor-pointer px-4`}
                  style={{ background: "radial-gradient(circle at 50% 42%, #2b1f12, #110d0b 62%, #050404)" }}
                  onClick={() => {
                    if (busy) return;
                    if (!hasAmt) document.getElementById("simple-sol")?.focus();
                    else if (!walletShort) onMine(true);
                  }}
                >
                  <div className="flex w-[168px] max-w-full flex-col items-center">
                    {/* owner 11-26: what they can mine with, right above the field */}
                    <span className="mb-1 text-[10.5px] font-semibold text-stone-400">
                      Available <b className="text-stone-100 tabular-nums">{walletSol != null ? fmtSolShort(walletSol) : "—"}</b> {practice ? "paper SOL" : "SOL"}
                    </span>
                    <label htmlFor="simple-sol" onClick={(e) => e.stopPropagation()} className="relative flex w-full cursor-text items-center rounded-xl border border-[#c9a25a]/70 bg-black/40 py-1 focus-within:border-amber-300">
                      <span className="pointer-events-none absolute left-2.5 text-[10px] font-bold uppercase tracking-[.16em] text-amber-300/90">Add</span>
                      <input
                        id="simple-sol"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={custom}
                        placeholder="0"
                        onChange={(e) => {
                          const t = e.target.value.replace(",", ".").replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
                          setCustom(t);
                          const v = Number(t);
                          setAmount(v >= 0.05 ? Math.round(v * 1000) / 1000 : 0);
                        }}
                        className="w-full min-w-0 bg-transparent px-10 text-center text-[22px] font-bold tabular-nums text-stone-100 outline-none placeholder:text-stone-600"
                      />
                      <span className="pointer-events-none absolute right-2.5 text-[12px] font-semibold text-stone-400">SOL</span>
                    </label>
                    <span className="mt-2 text-[10px] font-semibold uppercase tracking-[.14em] text-stone-400">expected from mining</span>
                    <span className={`text-[16px] font-bold leading-tight ${hasAmt ? "text-white" : "text-stone-500"}`} style={DISPLAY}>{hasAmt && simpleEst ? fmt2(simpleEst.steady) : "—"} <span className="text-[11px] text-amber-300">unrefined</span> <span className="text-[11px] text-white">ORE</span></span>
                    <span className="ore-yr text-[10.5px] font-semibold text-stone-400" style={{ opacity: yrFade && hasAmt ? 0 : 1, transition: "opacity .4s" }}>
                      {yrAmt && hasAmt && simpleEst
                        ? <>+~<b className="text-amber-300">{fmt2((simpleEst.steady * uoreApr) / 100)}</b> $ORE a year</>
                        : <>+~{uoreApr}% $ORE per year</>}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); onMine(true); }}
                      disabled={!hasAmt || walletShort || !!busy}
                      // owner 11-28 (F): MiNE is a dark blue button with a blue rim and gold letters; it glows once it can be tapped
                      className="mt-1.5 grid h-[40px] min-w-[132px] place-items-center rounded-full border-2 border-[#38bdf8] px-5 leading-none text-[#ffd56a] shadow-[0_0_14px_rgba(56,189,248,.6),inset_0_0_0_1px_rgba(253,230,138,.35)] transition hover:brightness-125 active:scale-[.97] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
                      style={{ backgroundImage: "linear-gradient(#0b2a44,#061624)", textShadow: "0 1px 0 #3a2606" }}
                    >
                      {busy === "Start auto-mining" ? <Loader2 className="mx-auto size-6 animate-spin text-[#ffd56a]" /> : hasAmt && walletShort ? <b className="block text-[17px] tracking-[.04em]" style={DISPLAY}>{practice ? "NOT ENOUGH" : "ADD SOL"}</b> : <b className="block text-[26px] tracking-[.06em]" style={DISPLAY}>MiNE</b>}
                    </button>
                  </div>
                </div>
              </FrameO>
              ) : (
              <FrameO>
                <button
                  type="button"
                  onClick={tapMine}
                  disabled={!canTapMine || !!busy}
                  className="grid h-[200px] w-[200px] place-items-center rounded-[40px] text-amber-200 transition hover:brightness-125 active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-60"
                  style={{ background: "radial-gradient(circle at 50% 42%, #2b1f12, #110d0b 62%, #050404)" }}
                >
                  <span>
                    {busy === "Start auto-mining" ? <Loader2 className="mx-auto size-8 animate-spin" /> : <b className="block text-[40px] leading-none tracking-[.06em]" style={GOLD_WORD}>MiNE</b>}
                    <span className="mt-2 block text-[11.5px] font-semibold text-[#d6c08a]">{practice ? "tap to practice" : "tap to start"}</span>
                    {practice && <span className="mt-1 block text-[11px] text-stone-400">{paper.wallet.toFixed(3)} paper SOL</span>}
                  </span>
                </button>
              </FrameO>
              )}
              <p className="mt-1.5 h-5 text-center text-[12px] text-stone-400 lg:mt-4">
                {mounted && canTapMine && !mining && !ended && !(!practice && justStarted) && (
                  <button type="button" onClick={() => setAskAmount(true)} className="font-bold text-amber-300 hover:text-amber-200">
                    m<span style={{ color: "#fbbf24" }}>ORE</span> options ›
                  </button>
                )}
                {ended && (
                  <button type="button" onClick={() => (practice ? setPaper((p) => ({ ...p, last: null })) : saveLastAuto(null))} className="hover:text-stone-100">
                    new plan instead
                  </button>
                )}
                {mounted && mining && (
                  <>
                    <button type="button" onClick={onStop} disabled={!!busy} className="font-bold text-amber-300 hover:text-amber-200 disabled:opacity-50">
                      {busy === "Stop & withdraw" ? <Loader2 className="inline size-3.5 animate-spin" /> : null} Stop Mining
                    </button>
                  </>
                )}
              </p>
            </div>
            {/* right: the Vault door (same as /mine/vault), owner 11-24: just the word VAULT, no totals */}
            <div className="flex w-[290px] flex-col items-center">
              {practice ? (
                <FrameO>
                  <div className={FRAME_BOX}>
                    <VaultDoor width="176px" numSize="20px" dialAmount={practice ? paper.vault : connected && publicKey ? (miner ? Number(miner.unrefinedOre) / 1e11 : 0) : undefined} />
                  </div>
                </FrameO>
              ) : (
                <a
                  href="/mine/vault"
                  aria-label="Open the Vault"
                  className="block transition hover:brightness-110"
                  onClick={openVault}
                >
                  <FrameO>
                    <div className={FRAME_BOX}>
                      <VaultDoor spin={vaultSpin} width="176px" numSize="20px" dialAmount={practice ? paper.vault : connected && publicKey ? (miner ? Number(miner.unrefinedOre) / 1e11 : 0) : undefined} />
                    </div>
                  </FrameO>
                </a>
              )}
              {/* owner 11-25: the captions are gold like Stop Mining, and "Open the Vault" opens it too (same safe spin) */}
              <span className="mt-1.5 h-5 text-[12px] font-bold text-amber-300 lg:mt-4">{practice ? `Practice vault: ${fmtEst(paper.vault)} paper uORE` : <a href="/mine/vault" onClick={openVault} className="hover:text-amber-200">Open the Vault ↗</a>}{practice && (
                  <>
                    <span className="px-1.5 text-stone-600">·</span>
                    <button type="button" onClick={() => { setPaper(() => freshPaper()); setLog([]); }} className="underline underline-offset-2 hover:text-amber-200">reset</button>
                  </>
                )}</span>
            </div>
          </div>

          <div className="mx-auto w-full max-w-[420px]">
          {/* the few seconds between MINE confirming and the board showing the autopilot: nothing to pick, so nothing here */}
          {!mounted || (!practice && !mining && justStarted) ? null : mining ? null : (
            <>
              {!practice && !canTapMine && (
                <div className="mt-3 flex justify-center">
                  <WalletMultiButton />
                </div>
              )}
              {!practice && connected && (claimableSol > 0 || needsCheckpoint) && (
                <button
                  type="button"
                  onClick={onClaimSol}
                  disabled={!!busy}
                  className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-stone-700 text-xs font-semibold text-stone-200 hover:bg-stone-800 disabled:opacity-50"
                >
                  {busy === "Claim SOL" && <Loader2 className="size-3.5 animate-spin" />}
                  {claimableSol > 0 ? `Take back leftover ${claimableSol.toFixed(4)} SOL` : "Collect leftover SOL"}
                </button>
              )}
            </>
          )}

          {/* owner 11-26: one short line + How it works, the SAME space in every state (invisible while mining), so the boxes
              never change size between Practice and MiNE and the page doesn't scroll */}
          <div className={`mt-4 flex flex-col items-center gap-1.5 ${!mounted || mining || (!practice && justStarted) ? "invisible" : ""}`}>
            <p className="text-center text-[12px] text-stone-200">{practice ? "Type the paper SOL, tap MiNE. Nothing is sent." : connected && walletSol != null ? `Type the SOL, tap MiNE. Wallet: ${walletSol.toFixed(3)} SOL` : "Tap MINE to connect, then type the SOL. Stop any time."}</p>
            <button type="button" onClick={() => setShowHow((v) => !v)} className="text-[12px] font-semibold text-stone-400 underline decoration-stone-600 underline-offset-4 hover:text-amber-200">
              {showHow ? "Hide how it works" : "How it works"}
            </button>
          </div>
          {showHow && (
            <ul className="mt-2 space-y-1 rounded-xl border border-stone-800 bg-stone-900/70 p-3 text-[11.5px] leading-snug text-stone-300">
              <li>· Every round (about {Math.round(secPerRound)} s) the autopilot puts {sol(perTile)} SOL on each of your tiles.</li>
              <li>· One tile wins each round. On a <span className="text-sky-300">split</span> tile everyone on it shares 1 uORE by SOL; on a <span className="text-amber-300">solo</span> tile one miner takes the whole 1 uORE (more SOL = better chance).</li>
              <li>· Most of the SOL comes back each round; about a tenth of it is used up. That is what mining costs.</li>
              <li>· It pauses while the Motherlode is above its limit (a paused round costs nothing) and starts again by itself.</li>
              <li>· Stop any time: the SOL left comes back. Your uORE sits in the Vault; ORE keeps 10% of it when you claim.</li>
            </ul>
          )}
          </div>
        </div>
        {askAmount && !mining && (
          <div className={`fixed inset-0 z-[90] grid bg-black/75 px-3 ${popX != null ? "items-center justify-items-start" : "items-start justify-items-center"}`} onClick={() => setAskAmount(false)}>
            {/* owner 11-26: each tab is only as tall as its content (no empty space in Easy/Presets). The TOP stays put (placed
                so the tallest, Advanced, sits centred), so the tabs and the Amount box never move; only the bottom does */}
            <div
              role="dialog"
              aria-label="How much SOL?"
              style={popW ? { maxWidth: popW, ...(popX != null ? { marginLeft: popX - 12 } : {}) } : undefined}
              // owner 11-27: over the MINE box it sits in the middle of the screen, like the opened GRiD
              className={`${popX != null ? "" : "mt-[3dvh] sm:mt-[max(2vh,calc((100vh_-_664px)/2))] "}flex max-h-[94dvh] w-full max-w-[420px] flex-col sm:max-h-[min(664px,96vh)] rounded-[26px] border-[5px] border-[#c9a25a] bg-[#141011] shadow-[0_16px_44px_rgba(0,0,0,.6)]`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex-none px-4 pt-3">
                <div className="flex justify-center">
                  <div role="group" aria-label="Easy, presets or advanced" className="inline-flex rounded-full border border-stone-700 bg-stone-950/80 p-[3px] text-[12px] font-bold">
                    {(
                      [
                        ["easy", "Easy", () => setMode((m) => m)],
                        ["advanced", "Normal", () => setMode(advS && advP ? "both" : advS ? "solo" : "split")],
                      ] as const
                    ).map(([k, t, go]) => (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={tab === k}
                        onClick={() => {
                          setTab(k);
                          go();
                        }}
                        className={`rounded-full px-4 py-1.5 transition ${tab === k ? "bg-amber-400 text-stone-950" : "text-stone-300 hover:text-stone-100"}`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
                <h2 className="mt-2 text-center text-xl tracking-wide text-stone-100" style={DISPLAY}>{practice ? "How much paper SOL?" : "How much SOL?"}</h2>
                {walletSol != null && <p className="mt-0.5 text-center text-[11px] text-stone-500">{practice ? "Practice wallet" : "Wallet"}: {walletSol.toFixed(3)} {practice ? "paper SOL" : "SOL"}</p>}
              </div>

              <div className="min-h-0 flex-initial overflow-y-auto px-4 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {/* owner 11-26: one empty box, no arrows (text field with the number keypad on phones), min 0.05 */}
                <label className="mt-2 flex items-center gap-2 rounded-xl border border-stone-700 bg-stone-900/70 px-3 py-2.5 text-[12px] text-stone-400 focus-within:border-amber-400">
                  Amount
                  <input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={custom}
                    placeholder="type it here"
                    aria-label={practice ? "How much paper SOL" : "How much SOL"}
                    onChange={(e) => {
                      const t = e.target.value.replace(",", ".").replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
                      setCustom(t);
                      const v = Number(t);
                      setAmount(v >= 0.05 ? Math.round(v * 1000) / 1000 : 0);
                    }}
                    className="min-w-0 flex-1 bg-transparent text-right text-[16px] font-bold text-stone-100 outline-none placeholder:text-[13px] placeholder:font-normal placeholder:text-stone-600"
                  />
                  {practice ? "paper SOL" : "SOL"}
                </label>

                {/* owner 11-26: two tabs. Easy = the 6 presets + the big estimate (each preset sets its own Motherlode rule, so the
                    Max Motherlode chips are gone); Normal (was Advanced) = the GRiD picker */}
                {tab !== "advanced" ? (
                  <>
                    <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                      {PRESET_CARDS.map(([m, rule]) => {
                        const on = mode === m;
                        const c = PLAN[m].split === 0 ? GOLD : PLAN[m].solo === 0 ? "#7dd3fc" : "#f5f5f4";
                        return (
                          <button
                            key={m}
                            type="button"
                            aria-pressed={on}
                            onClick={() => setMode(m)}
                            className={`rounded-xl border px-1.5 py-2 text-center transition ${on ? "border-amber-400 bg-amber-400/10" : "border-stone-700 bg-stone-900/70 hover:border-stone-500"}`}
                          >
                            <b className="block text-[12px] leading-tight" style={{ color: c }}>{PLAN[m].label}</b>
                            <span className="mt-0.5 block text-[10px] leading-tight text-stone-400">{rule}</span>
                          </button>
                        );
                      })}
                    </div>
                    {est && (
                      <div className="mt-2 rounded-xl border border-stone-800 bg-stone-950/60 px-3 py-2.5 text-center">
                        {headline}
                        <span className="mt-1.5 block text-[12.5px] font-semibold text-stone-200">{hasAmt ? `Lasts about ${fmtHours(est.seconds)}` : " "}</span>
                      </div>
                    )}
                    <p className="mt-2 text-center text-[11.5px] leading-snug text-stone-300">{plan.blurb}</p>
                  </>
                ) : (
                  <>
                    {/* owner 11-25: intro line dropped so the SOL-per-tile row fits without scrolling (the cards say it) */}
                    {/* owner 11-26: the GRiD picker. Tap a diamond to mine it or not (one always stays on); counts + quick picks beside it */}
                    {/* owner 11-26: the GRiD picker. Phones: title + tap hint, the grid (sized to the screen height so nothing
                        scrolls), counts + quick picks under it. Computers: grid left, the rest beside it */}
                    <div className="mt-1.5 rounded-xl border border-stone-800 bg-stone-900/50 p-2">
                      <div className="mb-1.5 flex items-baseline justify-between gap-2 px-0.5 sm:hidden">
                        <b className="text-[11px] tracking-[.16em] text-amber-300/90" style={DISPLAY}>YOUR GRiD</b>
                        <span className="text-[12px] font-bold text-amber-200">👆 Tap the tiles to turn them on or off</span>
                      </div>
                      <div className="flex flex-col items-center gap-1.5 sm:flex-row sm:gap-3">
                        <div role="group" aria-label="Tiles to mine: 10 solo, 15 split" className="grid w-[max(150px,min(230px,calc(94dvh_-_590px)))] flex-none grid-cols-5 gap-1 rounded-xl border-2 p-1 sm:w-[140px]" style={{ borderColor: "#a07a2c", background: "#0c0a0a" }}>
                          {advOn.map((on, i) => {
                            const so = ADV_SOLO.has(i);
                            return (
                              <button
                                key={i}
                                type="button"
                                aria-pressed={on}
                                aria-label={`${so ? "Solo" : "Split"} tile`}
                                onClick={() => setAdvOn((cur) => { const next = cur.map((v, j) => (j === i ? !v : v)); return next.some(Boolean) ? next : cur; })}
                                className={`grid aspect-square place-items-center rounded-md border transition active:scale-90 ${on ? "" : "opacity-30 grayscale-[.6]"}`}
                                style={{
                                  borderColor: so ? "rgba(251,191,36,.7)" : "rgba(56,189,248,.7)",
                                  background: so ? "rgba(251,191,36,.1)" : "rgba(56,189,248,.1)",
                                  boxShadow: on ? `0 0 8px ${so ? "rgba(251,191,36,.45)" : "rgba(56,189,248,.45)"}` : "none",
                                }}
                              >
                                <Gem solo={so} size={18} />
                              </button>
                            );
                          })}
                        </div>
                        <div className="w-full min-w-0 sm:flex-1">
                          <b className="hidden text-[11px] tracking-[.16em] text-amber-300/90 sm:block" style={DISPLAY}>YOUR GRiD</b>
                          <span className="hidden text-[11px] font-bold text-amber-200 sm:block">👆 Tap the tiles</span>
                          <p className="whitespace-nowrap text-center text-[12px] font-bold tabular-nums sm:mt-1 sm:text-left sm:text-[11px]">
                            <span style={{ color: GOLD }}>{advS} of 10 solo</span>
                            <span className="text-stone-500"> · </span>
                            <span className="text-sky-300">{advP} of 15 split</span>
                          </p>
                          <div className="mt-1 grid grid-cols-4 gap-1 sm:grid-cols-2">
                            {(
                              [
                                ["All 25", 10, 15],
                                ["Solo only", 10, 0],
                                ["Split only", 0, 15],
                                ["Half", 5, 8],
                              ] as const
                            ).map(([k, sN, pN]) => (
                              <button
                                key={k}
                                type="button"
                                aria-pressed={advS === sN && advP === pN}
                                onClick={() => {
                                  let a2 = sN, b2 = pN;
                                  setAdvOn(Array.from({ length: 25 }, (_, i) => (ADV_SOLO.has(i) ? a2-- > 0 : b2-- > 0)));
                                }}
                                className={`rounded-lg border px-1 py-1 text-[11px] font-bold transition ${advS === sN && advP === pN ? "border-amber-400 bg-amber-400/10 text-amber-300" : "border-stone-700 text-stone-300 hover:border-stone-500"}`}
                              >
                                {k}
                              </button>
                            ))}
                          </div>
                          <p className="mt-1 text-center text-[10.5px] leading-snug text-stone-500 sm:text-left">ORE picks which each round. You pick <b className="text-stone-300">how many</b>.</p>
                        </div>
                      </div>
                    </div>
                    {/* owner 11-25: SOL on each tile, every round (Advanced only) */}
                    <div className="mt-1.5 rounded-xl border border-stone-800 bg-stone-900/50 px-3 py-1.5">
                      <p className="text-center text-[10.5px] font-bold uppercase tracking-[.16em] text-amber-300/90">{practice ? "Paper SOL" : "SOL"} on each tile</p>
                      <div role="group" aria-label="SOL on each tile, every round" className="mt-1 grid grid-cols-5 gap-1">
                        {PER_TILE_CHOICES.map((v) => (
                          <button
                            key={v}
                            type="button"
                            aria-pressed={advPer === v}
                            onClick={() => setAdvPer(v)}
                            className={`rounded-lg border py-1 text-[12px] font-bold tabular-nums transition ${advPer === v ? "border-amber-400 bg-amber-400/10 text-amber-300" : "border-stone-700 text-stone-300 hover:border-stone-500"}`}
                          >
                            {sol(v)}
                          </button>
                        ))}
                      </div>
                    </div>
                    {estTable}
                  </>
                )}
              </div>

              <div className="flex-none border-t border-stone-800/70 px-4 pb-2.5 pt-2.5">
                <button
                  type="button"
                  onClick={() => onMine()}
                  disabled={!!busy || walletShort || !hasAmt}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[15px] tracking-[.06em] text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                  style={{ ...DISPLAY, background: "linear-gradient(180deg,#e2344a,#a3122a)" }}
                >
                  {busy === "Start auto-mining" && <Loader2 className="size-5 animate-spin" />}
                  {!hasAmt ? (practice ? "Type how much paper SOL" : "Type how much SOL") : walletShort ? (practice ? "Not enough paper SOL" : "Add SOL to start") : `${practice ? "PRACTICE" : "MINE"} · ${total.toFixed(3)} ${practice ? "paper SOL" : "SOL"}`}
                </button>
                <p className="mt-2 text-center text-[10.5px] leading-snug text-stone-500">{practice ? "Paper SOL on the real live rounds, nothing is sent. The 2.4% Dojo fee is counted like the real thing." : "Includes the 2.4% Dojo fee. You can get back less than you put in."}</p>
                <button type="button" onClick={() => setAskAmount(false)} className="mx-auto mt-1 block text-[11.5px] text-stone-400 hover:text-stone-200">
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
      {/* owner 11-24: oredojo.com footer, one compact band so it shows on the first screen */}
      {/* owner 11-26: the links moved into the ☰ menu; the footer keeps the one legal line */}
      <footer className="ore-only flex-col items-center border-t border-[#2a211c] bg-[#0b0909] px-4 py-3 text-center">
        <p className="max-w-[760px] text-[10.5px] leading-snug text-stone-500">
          © ORE DOJO · a <a href="https://degendojo.xyz/" className="hover:text-stone-300">Degen Dojo</a> tool · <a href="/privacy/" className="hover:text-stone-300">Privacy</a> · <a href="/terms/" className="hover:text-stone-300">Terms</a> · Mining uses SOL; you may get back less. Not financial advice.
        </p>
      </footer>
      </div>
    </>
  );
}

"use client";

// Practice mode (owner 2026-11-14): mine on the LIVE ORE board with paper SOL. Nothing here asks for a wallet or signs anything.
// The maths is mockups/ore-sim.html's (lib/paperSim.ts). Reads come from useOreGame only: no poller of its own.
// Two paper wallets: this browser's (localStorage), or a name on the board (server-held, /api/oresim, so scores can't be typed in).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Trophy, FastForward, Maximize2, X, BookOpen } from "lucide-react";
import { StoreNav } from "@/components/StoreNav";
import { useOreGame } from "@/hooks/useOreGame";
import { roundPda, decodeRound, SQUARES, INTERMISSION_SLOTS, estimateRounds } from "@/lib/ore";
import { soloTiles } from "@/lib/oreMask";
import { SolIcon } from "@/components/SolIcon";
import { DOJO_FEE_BPS } from "@/lib/dojoFee";
const PAUSE_SLOTS = INTERMISSION_SLOTS + 1; // end_slot → next start_slot measured at 61 on chain 11-15
import { PRESETS, STRATEGIES, SOLO_TILES, SPLIT_TILES, NO_MOTHERLODE_LIMIT, estimateRun, fmtEst, fmtOdds, fmtMotherlode, type Preset, type Strategy } from "@/lib/mineEstimate";
import {
  BOT_FEE, REFINE, solBack, ID_KEY, COST_SHARE,
  finalOf, payout, ML_ODDS, loadLocal, saveLocal, freshLocal, settleLocal, inFlight, fastForward, simApi, orePriceSol, setText,
  type FinalRound, type LocalState, type Stake, type Me, type Board, type FFResult, type SimSet, type HistRow,
} from "@/lib/paperSim";

type Player = { id: string; secret: string; name: string };
type Tab = "live" | "rounds" | "ff" | "board";
type AutoMode = Strategy | "custom";

const fmt = (n: number, dp = 4) => (Number.isFinite(n) ? n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp }) : "—");
const pct = (p: number) => `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%`;
const pct2 = (p: number) => `${(p * 100).toFixed(2)}%`;
const LESSON_KEY = "dd-ore-sim-lesson-v1", GRAD_KEY = "dd-ore-sim-grad-v1";
// a finished step shows its emoji; the 8 ball shows as soon as step 8 (Motherlode) is opened (owner 11-15)
const LESSON_EMOJI = ["🗺️", "🔢", "⛏️", "⏱️", "🤝", "💎", "🧾", "🎱", "🏦", "✅"];
const LESSON_STEPS = 10, LESSON_TAP = 6, LESSON_8BALL = 7, LESSON_QUIZ = 9; // owner 11-15: "Mining or buying?" step removed // LESSON_TAP: the tile the lesson points at first (row 2)
const QUIZ_KEY = "dd-ore-sim-quiz-v1", QUIZ_BONUS = 0.1; // passing the quiz once: +0.1 paper SOL to this browser's wallet
type LessonCtx = {
  secondsLeft: number; phase: string | null; waitLeft: number; mlOre: number; tapped: number | null;
  d: number[]; miners?: number[]; solo: boolean[]; typ: number | null; price: number | null;
};
type LessonStep = { h: string; body: string; tip?: string; focus: number[] | null; win?: { w: number; split: boolean }; act?: boolean };
const sol4 = (n: number) => Number(n.toPrecision(3)).toString();
/** The quick lesson (owner 11-15; rewritten 11-15 for someone who has never heard of ORE): one idea a step, plain words, live
 *  numbers, each step pointing at the board. A word is explained the first time it's used. Paper ORE is pretend: never "earn". */
function lessonStep(i: number, c: LessonCtx): LessonStep {
  const tiles = (solo: boolean) => c.solo.map((s, k) => (s === solo ? k : -1)).filter((k) => k >= 0);
  const firstSplit = tiles(false)[0] ?? LESSON_TAP, firstSolo = tiles(true)[0] ?? LESSON_TAP;
  const typ = c.typ ? sol4(c.typ) : null, ex = 0.01, share = c.typ ? ex / (c.typ + ex) : null;
  switch (i) {
    case 0: return { h: "The board", focus: null, body: "This is the real ORE board. It has 25 squares, called tiles. About once a minute, one tile wins. The people on that tile get 1 ORE coin." };
    case 1: return { h: "The numbers", focus: [LESSON_TAP], body: "Look at the glowing tile. The big number with ⛏️ is how many people are mining there. The small number at the bottom is how much SOL they put there. The numbers grow as more people join.",
      tip: `This tile: ${c.miners?.[LESSON_TAP] ?? 0} people, ${fmt(c.d[LESSON_TAP] ?? 0, 2)} SOL.${typ ? ` Most tiles end up with about ${typ} SOL.` : ""}` };
    case 2: return { h: "How you mine", focus: null, body: "You choose how much SOL to use and a plan. Then the miner puts your SOL on tiles for you, every round, all by itself, until that SOL is used up.",
      tip: "Here you use pretend SOL, so nothing real is used." };
    case 3: return { h: "The clock", focus: null, body: "Every round has a clock. For about 1 minute, SOL goes on the tiles. Then the clock stops and one tile is picked to win. Then a new round starts.",
      tip: c.phase === "mining" && c.secondsLeft > 0 ? `This round: ${c.secondsLeft} seconds left.` : c.phase === "resolving" ? `Picking the winning tile now${c.waitLeft > 0 ? `: ${c.waitLeft} seconds` : ""}.` : undefined };
    case 4: return { h: "SPLIT tiles share", focus: tiles(false), win: { w: firstSplit, split: true }, body: "Tiles with a grey SPLIT tag share. If a split tile wins, everyone on it gets a piece of the 1 ORE. More SOL on it means a bigger piece.",
      tip: share !== null ? `Like a pizza: the more you chip in, the bigger your slice. 0.01 SOL on a tile with ${typ} SOL gets about ${fmt(share, 4)} ORE.` : "Like a pizza: the more you chip in, the bigger your slice." };
    case 5: return { h: "SOLO tiles: one gets it all", focus: tiles(true), win: { w: firstSolo, split: false }, body: "Tiles with a blue SOLO tag don't share. If a solo tile wins, just one person on it gets the whole 1 ORE. The more SOL you have there, the better your chance to be that person.",
      tip: "There are 10 solo tiles and 15 split tiles. They move around every round." };
    case 6: return { h: "Getting SOL back", focus: [firstSplit], body: "After every round you get most of your SOL back. The winning tile gets 99 out of every 100 back, plus the ORE. Every other tile gets 89.1 out of every 100 back.",
      tip: share !== null ? `Put in 0.01 SOL. Your tile wins: 0.0099 SOL back + about ${fmt(share, 4)} ORE. It doesn't win: 0.00891 SOL back. The little bit kept is ORE's fee.` : "The little bit kept is ORE's fee." };
    case 7: return { h: "The Motherlode", focus: null, body: `A bonus treasure chest. It gets 0.2 ORE bigger every round. About 1 round in ${ML_ODDS}, it opens on the winning tile and the people there share it.`,
      tip: `Right now the chest has ${fmt(c.mlOre, 1)} ORE inside.` };
    case 8: return { h: "Taking your ORE", focus: null, body: "ORE you mine waits for you, like coins in a piggy bank. While it waits, it's called uORE. Taking it out to your wallet is called claiming, and it costs 10 out of every 100.",
      tip: "Practice mode already takes off those 10, so the numbers are fair." };
    default: return { h: "Quick quiz", focus: null, body: "Three easy questions. Get them all right to finish!" };
  }
}

/** The end-of-lesson quiz (owner 11-15): plain words, instant feedback, try again freely. */
const QUIZ: { q: string; a: string[]; ok: number; why: string }[] = [
  { q: "Your tile doesn't win. How much of your SOL comes back?", a: ["None", "89.1 out of 100", "99 out of 100", "All of it"], ok: 1, why: "Tiles that don't win get 89.1 out of 100 back. The winning tile gets 99 back." },
  { q: "A SPLIT tile wins. You put in 1 of every 4 SOL on it. What do you get?", a: ["The whole ORE", "A quarter (1/4) of the ORE", "Nothing", "A 1 in 4 chance at the whole ORE"], ok: 1, why: "Split tiles share, like a pizza: your piece is as big as your part. The 1 in 4 chance is how SOLO tiles work." },
  { q: "Taking your ORE out (claiming) costs…", a: ["Nothing", "1 out of 100", "10 out of 100", "Half"], ok: 2, why: "Claiming costs 10 out of 100. It goes to the people whose ORE is still waiting." },
];
const simTime = (s: number) => (s < 3600 ? `${Math.max(1, Math.round(s / 60))} min` : s < 172800 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} days`);
function SimRow({ label, value }: { label: string; value: React.ReactNode }) {
  return <div className="flex items-baseline justify-between gap-3"><span className="text-stone-400">{label}</span><span className="text-right tabular-nums text-stone-100">{value}</span></div>;
}
const signed = (n: number, dp = 4) => `${n >= 0 ? "+" : "−"}${fmt(Math.abs(n), dp)}`;
/** small paper amounts (0.001 SOL bets) need 6 decimals; bigger ones read better with 4 */
const fsol = (n: number) => fmt(n, n !== 0 && Math.abs(n) < 0.01 ? 6 : 4);
const median = (xs: number[]) => { const v = xs.filter((x) => x > 0).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
const num = (s: string) => {
  const v = parseFloat(s);
  return Number.isFinite(v) ? v : 0;
};
const PANEL = "rounded-lg border border-stone-800 bg-stone-900/40 p-3";
const BTN = "rounded-md border px-2 py-1 text-xs font-semibold transition-colors";
const BTN_ON = "border-primary bg-primary/15 text-primary";
const BTN_OFF = "border-stone-700 text-stone-300 hover:bg-stone-800";
const INPUT = "w-full rounded border border-stone-700 bg-stone-950 px-2 py-1 text-right text-sm text-stone-100 tabular-nums outline-none focus:border-primary";

function readPlayer(): Player | null {
  try {
    const j = JSON.parse(localStorage.getItem(ID_KEY) || "null");
    return j && typeof j.id === "string" && typeof j.secret === "string" ? j : null;
  } catch {
    return null;
  }
}

export function SimScreen() {
  const { board, round, prevRound, slotMs, motherlode, secondsLeft, phase, error, connection } = useOreGame();
  const roundId = board?.roundId ?? null;
  const rid = roundId?.toString() ?? null;

  const [mounted, setMounted] = useState(false);
  const [tab, setTab] = useState<Tab>("live");
  const [price, setPrice] = useState<{ sol: number; usd: number } | null>(null);
  const [local, setLocal] = useState<LocalState>(() => freshLocal());
  const [player, setPlayer] = useState<Player | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [budgetStr, setBudgetStr] = useState("1"); // how much paper SOL this auto-mine run may use (the real panel's deposit)
  const [msg, setMsg] = useState<{ text: string; tone: "ok" | "bad" | "warn" } | null>(null);
  const [busy, setBusy] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [big, setBig] = useState(false); // the enlarged grid
  // quick lesson (idea 11): shown once on a first visit, again from the Lesson button
  const [lesson, setLesson] = useState<number | null>(null);
  const [lessonTap, setLessonTap] = useState<number | null>(null);
  const endLesson = () => { setLesson(null); setLessonTap(null); try { localStorage.setItem(LESSON_KEY, "1"); } catch {} };
  // graduation (idea 10): once, after 20 settled paper rounds
  const [grad, setGrad] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!big) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setBig(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [big]);
  const [resetStr, setResetStr] = useState("1");
  // paper auto-mine: the real panel's strategies and pace, their Motherlode ranges, the autominer's fee, skipped rounds free
  const [autoOn, setAutoOn] = useState(false);
  const [autoMode, setAutoModeRaw] = useState<AutoMode>("steady");
  // owner 11-21: tap tiles on the board to pick them (Custom). The auto-mine then mines only those tiles every round,
  // the way ORE's own "preferred tiles" autominer does; their SOLO/SPLIT tags still move each round.
  const [picks, setPicks] = useState<number[]>([]);
  const setAutoMode = (m: AutoMode) => { setAutoModeRaw(m); if (m !== "custom") setPicks([]); };
  const [pace, setPace] = useState<Preset>("shorter");
  const [cPer, setCPer] = useState("0.0001");
  const [cSolo, setCSolo] = useState(String(SOLO_TILES));
  const [cSplit, setCSplit] = useState(String(SPLIT_TILES));
  const [cMin, setCMin] = useState("0");
  const [cMax, setCMax] = useState("0");
  const autoRound = useRef<string | null>(null);
  const [autoBase, setAutoBase] = useState(0); // paper SOL (wallet + open rounds) when auto-mine started: what's gone since is what the run used
  const budget = num(budgetStr);

  useEffect(() => {
    void Promise.resolve().then(() => {
      setMounted(true);
      setLocal(loadLocal());
      setPlayer(readPlayer());
    });
    // the ORE price for "worth after refining": once now, then every 5 minutes (it's a valuation, not a race)
    const getPrice = () => void orePriceSol().then((p) => p && setPrice(p));
    getPrice();
    const t = setInterval(getPrice, 300_000);
    return () => clearInterval(t);
  }, []);

  const say = (text: string, tone: "ok" | "bad" | "warn" = "ok") => setMsg({ text, tone });

  // ---------- the live round ----------
  const d = useMemo(() => (round ? round.deployed.map((x) => Number(x) / 1e9) : Array(SQUARES).fill(0)), [round]);
  const mlOre = motherlode ? Number(motherlode) / 1e11 : 0;
  const open = phase === "starting" || (phase === "mining" && secondsLeft > 3);
  // A round is 300 mining slots, then a ~61-slot pause before the winner is drawn (timed on chain 11-15: ~65 s + ~13 s
  // ≈ 77 s at 216 ms slots). The pause gets its own countdown so nobody stares at a dead grid.
  const [endAt, setEndAt] = useState(0);
  useEffect(() => {
    if (phase !== "mining" || secondsLeft <= 0) return;
    const t = Date.now() + secondsLeft * 1000;
    void Promise.resolve().then(() => setEndAt(t));
  }, [phase, secondsLeft]);
  const [nowMs, setNowMs] = useState(0);
  useEffect(() => {
    if (phase !== "resolving") return;
    const tick = () => setNowMs(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 500);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [phase]);
  const waitLeft = phase === "resolving" && endAt && nowMs ? Math.ceil((endAt + PAUSE_SLOTS * slotMs - nowMs) / 1000) : 0;
  const last: FinalRound | null = useMemo(() => finalOf(prevRound), [prevRound]);
  // the winning tile's diamonds show for 5 seconds once a result lands, then the grid goes back to pickaxes (owner 11-15)
  const [winId, setWinId] = useState<string | null>(null);
  useEffect(() => {
    if (!last) return;
    void Promise.resolve().then(() => setWinId(last.id));
    const t = setTimeout(() => setWinId(null), 5000);
    return () => clearTimeout(t);
  }, [last?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownWin = last && winId === last.id ? { w: last.w, split: last.split, miners: last.miners[last.w] } : null;

  // which tiles are solo / split this round: fixed by the round id (lib/oreMask.ts, checked against 39 real rounds 11-15)
  const markId = round?.id ?? roundId ?? null;
  const markKey = markId?.toString() ?? "";
  const solo = useMemo(() => (markKey ? soloTiles(BigInt(markKey)) : Array(SQUARES).fill(false)), [markKey]);
  // what tiles usually close at: the median tile of the last 20 finished rounds (one read, again every 20 rounds). Tiles fill up
  // in the last seconds, so the live numbers mid-round mislead (owner 11-15; measured 11-15: median 0.59, middle half 0.58–0.60).
  const [typClose, setTypClose] = useState<number | null>(null);
  const typFrom = useRef<bigint>(-1n);
  useEffect(() => {
    if (!roundId || (typFrom.current >= 0n && roundId - typFrom.current < 20n)) return;
    typFrom.current = roundId;
    const ids = Array.from({ length: 20 }, (_, k) => roundId - 1n - BigInt(k)).filter((x) => x > 0n);
    connection
      .getMultipleAccountsInfo(ids.map((id) => roundPda(id)))
      .then((accs) => {
        const v: number[] = [];
        accs.forEach((a) => { const r = a ? finalOf(decodeRound(a.data)) : null; if (r) v.push(...r.d); });
        const m = median(v);
        if (m) setTypClose(m);
      })
      .catch(() => {});
  }, [roundId, connection]);
  const typ = typClose ?? (last ? median(last.d) : null);
  // the quiz at the end of the lesson
  const [quiz, setQuiz] = useState<(number | null)[]>(() => QUIZ.map(() => null));
  const [quizBonus, setQuizBonus] = useState<"" | "given" | "had" | "board">("");

  // ---------- which wallet ----------
  const onBoard = !!player;
  const wallet = onBoard && me
    ? { bal: me.bal, start: me.start, ore: me.ore, pending: me.pending || {}, hist: me.hist || [], series: me.series || [me.start], rounds: me.rounds, wins: me.wins }
    : { bal: local.wallet.bal, start: local.wallet.start, ore: local.wallet.ore, pending: local.pending, hist: local.hist, series: local.series, rounds: local.wallet.rounds, wins: local.wallet.wins };
  const mineNow: Stake | undefined = rid ? wallet.pending[rid] : undefined;
  const oreWorth = price ? wallet.ore * REFINE * price.sol : null;
  const pnl = wallet.bal + inFlight(wallet.pending) + (oreWorth ?? 0) - wallet.start;
  useEffect(() => {
    if (wallet.rounds < 20) return;
    let seen = true;
    try { seen = !!localStorage.getItem(GRAD_KEY); } catch {}
    if (!seen) void Promise.resolve().then(() => setGrad(true));
  }, [wallet.rounds]);
  const markGrad = () => { try { localStorage.setItem(GRAD_KEY, "1"); } catch {} };

  const updateLocal = useCallback((f: (s: LocalState) => LocalState) => {
    setLocal((s) => {
      const n = f(s);
      if (n !== s) saveLocal(n);
      return n;
    });
  }, []);

  // ---------- settle finished rounds (once per round change; older rounds read once, no polling) ----------
  const tried = useRef<string>("");
  useEffect(() => {
    if (!rid || onBoard) return;
    const due = Object.keys(local.pending).filter((k) => BigInt(k) < BigInt(rid));
    if (!due.length) return;
    const got = new Map<string, FinalRound>();
    if (last && due.includes(last.id)) got.set(last.id, last);
    const older = due.filter((k) => !got.has(k));
    if (got.size) void Promise.resolve().then(() => updateLocal((s) => settleLocal(s, got)));
    const key = `${rid}:${older.join(",")}`;
    if (!older.length || tried.current === key) return;
    tried.current = key;
    connection
      .getMultipleAccountsInfo(older.slice(0, 100).map((k) => roundPda(BigInt(k))))
      .then((accs) => {
        const m = new Map<string, FinalRound>();
        accs.forEach((a, i) => {
          const f = a ? finalOf(decodeRound(a.data)) : null;
          if (f) m.set(older[i], f);
        });
        if (m.size) updateLocal((s) => settleLocal(s, m));
      })
      .catch(() => {});
  }, [rid, last, onBoard, local.pending, connection, updateLocal]);

  // on the board, the server settles: ask it whenever a round ends or its result lands
  const refreshMe = useCallback(async (p: Player) => {
    try {
      setMe(await simApi<Me>({ action: "me", id: p.id, secret: p.secret }));   // POST: the secret stays out of URLs
    } catch (e) {
      if ((e as { status?: number }).status === 404) {
        try { localStorage.removeItem(ID_KEY); } catch {}
        setPlayer(null);
        setMe(null);
      }
    }
  }, []);
  const lastKey = `${rid}:${last?.id ?? ""}`;
  useEffect(() => {
    if (player) void Promise.resolve().then(() => refreshMe(player));
  }, [player, lastKey, refreshMe]);

  // ---------- deploy (paper) ----------
  const deploy = useCallback(
    async (spec: { tiles?: number[]; group?: { s: number; p: number } }, per: number, auto: boolean, set: SimSet): Promise<boolean> => {
      if (!rid || !open) { say("Round closed. The next one opens in a moment.", "warn"); return false; }
      if (!(per > 0)) { say("Enter the SOL per tile.", "bad"); return false; }
      if (player) {
        setBusy(true);
        try {
          const r = await simApi<Me>({ action: "deploy", id: player.id, secret: player.secret, roundId: rid, per, tiles: spec.tiles, group: spec.group, auto, set });
          setMe(r);
          const n = spec.group ? spec.group.s + spec.group.p : spec.tiles!.length;
          say(`${auto ? "Auto-mined" : "Mined"} ${fmt(per * n, 5)} paper SOL on ${n} tile${n > 1 ? "s" : ""} in round ${rid}.`);
          return true;
        } catch (e) {
          const data = (e as { data?: Me }).data;
          if (data && typeof data.bal === "number") setMe(data);
          say((e as Error).message, "bad");
          return false;
        } finally {
          setBusy(false);
        }
      }
      const s = local;
      const cur: Stake = s.pending[rid] ? { ...s.pending[rid], t: { ...(s.pending[rid].t || {}) } } : { fee: 0, t: {} };
      if ((spec.group && (cur.g || Object.keys(cur.t || {}).length)) || (!spec.group && cur.g)) { say("You already have paper SOL in this round.", "bad"); return false; }
      const fresh = spec.group ? [] : spec.tiles!.filter((t) => !cur.t![t]); // ORE takes one stake per tile a round
      const n = spec.group ? spec.group.s + spec.group.p : fresh.length;
      if (!n) { say("Those tiles already have your paper SOL this round.", "bad"); return false; }
      const fee = auto && !cur.fee ? BOT_FEE : 0, cost = per * n + fee;
      if (cost > s.wallet.bal + 1e-12) { say("Not enough paper SOL. Lower the amount or reset.", "bad"); return false; }
      if (spec.group) { Object.assign(cur, { g: spec.group, a: per }); delete cur.t; }
      else for (const t of fresh) cur.t![t] = per;
      cur.fee = (cur.fee || 0) + fee;
      updateLocal((x) => ({ ...x, wallet: { ...x.wallet, bal: x.wallet.bal - cost }, pending: { ...x.pending, [rid]: cur } }));
      say(`${auto ? "Auto-mined" : "Mined"} ${fmt(per * n, 5)} paper SOL on ${n} tile${n > 1 ? "s" : ""} in round ${rid}.`);
      return true;
    },
    [rid, open, player, local, updateLocal],
  );


  // the auto-mine settings, as the real panel has them
  const strat = autoMode === "custom" ? null : STRATEGIES[autoMode];
  const aPer = strat ? PRESETS[pace] / 1e9 : num(cPer);
  const aSolo = strat ? strat.solo : Math.min(SOLO_TILES, Math.max(0, Math.round(num(cSolo))));
  const aSplit = strat ? strat.split : Math.min(SPLIT_TILES, Math.max(0, Math.round(num(cSplit))));
  const aMin = strat ? strat.min : Math.round(num(cMin));
  const aMax = strat ? strat.max : Math.round(num(cMax)) || NO_MOTHERLODE_LIMIT;
  const picked = !strat && picks.length > 0;
  const aTiles = picked ? picks.length : aSolo + aSplit;
  // picked tiles are SOLO 10 rounds in 25 and SPLIT 15 in 25, so the estimate counts them that way on average
  const eSolo = picked ? (picks.length * SOLO_TILES) / 25 : aSolo, eSplit = picked ? (picks.length * SPLIT_TILES) / 25 : aSplit;
  const autoSet: SimSet = picked
    ? { label: "Custom", auto: true, per: aPer, s: null, p: null, n: picks.length, min: aMin, max: aMax }
    : { label: strat ? strat.label : "Custom", auto: true, per: aPer, s: aSolo, p: aSplit, n: null, min: aMin, max: aMax };

  useEffect(() => {
    if (!autoOn || !rid || !open || autoRound.current === rid || busy) return;
    autoRound.current = rid;
    if (!(mlOre >= aMin && mlOre <= aMax)) {
      void Promise.resolve().then(() => say(`Skipped round ${rid}: the Motherlode (${fmt(mlOre, 1)} ORE) is outside your range. Costs nothing.`, "warn"));
      return;
    }
    const used = autoBase - (wallet.bal + inFlight(wallet.pending));
    if (used + aPer * aTiles * COST_SHARE > budget + 1e-12) {
      void Promise.resolve().then(() => {
        setAutoOn(false);
        say(`Auto-mine finished: your ${fmt(budget, 4)} SOL budget is used up.`, "ok");
      });
      return;
    }
    if (aPer * aTiles + BOT_FEE > wallet.bal + 1e-12) {
      void Promise.resolve().then(() => {
        setAutoOn(false);
        say("Auto-mine stopped: the paper wallet is empty.", "bad");
      });
      return;
    }
    void Promise.resolve().then(() => deploy(picked ? { tiles: [...picks] } : { group: { s: aSolo, p: aSplit } }, aPer, true, autoSet));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOn, rid, open, busy]);

  const startAuto = () => {
    if (!(budget > 0)) return say("Type how much SOL to mine with.", "bad");
    if (budget > wallet.bal + 1e-12) return say(`Your paper wallet has ${fmt(wallet.bal, 4)} SOL. Lower the amount, or reset the wallet.`, "bad");
    if (!(aPer > 0) || aTiles < 1) return say("Set the SOL per tile and at least one tile (or tap tiles on the board).", "bad");
    if (aMin >= aMax) return say("Min Motherlode must be below max.", "bad");
    autoRound.current = null;
    setAutoBase(wallet.bal + inFlight(wallet.pending));
    setAutoOn(true);
    say(`Auto-mine on: ${autoSet.label}, ${fmt(budget, 4)} SOL, ${fmt(aPer, 4)} SOL a tile on ${aTiles} ${picked ? "picked " : ""}tiles. It runs while this page is open.`);
  };

  // the run estimate: the same function and board as the real panel on /mine (the fuller of the last two rounds)
  const potOf = (r: typeof round) => (r ? r.deployed.reduce((a, c) => a + c, 0n) : 0n);
  const run = estimateRun({
    typicalBoard: !!strat || !(mlOre >= aMin && mlOre <= aMax),
    depositLamports: Math.round(budget * 1e9),
    perTileLamports: Math.round(aPer * 1e9),
    tiles: (potOf(prevRound) >= potOf(round) ? prevRound?.deployed : round?.deployed) ?? [],
    motherlodeOre: mlOre,
    soloTiles: eSolo,
    splitTiles: eSplit,
    minMotherlode: aMin,
    maxMotherlode: aMax,
    slotMs,
  });
  const autoUsed = autoOn ? Math.max(0, autoBase - (wallet.bal + inFlight(wallet.pending))) : 0;
  const runsNow = mlOre >= aMin && mlOre <= aMax;
  // ---------- reset ----------
  const doReset = async () => {
    if (player) {
      try {
        setMe(await simApi<Me>({ action: "reset", id: player.id, secret: player.secret }));
      } catch (e) {
        return say((e as Error).message, "bad");
      }
    } else {
      const v = num(resetStr);
      if (!(v > 0 && v <= 1000)) return say("Enter 0.001 to 1,000 paper SOL.", "bad");
      updateLocal(() => freshLocal(v));
    }
    setAutoOn(false);
    setResetOpen(false);
    say("Paper wallet reset.");
  };

  // ---------- "Use these settings for real" ----------
  const realHref = (() => {
    const q = new URLSearchParams({ sim: "1", sol: String(Number((budget > 0 ? budget : 1).toPrecision(4))) });
    q.set("mode", autoMode);
    if (strat) q.set("pace", pace);
    else Object.entries({ per: aPer, solo: aSolo, split: aSplit, min: aMin, max: aMax === NO_MOTHERLODE_LIMIT ? 0 : aMax }).forEach(([k, v]) => q.set(k, String(v)));
    if (picked) { q.delete("solo"); q.delete("split"); q.set("tiles", [...picks].sort((a, b) => a - b).map((t) => t + 1).join(".")); }
    return `/mine?${q}`;
  })();

  // the result of the round that just ended, if you were in it (owner 11-15: a clear card after every round)
  const lastRow = last && wallet.hist[0]?.id === last.id ? wallet.hist[0] : null;
  const lctx: LessonCtx = { secondsLeft, phase, waitLeft, mlOre, tapped: lessonTap, d, miners: round?.miners, solo, typ, price: price?.sol ?? null };
  const step = lesson !== null ? lessonStep(lesson, lctx) : null;
  const gridWin: Win = step?.win ? { w: step.win.w, split: step.win.split, miners: Math.max(1, round?.miners?.[step.win.w] ?? 1) } : shownWin;
  const answer = (qi: number, ai: number) => {
    const next = quiz.map((v, k) => (k === qi ? ai : v));
    setQuiz(next);
    if (!next.every((v, k) => v === QUIZ[k].ok) || quizBonus) return;
    let had = false;
    try { had = !!localStorage.getItem(QUIZ_KEY); localStorage.setItem(QUIZ_KEY, "1"); } catch {}
    if (player) return setQuizBonus("board"); // the rankings wallet stays the same for everyone
    if (had) return setQuizBonus("had");
    // extra paper SOL, not profit: it raises the start too, so profit / loss doesn't move
    updateLocal((x) => ({ ...x, wallet: { ...x.wallet, bal: x.wallet.bal + QUIZ_BONUS, start: x.wallet.start + QUIZ_BONUS } }));
    setQuizBonus("given");
  };
  const planText = `${autoSet.label} · ${fmt(budget, 4)} SOL · ${fmt(aPer, 4)} SOL a tile · ${picked ? `tiles ${[...picks].sort((a, b) => a - b).map((t) => "#" + (t + 1)).join(" ")}` : `${aSolo} solo + ${aSplit} split tiles`} · Motherlode ${aMin}–${aMax === NO_MOTHERLODE_LIMIT ? "no limit" : aMax}`;
  const onTile = (i: number) => {
    if (lesson !== null) return;
    if (autoOn) return say("Stop auto-mine to change your tiles.", "warn");
    if (autoMode !== "custom") setAutoModeRaw("custom");
    setPicks((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));
  };
  const tapOk = lesson === null && !autoOn;

  if (!mounted) return (<><StoreNav /><main className="mine-cave sim-gold min-h-screen" /></>);

  const tone = (t: "ok" | "bad" | "warn") => (t === "ok" ? "text-emerald-300" : t === "bad" ? "text-red-300" : "text-amber-300");
  const timeText = phase === "starting" ? "Starting" : secondsLeft > 0 ? `${secondsLeft}s` : board ? `Picking the winner${waitLeft > 0 ? ` · ${waitLeft}s` : ""}` : "—";

  const AUTO_PANEL = (
    <>
                  <div className={`${PANEL} @container space-y-3`}>
                    <div className={`space-y-1.5 p-1`}>
                      <label htmlFor="sim-sol" className="block text-sm font-medium text-stone-200">How much SOL do you want to mine with?</label>
                      <div className="flex items-center gap-2 rounded-lg border border-stone-700 bg-stone-950 px-3 py-1.5 focus-within:border-primary">
                        <input id="sim-sol" value={budgetStr} disabled={autoOn} onChange={(e) => setBudgetStr(e.target.value)} inputMode="decimal" className="w-full min-w-0 bg-transparent text-lg font-semibold tabular-nums text-stone-100 outline-none disabled:opacity-60" />
                        <span className="shrink-0 text-xs font-semibold text-stone-400">paper SOL</span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-[11px]">
                        <span className="text-stone-500">Paper wallet <b className="tabular-nums text-stone-200">{fmt(wallet.bal, 4)}</b> SOL</span>
                        {wallet.hist.length > 0 && (
                          <span className="text-stone-500">ORE <b className="tabular-nums text-amber-300">{fmt(wallet.ore, 6)}</b> · P/L <b title="SOL in your wallet and in open rounds, plus your ORE at today's price after the 10% claim fee, minus what you started with" className={`tabular-nums ${pnl >= 0 ? "text-emerald-300" : "text-red-300"}`}>{signed(pnl, 6)}</b>{price ? " incl. ORE" : ""}</span>
                        )}
                        {!resetOpen && <button type="button" disabled={autoOn} onClick={() => setResetOpen(true)} className="text-stone-500 underline-offset-2 hover:text-primary hover:underline disabled:opacity-40">Reset</button>}
                      </div>
                      {resetOpen && (
                        <div className="flex flex-wrap items-center gap-2 px-1 text-xs">
                          {player ? <span className="text-stone-400">Back to 1 SOL, clear your rank?</span> : (
                            <label className="flex items-center gap-2 text-stone-400">Start with <input value={resetStr} onChange={(e) => setResetStr(e.target.value)} inputMode="decimal" className={`${INPUT} w-20`} /> SOL</label>
                          )}
                          <button className={`${BTN} ${BTN_ON}`} onClick={doReset}>Reset</button>
                          <button className={`${BTN} ${BTN_OFF}`} onClick={() => setResetOpen(false)}>Cancel</button>
                        </div>
                      )}
                    </div>
                    <div className={`space-y-1.5 p-1`}>
                      <div className="grid grid-cols-3 gap-2">
                        {([...(Object.keys(STRATEGIES) as Strategy[]), "custom"] as const).map((m) => (
                          <button key={m} type="button" disabled={autoOn} aria-pressed={autoMode === m} onClick={() => setAutoMode(m)}
                            className={`rounded-lg border px-1 py-1.5 text-xs font-semibold uppercase leading-tight tracking-wide transition-colors disabled:opacity-60 ${autoMode === m ? "border-primary bg-primary/15 text-primary" : m === "custom" ? "border-stone-700 text-stone-400 hover:bg-stone-800" : "border-primary/50 text-stone-200 hover:bg-stone-800"}`}>
                            {m === "custom" ? "Custom" : STRATEGIES[m].label}
                          </button>
                        ))}
                      </div>
                      {strat ? (
                        <>
                          <p className="text-[11px] leading-snug text-stone-400">{PLAIN[autoMode as Strategy]}</p>
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="text-stone-500">Pace</span>
                            {(Object.keys(PRESETS) as Preset[]).map((p) => (
                              <button key={p} type="button" disabled={autoOn} aria-pressed={pace === p} onClick={() => setPace(p)} className={`rounded-md border px-2 py-0.5 font-semibold transition-colors ${pace === p ? "border-primary bg-primary/15 text-primary" : "border-stone-700 text-stone-400 hover:bg-stone-800"}`}>
                                {p === "shorter" ? "Shorter" : "Longer"}
                              </button>
                            ))}
                            <span className="text-stone-500">{fmt(PRESETS[pace] / 1e9, 4)} SOL a tile · {pace === "shorter" ? "more SOL a round, ends sooner" : "less SOL a round, lasts longer"}</span>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-stone-400">
                            {(picked ? ([["SOL / tile", cPer, setCPer], ["Min Motherlode", cMin, setCMin], ["Max Motherlode", cMax, setCMax]] as const) : ([["SOL / tile", cPer, setCPer], [`Solo tiles (0–${SOLO_TILES})`, cSolo, setCSolo], [`Split tiles (0–${SPLIT_TILES})`, cSplit, setCSplit], ["Min Motherlode", cMin, setCMin], ["Max Motherlode", cMax, setCMax]] as const)).map(([l, v, fn]) => (
                              <label key={l} className="flex items-center justify-between gap-2">
                                {l}
                                <input value={v} disabled={autoOn} onChange={(e) => fn(e.target.value)} inputMode="decimal" className={`${INPUT} max-w-20 py-0.5 text-xs`} />
                              </label>
                            ))}
                          </div>
                          {picked ? (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-primary/40 bg-primary/10 px-2 py-1 text-[11px] leading-snug text-stone-300">
                              <span><b className="text-primary">{picks.length} tile{picks.length === 1 ? "" : "s"} picked</b> ({[...picks].sort((a, b) => a - b).map((t) => `#${t + 1}`).join(" ")}). They get SOL every round, SOLO or SPLIT as the round decides.</span>
                              <button type="button" disabled={autoOn} onClick={() => setPicks([])} className="ml-auto text-primary underline-offset-2 hover:underline disabled:opacity-40">Clear</button>
                            </div>
                          ) : (
                            <p className="text-[11px] leading-snug text-stone-500">Up to {SOLO_TILES} solo, {SPLIT_TILES} split, or <b className="text-stone-300">tap tiles on the board</b> to pick your own. Motherlode in ORE, max 0 = no limit.</p>
                          )}
                        </>
                      )}
                    </div>
                    {run && (
                      <div className="grid gap-x-6 gap-y-0.5 rounded-md bg-stone-950/60 p-2 text-xs @min-[600px]:grid-cols-2">
                        {eSplit > 0 ? <SimRow label="Most runs get about" value={<span className="text-sm font-semibold text-amber-300">{fmtEst(run.steady)} ORE</span>} /> : <SimRow label="Chance of a solo (+1 ORE)" value={<span className="text-sm font-semibold text-amber-300">{fmtOdds(run.soloChance)}</span>} />}
                        {eSplit > 0 && eSolo > 0 && <SimRow label="Chance of a solo (+1 ORE)" value={fmtOdds(run.soloChance)} />}
                        <SimRow label={`Motherlodes (avg ${Math.round(run.motherlodeSize)} ORE)`} value={fmtMotherlode(run, "ORE")} />
                        <SimRow label="Average, counting rare big wins" value={`${fmtEst(run.average)} ORE`} />
                        {price && (() => {
                          // the run ends when its SOL is used up: what it costs is the rounds × what a round uses
                          const spent = (run.rounds * run.costPerRound) / 1e9;
                          const usual = run.steady * REFINE * price.sol - spent, avg = run.average * REFINE * price.sol - spent;
                          const sg = (n: number) => `${n >= 0 ? "+" : "−"}${fmtEst(Math.abs(n))} SOL`;
                          return (
                            <div className="my-1 rounded border border-stone-700 px-2 py-1 @min-[600px]:col-span-2">
                              <SimRow label="In SOL, at today's ORE price" value={<span className="text-sm font-semibold"><span className={usual >= 0 ? "text-emerald-300" : "text-red-300"}>{sg(usual)}</span> <span className="text-stone-500">most runs</span> · <span className={avg >= 0 ? "text-emerald-300" : "text-red-300"}>{sg(avg)}</span> <span className="text-stone-500">average</span></span>} />
                              <p className="text-[10px] leading-snug text-stone-500" title="Buying ORE straight away has no mining cost.">ORE after the 10% claim fee × {fmtEst(price.sol)} SOL, minus the ~{fmtEst(spent)} SOL the run uses up.</p>
                            </div>
                          );
                        })()}
                        <SimRow label="Mining time" value={`~${simTime(run.seconds)} · ${fmtEst(run.rounds)} rounds`} />
                        {(aMin > 0 || aMax < NO_MOTHERLODE_LIMIT) && <SimRow label="With Motherlode waits" value={run.secondsWithWaits < 31_536_000 ? `~${simTime(run.secondsWithWaits)}` : "over a year"} />}
                        <SimRow label="SOL deployed per round" value={`${fsol(run.stakePerRound / 1e9)} SOL`} />
                        <SimRow label="Cost per round" value={`~${fmtEst(run.costPerRound / 1e9)} SOL`} />
                        <SimRow label={`Dojo fee ${DOJO_FEE_BPS / 100}% (real mode only)`} value={`${fsol((budget * DOJO_FEE_BPS) / 10_000)} SOL`} />
                      </div>
                    )}
                    {!runsNow && !autoOn && (
                      <div className="space-y-1.5 rounded-md border border-amber-600/60 bg-amber-950/30 p-2 text-xs text-amber-200">
                        <p><b>This plan won&apos;t mine right now.</b> The Motherlode is {fmt(mlOre, 0)} ORE, {mlOre > aMax ? `above this plan's limit of ${aMax}` : `below this plan's start of ${aMin}`}, so Start would wait{mlOre > aMax ? " until it's won, which can take hours" : " until it grows"}.</p>
                        {autoMode !== "nonstop" && <button type="button" onClick={() => setAutoMode("nonstop")} className="rounded-md bg-primary px-2.5 py-1 font-semibold text-primary-foreground hover:brightness-110">Switch to Nonstop and mine every round</button>}
                      </div>
                    )}
                    {!runsNow && autoOn && <p className="text-xs text-amber-300">Waiting: the Motherlode is {fmt(mlOre, 0)} ORE, outside this plan&apos;s range. Skipped rounds cost nothing.</p>}
                    {autoOn && <p className="text-xs text-stone-300">Used so far: <b className="tabular-nums text-stone-100">{fsol(autoUsed)}</b> of {fmt(budget, 4)} SOL</p>}
                    <div className={`p-1`}>
                      <button
                        onClick={() => (autoOn ? (setAutoOn(false), say("Auto-mine stopped.")) : startAuto())}
                        className={`w-full rounded-lg px-4 py-2.5 text-sm font-semibold transition ${autoOn ? "border border-stone-600 text-stone-200 hover:bg-stone-800" : "bg-primary text-primary-foreground hover:brightness-110"}`}
                      >
                        {autoOn ? "Stop auto-mine" : "Start auto-mine"}
                      </button>
                      <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                        <a href={realHref} title="Opens the real miner with these settings filled in. You still check and sign there." className="text-xs font-semibold text-primary underline-offset-2 hover:underline">Use these settings for real →</a>
                        <span className="text-[11px] text-stone-500">Paper results only, not financial advice. Real mining can lose SOL.</span>
                      </div>
                    </div>
                    {msg && !lastRow && <p className={`text-xs ${tone(msg.tone)}`} aria-live="polite">{msg.text}</p>}
                    {lastRow && last && (
                      <div key={lastRow.id} className={`sim-pop space-y-1 rounded-lg border p-2.5 text-xs leading-snug ${lastRow.ore > 0 ? "border-amber-400/70 bg-amber-500/10" : "border-stone-700 bg-stone-950/60"}`} aria-live="polite">
                        {lastRow.ore > 0 && <div className="text-sm font-bold text-amber-300">🎉 Your tile won! +{fmt(lastRow.ore, 6)} ORE</div>}
                        <div className="text-stone-200">
                          <b>Round {Number(lastRow.id).toLocaleString("en-US")}:</b> tile #{last.w + 1} won ({last.split ? "split" : "solo"}).
                          You put in {fsol(lastRow.dep)} SOL → got back <b className="text-emerald-300">{fsol(lastRow.back)} SOL</b> and <b className="text-amber-300">{lastRow.ore > 0 ? fmt(lastRow.ore, 6) : "0"} ORE</b>.
                          Net: <b className={lastRow.net >= 0 ? "text-emerald-300" : "text-red-300"}>{signed(lastRow.net, 6)} SOL</b>{lastRow.ore > 0 ? " + the ORE" : ""}.
                        </div>
                        {lastRow.type.startsWith("solo (not you)") && <div className="text-stone-400">You were on the winning tile, but it was a solo tile and the draw picked another miner. Your SOL still came back at 99% there.</div>}
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          <button type="button" onClick={() => setTab("ff")} className="text-primary underline-offset-2 hover:underline">Test this plan over 1,000s of rounds →</button>
                          {!player && <button type="button" onClick={() => setTab("board")} className="text-primary underline-offset-2 hover:underline">Want to be on the rankings? Pick a name →</button>}
                        </div>
                      </div>
                    )}
                  </div>

    </>
  );

  return (
    <>
      <StoreNav />
      <main className="mine-cave sim-gold min-h-[calc(100dvh-66px)] overflow-x-hidden px-4 py-4 sm:px-5 lg:py-3">
        <div className="mx-auto max-w-[1600px] space-y-3">
          {/* the four buttons, big and across the top (owner 11-16: Missions removed); the Practice mode intro sits on /mine */}
          <h1 className="sr-only">Practice mode: learn ORE mining on the real board with pretend SOL</h1>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <button type="button" aria-pressed={lesson !== null} onClick={() => { if (lesson !== null) return endLesson(); setTab("live"); setLessonTap(null); setLesson(0); }} className={`inline-flex items-center justify-center gap-2 rounded-lg border px-2 py-2 text-sm font-semibold transition-colors ${lesson !== null ? BTN_ON : BTN_OFF}`}>
              <BookOpen className="size-4" /> How ORE works
            </button>
            {/* MINE = the simulator itself: lit only when you're in it (not while How ORE works is on) */}
            <button type="button" role="tab" aria-selected={tab === "live" && lesson === null} onClick={() => { setTab("live"); if (lesson !== null) endLesson(); }}
              className={`inline-flex items-center justify-center gap-2 rounded-lg border px-2 py-2 text-sm font-semibold transition-colors ${tab === "live" && lesson === null ? BTN_ON : BTN_OFF}`}>
              ⛏️ MINE <span className="rounded bg-primary/20 px-1 py-0.5 text-[9px] font-bold tracking-widest text-primary"><span className="sm:hidden">SIM</span><span className="hidden sm:inline">SIMULATOR</span></span>
            </button>
            {([["ff", "Test a plan", FastForward], ["board", "Rankings", Trophy]] as const).map(([k, l, Icon]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`inline-flex items-center justify-center gap-2 rounded-lg border px-2 py-2 text-sm font-semibold transition-colors ${tab === k ? BTN_ON : BTN_OFF}`}>
                <Icon className="size-4" /> {l}
              </button>
            ))}
          </div>
          {error && <div className="rounded-md border border-amber-700/40 bg-amber-950/20 p-2 text-xs text-amber-300">RPC issue: {error}. Retrying…</div>}

          {tab === "live" && (
            // Owner 11-15: the lesson never covers the tiles. Lesson ON = the lesson in the left column, the grid right.
            // Lesson OFF (turned off any time) = "How do you want to mine?" left, the grid right. Phone: stacked, the grid below.
            <div className={`flex min-w-0 flex-col gap-3 lg:grid lg:items-start lg:gap-5 lg:grid-cols-[minmax(320px,1fr)_auto] lg:justify-center`}>
              <div className={`order-2 min-w-0 space-y-1.5 lg:order-none lg:row-start-1 lg:min-w-[300px] lg:col-start-2 lg:w-[min(calc(100vw-520px),calc(100dvh-232px))]`}>
                {/* the round clock, above the board (owner 11-16: not over the tiles) */}
                <div className="space-y-1 rounded-lg border border-stone-800 bg-stone-950/60 px-3 py-1.5" aria-live="polite">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <span className="text-[11px] uppercase tracking-widest text-stone-500">Round {rid ? Number(rid).toLocaleString("en-US") : "—"}</span>
                    <span className="text-sm font-semibold tabular-nums">
                      {shownWin ? (
                        <span className="text-amber-300">Tile {shownWin.w + 1} won · {shownWin.split ? `split by ${shownWin.miners} miner${shownWin.miners === 1 ? "" : "s"}` : "solo"}</span>
                      ) : phase === "mining" && secondsLeft > 0 ? (
                        <span className="text-stone-100"><b className="text-lg text-primary">{secondsLeft}s</b> left to put SOL on tiles</span>
                      ) : phase === "resolving" || phase === "mining" ? (
                        <span className="text-amber-200">Drawing the winner{waitLeft > 0 ? <> · <b className="text-lg">{waitLeft}s</b></> : "…"}</span>
                      ) : phase === "starting" ? (
                        <span className="text-stone-300">Next round starting…</span>
                      ) : (
                        <span className="text-stone-500">Loading the board…</span>
                      )}
                    </span>
                  </div>
                  <div className="h-1 overflow-hidden rounded-full bg-stone-800" aria-hidden>
                    <div className={`h-full rounded-full transition-[width] duration-1000 ease-linear ${phase === "mining" && secondsLeft > 0 ? "bg-primary" : "bg-amber-300/60"}`}
                      style={{ width: `${phase === "mining" && secondsLeft > 0 ? Math.min(100, (secondsLeft / 65) * 100) : phase === "resolving" && waitLeft > 0 ? Math.min(100, (waitLeft / 13) * 100) : 0}%` }} />
                  </div>
                </div>
                {/* owner 11-15: the live numbers are "so far": most SOL lands in the last seconds */}
                <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-[11px] leading-snug text-stone-400 lg:flex-nowrap lg:overflow-hidden lg:whitespace-nowrap">
                  <span className="lg:truncate" title="Most SOL arrives in the last seconds.">SOL on each tile <b className="text-stone-200">so far</b>, most lands late</span>
                  {typ ? <span>Tiles close ~<b className="text-stone-200">{sol4(typ)} SOL</b></span> : null}
                </p>
                <div ref={gridRef} className="mine-frame relative">
                  <TileGrid d={d} miners={round?.miners} picks={lesson === null && autoMode === "custom" ? picks : []} tappable={tapOk} staked={mineNow?.t} win={gridWin} onToggle={onTile} hideNums={lesson === 0 /* step 1 "Board": no SOL/miners on the tiles; from step 2 "The numbers" on they show (owner 11-15) */} focus={step?.focus} solo={solo} tags={!(lesson !== null && lesson < 4)} winTag={step?.win ? "if it wins" : undefined} />
                  <button
                    type="button"
                    onClick={() => setBig(true)}
                    className="absolute top-1.5 right-1.5 z-20 inline-flex items-center gap-1 rounded-md border border-stone-600 bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:border-primary hover:text-primary"
                  >
                    <Maximize2 className="size-3" /> Enlarge
                  </button>
                </div>
                {/* legend for the tile marks */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-400 lg:flex-nowrap lg:overflow-hidden lg:whitespace-nowrap">
                  <span className="inline-flex items-center gap-1"><b className="text-stone-200">193 ⛏️</b> miners</span>
                  <span className="inline-flex items-center gap-1"><b className="inline-flex items-center gap-0.5 text-stone-200"><SolIcon className="size-2.5" />0.52</b> SOL on it</span>
                  <span className="inline-flex items-center gap-1"><TileTag kind="solo" /> one miner gets the ORE</span>
                  <span className="inline-flex items-center gap-1"><TileTag kind="split" /> shared by SOL</span>
                </div>

              </div>

              {step && lesson !== null ? (
                // the lesson: ONE column left of the grid (owner 11-15). The numbers 1–7 are a filter: tap one, its page shows below.
                <div className="order-1 mx-auto w-full min-w-0 max-w-3xl space-y-3 lg:order-none lg:col-start-1 lg:row-start-1" role="region" aria-label="Quick lesson">
                  <p className="text-xs leading-relaxed text-stone-400">
                    <strong className="text-stone-200">How it works:</strong>{" "}every 77 seconds, one of the 25 tiles wins. Put SOL on tiles: it comes back less fees (99% on the winning
                    tile, 89.1% on the others), and the winning tile&apos;s miners get the round&apos;s ORE.
                  </p>
                  <div className={`${PANEL} space-y-3`}>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-stone-400">
                      <span className="font-semibold uppercase tracking-wide text-stone-300">Quick lesson</span>
                      <span>Tap a step to jump</span>
                    </div>
                    <div className="flex justify-between gap-0.5" role="tablist" aria-label="Lesson steps">
                      {Array.from({ length: LESSON_STEPS }, (_, i) => (
                        <button
                          key={i}
                          type="button"
                          role="tab"
                          aria-selected={lesson === i}
                          title={`${i + 1}. ${lessonStep(i, lctx).h}`}
                          aria-label={`Step ${i + 1}: ${lessonStep(i, lctx).h}`}
                          onClick={() => setLesson(i)}
                          className={`grid size-7 shrink-0 place-items-center rounded-full border text-xs font-bold sm:size-8 transition-colors ${lesson === i ? "border-primary bg-primary/15 text-primary" : i < lesson ? "border-stone-700 bg-stone-800/60 text-stone-300 hover:border-primary/60" : "border-stone-700 text-stone-400 hover:border-primary/60 hover:text-stone-200"}`}
                        >
                          {i < lesson || (i === lesson && i === LESSON_8BALL) || (i === LESSON_QUIZ && !!quizBonus) ? <span className="text-base leading-none">{LESSON_EMOJI[i]}</span> : i + 1}
                        </button>
                      ))}
                    </div>
                    <div className="space-y-2 rounded-lg border border-primary/40 bg-stone-950/70 p-3">
                      <div className="text-lg font-bold text-primary [font-family:Cinzel,serif]">{step.h}</div>
                      <p className="text-sm leading-relaxed text-stone-200" aria-live="polite">{step.body}</p>
                      {step.tip && <p className="rounded-md border-l-2 border-primary bg-stone-800/50 px-2 py-1.5 text-xs leading-snug text-stone-200">{step.tip}</p>}
                      {lesson === LESSON_QUIZ && (
                        <div className="space-y-3 pt-1">
                          {QUIZ.map((q, qi) => (
                            <div key={qi} className="space-y-1.5">
                              <p className="text-sm font-semibold text-stone-100">{qi + 1}. {q.q}</p>
                              <div className="flex flex-wrap gap-1.5">
                                {q.a.map((a, ai) => {
                                  const picked = quiz[qi] === ai, right = ai === q.ok;
                                  return (
                                    <button key={ai} type="button" aria-pressed={picked} onClick={() => answer(qi, ai)}
                                      className={`${BTN} ${picked ? (right ? "border-emerald-400 bg-emerald-500/15 text-emerald-200" : "border-red-400 bg-red-500/15 text-red-200") : BTN_OFF}`}>
                                      {a}
                                    </button>
                                  );
                                })}
                              </div>
                              {quiz[qi] !== null && (
                                <p className={`text-xs leading-snug ${quiz[qi] === q.ok ? "text-emerald-300" : "text-amber-300"}`} aria-live="polite">
                                  {quiz[qi] === q.ok ? "Right. " : "Not quite, try again. "}{q.why}
                                </p>
                              )}
                            </div>
                          ))}
                          {quizBonus && (
                            <p className="sim-pop rounded-md border border-emerald-500/50 bg-emerald-500/10 px-2 py-1.5 text-sm text-emerald-200">
                              ✅ All right! {quizBonus === "given" ? `+${QUIZ_BONUS} pretend SOL added to your wallet.` : quizBonus === "board" ? "(No bonus on the rankings wallet, so it's fair for everyone.)" : "(The bonus comes only once.)"}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button type="button" disabled={lesson === 0} onClick={() => setLesson((n) => Math.max(0, (n ?? 0) - 1))} className={`${BTN} ${BTN_OFF} disabled:opacity-40`}>← Back</button>
                      <button type="button" onClick={() => (lesson >= LESSON_STEPS - 1 ? endLesson() : setLesson(lesson + 1))} className="rounded-md bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground hover:brightness-110">
                        {lesson >= LESSON_STEPS - 1 ? "Start mining →" : "Next →"}
                      </button>
                      <button type="button" onClick={endLesson} className="ml-auto inline-flex items-center gap-1 text-[11px] text-stone-400 underline-offset-2 hover:text-primary hover:underline">
                        <X className="size-3" /> Turn off the lesson
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="order-1 mx-auto w-full min-w-0 max-w-3xl space-y-3 lg:order-none lg:col-start-1 lg:row-start-1 lg:max-h-[calc(100dvh-140px)] lg:overflow-y-auto">
                  {AUTO_PANEL}
                </div>
              )}
            </div>
          )}

          {tab === "rounds" && (
            <div className="space-y-3">
              {last && (
                <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] lg:items-start">
                  <LastRound r={last} />
                  <WhatIf key={last.id} r={last} />
                </div>
              )}
              <History rows={wallet.hist} series={wallet.series} />
            </div>
          )}

          {big && (
            // above the store menu (its own z-index is high), and sized to the whole screen less the line above it and the frame
            <div className="fixed inset-0 z-[2147483000] flex items-center justify-center bg-black/90 p-3" onClick={() => setBig(false)} role="dialog" aria-label="The grid, enlarged">
              <div className="w-[min(94vw,calc(100dvh-110px))] space-y-2" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between gap-2 text-xs text-stone-300">
                  <span>Round {rid ? Number(rid).toLocaleString("en-US") : "—"} · {timeText}</span>
                  <button type="button" onClick={() => setBig(false)} className="inline-flex items-center gap-1 rounded-md border border-stone-600 px-2 py-1 font-semibold hover:border-primary hover:text-primary">
                    <X className="size-3.5" /> Close
                  </button>
                </div>
                <div className="mine-frame">
                  <TileGrid d={d} miners={round?.miners} picks={autoMode === "custom" ? picks : []} tappable={tapOk} staked={mineNow?.t} win={shownWin} onToggle={onTile} solo={solo} tags large />
                </div>
              </div>
            </div>
          )}

          {grad && (
            <div className="fixed inset-0 z-[2147483000] flex items-center justify-center bg-black/80 p-4" role="dialog" aria-label="Practice summary">
              <div className="w-full max-w-md space-y-3 rounded-xl border border-primary/60 bg-gradient-to-b from-stone-900 to-stone-950 p-5">
                <div className="text-[11px] font-semibold uppercase tracking-widest text-amber-300">{wallet.rounds} paper rounds done</div>
                <h2 className="text-lg font-semibold text-stone-100">Your practice, in numbers</h2>
                <div className="grid grid-cols-3 gap-2">
                  <Stat label="SOL up / down" value={<span className={wallet.bal + inFlight(wallet.pending) - wallet.start >= 0 ? "text-emerald-300" : "text-red-300"}>{signed(wallet.bal + inFlight(wallet.pending) - wallet.start, 4)}</span>} />
                  <Stat label="ORE mined" value={fmt(wallet.ore, 6)} gold />
                  <Stat label="Rounds won" value={`${wallet.wins} of ${wallet.rounds}`} />
                </div>
                <p className="text-xs leading-relaxed text-stone-400">Most rounds lose a little, and ORE comes in when one of your tiles wins. Real mining works the same way. Real mining can lose SOL.</p>
                <p className="text-[11px] text-stone-500">Settings: {planText}</p>
                <div className="flex flex-wrap gap-2">
                  <a href={realHref} onClick={markGrad} className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:brightness-110">Mine for real with these settings →</a>
                  <button type="button" onClick={() => { markGrad(); setGrad(false); }} className="rounded-lg border border-stone-600 px-3 py-2 text-sm text-stone-200 hover:bg-stone-800">Keep practicing</button>
                </div>
              </div>
            </div>
          )}

          {tab === "ff" && <FastForwardPanel last={last} d={d} mlOre={mlOre} price={price?.sol ?? null} slotMs={slotMs} defaults={{ per: aPer, s: aSolo, p: aSplit, min: aMin, max: aMax === NO_MOTHERLODE_LIMIT ? 0 : aMax }} />}

          {tab === "board" && (
            <BoardPanel
              player={player}
              me={me}
              rid={rid}
              onJoined={(p) => {
                try { localStorage.setItem(ID_KEY, JSON.stringify(p)); } catch {}
                setPlayer(p);
              }}
              onLeave={() => {
                try { localStorage.removeItem(ID_KEY); } catch {}
                setPlayer(null);
                setMe(null);
                setAutoOn(false);
              }}
            />
          )}

          {tab !== "live" && <p className="pt-2 text-center text-[11px] text-stone-500">Paper results only, not financial advice. Real mining can lose SOL.</p>}

        </div>
      </main>
    </>
  );
}

/** The 25 tiles: real SOL and miners on each, click to pick; your paper stake marked. Pickaxes on every tile (owner 11-15);
 *  for 5 seconds after a round ends its winning tile shows one big diamond for a solo, or one small diamond per miner who
 *  shared a split (one line of text, so ~150 diamonds cost nothing). */
type Win = { w: number; split: boolean; miners: number } | null;
/** The little mark on a tile: solo (one miner takes the ORE) or split (shared by SOL). Same look in the legend. */
function TileTag({ kind, large, text }: { kind: "solo" | "split" | "winner"; large?: boolean; text?: string }) {
  const look = kind === "solo" ? "bg-sky-400/90 text-stone-950" : kind === "split" ? "bg-stone-200/80 text-stone-900" : "bg-amber-400 text-stone-950";
  return <span className={`rounded px-0.5 font-bold uppercase leading-tight tracking-wide ${large ? "text-[9px] sm:text-[11px]" : "text-[7px] lg:text-[9px]"} ${look}`}>{text ?? (kind === "winner" ? "last winner" : kind)}</span>;
}
function TileGrid({ d, miners, picks, staked, win, onToggle, large, focus, hideNums, solo, winTag, tags, tappable }: {
  d: number[]; miners?: number[]; picks: number[]; staked?: Record<number, number>; win: Win; onToggle: (i: number) => void; large?: boolean;
  focus?: number[] | null; hideNums?: boolean; solo?: boolean[]; winTag?: string; tags?: boolean; tappable?: boolean;
}) {
  const txt = large ? "text-[11px] sm:text-sm" : "text-[9px] lg:text-xs";
  return (
    <div className={`mine-shaft grid grid-cols-5 ${large ? "gap-1.5 sm:gap-2" : "gap-1"}`}>
      {Array.from({ length: SQUARES }, (_, i) => {
        const picked = picks.includes(i), won = win?.w === i;
        return (
          <button
            key={i}
            type="button"
            onClick={() => onToggle(i)}
            tabIndex={tappable ? 0 : -1}
            aria-disabled={!tappable}
            aria-pressed={picked}
            title={hideNums ? `Tile #${i + 1}` : `Tile #${i + 1}${solo ? (solo[i] ? " (solo)" : " (split)") : ""}: ${d[i].toFixed(3)} SOL so far · ${miners?.[i] ?? 0} miners`}
            aria-label={`Tile ${i + 1}${won ? `, ${winTag ?? "last winner"}` : ""}${solo ? (solo[i] ? ", solo" : ", split") : ""}${hideNums ? "" : `, ${d[i].toFixed(2)} SOL so far, ${miners?.[i] ?? 0} miners`}`}
            className={`relative flex aspect-square items-center justify-center overflow-hidden rounded-md ring-1 transition-all ${tappable ? "cursor-pointer " : "cursor-default "}${
              focus && !focus.includes(i) ? "opacity-35 " : ""}${focus?.includes(i) && !won ? "z-10 ring-2 ring-primary shadow-[0_0_14px_color-mix(in_srgb,var(--primary)_55%,transparent)] " : ""}${
              won ? "z-10 bg-amber-950/60 ring-2 ring-amber-400 shadow-[0_0_14px_rgba(251,191,36,0.5)]" : picked ? "bg-stone-900 ring-2 ring-primary shadow-[inset_0_0_0_999px_color-mix(in_srgb,var(--primary)_20%,transparent)]" : "bg-stone-900 ring-stone-800 hover:bg-stone-800"
            }`}
          >
            {won && !win.split ? (
              <span className={`${large ? "text-5xl" : "text-3xl"} leading-none drop-shadow-[0_0_8px_rgba(125,211,252,0.7)]`} aria-hidden>💎</span>
            ) : won ? (
              <span
                className={`absolute inset-x-0.5 top-3 bottom-4 overflow-hidden text-center break-all ${large ? "text-[11px] leading-[12px]" : "text-[7px] leading-[8px]"}`}
                aria-hidden
              >
                {"💎".repeat(Math.max(1, Math.min(win.miners, 400)))}
              </span>
            ) : (
              // owner 11-16: the miners count + pickaxe in the middle of the tile; SOLO/SPLIT sits bottom right
              hideNums ? (
                <span className="leading-none opacity-40 grayscale" aria-hidden>⛏️</span>
              ) : (
                <span className={`flex items-center gap-0.5 font-semibold tabular-nums text-stone-200 ${large ? "text-xl sm:text-2xl" : "text-[clamp(.7rem,1.3vw,1rem)]"} leading-none`} aria-hidden>
                  {miners?.[i] ?? 0}<span className={`inline-flex ${picked ? "" : "opacity-60 grayscale"}`}>⛏️</span>
                </span>
              )
            )}
            {staked?.[i] ? <span className="absolute top-0.5 right-0.5 rounded bg-primary px-0.5 text-[8px] font-bold text-primary-foreground">yours</span> : null}
            {won ? <span className="absolute top-0.5 left-0.5 z-10"><TileTag kind="winner" large={large} text={winTag} /></span> : null}
            {!hideNums && <span className={`absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/85 to-transparent px-0.5 pt-2.5 pb-0.5 font-medium text-white ${txt}`}>
              <span className="inline-flex items-center gap-0.5 tabular-nums"><SolIcon className={large ? "size-3 sm:size-3.5" : "size-2 lg:size-3"} />{d[i].toFixed(2)}</span>
              {solo && tags ? <span className="opacity-90"><TileTag kind={solo[i] ? "solo" : "split"} large={large} /></span> : null}
            </span>}
          </button>
        );
      })}
    </div>
  );
}

function Stat({ label, value, sub, gold }: { label: string; value: React.ReactNode; sub?: string; gold?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg border border-stone-800 bg-stone-900/40 px-2 py-1.5">
      <div className="text-[10px] uppercase tracking-wide text-stone-500">{label}</div>
      <div className={`truncate text-sm font-semibold tabular-nums ${gold ? "text-amber-300" : "text-stone-100"}`}>{value}</div>
      {sub ? <div className="text-[10px] leading-snug text-stone-500">{sub}</div> : null}
    </div>
  );
}


function LastRound({ r }: { r: FinalRound }) {
  return (
    <p className="rounded-lg border border-stone-800 bg-stone-900/40 p-2.5 text-xs leading-relaxed text-stone-300">
      <strong className="text-stone-200">Last round:</strong> tile <strong className="text-amber-300">#{r.w + 1}</strong> won ({r.split ? "a split tile" : "a solo tile"}). Its {r.miners[r.w]} miners got 99% of their SOL back, and{" "}
      {r.split ? <>shared the 1 ORE by SOL (<span className="text-primary">split</span>)</> : <>one of them, picked at random by SOL, got the whole 1 ORE (<span className="text-primary">solo</span>)</>}. The other 24 tiles got 89.1% back.
      {r.ml > 0 && <strong className="text-amber-300"> Motherlode hit: {fmt(r.ml, 2)} ORE!</strong>}
    </p>
  );
}

/** What-if (owner 11-15, idea 7; made simpler after "confusing a bit"): replay the last round with your own SOL, on the winning
 *  tile or on a losing one, using the sim's own settle maths (real ORE rules: SOL comes back less fees, the winner's miners get the ORE). */
function WhatIf({ r }: { r: FinalRound }) {
  const [k, setK] = useState(1); // thousandths of a SOL
  const [onWin, setOnWin] = useState(true);
  const a = k / 1000;
  const p = payout(r.d, r.w, a), base = payout(r.d, r.w, 0.001);
  const back = solBack(a, onWin ? a : 0), net = back - a;
  const tab = (on: boolean, label: string) => (
    <button type="button" aria-pressed={onWin === on} onClick={() => setOnWin(on)} className={`rounded-md border px-2 py-1 text-xs font-semibold ${onWin === on ? "border-primary bg-primary/10 text-primary" : "border-stone-700 text-stone-300 hover:bg-stone-800"}`}>{label}</button>
  );
  return (
    <div className="space-y-2 rounded-lg border border-stone-800 bg-stone-900/40 p-3 text-xs">
      <div className="text-sm font-semibold text-stone-200">What if you had mined that round?</div>
      <div className="flex flex-wrap gap-1.5">{tab(true, `On the winning tile (#${r.w + 1})`)}{tab(false, "On a losing tile")}</div>
      <label className="block text-stone-300">
        Your SOL on it: <b className="tabular-nums text-stone-100">{fmt(a, 3)}</b>
        <input type="range" min={1} max={100} value={k} onChange={(e) => setK(Number(e.target.value))} className="mt-1 w-full accent-[var(--primary)]" />
      </label>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-md bg-stone-950/60 p-2"><div className="text-[10px] uppercase tracking-wide text-stone-500">SOL back</div><div className="text-sm tabular-nums text-stone-100">{fmt(back, 5)}</div></div>
        <div className="rounded-md bg-stone-950/60 p-2"><div className="text-[10px] uppercase tracking-wide text-stone-500">Up / down</div><div className={`text-sm tabular-nums ${net >= 0 ? "text-emerald-300" : "text-red-300"}`}>{signed(net, 5)}</div></div>
        <div className="rounded-md bg-stone-950/60 p-2"><div className="text-[10px] uppercase tracking-wide text-stone-500">ORE</div><div className="text-sm tabular-nums text-amber-300">{!onWin ? "0" : r.split ? fmt(p.share, 6) : `${pct2(p.share)} chance of 1`}</div></div>
      </div>
      <p className="leading-snug text-primary">
        {!onWin
          ? "A losing tile still gets 89.1% of its SOL back, but no ORE. That 10.9% is what a round costs."
          : k > 1
            ? `${k}× the SOL gave ${(p.share / base.share).toFixed(1)}× the ${r.split ? "ORE" : "chance at the ORE"}, because the other ${r.miners[r.w]} miners on that tile keep their part. The SOL still comes back 99%.`
            : `The winning tile pays back 99% of the SOL and ${r.split ? "shares the ORE by SOL" : "gives the whole ORE to one miner, picked by SOL"}. Drag right to put more on it.`}
      </p>
    </div>
  );
}

function History({ rows, series }: { rows: HistRow[]; series: number[] }) {
  const won = rows.filter((r) => !/not you/.test(r.type)).length, ore = rows.reduce((a, r) => a + r.ore, 0);
  const s = series.slice(-300);
  const lo = Math.min(...s), hi = Math.max(...s), span = hi - lo || 1;
  const pts = s.length > 2 ? s.map((v, i) => `${(i / (s.length - 1)) * 600},${86 - ((v - lo) / span) * 80}`).join(" ") : "";
  return (
    <div className="order-4 min-w-0 space-y-2 lg:col-span-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-stone-200">Your paper rounds</h2>
        {rows.length > 0 && <span className="text-[11px] text-stone-400">{rows.length} round{rows.length === 1 ? "" : "s"} · on the winning tile {won} ({pct(won / rows.length)}) · {fmt(ore, 6)} ORE</span>}
      </div>
      {pts && (
        <svg viewBox="0 0 600 90" preserveAspectRatio="none" className="h-20 w-full rounded-lg border border-stone-800 bg-stone-950/50" aria-label="Your paper SOL after each round">
          <polyline points={pts} fill="none" stroke="#fbbf24" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      <div className="max-h-72 overflow-auto rounded-lg border border-stone-800">
        <table className="w-full min-w-[560px] text-xs tabular-nums">
          <thead className="sticky top-0 bg-stone-900 text-[10px] uppercase tracking-wide text-stone-500">
            <tr>{["Round", "Winner", "Tiles", "Put in", "SOL back", "ORE", "Type", "Net"].map((h, i) => <th key={h} className={`px-2 py-1.5 ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {!rows.length ? (
              <tr><td colSpan={8} className="px-2 py-4 text-center text-stone-500">Pick tiles and press Mine. Results land here when the real round ends.</td></tr>
            ) : rows.slice(0, 100).map((r) => (
              <tr key={r.id} className="border-t border-stone-800/70">
                <td className="px-2 py-1 text-left">{r.id}</td>
                <td className="px-2 py-1 text-right">#{r.w + 1}</td>
                <td className="px-2 py-1 text-right">{r.n}</td>
                <td className="px-2 py-1 text-right">{fmt(r.dep, 6)}</td>
                <td className="px-2 py-1 text-right">{fmt(r.back, 6)}</td>
                <td className={`px-2 py-1 text-right ${r.ore > 0 ? "text-amber-300" : ""}`}>{r.ore > 0 ? fmt(r.ore, 6) : "0"}</td>
                <td className="px-2 py-1 text-right">{r.type}</td>
                <td className={`px-2 py-1 text-right ${r.net >= 0 ? "text-emerald-300" : "text-red-300"}`}>{signed(r.net, 6)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const FF_TRIES = 1000;
/** one plain line per plan, for people new to ORE (owner 11-16) */
const PLAIN: Record<Strategy, string> = {
  steady: "Mines all 25 tiles every round for small, regular amounts of ORE. Waits while the Motherlode (a bonus pot that builds up) is above 140 ORE.",
  split: "Only the 15 SPLIT tiles: when one wins, everyone on it shares the ORE. Steadier and smaller. Waits while the Motherlode is above 140.",
  solo: "Only the 10 SOLO tiles: when one wins, one miner on it gets the whole 1 ORE. Rarer but bigger. Waits while the Motherlode is above 60.",
  motherlode: "All 25 tiles, but only while the Motherlode bonus pot is 100 ORE or more. Can wait a long time before it starts.",
  nonstop: "All 25 tiles, every round, no waiting.",
};
function FastForwardPanel({ last, d, mlOre, price, slotMs, defaults }: { last: FinalRound | null; d: number[]; mlOre: number; price: number | null; slotMs: number; defaults: { per: number; s: number; p: number; min: number; max: number } }) {
  const [solStr, setSol] = useState("1");
  const [perStr, setPer] = useState(String(defaults.per));
  const [soloStr, setSolo] = useState(String(defaults.s));
  const [splitStr, setSplit] = useState(String(defaults.p));
  const [minStr, setMin] = useState(String(defaults.min));
  const [maxStr, setMax] = useState(String(defaults.max));
  // owner 11-16: the run length comes from your inputs (SOL ÷ what a round uses); the test quietly repeats it 1,000 times
  const runs = FF_TRIES;
  const [res, setRes] = useState<FFResult | null>(null);
  const [note, setNote] = useState("");
  const [working, setWorking] = useState(false);
  // the board each run copies: the last finished round, else the live one, else a typical 12 SOL board
  const tpl = last?.d.some((x) => x > 0) ? last.d : d.reduce((a, c) => a + c, 0) > 1 ? d : Array(25).fill(0.48);
  const tot = tpl.reduce((a, c) => a + c, 0);
  const go = () => {
    const o = { sol: num(solStr), per: num(perStr), s: Math.max(0, Math.min(SOLO_TILES, Math.round(num(soloStr)))), p: Math.max(0, Math.min(SPLIT_TILES, Math.round(num(splitStr)))), min: num(minStr), max: num(maxStr), ml0: mlOre, tpl };
    if (o.sol <= 0 || o.per <= 0) return setNote("Enter SOL and SOL per tile.");
    if (o.s + o.p < 1) return setNote("Pick at least one solo or split tile.");
    if (o.min > 0 && o.max > 0 && o.min >= o.max) return setNote("Min Motherlode must be below max.");
    setWorking(true);
    setTimeout(() => {
      const r = fastForward(o, runs, price, slotMs);
      setRes(r);
      setWorking(false);
      setNote(`Played ${runs.toLocaleString("en-US")} times: ${o.sol} SOL at ${o.per} SOL a tile on ${o.s} solo + ${o.p} split tiles. The dashed line is the median. The long tail on the right is solos and Motherlodes: rare, big, and most of what separates a lucky run from an unlucky one.`);
    }, 30);
  };
  const ffTiles = Math.max(0, Math.min(SOLO_TILES, Math.round(num(soloStr)))) + Math.max(0, Math.min(SPLIT_TILES, Math.round(num(splitStr))));
  const ffRounds = num(solStr) > 0 && num(perStr) > 0 && ffTiles > 0 ? estimateRounds(Math.round(num(solStr) * 1e9), Math.round(num(perStr) * 1e9), undefined, ffTiles) : 0;
  const days = (s: number) => (s >= 86400 ? `${fmt(s / 86400, 1)} days` : `${fmt(s / 3600, 1)} h`);
  // owner 11-15: say so when the live Motherlode is outside the plan's range, or every test starts by waiting
  const mn = num(minStr), mx = num(maxStr);
  const mlWait = mx > 0 && mlOre > mx
    ? `The Motherlode is at ${fmt(mlOre, 1)} ORE now, above your max of ${mx}, so this plan waits until it drops.`
    : mn > 0 && mlOre < mn ? `The Motherlode is at ${fmt(mlOre, 1)} ORE now, below your min of ${mn}, so this plan waits until it grows.` : "";
  return (
    <div className="space-y-3">
      <p className="text-xs text-stone-400">
        Your SOL, SOL per tile and tiles set how many rounds it lasts. The test plays that run {FF_TRIES.toLocaleString("en-US")} times on boards shaped like the real one, to show the usual result and the lucky and unlucky ones. Board size: {fmt(tot, 2)} SOL a round (last finished round), each round wobbles ±20%. The Motherlode starts at {fmt(mlOre, 1)} ORE.
      </p>
      <div className={`${PANEL} grid grid-cols-2 gap-2 sm:grid-cols-7`}>
        {([["Paper SOL", solStr, setSol], ["SOL per tile", perStr, setPer], [`Solo tiles (0–${SOLO_TILES})`, soloStr, setSolo], [`Split tiles (0–${SPLIT_TILES})`, splitStr, setSplit], ["Min Motherlode", minStr, setMin], ["Max Motherlode (0 = none)", maxStr, setMax]] as const).map(([l, v, f]) => (
          <label key={l} className="min-w-0 space-y-1 text-[11px] text-stone-400">
            <span className="block truncate">{l}</span>
            <input value={v} onChange={(e) => f(e.target.value)} inputMode="decimal" className={INPUT} />
          </label>
        ))}
        <div className="space-y-1 text-[11px] text-stone-400">
          <span className="block truncate">Rounds (from your inputs)</span>
          <div className={`${INPUT} tabular-nums text-stone-300`} aria-live="polite">{ffRounds ? `~${ffRounds.toLocaleString("en-US")}` : "—"}</div>
        </div>
        <button onClick={go} disabled={working} className="col-span-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:brightness-110 disabled:opacity-60 sm:col-span-7">
          {working ? "Running…" : "Fast-forward"}
        </button>
      </div>
      {mlWait && <p className="rounded-md border border-amber-600/50 bg-amber-950/30 px-2 py-1.5 text-xs text-amber-200">{mlWait}</p>}
      {res && (
        <>
          <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-6">
            <Stat label="Median ORE mined" value={fmt(res.med, 3)} sub={price ? `≈ ${fmt(res.med * REFINE * price, 3)} SOL after claiming` : ""} gold />
            <Stat label="Tries that ended ahead" value={res.ahead == null ? "—" : pct(res.ahead)} sub="ORE valued at today's price" />
            <Stat label="Run length" value={`${res.rounds.toLocaleString("en-US")} rounds`} sub={`${days(res.secs)}${res.idle ? `, including ${res.idle.toLocaleString("en-US")} rounds waiting for the Motherlode to fit your range` : ""}`} />
            <Stat label="Won a solo" value={pct(res.solo)} />
            <Stat label="Caught a Motherlode" value={pct(res.ml)} />
            <Stat label="Worst 10% / best 10% of tries" value={`${fmt(res.p10, 3)} / ${fmt(res.p90, 3)}`} sub="ORE mined" />
          </div>
          <p className="rounded-md bg-stone-950/60 px-2 py-1.5 text-xs text-stone-300">
            <span className="text-stone-500">Cost per ORE: </span><b className="text-stone-100">{res.cost ? `${fmt(res.cost, 3)} SOL` : "—"}</b> (SOL used up ÷ ORE kept after the 10% claim fee, all tries together)
            {price ? <> · <span className="text-stone-500">Buying 1 ORE now: </span><b className="text-stone-100">{fmt(price, 3)} SOL</b></> : null}
          </p>
          <Histogram vals={res.ores} med={res.med} />
        </>
      )}
      {note && <p className="text-[11px] text-stone-400">{note}</p>}
    </div>
  );
}

function Histogram({ vals, med }: { vals: number[]; med: number }) {
  const W = 600, H = 200, bins = 40;
  const hi = vals[Math.floor(vals.length * 0.99)] || vals[vals.length - 1] || 1, step = hi / bins || 1;
  const counts = Array(bins).fill(0);
  vals.forEach((v) => counts[Math.min(bins - 1, Math.floor(v / step))]++);
  const mx = Math.max(...counts), bw = W / bins, mxX = (med / step) * bw;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-48 w-full rounded-lg border border-stone-800 bg-stone-950/50" aria-label="ORE mined per run">
      {counts.map((c, i) => <rect key={i} x={i * bw + 1} y={H - 18 - (c / mx) * (H - 28)} width={bw - 2} height={(c / mx) * (H - 28)} rx="2" fill="#f59e0b" opacity=".8" />)}
      <line x1={mxX} x2={mxX} y1="4" y2={H - 18} stroke="#f5f5f4" strokeWidth="2" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
      <text x="2" y={H - 3} fill="#a8a29e" fontSize="11" fontFamily="ui-monospace,monospace">0</text>
      <text x={W - 2} y={H - 3} fill="#a8a29e" fontSize="11" textAnchor="end" fontFamily="ui-monospace,monospace">{fmt(hi, 2)} ORE (99th pct)</text>
    </svg>
  );
}

function BoardPanel({ player, me, rid, onJoined, onLeave }: { player: Player | null; me: Me | null; rid: string | null; onJoined: (p: Player) => void; onLeave: () => void }) {
  const [data, setData] = useState<Board | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [joining, setJoining] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  useEffect(() => {
    let alive = true;
    simApi<Board>(undefined, "board=1").then((b) => alive && (setData(b), setFailed(false))).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [rid]);
  const join = async () => {
    setErr("");
    setJoining(true);
    try {
      const r = await simApi<{ id: string; secret: string; name: string }>({ action: "join", name: name.trim() });
      onJoined(r);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setJoining(false);
    }
  };
  const minR = data?.minRounds ?? 25;
  const rows = [...(data?.rows ?? []), ...(data?.unranked ?? []).map((r) => ({ ...r, rank: undefined }))];
  return (
    <div className="space-y-3">
      <div className={`${PANEL} space-y-2`}>
        {player ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-stone-300">
              You&apos;re on the board as <strong className="text-amber-300">{player.name}</strong>
              {me ? <> · {me.rounds} settled rounds{me.rounds < (data?.minRounds ?? 25) ? `, ranked from ${data?.minRounds ?? 25}` : ""}</> : null}
            </span>
            {confirmLeave ? (
              <span className="flex items-center gap-2 text-xs text-stone-400">
                This browser forgets the name for good.
                <button className={`${BTN} ${BTN_ON}`} onClick={onLeave}>Forget it</button>
                <button className={`${BTN} ${BTN_OFF}`} onClick={() => setConfirmLeave(false)}>Cancel</button>
              </span>
            ) : (
              <button className={`${BTN} ${BTN_OFF}`} onClick={() => setConfirmLeave(true)}>Use this browser&apos;s wallet instead</button>
            )}
          </div>
        ) : (
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void join(); }}>
            <span className="text-sm text-stone-300">Join the board with a name, no wallet:</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} placeholder="name or @username" className="min-w-0 flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1 text-sm text-stone-100 outline-none focus:border-primary" />
            <button disabled={joining || name.trim().length < 3} className={`${BTN} ${BTN_ON} disabled:opacity-50`}>{joining ? "Joining…" : "Join"}</button>
            <p className="w-full text-[11px] text-stone-500">
              You start with 1 paper SOL on the server; this browser keeps a code so only you can deploy under the name. Every stake is checked against the real round while it&apos;s open and settled on its real result, so scores can&apos;t be typed in.
            </p>
            {err && <p className="w-full text-xs text-red-300">{err}</p>}
          </form>
        )}
      </div>
      <p className="text-xs text-stone-400">
        Ranked by how much ORE each miner gets for the SOL they use up, so small players can top it. Anyone who is up on SOL ranks first. Once you join, every round you mine in Play counts here; you get a rank after {minR} rounds.
      </p>
      {failed && <p className="text-xs text-amber-300">The board couldn&apos;t load right now. It tries again when the next round starts.</p>}
      <div className="overflow-x-auto rounded-lg border border-stone-800">
        <table className="w-full min-w-[640px] text-xs tabular-nums">
          <thead className="bg-stone-900 text-[10px] uppercase tracking-wide text-stone-500">
            <tr>{["#", "Name", "ORE per SOL", "ORE", "SOL used", "Rounds", "Wins", "Solos", "Settings"].map((h, i) => <th key={h} className={`px-2 py-1.5 ${i > 1 && i < 8 ? "text-right" : "text-left"}`}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {!rows.length ? (
              <tr><td colSpan={9} className="px-2 py-4 text-center text-stone-500">{data ? "Nobody has joined yet. Be the first." : "Loading…"}</td></tr>
            ) : rows.map((r) => (
              <tr key={r.name} className={`border-t border-stone-800/70 ${player && r.name === player.name ? "bg-primary/10" : ""} ${r.rank ? "" : "text-stone-400"}`}>
                <td className="px-2 py-1 text-left">{r.rank ?? "—"}</td>
                <td className={`max-w-40 truncate px-2 py-1 text-left font-medium ${r.rank ? "text-stone-200" : "text-stone-300"}`}>{r.name}</td>
                <td className="px-2 py-1 text-right text-amber-300">{!r.rank ? <span className="text-stone-500">warming up {r.rounds}/{minR}</span> : r.used <= 0 ? "ahead on SOL" : r.eff != null ? fmt(r.eff, 3) : "—"}</td>
                <td className="px-2 py-1 text-right">{fmt(r.ore, 4)}</td>
                <td className="px-2 py-1 text-right">{fmt(r.used, 4)}</td>
                <td className="px-2 py-1 text-right">{r.rounds}</td>
                <td className="px-2 py-1 text-right">{r.wins}</td>
                <td className="px-2 py-1 text-right">{r.solos}</td>
                <td className="px-2 py-1 text-left text-stone-400">{setText(r.set)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

"use client";

/** The safe door (owner 11-23, mockup A): bolts round the rim, a dial ring and a handle; inside, the uORE in the vault
 *  and, under it, the rORE shown as ORE (refined ORE comes out whole, no 10% fee). Sizes shrink on phones.
 *  11-24 owner: no handle, no bolts, a plain safe dial (numbers 0-90 and a red pointer).
 *  dialAmount (owner 11-24): the dial's numbers become a uORE scale that fits what the wallet holds (steps of 0.01 up to
 *  1000s) and the dial turns so the red pointer sits on that amount. Left out = the plain 0-90 dial, not turned. */
function dialScale(amount: number) {
  let step = 0.01;
  // smallest 1/2/5 × 10^k step (min 0.01) with the amount inside 0 .. 10 steps
  // owner 11-24: the amount sits at most 3/4 round the dial, so the pointer never lands near 0 again (it read as "0")
  outer: for (let e = -2; e < 9; e++) for (const m of [1, 2, 5]) { step = m * 10 ** e; if (amount <= step * 7.5) break outer; }
  const dec = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const label = (k: number) => { const v = k * step; return v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : `${+v.toFixed(dec)}`; };
  return { labels: Array.from({ length: 10 }, (_, k) => label(k)), turn: -(amount / (step * 10)) * 360 };
}
/** `spin` (owner 11-24): right, left, right, like a safe being opened (the page then opens the Vault). No wallet = no numbers. */
export function VaultDoor({ uOre, oreRefined, dialAmount, spin, paper, width = "min(340px,72vw)", numSize = "clamp(20px,6.5vw,34px)" }: { uOre?: number; oreRefined?: number; dialAmount?: number; spin?: boolean; paper?: boolean; width?: string; numSize?: string }) {
  const dial = dialAmount == null ? { labels: Array.from({ length: 10 }, () => ""), turn: 0 } : dialScale(Math.max(0, dialAmount));
  return (
    <div
      className="relative mx-auto aspect-square rounded-full [container-type:inline-size]"
      style={{
        width,
        background: "radial-gradient(circle at 35% 30%,#3a3634,#1a1817 60%,#0e0d0c)",
        boxShadow: "inset 0 0 0 9px #262321,inset 0 0 0 11px #4a3a1a,inset 0 0 0 22px #1c1a19,0 18px 44px rgba(0,0,0,.6),0 0 0 2px #000",
      }}
    >
      <style>{`@keyframes ddsafe{0%{transform:rotate(0)}30%{transform:rotate(250deg)}60%{transform:rotate(-120deg)}85%{transform:rotate(70deg)}100%{transform:rotate(0)}}`}</style>
      {/* the safe's spin when it is opened (around the turned dial) */}
      <div className="absolute inset-0" style={spin ? { animation: "ddsafe 1.5s cubic-bezier(.45,.05,.35,1) both" } : undefined}>
      {/* the turning dial: ticks + numbers (turned so the pointer reads the vault's uORE) */}
      <div className="absolute inset-0 transition-transform duration-[1400ms] ease-out" style={{ transform: `rotate(${dial.turn}deg)` }}>
      <div className="absolute inset-[6%]">
        {Array.from({ length: 60 }, (_, k) => (
          <span key={k} className="absolute inset-0" style={{ transform: `rotate(${k * 6}deg)` }}>
            <i className={`absolute left-1/2 top-0 w-[2px] -translate-x-1/2 ${k % 5 ? "h-[3%] bg-[#6b5a3a]" : "h-[5%] bg-amber-400/80"}`} />
          </span>
        ))}
      </div>
      
      {/* a safe's combination dial: numbers round the rim and a red pointer at the top (no bolts, no handle) */}
      {dial.labels.map((txt, k) => {
        const a = ((k * 36 - 90) * Math.PI) / 180;
        return (
          <span
            key={k}
            className="absolute font-bold leading-none text-amber-200/80 tabular-nums transition-transform duration-[1400ms] ease-out"
            // owner 11-24: the dial turns, so each number turns back the same amount and always reads upright
            style={{ left: `${50 + 37 * Math.cos(a)}%`, top: `${50 + 37 * Math.sin(a)}%`, fontSize: "max(8px, 4.2cqw)", transform: `translate(-50%,-50%) rotate(${-dial.turn}deg)` }}
          >
            {txt}
          </span>
        );
      })}
      </div>
      </div>
      <span className="absolute left-1/2 top-[-1%] -translate-x-1/2" style={{ width: 0, height: 0, borderLeft: "6px solid transparent", borderRight: "6px solid transparent", borderTop: "10px solid #e23a4f" }} />
      {/* owner 11-25: only the dial ring spins; the knob with VAULT stays still and upright */}
      <div className="absolute inset-[24%] grid place-content-center gap-1 rounded-full border-2 border-red-900/70 text-center" style={{ background: "radial-gradient(circle at 50% 40%,#2b0d10,#120708)" }}>
        {uOre == null ? (
          <div className="leading-none tracking-[0.08em]" style={{ fontSize: numSize, fontFamily: '"DD Display","Archivo",system-ui,sans-serif', background: "linear-gradient(#ffe08a,#e9a82a 55%,#b9781a)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>{paper ? <>PAPER<br />VAULT</> : "VAULT"}{/* owner 12-04: Practice says PAPER VAULT, on two lines */}</div>
        ) : (
          <>
            <div className="text-[9px] font-bold tracking-[0.18em] text-stone-400 uppercase sm:text-[10px]">Vault</div>
            <div className="leading-none tabular-nums text-amber-300" style={{ fontSize: numSize, fontFamily: '"DD Display","Archivo",system-ui,sans-serif' }}>
              {uOre.toFixed(2)}
            </div>
            <div className="text-xs font-semibold text-stone-400 sm:text-sm">uORE</div>
            {oreRefined != null && (
              <div className="mt-1 text-[11px] tabular-nums text-stone-300 sm:text-xs">
                + <span className="font-semibold text-amber-200">{oreRefined.toFixed(4)}</span> ORE
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

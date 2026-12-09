"use client";
import { useEffect, useRef, useState } from "react";
import { OreLogo, ORE_FONT, ORE_FONT_CSS } from "./OreLogo";

// owner 11-26: ONE ☰ menu instead of the top links and the footer links. Picked "B": it opens full screen, on a computer
// too, so it covers the 3 boxes instead of cropping them. Same list + look as ORE_MENU / oreBurger in
// bulkitor/scripts/dd-v2nav.mjs (the static pages' bar).
const MENU: ([string, string, string] | 0)[] = [
  ["Mine", "/", "home"], ["Full board", "/mine", "all 25 tiles"], ["Vault", "/mine/vault", "your uORE"], ["Lock ORE", "/mine/lock", "ORE or stORE until a date"], 0,
  ["ORE Wizard", "/orewizard/", "try settings"], ["Stats", "/stats/", "Solos, Splits, Motherlode"], ["GRIDLAND", "/gridland/", "fly to the winning tile"], 0,
  ["More", "/tools/", "other ORE tools ›"],
];

export function OreMenu({ local, path, onDisconnect }: { local: boolean; path: string; onDisconnect?: () => void }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const x = useRef<HTMLButtonElement>(null);
  const q = local ? "?site=ore" : "";
  useEffect(() => {
    if (!open) return;
    document.documentElement.style.overflow = "hidden";
    x.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", esc);
    return () => { document.documentElement.style.overflow = ""; document.removeEventListener("keydown", esc); btn.current?.focus(); };
  }, [open]);
  return (
    <>
      <button ref={btn} type="button" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(true)} className="grid h-[34px] w-[38px] flex-none place-items-center rounded-full border border-stone-700 bg-stone-950/80 hover:border-amber-400">
        <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true"><path d="M1 1h14M1 6h14M1 11h14" stroke="#e7e5e4" strokeWidth="2" strokeLinecap="round" /></svg>
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label="ORE DOJO menu" className="fixed inset-0 z-[95] overflow-y-auto bg-[rgba(10,8,8,.97)]" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <style>{ORE_FONT_CSS}</style>
          <div className="mx-auto flex min-h-full max-w-[440px] flex-col px-[18px] pb-[max(18px,env(safe-area-inset-bottom))] pt-[max(16px,env(safe-area-inset-top))]">
            <div className="flex items-center justify-between">
              <OreLogo size={62} />
              <button ref={x} type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="grid size-10 place-items-center rounded-full border border-[#c9a25a] bg-[#1a1410]">
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="#f5c451" strokeWidth="2" strokeLinecap="round" /></svg>
              </button>
            </div>
            <nav aria-label="ORE DOJO" className="mt-5">
              {MENU.map((t, i) => {
                if (!t) return <div key={i} className="h-3.5" />;
                const [n, u, d] = t, on = (u.replace(/\/$/, "") || "/") === path;
                return (
                  <a key={u} href={(u === "/" && local ? "/mine/easy.html" : u) + q} onClick={() => setOpen(false)} className={`flex items-center justify-between gap-3 border-b border-[#2a211c] px-2 py-[13px] text-[19px] tracking-[.03em] ${on ? "text-[#f5c451]" : "text-[#ece6dc] hover:text-amber-200"}`} style={{ fontFamily: ORE_FONT, fontWeight: 900 }}>
                    {n}
                    <small className="font-sans text-[12px] font-medium tracking-normal text-[#8f857a]">{d}</small>
                  </a>
                );
              })}
              {onDisconnect && (
                <button type="button" onClick={() => { setOpen(false); onDisconnect(); }} className="mt-4 w-full rounded-lg border border-stone-700 py-2.5 text-[13px] font-semibold text-stone-300 hover:text-stone-100">
                  Disconnect wallet
                </button>
              )}
            </nav>
            <p className="mt-auto pt-7 text-center text-[11.5px] leading-relaxed text-[#6f675f]">
              © ORE DOJO · a <a href="https://degendojo.xyz/" className="hover:text-stone-300">Degen Dojo</a> tool
              <br />
              <a href={"/privacy/" + q} className="hover:text-stone-300">Privacy</a> · <a href={"/terms/" + q} className="hover:text-stone-300">Terms</a>
            </p>
          </div>
        </div>
      )}
    </>
  );
}

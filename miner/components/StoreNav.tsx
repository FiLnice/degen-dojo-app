"use client";

// The store's top bar, rendered by React (so Next hydration never strips it — an
// HTML-injected bar flashes then vanishes). Only shows when embedded in the store;
// standalone mine.degendojo.xyz renders nothing here.
//
// Owner 2026-11-14: the NEW SITE menu, same as site-v2 and every other store page
// (bulkitor/scripts/dd-v2nav.mjs): logo · Playing Cards · Stat Game · LAB ▾ (everything else
// folded in) · ☀/☾ · wallet · Order. Styles are the .v2n* rules in the store's dd-skin-nav.css.
// Keep MENU the same as dd-v2nav.mjs and site-v2/v2.js.
// The miner follows the visitor's screen (light paper / dark); ☀/☾ switches it and is kept
// in localStorage "dd-theme" (html[data-theme], read before paint by the skin's head script).
import { useEffect, useRef, useState } from "react";
import { useWallet } from "@/lib/wallet-bridge";
import { OreLogo, OreWordmark } from "@/components/OreLogo";
import { OreMenu } from "@/components/OreMenu";

// SHOP SWITCH (owner 11-15: launch without orders/prices). Keep in step with bulkitor/scripts/site-v2/v2.js and dd-v2nav.mjs.
const SHOP_OPEN = false;
const SITE_LIVE = "https://degendojo.xyz";

// owner 11-27: the menu is 6 main categories [key, title, main link, items [name, href]] ("/x" = this store,
// "site:/x" = the main site). Same list as MENU in bulkitor/scripts/dd-v2nav.mjs and site-v2/v2.js.
const MENU: [string, string, string, [string, string][]][] = [
  ["fighters", "Fighters", "site:/traits", [["Trait Explorer", "site:/traits"], ["Ranking", "site:/rank/"], ["Dojo Tower", "site:/tower/"], ["My Degens", "site:/my-degens"]]],
  ["cards", "Cards", "site:/cards/playing-cards/", [["Playing Cards", "site:/cards/playing-cards/"], ["Stat Game", "site:/cards/stat-game/"], ["All 420 cards", "site:/cards/all/"]]],
  ["games", "Games", "site:/lab/#play", [["Dojo Flip", "site:/dojo-flip/"], ["Degen Duel", "site:/play/degen-duel"], ["Teto Wars", "/play/teto-wars/"]]],
  ["market", "Marketplace", "/market", [["Browse", "/market"], ["List an NFT", "/list/"], ["JPEG Dojo", "/jpeg-dojo/"], ["Burn & Claim", "/sweep"]]],
  ["ore", "ORE DOJO", "https://oredojo.com/", [["Mine ORE", "https://oredojo.com/"], ["Stats", "https://oredojo.com/stats/"], ["Reserve", "/reserve"]]],
  ["about", "About", "site:/about/", [["Our story", "site:/about/"], ["License", "site:/license/"], ["Every tool", "site:/lab/"]]],
];

const Moon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" fill="currentColor" /></svg>
);
const Sun = () => (
  <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
    <circle cx="12" cy="12" r="4.6" fill="currentColor" />
    <g stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 1.8v2.6M12 19.6v2.6M1.8 12h2.6M19.6 12h2.6M4.8 4.8l1.8 1.8M17.4 17.4l1.8 1.8M4.8 19.2l1.8-1.8M17.4 6.6l1.8-1.8" /></g>
  </svg>
);

export function StoreNav() {
  const { embedded, publicKey, connected, select, disconnect } = useWallet();
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [site, setSite] = useState(SITE_LIVE);
  const [ore, setOre] = useState<null | { local: boolean; path: string }>(null);
  // the ORE bar's Info / Other tools menus: a tap anywhere else closes them
  useEffect(() => {
    if (!ore) return;
    const close = (e: MouseEvent) => document.querySelectorAll<HTMLDetailsElement>("details.ore-dd[open]").forEach((d) => { if (!d.contains(e.target as Node)) d.open = false; });
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [ore]);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    // on the local preview the main-site links open the :4410 copy
    const lh = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    if (lh) setSite("http://localhost:4410");
    // oredojo.com (or ?site=ore on localhost): the ORE DOJO bar instead
    if (/(^|\.)oredojo\.com$/.test(location.hostname) || (lh && /[?&]site=ore\b/.test(location.search))) {
      document.documentElement.dataset.site = "ore";
      const p = location.pathname.replace(/\.html$/, "").replace(/\/$/, "") || "/";
      setOre({ local: lh, path: p === "/mine/easy" ? "/" : p });
    }
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const read = () => { const t = document.documentElement.dataset.theme; setDark(t ? t === "dark" : mq.matches); };
    read();
    mq.addEventListener("change", read);
    const out = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("click", out);
    document.addEventListener("keydown", esc);
    return () => { mq.removeEventListener("change", read); document.removeEventListener("click", out); document.removeEventListener("keydown", esc); };
  }, []);

  if (!embedded) return null;

  const toggleTheme = () => {
    const next = dark ? "light" : "dark", sys = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try { if (next === sys) localStorage.removeItem("dd-theme"); else localStorage.setItem("dd-theme", next); } catch {}
    setDark(!dark);
  };

  const href = (u: string) => (u.startsWith("site:") ? site + u.slice(5) : u);
  // the one-button page has its own centred logo + Connect, and the tools in its bottom row
  if (ore && ore.path === "/") return null;
  if (ore) {
    const q = ore.local ? "?site=ore" : "";
    const pk0 = publicKey ? publicKey.toBase58() : "";
    return (
      <header data-orebar="" className="sticky top-0 z-[72] border-b border-stone-800 bg-[#0c0a0a]">
        <div className="mx-auto flex max-w-[1100px] items-center justify-between gap-2.5 px-4 py-2.5">
          <a href={(ore.local ? "/mine/easy.html" : "/") + q} className="flex items-center gap-2 text-[19px] tracking-[.04em]" style={{ fontFamily: '"Dela Gothic One","DD Display",system-ui,sans-serif' }}>
            <OreLogo size={46} /> {/* owner 11-24: bare on the dark bar, no white tile */}
            <OreWordmark className="max-[350px]:hidden" />
          </a>
          {/* owner 11-26: no links in the bar any more, just Connect (or your wallet) and the ☰ menu; Disconnect lives in the menu */}
          <span className="ml-auto flex items-center gap-2.5">
            {connected ? (
              <span className="rounded-full border border-stone-700 px-3 py-1.5 text-[11px] font-semibold text-stone-100">◎ {pk0.slice(0, 4)}…{pk0.slice(-4)}</span>
            ) : (
              <button type="button" onClick={() => select?.()} className="rounded-full bg-amber-400 px-3.5 py-1.5 text-[11px] font-bold text-stone-950 hover:bg-amber-300">Connect</button>
            )}
            <OreMenu local={ore.local} path={ore.path} onDisconnect={connected ? () => disconnect() : undefined} />
          </span>
        </div>
      </header>
    );
  }
  const pk = publicKey ? publicKey.toBase58() : "";
  const short = pk ? `${pk.slice(0, 4)}…${pk.slice(-4)}` : "";
  // Connected → the store-wide Profile / Disconnect menu (dojo-profile.js), same as every other page.
  // Falls back to a plain disconnect if that script didn't load.
  const openProfile = (anchor: HTMLElement) => {
    const P = (window as unknown as { DojoProfile?: { menu: (a: HTMLElement, pk: string, dc: () => void) => void } }).DojoProfile;
    if (P && pk) P.menu(anchor, pk, () => { disconnect(); });
    else disconnect();
  };

  return (
    <header className={"v2n v2n-six" + (open ? " open" : "")} data-v2n="" ref={ref}>
      <div className="v2n-w">
        <a className="v2n-logo" href={site + "/"} aria-label="Degen Dojo home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/dd-logo-v2.png" alt="Degen Dojo" width={60} height={40} />
        </a>
        {/* owner 11-27: logo | the 6 categories, centred | Order · MENU (phones) · wallet */}
        <nav className="v2n-L" aria-label="Main">
          {MENU.map(([k, t, u]) => (
            <a key={k} className={"v2n-l v2n-sec v2n-cat" + (k === "ore" ? " v2n-gold" : "")} data-k={k} href={href(u)}>{t}</a>
          ))}
        </nav>
        <div className="v2n-R">
          {SHOP_OPEN ? <a className="v2n-order" href={site + "/order/"}>Order</a>
            : <span className="v2n-order soon" aria-disabled="true" title="Orders open soon">Order<i>Soon</i></span>}
          <button className="v2n-l v2n-lab" type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            Menu<span className="v2n-car">▼</span>
          </button>
          <button className="v2n-theme" type="button" aria-label="Switch light or dark" title="Light / dark" onClick={toggleTheme}>
            {dark ? <Sun /> : <Moon />}
          </button>
          <span className="v2n-extra">
            <button className="v2n-wallet" type="button" onClick={(e) => (connected ? openProfile(e.currentTarget) : select?.())}>
              {connected ? `◎ ${short}` : "Connect wallet"}
            </button>
          </span>
        </div>
      </div>
      <div className="v2n-mega" onClick={(e) => { if ((e.target as HTMLElement).closest("a")) setOpen(false); }}>
        <div className="v2n-mw">
          {MENU.map(([k, t, , items]) => (
            <div key={k} data-k={k}>
              <h4>{t.toUpperCase()}</h4>
              {items.map(([n, u]) => (
                <a key={u + n} className="v2n-it" href={href(u)}><b>{n}</b></a>
              ))}
            </div>
          ))}
        </div>
      </div>
    </header>
  );
}

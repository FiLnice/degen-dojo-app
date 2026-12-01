/** ORE DOJO mark = the owner's FINAL logo (11-24, Downloads/oredojo-logo-final.webp), measured off its 1200px image:
 *  a curved beam, a strip under it, three posts (one over each O), three joined 249px square O's with 162px windows.
 *  Outline: red, ~10px black, ~22px gold, made by stroking the same shapes under the red fill.
 *  The same builder is ORE_LOGO in bulkitor/scripts/dd-v2nav.mjs (static pages); keep the two in step. */
const RED = "#d0141f", GOLD = "#c9a25a", INK = "#111", WINDOW = "#141010", CREAM = "#f3ebdd";
const BEAM = "M232 385 Q600 438 968 385 L966 402 Q958 430 932 445 L268 445 Q242 430 234 402 Z";
const RECTS = [
  [284, 430, 631, 43], // strip under the beam
  [318, 460, 72, 130], // posts, one over each O, down into the squares
  [564, 460, 72, 130],
  [810, 460, 72, 130],
];
const SQUARES = [229, 475, 721];
const WINDOWS = [273, 519, 765];

export function oreLogoSvg(size: number) {
  const rects =
    RECTS.map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`).join("") +
    SQUARES.map((x) => `<rect x="${x}" y="572" width="249" height="249" rx="60"/>`).join("");
  const layer = (fill: string, sw?: number) =>
    `<g fill="${fill}"${sw ? ` stroke="${fill}" stroke-width="${sw}" stroke-linejoin="round"` : ""}><path d="${BEAM}"/>${rects}</g>`;
  return (
    `<svg viewBox="190 345 820 515" width="${size}" height="${Math.round((size * 515) / 820)}" aria-hidden="true">` +
    layer(GOLD, 64) + layer(INK, 20) + layer(RED) +
    `<g fill="${WINDOW}">${WINDOWS.map((x) => `<rect x="${x}" y="616" width="162" height="161" rx="28"/>`).join("")}</g></svg>`
  );
}

export function OreLogo({ size = 40, className = "" }: { size?: number; className?: string }) {
  return <span className={`inline-flex ${className}`} dangerouslySetInnerHTML={{ __html: oreLogoSvg(size) }} />;
}
/** the logo on its cream tile, as in the header mockup */
export function OreLogoTile({ size = 52 }: { size?: number }) {
  return (
    <span className="grid flex-none place-items-center rounded-[14px] shadow-[0_6px_18px_rgba(0,0,0,.45)]" style={{ width: size, height: size, background: CREAM }}>
      <OreLogo size={Math.round(size * 0.84)} />
    </span>
  );
}

/** owner 11-24: the wordmark is set in Orbitron 900 (its O is a rounded square with a square window, like the logo's O's).
 *  Loaded from Google's font host (the store CSP allows fonts.gstatic.com); latin subset only, the wordmark is ASCII.
 *  Same face as ORE_FONT_CSS in bulkitor/scripts/dd-v2nav.mjs. */
export const ORE_FONT_CSS =
  "@font-face{font-family:'OREDOJO Orbitron';font-style:normal;font-weight:900;font-display:swap;" +
  "src:url(https://fonts.gstatic.com/s/orbitron/v35/yMJMMIlzdpvBhQQL_SC3X9yhF25-T1nysimBoWgz.woff2) format('woff2')}";
export const ORE_FONT = "'OREDOJO Orbitron','Orbitron','Dela Gothic One',system-ui,sans-serif";
/** "ORE DOJO", ORE gold and DOJO red */
export function OreWordmark({ className = "" }: { className?: string }) {
  return (
    <span className={className} style={{ fontFamily: ORE_FONT, fontWeight: 900, letterSpacing: ".02em" }}>
      <style>{ORE_FONT_CSS}</style>
      <span className="text-amber-400">ORE</span> <span className="text-[#e3202f]">DOJO</span>
    </span>
  );
}

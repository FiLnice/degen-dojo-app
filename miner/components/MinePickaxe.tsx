"use client";

// owner 11-24: the MINE box's pickaxe, drawn (an emoji can't be recoloured): red handle, head half gold (solo) and half blue (split)
export function MinePickaxe({ size = 64, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" className={className}>
      <defs>
        <linearGradient id="ddpickhead" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#ffe08a" /><stop offset=".25" stopColor="#f5b60f" /><stop offset=".5" stopColor="#e9a10a" />
          <stop offset=".5" stopColor="#38bdf8" /><stop offset=".75" stopColor="#7dd3fc" /><stop offset="1" stopColor="#bae6fd" />
        </linearGradient>
      </defs>
      <g transform="rotate(38 32 34)">
        <rect x="28.5" y="16" width="7" height="44" rx="3.5" fill="#d0141f" stroke="#2a0508" strokeWidth="2" />
        <rect x="30" y="20" width="1.8" height="36" rx=".9" fill="#ff6b74" opacity=".7" />
        <rect x="27" y="17" width="10" height="7" rx="2" fill="#c9a25a" stroke="#2a0508" strokeWidth="1.6" />
        <path d="M5 25 Q32 2 59 25 L55 29 Q32 13 9 29 Z" fill="url(#ddpickhead)" stroke="#1a0f05" strokeWidth="2" strokeLinejoin="round" />
        <path d="M12 21 Q32 7 52 21" fill="none" stroke="#fff" strokeOpacity=".45" strokeWidth="1.4" strokeLinecap="round" />
      </g>
    </svg>
  );
}

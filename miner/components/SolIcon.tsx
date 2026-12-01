import { useId } from "react";

// owner 12-01 "for S solana logo add the solana colorful one": the Solana mark in its own purple → green gradient
// (was one flat colour, currentColor). mono = the old single-colour look, for places that need it.
export function SolIcon({ className = "inline size-3.5", mono = false }: { className?: string; mono?: boolean }) {
  const id = useId().replace(/:/g, "");
  const fill = mono ? "currentColor" : `url(#sol-${id})`;
  return (
    <svg viewBox="0 0 397.7 311.7" className={className} fill={fill} aria-hidden="true">
      {!mono && (
        <defs>
          <linearGradient id={`sol-${id}`} x1="360.9" y1="351.5" x2="141.2" y2="-69.3" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#00FFA3" />
            <stop offset="1" stopColor="#DC1FFF" />
          </linearGradient>
        </defs>
      )}
      <path d="M64.6 237.9c2.4-2.4 5.7-3.8 9.2-3.8h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1l62.7-62.7z" />
      <path d="M64.6 3.8C67.1 1.4 70.4 0 73.8 0h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1L64.6 3.8z" />
      <path d="M333.1 120.1c-2.4-2.4-5.7-3.8-9.2-3.8H6.5c-5.8 0-8.7 7-4.6 11.1l62.7 62.7c2.4 2.4 5.7 3.8 9.2 3.8h317.4c5.8 0 8.7-7 4.6-11.1l-62.7-62.7z" />
    </svg>
  );
}

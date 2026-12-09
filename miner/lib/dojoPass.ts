"use client";
// Dojo Pass (owner 2026-12-09): a wallet with an active pass (0.1 ORE / 30 days, bought on /stats/) mines on /mine and
// Burn to Mine at 1.2% instead of 2.4%. The pass is read from the store's /api/pass with the same sign-in session the
// Stats page uses (localStorage "dojo_session", same origin). The session must be for the wallet that is connected here,
// so a pass on one wallet never lowers the fee for another. Branded /m/<slug> miners pass eligible=false (full 2.4%).
import { useEffect, useState } from "react";
import { setPassFee } from "./dojoFee";

export type PassState = { active: boolean; until: number; checked: boolean; signedIn: boolean };

function sessionFor(wallet: string): string | null {
  try {
    const s = JSON.parse(localStorage.getItem("dojo_session") || "null");
    if (s && s.token && s.wallet === wallet && (!s.exp || s.exp > Date.now())) return String(s.token);
  } catch {}
  return null;
}

export function useDojoPass(wallet: string | null | undefined, eligible = true): PassState {
  const [st, setSt] = useState<PassState>({ active: false, until: 0, checked: false, signedIn: false });
  useEffect(() => {
    let alive = true;
    setPassFee(false);
    const tok = wallet && eligible ? sessionFor(wallet) : null;
    if (!tok) {
      setSt({ active: false, until: 0, checked: true, signedIn: false });
      return () => { alive = false; };
    }
    fetch("/api/pass", { headers: { authorization: "Bearer " + tok }, cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        const on = !!j?.active && j?.wallet === wallet;
        setPassFee(on);
        setSt({ active: on, until: Number(j?.until) || 0, checked: true, signedIn: true });
      })
      .catch(() => alive && setSt({ active: false, until: 0, checked: true, signedIn: true }));
    return () => { alive = false; };
  }, [wallet, eligible]);
  return st;
}

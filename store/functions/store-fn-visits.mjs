// Netlify Function: hidden visit counter (owner 2026-11-28).
//   POST /api/v       — public beacon from dd-v.js: { e: "view"|"wallet"|"tx", p: path, r: referrer host, s: utm/ref tag }
//   GET  /api/visits  — PRIVATE (Authorization: Bearer <VISITS_PASSWORD>, falls back to ADMIN_KEY): the last 60 days; 10 tries/min
//
// Privacy: no cookies, no wallet addresses, no IPs kept. A unique visitor = sha256(secret + day + ip + user agent), first 16 hex,
// kept only inside that day's record (a new salt each day, so nobody can be followed across days). Bots and previews are ignored.
// Storage: Netlify Blobs "visits", one JSON per UTC day, written with compare-and-swap so busy moments don't lose counts.
import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";
import { adminRequestOk } from "./store-session-core.mjs";
import { limited, clientIp } from "./store-ratelimit-core.mjs";
import { casUpdate } from "./store-cas-core.mjs";

const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|embedly|discord|telegram|whatsapp|vercel|curl|wget|python|node-fetch|axios|go-http|scan|monitor/i;
const EVENTS = new Set(["view", "wallet", "tx"]);
const KEEP_DAYS = 60, MAX_U = 20000, MAX_KEYS = 300;
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const clean = (s, n) => String(s || "").replace(/[^\w./:@#?=&%+-]/g, "").slice(0, n);
const bump = (o, k, by = 1) => { if (!k) return; if (!(k in o) && Object.keys(o).length >= MAX_KEYS) k = "(other)"; o[k] = (o[k] || 0) + by; };
const device = (ua) => (/seeker|saga/i.test(ua) ? "seeker" : /android|iphone|ipad|mobile/i.test(ua) ? "mobile" : "desktop");
const dayOf = (t) => new Date(t).toISOString().slice(0, 10);

// Shared wrong-password cap (12-02 review): the per-IP limit lives in each warm instance, so a guesser rotating IPs
// could keep trying. After 30 wrong passwords in one hour this page locks for everyone until the hour ends.
async function adminGate(request, name, ...envNames) {
  const fs = getStore({ name: "admin-fails", consistency: "strong" }), k = name + ":" + new Date().toISOString().slice(0, 13);
  const n = Number(await fs.get(k).catch(() => 0)) || 0;
  if (n >= 30) return json({ error: "too many wrong passwords this hour, try again later" }, 429);
  if (adminRequestOk(request, ...envNames)) return null;
  await fs.set(k, String(n + 1)).catch(() => {});
  return json({ error: "forbidden" }, 403);
}

export default async (request) => {
  const url = new URL(request.url);
  if (url.pathname === "/api/visits") {
    if (request.method !== "GET") return json({ error: "GET only" }, 405);
    const slow = limited(request, "visits-get", 10); if (slow) return slow; // owner 11-30: short PIN, so few tries per minute
    const denied = await adminGate(request, "visits", "VISITS_PASSWORD", "ADMIN_KEY"); if (denied) return denied;
    const store = getStore("visits"), now = Date.now(), days = [];
    for (let i = 0; i < KEEP_DAYS; i++) {
      const d = dayOf(now - i * 86400000);
      const r = await store.get("d/" + d, { type: "json" }).catch(() => null);
      if (r) days.push({ day: d, views: r.views || 0, uniques: r.uc || 0, wallet: r.e?.wallet || 0, tx: r.e?.tx || 0,
        paths: r.p || {}, hosts: r.h || {}, refs: r.r || {}, tags: r.s || {}, dev: r.dv || {}, txPaths: r.tp || {}, walletPaths: r.wp || {},
        walletPeople: r.wuc || 0, txPeople: r.tuc || 0, txPathPeople: r.tpu || {} });
    }
    return json({ at: now, days });
  }
  if (url.pathname !== "/api/v") return json({ error: "not found" }, 404);
  if (request.method !== "POST") return json({ error: "POST only" }, 405);
  const blocked = limited(request, "visits", 60); if (blocked) return blocked;
  const ua = request.headers.get("user-agent") || "";
  if (!ua || BOT.test(ua)) return new Response(null, { status: 204 });
  let b; try { b = JSON.parse((await request.text()).slice(0, 1000)); } catch { return new Response(null, { status: 204 }); }
  const e = EVENTS.has(b?.e) ? b.e : null; if (!e) return new Response(null, { status: 204 });
  const p = clean(b.p, 80) || "/", host = clean(request.headers.get("host"), 60).replace(/^www\./, "");
  const now = Date.now(), d = dayOf(now);
  const secret = process.env.VISITS_SALT || process.env.ADMIN_KEY || "dd";
  const u = createHash("sha256").update(secret + "|" + d + "|" + clientIp(request) + "|" + ua).digest("hex").slice(0, 16);
  try {
    await casUpdate(getStore("visits"), "d/" + d, (r) => {
      r = r && typeof r === "object" ? r : {};
      r.u ||= {}; r.e ||= {};
      if (e === "view") {
        r.views = (r.views || 0) + 1;
        bump((r.p ||= {}), host + p);
        bump((r.h ||= {}), host);
        if (b.r) bump((r.r ||= {}), clean(b.r, 60));
        if (b.s) bump((r.s ||= {}), clean(b.s, 40));
        if (!r.u[u] && Object.keys(r.u).length < MAX_U) { r.u[u] = 1; r.uc = (r.uc || 0) + 1; bump((r.dv ||= {}), device(ua)); }
      } else {
        r.e[e] = (r.e[e] || 0) + 1;
        bump(e === "tx" ? (r.tp ||= {}) : (r.wp ||= {}), host + p);
        // owner 11-30 admin stats: how many PEOPLE (same daily hash as visitors) connected / used a service, and per service
        const set = e === "tx" ? (r.tu ||= {}) : (r.wu ||= {}), cnt = e === "tx" ? "tuc" : "wuc";
        if (!set[u] && Object.keys(set).length < MAX_U) { set[u] = 1; r[cnt] = (r[cnt] || 0) + 1; }
        if (e === "tx") { r.tk ||= {}; const k = host + p + "|" + u; if (!r.tk[k] && Object.keys(r.tk).length < MAX_U) { r.tk[k] = 1; bump((r.tpu ||= {}), host + p); } }
      }
      return r;
    });
  } catch { /* never break a page over a counter */ }
  return new Response(null, { status: 204 });
};

export const config = { path: ["/api/v", "/api/visits"] };

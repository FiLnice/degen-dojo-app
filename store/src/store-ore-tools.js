// Shared by /orewizard and /oreparties: ORE's maths and the live market numbers.
// Both pages hold the market in read-only inputs with the same ids, so anything that reads them works on either page.
window.OreTools = (function(){
  const $ = id => document.getElementById(id);
  // ORE's code says 1 in 500, but 832 real Motherlodes (rounds 11,261 to 496,499) came every 583 rounds on average (owner 12-04)
  const ML_ODDS = 1/583;
  const MINER_FEE = 0.024;  // /mine's fee on the SOL funded, paid once when a run starts (2.4% since 2026-11-16, was 1%)

  // ---------- core model (pure) ----------
  function model(p){
    const x = Math.max(0, p.perTile), S = clampInt(p.soloTiles,0,10), P = clampInt(p.splitTiles,0,15);
    const T = Math.max(0, p.tilePot), k = S + P;
    const D = x * k;                                   // your SOL per round
    const share = x > 0 ? x / (T + x) : 0;             // your share of a tile you're on
    // ORE returns each miner's own SOL (checkpoint.rs): 1% admin fee on every tile,
    // plus 10% of the rest on tiles that lose. Nothing moves between players.
    const lossPerTile = 0.01 * x + (24 / 25) * 0.1 * 0.99 * x;
    const solLoss = k * lossPerTile + (D > 0 ? p.autoFee : 0);
    const soloP = (S / 25) * share;                    // chance you win the solo this round
    const splitOre = (P / 25) * share;                 // expected split ORE
    const cap = p.maxMl > 0 ? p.maxMl : Infinity;
    const capped = p.mlPool > cap;                     // miner waits for the Motherlode to pop first
    const mlPoolEff = capped ? cap / 2 : Math.min(p.mlPool, cap); // typical pool while you mine
    const mlOre = ML_ODDS * mlPoolEff * (k / 25) * share;
    const orePerRound = soloP + splitOre + mlOre;
    const rounds = solLoss > 0 ? Math.floor(p.budget / solLoss) : 0;
    const perDay = 86400 / Math.max(30, p.roundSec);
    const lam = rounds * soloP;
    const pois = n => Math.exp(-lam) * Math.pow(lam, n) / fact(n);
    const dist = [pois(0), pois(1), pois(2)];
    dist.push(Math.max(0, 1 - dist[0] - dist[1] - dist[2]));
    const mlAnyHit = 1 - Math.pow(1 - ML_ODDS, rounds);
    const mlOnYou = 1 - Math.pow(1 - ML_ODDS * k / 25, rounds);
    const valuePerSol = solLoss > 0 ? orePerRound * p.orePrice / solLoss : 0;
    // rounds needed for 50% chance of a solo
    const r50 = soloP > 0 ? Math.ceil(Math.log(2) / soloP) : Infinity;
    return {x,S,P,k,T,D,share,solLoss,soloP,splitOre,mlOre,orePerRound,rounds,perDay,lam,dist,
      mlAnyHit,mlOnYou,mlIfYours:mlPoolEff*share,mlMax:(isFinite(cap)?cap:p.mlPool)*share,capped,valuePerSol,r50,
      runOre: rounds*orePerRound, runSplit: rounds*splitOre, runMl: rounds*mlOre,
      runSol: rounds*solLoss, days: rounds/perDay};
  }
  function clampInt(v,a,b){v=Math.round(+v||0);return Math.min(b,Math.max(a,v))}
  function fact(n){let f=1;for(let i=2;i<=n;i++)f*=i;return f}

  // ---------- formatting ----------
  const pct = v => !isFinite(v) ? "—" : v >= 0.995 ? ">99%" : v < 0.001 && v > 0 ? "<0.1%" : (v*100).toFixed(v < 0.1 ? 1 : 0) + "%";
  const pctFine = v => v <= 0 ? "0%" : v < 0.0001 ? (v*100).toExponential(1)+"%" : (v*100).toPrecision(2)+"%";
  const ore = v => v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v >= 0.01 ? v.toFixed(3) : v.toFixed(4);
  const sol = v => v >= 1 ? v.toFixed(2) : v >= 0.01 ? v.toFixed(3) : v.toPrecision(2);
  const int = v => isFinite(v) ? Math.round(v).toLocaleString("en") : "—";
  const dur = d => !isFinite(d) ? "—" : d < 1/24 ? Math.round(d*1440)+" min" : d < 2 ? (d*24).toFixed(1)+" hrs" : d.toFixed(1)+" days";

  // ---------- Motherlode bands: 51,153 rounds (35,655 Sep–Oct + 15,498 from 20 Nov–4 Dec 2026), same table as lib/oreAdvisor.ts ----------
  // share = fraction of rounds in that range; f = average pot relative to the overall average
  const BANDS = [
    {lo:0,hi:50,share:.379,f:.908},{lo:50,hi:100,share:.240,f:.973},{lo:100,hi:150,share:.134,f:1.029},
    {lo:150,hi:200,share:.083,f:1.114},{lo:200,hi:250,share:.061,f:1.246},{lo:250,hi:300,share:.043,f:1.326},
    {lo:300,hi:350,share:.030,f:1.452},{lo:350,hi:400,share:.015,f:1.555},{lo:400,hi:500,share:.013,f:1.487}];
  const bandOf = pool => BANDS.find(b=>pool<b.hi) || BANDS[BANDS.length-1];

  // Average per-round results over the Motherlode ranges a cap lets you mine
  function capRun(p, x, S, P, cap, minMl=0){
    const fNow = bandOf(p.mlPool).f, Tavg = p.tilePot / fNow;
    let w=0, acc={soloP:0,splitOre:0,mlOre:0,solLoss:0,f:0,mlRate:0,share:0};
    for(const b of BANDS){
      const top = b === BANDS[BANDS.length-1] ? Math.max(b.hi, cap>1e8?b.hi:cap) : b.hi;
      const lo = Math.max(b.lo, minMl), hi = Math.min(top, cap);
      if(hi <= lo) continue;
      const frac = Math.min(1, (hi - lo) / (top - b.lo));
      const wb = b.share * frac; if(wb<=0) continue;
      const pool = (lo + hi) / 2;
      const q = model({...p, perTile:x, soloTiles:S, splitTiles:P, tilePot:Tavg*b.f, mlPool:pool, maxMl:0});
      acc.soloP+=wb*q.soloP; acc.splitOre+=wb*q.splitOre; acc.mlOre+=wb*q.mlOre; acc.solLoss+=wb*q.solLoss;
      acc.f+=wb*b.f; acc.mlRate+=wb*ML_ODDS*(q.k/25); acc.share+=wb*q.share*pool; w+=wb;
    }
    if(!w) return {active:0,rounds:0,days:Infinity,lam:0,pSolo:0,drip:0,ml:0,total:0,mlOnYou:0,mlPayout:0,fAvg:1,perRound:x*(S+P),sol:0};
    for(const k in acc) acc[k]/=w;
    const rounds = acc.solLoss>0 ? Math.floor(p.budget/acc.solLoss) : 0;
    const perDay = 86400/Math.max(30,p.roundSec);
    const lam = rounds*acc.soloP;
    return {active:w, rounds, days: rounds/perDay/w, lam, pSolo:1-Math.exp(-lam),
      drip: rounds*acc.splitOre, ml: rounds*acc.mlOre, total: rounds*(acc.soloP+acc.splitOre+acc.mlOre),
      mlOnYou: 1-Math.pow(1-acc.mlRate, rounds), mlPayout: acc.share, fAvg: acc.f,
      perRound: x*(S+P), sol: rounds*acc.solLoss};
  }

  // ---------- owner 12-04 "as precise as possible": whole runs simulated round by round from the Motherlode NOW ----------
  // Same engine as lib/oreAdvisor.ts simRun. Each round the Motherlode grows 0.2 and hits 1 in 583 (then 0); the run mines only
  // inside its range; the winning tile is 1 of 25 (10 solo, 15 split); split pays your share of 1 uORE, solo pays 1 uORE to one
  // miner picked by SOL, a Motherlode on your tile pays your share of it; the board is as busy as usual at that Motherlode size.
  // Checked on 15,498 real rounds (20 Nov–4 Dec 2026): within ~2% of a replay of the same settings.
  function rng32(seed){ let a=seed>>>0; return ()=>{ a=(a+0x6d2b79f5)>>>0; let t=a; t=Math.imul(t^(t>>>15),t|1); t^=t+Math.imul(t^(t>>>7),t|61); return ((t^(t>>>14))>>>0)/4294967296; }; }
  function simRun(p, x, S, P, mn, mx, sims=600, seed=7){
    const k=S+P; if(!(x>0)||!k) return null;
    const cost=k*(0.01*x+(24/25)*0.1*0.99*x)+p.autoFee, n=Math.floor(p.budget/cost+1e-9);
    if(n<1) return null;
    const Tavg=p.tilePot/bandOf(p.mlPool).f, sh=BANDS.map(b=>x/(Tavg*b.f+x));
    const top=mx>0?mx:Infinity, pP=P/25, pS=S/25, lnq=Math.log(1-ML_ODDS);
    if(mn>=top) return null;
    const rnd=rng32(seed), tot=[], walls=[];
    // averages add each round's expected uORE (no coin flips), so close settings compare without noise; the spread uses the real draws
    let D=0,So=0,M=0,anySolo=0,anyMl=0,mlSum=0;
    for(let s=0;s<sims;s++){
      let m=p.mlPool, left=n, wall=0, solos=0, mlGot=0, drip=0;
      while(left>0 && wall<3e5){
        if(m<mn || m>=top){   // waiting: jump to the next hit, or to the range's start
          const g=Math.max(1,Math.ceil(Math.log(1-rnd())/lnq));
          if(m>=top){ wall+=g; m=0; continue; }
          const need=Math.ceil((mn-m)/0.2-1e-9);
          if(g<=need){ wall+=g; m=0; } else { wall+=need; m+=need*0.2; }
          continue;
        }
        wall++; left--;
        const hit=rnd()<ML_ODDS, b=sh[Math.min(BANDS.length-1,Math.floor(m/50))], u=rnd();
        D+=pP*b; So+=pS*b; M+=(pP+pS)*b*ML_ODDS*m;
        if(u<pP){ drip+=b; if(hit) mlGot+=b*m; }
        else if(u<pP+pS){ if(rnd()<b) solos++; if(hit) mlGot+=b*m; }
        m=hit?0:m+0.2;
      }
      tot.push(drip+solos+mlGot); walls.push(wall);
      if(solos) anySolo++; if(mlGot>0){ anyMl++; mlSum+=mlGot; }
    }
    tot.sort((a,b)=>a-b); walls.sort((a,b)=>a-b);
    const q=(a,t)=>a[Math.min(a.length-1,Math.floor(t*a.length))];
    return {mean:(D+So+M)/sims, p10:q(tot,.1), p50:q(tot,.5), p90:q(tot,.9), drip:D/sims, solo:So/sims, ml:M/sims,
      pSolo:anySolo/sims, pMl:anyMl/sims, mlIf:anyMl?mlSum/anyMl:0, days:q(walls,.5)*Math.max(30,p.roundSec)/86400, rounds:n, sol:n*cost};
  }

  // ---------- live market numbers ----------
  // They read live, so they take no typing; one that couldn't be fetched opens up to be entered by hand.
  const LIVE=["tilePot","mlPool","orePrice","prodCost","roundSec"], POLL_MS=20000;   // a round lasts ~77s, so 20s shows each new one promptly
  let marketLive=false, redraw=()=>{};
  const readMarket = () => Object.fromEntries([...LIVE,"autoFee"].map(k=>[k,parseFloat($(k).value)||0]));
  function setStatus(cls,txt){const s=$("liveStatus");s.className="status "+cls;$("liveText").textContent=txt;}
  function lock(k,on){ $(k).readOnly=on; $(k).tabIndex=on?-1:0; }
  function applyMarket(mk){
    const upd={mlPool:+mk.motherlode.toFixed(1), prodCost:+mk.prodCost.toFixed(3)};
    if(mk.tilePot!=null) upd.tilePot=+mk.tilePot.toFixed(3);
    if(mk.orePrice!=null) upd.orePrice=+mk.orePrice.toFixed(3);
    if(mk.roundSec!=null) upd.roundSec=Math.round(mk.roundSec);
    const changed=Object.keys(upd).some(k=>+$(k).value!==upd[k]);
    Object.keys(upd).forEach(k=>{$(k).value=upd[k];});
    LIVE.forEach(k=>lock(k,k in upd));
    marketLive=true; $("marketNote").hidden=false;
    setStatus("ok",`Live · round ${mk.roundId}`);
    const missing=[mk.tilePot==null?"others' SOL per tile":null,mk.orePrice==null?"ORE price":null,mk.roundSec==null?"seconds per round":null].filter(Boolean);
    $("liveMsg").textContent=missing.length?`Couldn't fetch ${missing.join(" and ")}, so enter it by hand.`:"";
    return changed;
  }
  async function pollMarket(){
    if(document.hidden) return;
    let mk=null;
    try{ const r=await fetch("/api/wizard?market=1"); if(r.ok) mk=(await r.json()).market; }catch(e){}
    if(mk){ if(applyMarket(mk)) redraw(); return; }
    if(marketLive){ setStatus("warn","Reconnecting…"); return; }
    LIVE.forEach(k=>lock(k,false)); $("marketNote").hidden=true;
    setStatus("warn","Example values"); $("liveMsg").textContent="Live numbers couldn't load, so these are examples. Enter your own or reload the page.";
  }
  function startMarket(fn){
    redraw=fn; pollMarket(); setInterval(pollMarket,POLL_MS);
    document.addEventListener("visibilitychange",pollMarket);   // polling stops in a hidden tab, so catch up on return
  }
  return {$,MINER_FEE,ML_ODDS,model,capRun,simRun,pct,pctFine,ore,sol,int,dur,LIVE,readMarket,startMarket};
})();

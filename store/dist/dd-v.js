// dd-v.js — hidden visit counter (owner 2026-11-28: "add a visit that it's not visible to visitors and we can see what is going on").
// Nothing on screen. No cookies, no wallet addresses, no IPs stored (the server keeps only a daily-salted hash to count
// unique visitors). Sends: a page view (path + where the visitor came from), "wallet" once per tab session when a wallet
// is connected, and "tx" when a transaction the page sent goes through (path tells which tool: /mine, /mine/vault, …).
// The owner's own browser is skipped once /visits has been opened there (localStorage dd-nocount), or with ?nocount=1.
(function () {
  try {
    var q = new URLSearchParams(location.search);
    if (q.get('nocount') === '1') localStorage.setItem('dd-nocount', '1');
    if (localStorage.getItem('dd-nocount') === '1') return;
  } catch (e) { /* storage blocked: still count */ }
  if (navigator.webdriver) return;
  var path = location.pathname.replace(/\/index\.html$/, '/').replace(/\.html$/, '') || '/';
  function send(ev) {
    var body = JSON.stringify(ev);
    try { if (navigator.sendBeacon && navigator.sendBeacon('/api/v', new Blob([body], { type: 'text/plain' }))) return; } catch (e) {}
    try { fetch('/api/v', { method: 'POST', body: body, keepalive: true, headers: { 'content-type': 'text/plain' } }); } catch (e) {}
  }
  var ref = '';
  try { if (document.referrer) { var r = new URL(document.referrer); if (r.host !== location.host) ref = r.host; } } catch (e) {}
  var src = '';
  try { var qq = new URLSearchParams(location.search); src = qq.get('utm_source') || qq.get('ref') || qq.get('src') || ''; } catch (e) {}
  send({ e: 'view', p: path, r: ref, s: src.slice(0, 40) });

  var sawWallet = false;
  try { sawWallet = sessionStorage.getItem('dd-v-w') === '1'; } catch (e) {}
  function watch() {
    var w = window.DOJO_WALLET;
    if (!w) return;
    if (!sawWallet) { sawWallet = true; try { sessionStorage.setItem('dd-v-w', '1'); } catch (e) {} send({ e: 'wallet', p: path }); }
    if (typeof w.signAndSendTransaction === 'function' && !w.__ddv) {
      try {
        var orig = w.signAndSendTransaction;
        w.signAndSendTransaction = function () {
          var out = orig.apply(this, arguments);
          Promise.resolve(out).then(function () { send({ e: 'tx', p: location.pathname.replace(/\.html$/, '') || '/' }); }, function () {});
          return out;
        };
        w.__ddv = true;
      } catch (e) { /* frozen wallet object: skip tx counting */ }
    }
  }
  setInterval(watch, 1500);
  window.addEventListener('dojo-wallet-change', watch);
})();

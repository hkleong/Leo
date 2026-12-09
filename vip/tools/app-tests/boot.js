// v1.6.5 loading screen on the emulator: first open (slow pictures so the bar shows), second open (cached), server unreachable.
// BROWSER=webkit|chromium|msedge (default webkit). Screenshots: qa/boot_<browser>_<page>_<what>.png
const pw = require('playwright');
const fs = require('fs');
const QA = (process.env.WORK || '/tmp/vipwork') + '/qa/';
const FBDIR = (process.env.WORK || '/tmp/vipwork') + '/rt/node_modules/firebase/';
const BR = process.env.BROWSER || 'webkit';
const errs = [];
async function ctx(b) {
  const dev = { ...pw.devices['iPhone 13'] }; if (BR !== 'webkit') delete dev.defaultBrowserType; else delete dev.isMobile;
  return b.newContext({ ...dev, deviceScaleFactor: 2 });
}
async function routes(h, opt) {
  await h.route(/^https:\/\/(?!www\.gstatic\.com\/firebasejs|fonts\.)/, (r) => r.abort());
  await h.route(/https:\/\/www\.gstatic\.com\/firebasejs\/[0-9.]+\/(firebase-[a-z-]+\.js)/, async (route) => {
    if (opt.noServer) return route.abort();
    if (opt.hold) await opt.hold;   // the server connection waits until the screenshot is taken
    const f = route.request().url().match(/(firebase-[a-z-]+\.js)/)[1];
    route.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'cache-control': 'max-age=3600' }, body: fs.readFileSync(FBDIR + f, 'utf8').replace(/https:\/\/www\.gstatic\.com\/firebasejs\/10\.14\.1\//g, 'https://www.gstatic.com/firebasejs/10.12.2/') });
  });
  if (opt.slow) await h.route(/art[/]dealers-v3[/]/, async (r) => { await new Promise((ok) => setTimeout(ok, opt.slow)); r.continue(); });
}
const state = (h) => h.evaluate(() => ({ boot: !!document.getElementById('boot'), done: !!(window.__boot && window.__boot.done), at: window.__boot && window.__boot.at,
  pct: document.getElementById('btPct') && document.getElementById('btPct').textContent, msg: document.getElementById('btMsg') && document.getElementById('btMsg').textContent,
  err: document.getElementById('btErr') && !document.getElementById('btErr').hidden ? document.getElementById('btWhy').textContent : '' }));
(async () => {
  const b = await pw[BR === 'msedge' ? 'chromium' : BR].launch(BR === 'msedge' ? { channel: 'msedge' } : {});
  for (const pg of ['index', 'en']) {
    const tag = BR + '_' + pg;
    const c = await ctx(b); const h = await c.newPage();
    h.on('pageerror', (e) => { if (!/access control checks/.test(e.message)) errs.push(tag + ': ' + e.message); });   // webkit: the emulator's listen channel cut by the reload
    // webkit's screenshot waits for the page's load event, which a held request blocks: there the part-way shot is skipped
    let release = () => {}; const hold = BR === 'webkit' ? null : new Promise((ok) => { release = ok; });
    await routes(h, { hold });
    // 1) first open: the server connection is held back so the bar is caught part way (pictures load meanwhile)
    const t0 = Date.now();
    await h.goto('http://127.0.0.1:8766/' + pg + '.html?emu', { waitUntil: 'commit' });
    await h.waitForTimeout(1600);
    console.log(tag, 'first, mid', JSON.stringify(await state(h)), await h.evaluate(() => [...document.fonts].filter((f) => f.status === 'loading').map((f) => f.family + ' ' + f.weight).join('; ') + ' / ' + document.fonts.status));
    if (hold) await h.screenshot({ path: QA + 'boot_' + tag + '_loading.png' }); release();
    for (let i = 0; i < 60 && !(await state(h)).done; i++) await h.waitForTimeout(250);
    await h.waitForTimeout(700);
    const s1 = await state(h); console.log(tag, 'first, end', JSON.stringify(s1), 'wall', Date.now() - t0, 'ms');
    if (!s1.done || s1.boot) errs.push(tag + ': loading screen did not finish');
    await h.screenshot({ path: QA + 'boot_' + tag + '_lobby.png' });
    // 2) second open in the same browser (service worker and caches warm), pictures no longer held back
    await h.unroute(/art\/dealers-v3\//);
    await h.waitForTimeout(1500);
    const t1 = Date.now();
    await h.reload({ waitUntil: 'commit' });
    for (let i = 0; i < 80 && !(await state(h)).done; i++) await h.waitForTimeout(100);
    const s2 = await state(h); console.log(tag, 'second', JSON.stringify(s2), 'wall', Date.now() - t1, 'ms', 'sw', await h.evaluate(() => !!navigator.serviceWorker && !!navigator.serviceWorker.controller));
    await c.close();
    // 3) the server can't be reached: the reason and 重试 / 直接进入, and 直接进入 works
    const c3 = await ctx(b); const h3 = await c3.newPage();
    await routes(h3, { noServer: true });
    await h3.goto('http://127.0.0.1:8766/' + pg + '.html?emu'); await h3.waitForTimeout(2500);
    const s3 = await state(h3); console.log(tag, 'no server', JSON.stringify(s3));
    if (!s3.err) errs.push(tag + ': no reason shown when the server is unreachable');
    await h3.screenshot({ path: QA + 'boot_' + tag + '_error.png' });
    await h3.click('#btGo'); await h3.waitForTimeout(1200);
    const s4 = await state(h3); console.log(tag, 'enter now', JSON.stringify(s4));
    if (s4.boot) errs.push(tag + ': 直接进入 did not close the loading screen');
    await c3.close();
  }
  await b.close();
  console.log(errs.length ? 'ERRORS\n' + errs.join('\n') : 'no errors');
})();

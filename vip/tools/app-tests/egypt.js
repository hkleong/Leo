// v1.4.9 end to end on the emulator: admin (cap, messages, agent, report by date), agent invites, player accepts,
// inbox, NN-first betting, hold-and-drag, 免佣, table 7 at 5–500
const { chromium, devices } = require('playwright');
const FS = 'http://127.0.0.1:8089/v1/projects/imperialclub-53433/databases/(default)/documents';
const AU = 'http://127.0.0.1:9099';
const QA = (process.env.WORK || '/tmp/vipwork') + '/qa/';
const FBDIR = (process.env.WORK || '/tmp/vipwork') + '/rt/node_modules/firebase/';
const owner = { 'content-type': 'application/json', authorization: 'Bearer owner' };
const errs = [];
const log = (...a) => console.log(...a);
async function page(b, tag) {
  const h = await (await b.newContext({ ...devices[process.env.DEV || 'iPhone 13'], deviceScaleFactor: 2 })).newPage();
  h.on('pageerror', (e) => errs.push(tag + ': ' + e.message)); h.on('dialog', (d) => d.accept());
  h.on('console', (m) => { if (m.type() === 'error' && !/firestore|Firestore|net::|favicon|Failed to load/.test(m.text())) errs.push(tag + ' console: ' + m.text().slice(0, 200)); });
  await h.route(/https:\/\/www\.gstatic\.com\/firebasejs\/[0-9.]+\/(firebase-[a-z-]+\.js)/, (route) => {
    const f = route.request().url().match(/(firebase-[a-z-]+\.js)/)[1];
    route.fulfill({ status: 200, contentType: 'text/javascript', body: require('fs').readFileSync(FBDIR + f, 'utf8').replace(/https:\/\/www\.gstatic\.com\/firebasejs\/10\.14\.1\//g, 'https://www.gstatic.com/firebasejs/10.12.2/') });
  });
  // the dealing function jams the emulator when three phones call it at once; this test doesn't need hands dealt
  if (false) await h.route(/127\.0\.0\.1:5001\//, (r) => r.abort());
  await h.addInitScript(() => { localStorage.setItem('gbc-sync-note', '1'); localStorage.setItem('gbc-dealer-promo', '1'); });
  await h.goto('http://127.0.0.1:8766/' + (process.env.PG || 'index.html') + '?emu'); await h.waitForTimeout(3000);
  return h;
}
const hide = (h) => h.evaluate(() => document.querySelectorAll('.sheet:not([hidden]), .promo:not([hidden])').forEach((s) => { s.hidden = true; }));
async function signUp(h, name, email) {
  await hide(h); await h.click('#menuBtn'); await h.waitForTimeout(400); await h.click('#drLogin'); await h.waitForTimeout(400);
  await h.click('#acTabUp'); await h.fill('#acName', name); await h.fill('#acEmail', email); await h.fill('#acPass', 'abcdef'); await h.fill('#acPass2', 'abcdef'); await h.click('#acGo');
  for (let i = 0; i < 40; i++) { if (/^[A-Z0-9]{6}$/.test((await h.textContent('#drPid')) || '')) break; await h.waitForTimeout(500); }
  await hide(h);
  await h.evaluate(() => { const p = document.querySelector('#acPage'); if (p) p.hidden = true; });
  return h.evaluate(() => new Promise((r) => { const i = indexedDB.open('firebaseLocalStorageDb'); i.onsuccess = () => { const t = i.result.transaction('firebaseLocalStorage').objectStore('firebaseLocalStorage').getAll(); t.onsuccess = () => r(t.result[0] && t.result[0].value.uid); }; }));
}
async function signIn(h, email) {
  await hide(h); await h.click('#menuBtn'); await h.waitForTimeout(400); await h.click('#drLogin'); await h.waitForTimeout(400);
  await h.click('#acTabIn'); await h.fill('#acEmail', email); await h.fill('#acPass', 'abcdef'); await h.click('#acGo');
  for (let i = 0; i < 40; i++) { if (await h.evaluate(() => !document.querySelector('#drAdmin').hidden)) break; await h.waitForTimeout(500); }
  await hide(h);
  await h.evaluate(() => { const p = document.querySelector('#acPage'); if (p) p.hidden = true; });
}
async function patch(path, fields) {
  const mask = Object.keys(fields).map((k) => 'updateMask.fieldPaths=' + k).join('&');
  const enc = (v) => (typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v });
  const r = await fetch(FS + '/' + path + '?' + mask, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, enc(v)])) }) });
  if (!r.ok) log('patch fail', path, await r.text());
}
const getField = async (path, f) => { const j = await (await fetch(FS + '/' + path, { headers: owner })).json(); const v = j.fields && j.fields[f]; return v && (v.stringValue ?? v.integerValue ?? v.doubleValue ?? v.booleanValue); };
const menu = async (h, id) => { await hide(h); await h.click('#menuBtn'); await h.waitForTimeout(450); await h.click(id); await h.waitForTimeout(900); };
(async () => {
  const b = await chromium.launch();
  const dev = process.env.DEV || 'iPhone 13';
  const h = await (async () => { const p = await page(b, 'p'); return p; })();
  const stamp = Date.now() % 1e6;
  const uid = await signUp(h, '埃及测试', 'eg' + stamp + '@t.com');
  await patch('users/' + uid, { chips: 3000, nn: 20 });
  await h.waitForTimeout(1500);
  await h.evaluate(() => { location.hash = 'vip'; }); await h.waitForTimeout(700);
  await h.click('.vip-tabs [data-vt="slot"]'); await h.waitForTimeout(600);
  await h.screenshot({ path: QA + 'eg_lobby.png' });
  await h.click('.egtile[data-eg="2"]'); await h.waitForTimeout(500);
  log('loading shown', await h.evaluate(() => !document.querySelector('#egLoad').hidden)); await h.screenshot({ path: QA + 'eg_load.png' });
  await h.waitForTimeout(2200); log('loading gone', await h.evaluate(() => document.querySelector('#egLoad').hidden));
  await h.screenshot({ path: QA + 'eg_machine.png' });
  log('machine', await h.textContent('#egNo'), 'chips2', await h.textContent('#chips2'));
  const ow = await h.evaluate(() => [document.documentElement.scrollWidth, innerWidth, document.querySelector('main').scrollHeight, document.querySelector('main').clientHeight]);
  log('overflow (scrollW, innerW, mainScrollH, mainClientH)', ow);
  await h.click('#egSpeed'); await h.click('#egSpeed');
  let shotWin = false, shotWild = false, sumCost = 0, sumWin = 0;
  const bal = () => h.evaluate(async () => { return null; });
  for (let i = 0; i < Number(process.env.N || 25); i++) {
    await h.click('#egSpin');
    if (i === 0) { await h.waitForTimeout(450); await h.screenshot({ path: QA + 'eg_spinning.png' }); }
    if (i === 1) { await h.waitForTimeout(1250); await h.screenshot({ path: QA + 'eg_stopping.png' }); }
    for (let k = 0; k < 200; k++) { if (await h.evaluate(() => !window.__eg.eg.spinning)) break; if (!shotWild && await h.evaluate(() => !!document.querySelector('#egBoard .eg-cell.fx'))) { shotWild = true; await h.screenshot({ path: QA + 'eg_wild.png' }); } await h.waitForTimeout(80); }
    if (await h.evaluate(() => !document.querySelector('#bigwin').hidden)) { await h.waitForTimeout(1200); await h.screenshot({ path: QA + 'eg_bigwin.png' }); await h.click('#bigwin'); await h.waitForTimeout(800); }
    const won = await h.evaluate(() => document.querySelectorAll('#egBoard .eg-cell.won').length);
    if (won && !shotWin) { shotWin = true; await h.waitForTimeout(150); await h.screenshot({ path: QA + 'eg_win.png' }); }
    log('spin', i, (await h.textContent('#egMsg')).slice(0, 80), '| last', await h.textContent('#egLast'));
  }
  await h.waitForTimeout(1500);
  // the screen's balance equals the server's
  const cc = await getField('users/' + uid, 'chips'), nn = await getField('users/' + uid, 'nn');
  log('server chips', cc, 'nn', nn, '| shown', await h.textContent('#chips2'));
  const plays = await (await fetch(FS + '/users/' + uid + '/plays?pageSize=300', { headers: owner })).json();
  const ps = (plays.documents || []).map((d) => Object.fromEntries(Object.entries(d.fields).map(([k, v]) => [k, v.stringValue ?? v.doubleValue ?? v.integerValue])));
  log('plays', ps.length, 'games', [...new Set(ps.map((p) => p.game))].join(','));
  await h.click('#hdrTnRules'); await h.waitForTimeout(500); await h.screenshot({ path: QA + 'eg_rules.png' });
  log('rules sheet open', await h.evaluate(() => !document.querySelector('#rules-eg').hidden));
  await h.evaluate(() => { document.querySelector('#rules-eg').hidden = true; window.__tn.bigWin(12, 0.4, 3, '', 'egypt'); }); await h.waitForTimeout(2500); await h.screenshot({ path: QA + 'eg_bigwin_demo.png' });
  log('errors', errs.length ? errs : 'none');
  await b.close();
})();

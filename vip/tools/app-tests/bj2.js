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
  const h = await (await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 2 })).newPage();
  h.on('pageerror', (e) => errs.push(tag + ': ' + e.message)); h.on('dialog', (d) => d.accept());
  h.on('console', (m) => { if (m.type() === 'error' && !/firestore|Firestore|net::|favicon|Failed to load/.test(m.text())) errs.push(tag + ' console: ' + m.text().slice(0, 200)); });
  await h.route(/https:\/\/www\.gstatic\.com\/firebasejs\/[0-9.]+\/(firebase-[a-z-]+\.js)/, (route) => {
    const f = route.request().url().match(/(firebase-[a-z-]+\.js)/)[1];
    route.fulfill({ status: 200, contentType: 'text/javascript', body: require('fs').readFileSync(FBDIR + f, 'utf8').replace(/https:\/\/www\.gstatic\.com\/firebasejs\/10\.14\.1\//g, 'https://www.gstatic.com/firebasejs/10.12.2/') });
  });
  // the dealing function jams the emulator when three phones call it at once; this test doesn't need hands dealt
  if (false) await h.route(/127\.0\.0\.1:5001\//, (r) => r.abort());
  await h.addInitScript(() => { localStorage.setItem('gbc-sync-note', '1'); localStorage.setItem('gbc-dealer-promo', '1'); });
  await h.goto('http://127.0.0.1:8766/index.html?emu'); await h.waitForTimeout(3000);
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
  for (const t of ['1', '2', '3']) for (const c of ['bjTables', 'bjPriv']) await fetch(FS + '/' + c + '/' + t, { method: 'DELETE', headers: owner });
  const b = await chromium.launch();
  const h = await page(b, 'solo');
  const all = []; h.on('console', (m) => all.push(m.type() + ': ' + m.text().slice(0, 300)));
  const uid = await signUp(h, 'Solo', 'bjs' + Date.now() % 1e6 + '@t.com');
  await patch('users/' + uid, { chips: 5000 });
  await h.waitForTimeout(1500);
  await h.evaluate(() => { location.hash = 'bj'; });
  await h.waitForTimeout(1500);
  await h.click('#bjSeats .bj-seat[data-s="2"] button.bj-spot'); await h.waitForTimeout(1500);
  await h.click('#bjChips .chip[data-v="100"]');
  for (let i = 0; i < 40; i++) { if (await h.evaluate(() => window.__bj.bjS.docs['1'].phase !== 'bet')) break; await h.waitForTimeout(500); }
  await h.waitForTimeout(3000);
  const dump = () => h.evaluate(() => {
    const T = window.__bj.bjS.docs['1'];
    return { phase: T.phase, dealer: T.dealer.c.map((c) => c.r + c.s).join(' '), hands: T.seats[2] && T.seats[2].hands && T.seats[2].hands.map((x) => x.c.map((c) => c.r + c.s).join(' ')),
      domDealer: [...document.querySelectorAll('#bjDealer .card')].map((c) => c.dataset.k + '/' + c.style.opacity).join(' '),
      domSeat: [...document.querySelectorAll('.bj-seat[data-s="2"] .card')].map((c) => c.dataset.k + '/' + c.style.opacity).join(' ') };
  });
  log(await dump());
  await h.screenshot({ path: QA + 'bj_solo.png' });
  // reload mid-round
  await h.reload(); await h.waitForTimeout(4000);
  log('after reload', await dump());
  log(all.filter((x) => /bj|error/i.test(x)).slice(0, 10));
  log('errors', errs);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

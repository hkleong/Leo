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
  await fetch(FS + '/bjTables/1', { method: 'DELETE', headers: owner }); await fetch(FS + '/bjPriv/1', { method: 'DELETE', headers: owner });
  const b = await chromium.launch(); const h = await page(b, 'p');
  const uid = await signUp(h, '投降测试', 'sui' + (Date.now() % 1e6) + '@t.com');
  await patch('users/' + uid, { chips: 500 }); await h.waitForTimeout(1500);
  await h.evaluate(() => { location.hash = 'vip'; }); await h.waitForTimeout(600);
  await h.click('.vip-tabs [data-vt="bj"]'); await h.waitForTimeout(400); await h.click('.bjtile[data-t="1"]'); await h.waitForTimeout(1500);
  for (let r = 0; r < 4; r++) {
    if (await h.isVisible('#bjmSit')) { await h.click('#bjmSit'); await h.waitForTimeout(1500); }
    await h.click('#bjChips .chip[data-v="10"]'); await h.waitForTimeout(300);
    for (let k = 0; k < 30 && !(await h.isVisible('#bjActs')); k++) await h.waitForTimeout(500);
    if (!(await h.isVisible('#bjActs'))) { log('no turn this round'); await h.waitForTimeout(7000); continue; }
    await h.waitForTimeout(1500);
    await h.screenshot({ path: QA + 'bj_sur_btns.png' });
    await h.click('#bjActs [data-a="surrender"]'); await h.waitForTimeout(4500);
    await h.screenshot({ path: QA + 'bj_sur_done.png' });
    log('res', await h.textContent('#bjmRes'), 'bal', await h.textContent('#bjBal'));
    break;
  }
  log('errors', errs.length ? errs : 'none'); await b.close();
})();

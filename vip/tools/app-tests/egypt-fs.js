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
  const h = await page(b, 'p');
  const stamp = Date.now() % 1e6;
  const uid = await signUp(h, '埃及免费', 'egfs' + stamp + '@t.com');
  await patch('users/' + uid, { chips: 3000, nn: 0 });
  await h.waitForTimeout(1500);
  // the next paid spin starts free spins (emulator-only qa switch)
  let force = 1;
  await h.route(/127\.0\.0\.1:5001\/.*eclipseSpin/, async (route) => {
    const req = route.request(); let body = req.postData();
    try { const j = JSON.parse(body); if (force > 0 && j.data && j.data.machine !== 'warm') { j.data.qa = 'fs'; force--; } body = JSON.stringify(j); } catch (e) {}
    route.continue({ postData: body });
  });
  await h.evaluate(() => { location.hash = 'egypt'; }); await h.waitForTimeout(1500);
  const before = await getField('users/' + uid, 'chips');
  await h.click('#egSpin');
  const seen = {};
  const t0 = Date.now();
  for (let k = 0; k < 900; k++) {
    const st = await h.evaluate(() => ({ spin: window.__eg.eg.spinning, tease: !!document.querySelector('#egBoard.tease'), banner: !document.querySelector('#egBanner').hidden, free: document.querySelector('#v-egypt').classList.contains('free'), tag: !!document.querySelector('.eg-tag'), bw: !document.querySelector('#bigwin').hidden, sticky: document.querySelectorAll('#egBoard .eg-cell.sticky').length }));
    for (const key of ['tease', 'banner', 'tag', 'bw']) if (st[key] && !seen[key]) { seen[key] = 1; await h.screenshot({ path: QA + 'egfs_' + key + '.png' }); }
    if (st.free && st.sticky && !st.banner && !seen.freeplay) { seen.freeplay = 1; await h.waitForTimeout(700); await h.screenshot({ path: QA + 'egfs_free.png' }); }
    if (st.banner && seen.freeplay && !seen.end) { seen.end = 1; await h.screenshot({ path: QA + 'egfs_end.png' }); }
    if (st.bw) { await h.waitForTimeout(2500); await h.screenshot({ path: QA + 'egfs_bigwin.png' }); await h.click('#bigwin'); await h.waitForTimeout(1500); }
    if (!st.spin && Date.now() - t0 > 3000) break;
    await h.waitForTimeout(150);
  }
  log('seen', Object.keys(seen).join(','), 'secs', Math.round((Date.now() - t0) / 1000));
  log('msg', await h.textContent('#egMsg'), '| last', await h.textContent('#egLast'));
  await h.waitForTimeout(1500);
  const after = await getField('users/' + uid, 'chips');
  log('server', before, '->', after, '| shown', await h.textContent('#chips2'));
  log('errors', errs.length ? errs : 'none');
  await b.close();
})();

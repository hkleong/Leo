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
  const N = 3, P = [], ids = [];
  const stamp = Date.now() % 1e6;
  for (let i = 0; i < N; i++) {
    const h = await page(b, 'p' + i);
    const uid = await signUp(h, ['阿明', 'Lucy', '小王'][i], 'bj' + stamp + i + '@t.com');
    await patch('users/' + uid, { chips: 5000, nn: i === 1 ? 200 : 0 });
    P.push(h); ids.push(uid);
  }
  log('signed up', ids.length);
  await P[0].waitForTimeout(1500);
  for (const [i, h] of P.entries()) {
    await h.evaluate(() => { location.hash = 'vip'; });
    await h.waitForTimeout(600);
    await h.click('.vip-tabs [data-vt="bj"]');
    await h.waitForTimeout(500);
    if (i === 0) await h.screenshot({ path: QA + 'bj_lobby.png' });
    await h.click('.bjtile[data-t="1"]');
    await h.waitForTimeout(1500);
  }
  await P[0].screenshot({ path: QA + 'bj_empty.png' });
  const seatsWanted = [0, 2, 4];
  for (const [i, h] of P.entries()) {
    await h.click('#bjSeats .bj-seat[data-s="' + seatsWanted[i] + '"] button.bj-spot');
    await h.waitForTimeout(1500);
  }
  await P[0].waitForTimeout(800);
  await P[0].screenshot({ path: QA + 'bj_seated.png' });
  // bets
  const chipsFor = [[10], [5, 5], [25, 1]];
  for (const [i, h] of P.entries()) { for (const v of chipsFor[i]) { await h.click('#bjChips .chip[data-v="' + v + '"]'); await h.waitForTimeout(120); } }
  await P[0].waitForTimeout(1500);
  await P[1].screenshot({ path: QA + 'bj_bets.png' });
  // play rounds: each phone plays its own turn (hit under 12, else stand)
  let shots = 0, rounds = 0, lastRound = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 150000 && rounds < 3) {
    for (const [i, h] of P.entries()) {
      const st = await h.evaluate(() => {
        const { bjS, bjMine, bjTotal, bjVal } = window.__bj; const T = bjS.docs[bjS.cur]; if (!T) return null;
        const me = bjMine(T), my = me >= 0 && T.phase === 'play' && T.turn && T.turn.s === me;
        let tot = 0, two = false, pair = false;
        if (my) { const hd = T.seats[me].hands[T.turn.h]; tot = bjTotal(hd.c).t; two = hd.c.length === 2; pair = two && bjVal(hd.c[0]) === bjVal(hd.c[1]); }
        return { phase: T.phase, round: T.round, my, tot, two, pair, betRow: !document.querySelector('#bjBetRow').hidden, bet: me >= 0 ? T.seats[me].bet : -1, busy: bjS.busy };
      });
      if (!st) continue;
      if (st.round !== lastRound) { if (lastRound !== null) rounds++; lastRound = st.round; log('round', st.round, 'phase', st.phase); }
      if (st.my && !st.busy) {
        if (shots < 1) { await h.screenshot({ path: QA + 'bj_turn.png' }); shots++; }
        const can = async (x) => h.evaluate((x) => !document.querySelector('#bjActs [data-a="' + x + '"]').disabled, x);
        const a = st.pair && await can('split') ? 'split' : st.two && st.tot >= 10 && st.tot <= 11 ? 'double' : st.tot < 13 ? 'hit' : 'stand';
        log('p' + i, 'tot', st.tot, '->', a);
        await h.click('#bjActs [data-a="' + (a === 'double' && !(await can('double')) ? 'hit' : a) + '"]', { timeout: 4000 }).catch(() => log('click missed', a));
        await h.waitForTimeout(700);
      }
      if (st.phase === 'done' && shots < 2) { await h.waitForTimeout(2500); await h.screenshot({ path: QA + 'bj_done.png' }); shots = 2; }
      if (st.phase === 'bet' && st.betRow && st.bet === 0 && !st.busy) {
        const rb = await h.$('#bjRebet:not([disabled])');
        if (rb) { await rb.click(); await h.waitForTimeout(600); }
      }
    }
    await P[0].waitForTimeout(400);
  }
  for (const [i, uid] of ids.entries()) log('p' + i, 'chips', await getField('users/' + uid, 'chips'), 'nn', await getField('users/' + uid, 'nn'));
  await P[2].screenshot({ path: QA + 'bj_p2.png' });
  // English page
  await P[1].evaluate(() => { localStorage.setItem('ic-lang', 'en'); });
  await P[1].goto('http://127.0.0.1:8766/index.html?emu#bj'); await P[1].waitForTimeout(4000);
  await P[1].screenshot({ path: QA + 'bj_en.png' });
  // leave
  await P[0].click('#bjStand'); await P[0].waitForTimeout(1500);
  log('p0 seat after leave', await P[0].evaluate(() => window.__bj.bjMine(window.__bj.bjS.docs[window.__bj.bjS.cur])));
  log('errors', errs.length ? errs : 'none');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

// v2.0.6 on the emulator: a player withdraws CC to TNG (held at once), the admin marks one paid and rejects another (refund);
// the rules refuse a CC drop without a matching withdrawal, a mismatched amount and a bad phone number.
// WORK=<dir with rt/ and qa/> node tools/app-tests/withdraw.js   (site on :8766, emulator running)
const { chromium, devices } = require('playwright');
const ADM = 'imperial26club@gmail.com', PW = 'secret1';
const FS = 'http://127.0.0.1:8089/v1/projects/imperialclub-53433/databases/(default)/documents';
const AU = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const owner = { 'content-type': 'application/json', authorization: 'Bearer owner' };
const QA = (process.env.WORK || '/tmp/vipwork') + '/qa/';
const FBDIR = (process.env.WORK || '/tmp/vipwork') + '/rt/node_modules/firebase/';
const errs = [], T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1) + 's', ...a);
async function page(b, tag) {
  const h = await (await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 2 })).newPage();
  h.on('pageerror', (e) => errs.push(tag + ': ' + e.message)); h.on('dialog', (d) => d.accept());
  await h.route(/^https:/, (r) => r.abort());
  await h.route(/https:\/\/www\.gstatic\.com\/firebasejs\/[0-9.]+\/(firebase-[a-z-]+\.js)/, (route) => {
    const f = route.request().url().match(/(firebase-[a-z-]+\.js)/)[1];
    route.fulfill({ status: 200, contentType: 'text/javascript', body: require('fs').readFileSync(FBDIR + f, 'utf8').replace(/https:\/\/www\.gstatic\.com\/firebasejs\/10\.14\.1\//g, 'https://www.gstatic.com/firebasejs/10.12.2/') });
  });
  await h.addInitScript(() => { localStorage.setItem('gbc-sync-note', '1'); localStorage.setItem('gbc-dealer-promo', '1'); });
  await h.goto('http://127.0.0.1:8766/index.html?emu'); await h.waitForTimeout(3000);
  return h;
}
const hide = (h) => h.evaluate(() => { document.getElementById('boot')?.remove(); document.querySelectorAll('.sheet:not([hidden]), .promo:not([hidden]), #acPage').forEach((s) => { s.hidden = true; }); });
async function login(h, email, up) {
  await hide(h); await h.click('#menuBtn'); await h.waitForTimeout(400); await h.click('#drLogin'); await h.waitForTimeout(400);
  if (up) { await h.click('#acTabUp'); await h.fill('#acName', '提款测试'); await h.fill('#acPass2', up); } else await h.click('#acTabIn');
  await h.fill('#acEmail', email); await h.fill('#acPass', up || PW); await h.click('#acGo');
  for (let i = 0; i < 40; i++) { if (/^[A-Z0-9]{6}$/.test((await h.textContent('#drPid')) || '')) break; await h.waitForTimeout(500); }
  await h.waitForTimeout(1200); await hide(h);
}
const get = async (path) => (await (await fetch(FS + '/' + path, { headers: owner })).json()).fields || {};
const num = (f) => f ? +(f.integerValue ?? f.doubleValue) : undefined;
(async () => {
  const su = await (await fetch(AU + '/accounts:signUp?key=fake', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: ADM, password: PW, returnSecureToken: true }) })).json();
  if (su.localId) await fetch(AU + '/projects/imperialclub-53433/accounts:update', { method: 'POST', headers: owner, body: JSON.stringify({ localId: su.localId, emailVerified: true }) });
  const b = await chromium.launch();
  const adm = await page(b, 'admin'); await login(adm, ADM);
  const pl = await page(b, 'player'); const em = 'wd' + (Date.now() % 1e6) + '@t.com'; await login(pl, em, 'abcdef');
  const lg = await (await fetch(AU + '/accounts:signInWithPassword?key=fake', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: em, password: 'abcdef', returnSecureToken: true }) })).json();
  const uid = lg.localId, asPlayer = { 'content-type': 'application/json', authorization: 'Bearer ' + lg.idToken };
  await fetch(FS + '/users/' + uid + '?updateMask.fieldPaths=chips', { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { chips: { integerValue: '500' } } }) });
  await pl.waitForTimeout(1500);
  // the top-up sheet: renamed, no order list
  await pl.click('#addChips2'); await pl.waitForTimeout(500);
  log('pay sheet title', await pl.textContent('#paySheet h3'), '| order list gone', !(await pl.$('#payOrders')));
  await hide(pl);
  // withdraw from the menu
  await pl.click('#menuBtn'); await pl.waitForTimeout(400);
  log('menu buttons', await pl.textContent('#drTopup'), '/', await pl.textContent('#drWithdraw'));
  await pl.screenshot({ path: QA + 'wd_menu.png' });
  await pl.click('#drWithdraw'); await pl.waitForTimeout(600);
  log('balance shown', await pl.textContent('#wdHave'));
  await pl.fill('#wdAmt', '600'); await pl.fill('#wdPhone', '012-345 6789'); await pl.click('#wdGo'); await pl.waitForTimeout(300);
  log('too much ->', await pl.textContent('#wdMsg'));
  await pl.fill('#wdAmt', '120'); await pl.fill('#wdPhone', '12345'); await pl.click('#wdGo'); await pl.waitForTimeout(300);
  log('bad phone ->', await pl.textContent('#wdMsg'));
  await pl.fill('#wdPhone', '+60 12-345 6789');
  await pl.screenshot({ path: QA + 'wd_form.png' });
  await pl.click('#wdGo');
  for (let i = 0; i < 30 && !(await pl.isVisible('#wdDone')); i++) await pl.waitForTimeout(300);
  log('sent:', await pl.textContent('#wdDoneNote'), '|', await pl.textContent('#wdMsg'));
  await pl.screenshot({ path: QA + 'wd_done.png' });
  log('chips after request', num((await get('users/' + uid)).chips));
  // a second one to reject
  await pl.click('#wdAgain'); await hide(pl); await pl.click('#menuBtn'); await pl.waitForTimeout(400); await pl.click('#drWithdraw'); await pl.waitForTimeout(500);
  log('phone remembered', await pl.inputValue('#wdPhone'));
  await pl.fill('#wdAmt', '50'); await pl.click('#wdGo');
  for (let i = 0; i < 30 && !(await pl.isVisible('#wdDone')); i++) await pl.waitForTimeout(300);
  log('chips after 2nd', num((await get('users/' + uid)).chips));
  // admin
  await adm.waitForTimeout(1500);
  log('admin toast', await adm.$$eval('.toast', (t) => t.map((x) => x.textContent).join(' | ')), '| badge', await adm.textContent('#drAdminN'));
  await adm.click('#menuBtn'); await adm.waitForTimeout(400); await adm.click('#drAdmin'); await adm.waitForTimeout(500);
  await adm.click('#adTabW'); await adm.waitForTimeout(1200);
  log('tab', await adm.textContent('#adTabW'), '| cards', await adm.locator('#adWds .ad-wd').count());
  await adm.screenshot({ path: QA + 'wd_admin_list.png' });
  const c1 = adm.locator('#adWds .ad-wd').first();
  await c1.locator('header').click(); await adm.waitForTimeout(300);
  log('card', (await c1.locator('.ad-pinfo').textContent()));
  await adm.screenshot({ path: QA + 'wd_admin_card.png' });
  await c1.locator('.ad-wdbtns .btn:not(.ghost)').click(); await adm.waitForTimeout(1500);
  log('paid ->', await adm.textContent('#adMsg'));
  const c2 = adm.locator('#adWds .ad-wd').first();
  await c2.locator('header').click(); await adm.waitForTimeout(300);
  await c2.locator('.ad-wdbtns .btn.ghost').click(); await adm.waitForTimeout(1500);
  log('rejected ->', await adm.textContent('#adMsg'), '| left', await adm.locator('#adWds .ad-wd').count());
  log('chips at the end', num((await get('users/' + uid)).chips), '(expect 380)');
  const led = await (await fetch(FS + '/users/' + uid + '/ledger', { headers: owner })).json();
  log('ledger', (led.documents || []).map((d) => num(d.fields.amount) + ' ' + d.fields.note.stringValue).join(' | '));
  // rules
  const S = (v) => ({ stringValue: v }), N = (v) => ({ integerValue: String(v) });
  const r1 = await fetch(FS + '/users/' + uid + '?updateMask.fieldPaths=chips', { method: 'PATCH', headers: asPlayer, body: JSON.stringify({ fields: { chips: N(0) } }) });
  log('CC drop without a withdrawal refused:', r1.status === 403);
  const commit = (writes) => fetch(FS.replace('/documents', '/documents:commit'), { method: 'POST', headers: asPlayer, body: JSON.stringify({ writes }) });
  const base = 'projects/imperialclub-53433/databases/(default)/documents/';
  const wd = (id, cc, phone) => ({ update: { name: base + 'withdrawals/' + id, fields: { uid: S(uid), pid: S(''), email: S(''), name: S('x'), cc: N(cc), phone: S(phone), status: S('pending') } } });
  const us = (id, chips) => ({ update: { name: base + 'users/' + uid, fields: { chips: N(chips), lastWd: S(id) } }, updateMask: { fieldPaths: ['chips', 'lastWd'] } });
  const r2 = await commit([wd('x1', 300, '0123456789'), us('x1', 380 - 10)]);
  log('mismatched amount refused:', r2.status === 403);
  const r3 = await commit([wd('x2', 10, '12345'), us('x2', 370)]);
  log('bad phone refused:', r3.status === 403);
  const r4 = await commit([wd('x3', 10, '0123456789'), us('x3', 370)]);
  log('honest one allowed:', r4.ok);
  log('errors', errs.length ? errs : 'none');
  await b.close();
})();

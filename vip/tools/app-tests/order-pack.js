// v2.0.4 on the emulator: the player picks an NN package, pays, uploads the screenshot and sends the order;
// the admin hears about it, sees the details and the screenshot, and confirms (NN + 3 % gift arrive).
// WORK=<dir with rt/ and qa/> node tools/app-tests/order-pack.js   (site on :8766, emulator running)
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
  await h.route(/^https:/, (r) => r.abort());   // registered first: the later route below wins for the SDK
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
  if (up) { await h.click('#acTabUp'); await h.fill('#acName', '充值测试'); await h.fill('#acPass2', up); }
  else await h.click('#acTabIn');
  await h.fill('#acEmail', email); await h.fill('#acPass', up || PW); await h.click('#acGo');
  for (let i = 0; i < 40; i++) { if (/^[A-Z0-9]{6}$/.test((await h.textContent('#drPid')) || '')) break; await h.waitForTimeout(500); }
  await h.waitForTimeout(1200); await hide(h);
}
const field = async (path, f) => { const j = await (await fetch(FS + '/' + path, { headers: owner })).json(); const v = j.fields && j.fields[f]; return v && (v.stringValue ?? v.integerValue ?? v.doubleValue ?? v.booleanValue); };
(async () => {
  const su = await (await fetch(AU + '/accounts:signUp?key=fake', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: ADM, password: PW, returnSecureToken: true }) })).json();
  if (su.localId) await fetch(AU + '/projects/imperialclub-53433/accounts:update', { method: 'POST', headers: owner, body: JSON.stringify({ localId: su.localId, emailVerified: true }) });
  const b = await chromium.launch();
  // a fake "payment success" screenshot
  const sp = await b.newPage({ viewport: { width: 1080, height: 2340 } });
  await sp.setContent('<body style="margin:0;background:#1a4fd6;color:#fff;font:60px sans-serif;text-align:center"><div style="padding-top:500px">✔ 付款成功</div><div style="font-size:140px;margin-top:60px">RM100.00</div><div style="margin-top:80px;font-size:44px">LEONG HON KUEAN · 10/12/2026 15:42</div></body>');
  const shotPng = await sp.screenshot(); await sp.close();

  const adm = await page(b, 'admin');
  await login(adm, ADM); log('admin in', await adm.textContent('#drPid'));
  const pl = await page(b, 'player');
  const em = 'pk' + (Date.now() % 1e6) + '@t.com';
  await login(pl, em, 'abcdef'); log('player in', await pl.textContent('#drPid'));
  const uid = await pl.evaluate(() => new Promise((r) => { const i = indexedDB.open('firebaseLocalStorageDb'); i.onsuccess = () => { if (!i.result.objectStoreNames.contains('firebaseLocalStorage')) return r(null); const t = i.result.transaction('firebaseLocalStorage').objectStore('firebaseLocalStorage').getAll(); t.onsuccess = () => r(t.result[0] && t.result[0].value.uid); }; }));
  if (!uid) { log('player login failed', errs); await b.close(); return; }
  const nn0 = +(await field('users/' + uid, 'nn') || 0);
  // step 1: packages
  await pl.click('#addChips2'); await pl.waitForTimeout(600);
  log('step1 shown', await pl.isVisible('#payStep1'), '| packs', await pl.$$eval('.pay-pack', (x) => x.map((e) => e.textContent).join(' / ')), '| confirm disabled', await pl.$eval('#payNext', (e) => e.disabled));
  if (process.env.CUSTOM) await pl.fill('#payCustom', process.env.CUSTOM); else await pl.click('.pay-pack[data-p="' + (process.env.PACK || 100) + '"]');
  await pl.waitForTimeout(250);
  await pl.screenshot({ path: QA + 'pay_1.png' });
  await pl.click('#payNext'); await pl.waitForTimeout(500);
  log('step2 sum', await pl.textContent('#paySum'));
  await pl.screenshot({ path: QA + 'pay_2.png' });
  await pl.click('#payPaid'); await pl.waitForTimeout(400);
  log('step3 pack', await pl.textContent('#paySum3'), '| send disabled', await pl.$eval('#paySend', (e) => e.disabled));
  await pl.screenshot({ path: QA + 'pay_3.png' });
  await pl.setInputFiles('#payShot', { name: 'shot.png', mimeType: 'image/png', buffer: shotPng });
  for (let i = 0; i < 20 && await pl.$eval('#paySend', (e) => e.disabled); i++) await pl.waitForTimeout(250);
  log('shot size', await pl.evaluate(() => document.querySelector('#payShotImg').src.length));
  await pl.screenshot({ path: QA + 'pay_3b.png' });
  await pl.click('#paySend');
  for (let i = 0; i < 30 && !(await pl.isVisible('#payStep4')); i++) await pl.waitForTimeout(300);
  log('step4 shown', await pl.isVisible('#payStep4'), '| msg', await pl.textContent('#payMsg'));
  await pl.waitForTimeout(800);
  await pl.screenshot({ path: QA + 'pay_4.png' });
  // admin: toast + card
  await adm.waitForTimeout(1500);
  log('admin toast:', await adm.$$eval('.toast', (t) => t.map((x) => x.textContent).join('|')), '| badge', await adm.textContent('#drAdminN'));
  await adm.screenshot({ path: QA + 'pay_admin_toast.png' });
  await adm.click('#menuBtn'); await adm.waitForTimeout(400); await adm.click('#drAdmin'); await adm.waitForTimeout(500);
  await adm.click('#adTabO'); await adm.waitForTimeout(1500);
  log('push row', await adm.isVisible('#adPushRow'), '|', await adm.textContent('#adPushRow'));
  const card = adm.locator('.ad-order.ad-pack').first();
  log('folded at first', await card.evaluate((e) => e.classList.contains('fold')), '| shot loaded before open', await card.locator('.ad-shot img').count());
  await adm.screenshot({ path: QA + 'pay_admin_fold.png' });
  await card.locator('header').click(); await adm.waitForTimeout(1200);
  log('card:', (await card.locator('.ad-pinfo').textContent()), '| NN prefill', await card.locator('.ac-row input').inputValue(), '| gift', await card.locator('.ad-gift').inputValue());
  log('screenshot loaded', await card.locator('.ad-shot img').count());
  await card.scrollIntoViewIfNeeded(); await adm.screenshot({ path: QA + 'pay_admin_card.png' });
  await card.locator('.ad-shot').click(); await adm.waitForTimeout(400);
  log('viewer open', await adm.isVisible('#shotView')); await adm.screenshot({ path: QA + 'pay_admin_view.png' });
  await adm.click('#shotView'); await adm.waitForTimeout(200);
  await card.locator('.ac-row .btn:not(.ghost)').click(); await adm.waitForTimeout(2000);
  log('admin msg:', await adm.textContent('#adMsg'));
  await adm.waitForTimeout(1500); log('player nn', nn0, '->', await field('users/' + uid, 'nn'));
  // rules: a forged package price, and a receipt for someone else's order, are refused
  const tok = (await (await fetch(AU + '/accounts:signInWithPassword?key=fake', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: em, password: 'abcdef', returnSecureToken: true }) })).json()).idToken;
  const asPlayer = { 'content-type': 'application/json', authorization: 'Bearer ' + tok };
  const S = (v) => ({ stringValue: v }), N = (v) => ({ integerValue: String(v) });
  const forged = await fetch(FS + '/orders', { method: 'POST', headers: asPlayer, body: JSON.stringify({ fields: { uid: S(uid), pid: S(''), email: S(''), name: S('x'), rm: N(1), pack: N(500), ref: S(''), status: S('pending') } }) });
  log('forged pack price refused:', forged.status === 403);
  const okPack = await fetch(FS + '/orders', { method: 'POST', headers: asPlayer, body: JSON.stringify({ fields: { uid: S(uid), pid: S(''), email: S(''), name: S('x'), rm: N(1000), pack: N(1000), ref: S(''), status: S('pending') } }) });
  // v2.0.11: an amount of the player's own
  const cust = (pack, extra) => fetch(FS + '/orders', { method: 'POST', headers: asPlayer, body: JSON.stringify({ fields: { uid: S(uid), pid: S(''), email: S(''), name: S('x'), rm: N(pack), pack: N(pack), ref: S(''), status: S('pending'), ...extra } }) }).then((r) => r.status);
  log('custom 350 allowed:', (await cust(350, { custom: { booleanValue: true } })) === 200,
    '| custom 5 refused:', (await cust(5, { custom: { booleanValue: true } })) !== 200,
    '| custom 60000 refused:', (await cust(60000, { custom: { booleanValue: true } })) !== 200,
    '| 350 without custom refused:', (await cust(350, {})) !== 200,
    '| custom:false refused:', (await cust(2000, { custom: { booleanValue: false } })) !== 200,
    '| 2000 pack allowed:', (await cust(2000, {})) === 200);
  log('honest pack order allowed:', okPack.ok);
  const steal = await fetch(FS + '/receipts?documentId=nope123', { method: 'POST', headers: asPlayer, body: JSON.stringify({ fields: { uid: S(uid), data: S('x') } }) });
  log('receipt without own order refused:', steal.status === 403);
  log('errors', errs.length ? errs : 'none');
  await b.close();
})();

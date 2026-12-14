const { chromium, devices } = require('playwright');
const FS = 'http://127.0.0.1:8089/v1/projects/imperialclub-53433/databases/(default)/documents';
const owner = { 'content-type': 'application/json', authorization: 'Bearer owner' };
const ADM = 'imperial26club@gmail.com', PW = 'secret1';
const day = String(Math.floor((Date.now() + 28800000) / 86400000));
const val = (f) => f && (f.integerValue ?? f.doubleValue);
(async () => {
  const su = await (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: ADM, password: PW, returnSecureToken: true }) })).json();
  await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/imperialclub-53433/accounts:update', { method: 'POST', headers: owner, body: JSON.stringify({ localId: su.localId, emailVerified: true }) });
  const b = await chromium.launch();
  const mk = async () => { const h = await (await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 2 })).newPage(); h.errs = []; h.on('pageerror', e => h.errs.push(e.message)); await h.goto(process.argv[2] + '/index.html?emu'); await h.waitForTimeout(3000); return h; };
  const signIn = async (h, email, pw, up) => {
    await h.click('#menuBtn'); await h.waitForTimeout(350); await h.click('#drLogin'); await h.waitForTimeout(300);
    if (up) { await h.click('#acTabUp'); await h.fill('#acName', 'P'); await h.fill('#acPass2', pw); }
    await h.fill('#acEmail', email); await h.fill('#acPass', pw); await h.click('#acGo');
    const t0 = Date.now(); while (Date.now() - t0 < 15000 && !/^[0-9,.]+$/.test(await h.textContent('#chips2'))) await h.waitForTimeout(200);
    await h.waitForTimeout(800);
  };
  const P = await mk(); await signIn(P, 'p@example.com', 'abcdef', true);
  const uid = await P.evaluate(() => new Promise(r => { const i = indexedDB.open('firebaseLocalStorageDb'); i.onsuccess = () => { const t = i.result.transaction('firebaseLocalStorage').objectStore('firebaseLocalStorage').getAll(); t.onsuccess = () => r(t.result[0].value.uid); }; }));
  await fetch(FS + '/users/' + uid + '?updateMask.fieldPaths=chips', { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { chips: { integerValue: '1000' } } }) });
  await P.waitForTimeout(1500);
  // bet player 10 + banker 10 at table G
  await P.click('#vipBac .btile'); await P.waitForTimeout(1500);
  await P.waitForFunction(() => /请下注/.test(document.querySelector('#bacMsg').innerText) && !document.querySelector('#v-baccarat .spot').disabled, null, { timeout: 60000 });
  for (const k of ['player', 'player', 'banker', 'banker']) await P.click('#v-baccarat .spot[data-bac="' + k + '"]');
  await P.waitForFunction(() => /停止下注/.test(document.querySelector('#bacMsg').innerText), null, { timeout: 40000 });
  console.log('lock msg:', await P.textContent('#bacMsg'), '| spots disabled', await P.evaluate(() => document.querySelector('#v-baccarat .spot').disabled));
  await P.waitForFunction(() => /赢|和局/.test(document.querySelector('#bacMsg').innerText), null, { timeout: 60000 });
  await P.waitForTimeout(3000);
  const u = (await (await fetch(FS + '/users/' + uid, { headers: owner })).json()).fields;
  const d = (await (await fetch(FS + '/vipday/' + day, { headers: owner })).json()).fields;
  console.log('result:', await P.textContent('#bacMsg'), '| account chips', val(u.chips), '| staked', val(u.staked), '| vipNet', val(u.vipNet), '| day total', d && val(d.net));
  // the day reaches 20,000: everyone sees the maintenance screen and can't bet
  await fetch(FS + '/vipday/' + day, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { net: { integerValue: '20000' } } }) });
  await P.waitForTimeout(1500);
  console.log('cap reached: maintenance shown', await P.isVisible('#vipMaint'), '|', (await P.textContent('#vipMaint')).replace(/\s+/g, ' ').slice(0, 40));
  await P.screenshot({ path: 'qa/vip_maint.png' });
  // admin sees it and opens the room again
  const A = await mk(); await signIn(A, ADM, PW, false);
  await A.click('#menuBtn'); await A.waitForTimeout(350); await A.click('#drAdmin'); await A.waitForTimeout(1200);
  console.log('admin day box:', (await A.textContent('#adDay')).replace(/\s+/g, ' '));
  await A.screenshot({ path: 'qa/admin_day.png' });
  A.on('dialog', (dd) => dd.accept()); await A.click('#adDayReset'); await A.waitForTimeout(1500);
  await P.waitForTimeout(1000);
  console.log('after reset: maintenance shown', await P.isVisible('#vipMaint'), '| admin box', (await A.textContent('#adDay')).replace(/\s+/g, ' '));
  await A.click('#adTabP'); await A.waitForTimeout(1500);
  console.log('top winners box:', (await A.textContent('#adTop')).replace(/\s+/g, ' '));
  console.log('errors', P.errs, A.errs); await b.close();
})();

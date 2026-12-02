const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const h = await (await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 2 })).newPage(); const errs = [];
  h.on('pageerror', e => errs.push(e.message));
  await h.addInitScript(() => { localStorage.setItem('gbc-sync-note', '1'); });
  await h.goto(process.argv[2] + '/index.html?emu'); await h.waitForTimeout(2500);
  await h.evaluate(() => document.querySelectorAll('.sheet:not([hidden])').forEach(s => { s.hidden = true; }));
  await h.click('#menuBtn'); await h.waitForTimeout(350); await h.click('#drLogin'); await h.waitForTimeout(300);
  await h.click('#acTabUp'); await h.fill('#acName', 'Multi'); await h.fill('#acEmail', 'multi@example.com'); await h.fill('#acPass', 'abcdef'); await h.fill('#acPass2', 'abcdef'); await h.click('#acGo');
  const t0 = Date.now(); while (Date.now() - t0 < 15000 && !/^[0-9,]+$/.test(await h.textContent('#chips2'))) await h.waitForTimeout(200);
  await h.waitForTimeout(800);
  const uid = await h.evaluate(() => new Promise(r => { const i = indexedDB.open('firebaseLocalStorageDb'); i.onsuccess = () => { const t = i.result.transaction('firebaseLocalStorage').objectStore('firebaseLocalStorage').getAll(); t.onsuccess = () => r(t.result[0].value.uid); }; }));
  await fetch('http://127.0.0.1:8089/v1/projects/imperialclub-53433/databases/(default)/documents/users/' + uid + '?updateMask.fieldPaths=chips', { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' }, body: JSON.stringify({ fields: { chips: { integerValue: '1000' } } }) });
  await h.waitForTimeout(1500);
  const open = async (i) => { await h.click('#vipBtn'); await h.waitForTimeout(400); await (await h.$$('#vipBac .btile'))[i].click(); await h.waitForTimeout(1200); };
  const betBoth = async () => { for (const k of ['player', 'player', 'banker', 'banker']) await h.click('#v-baccarat .spot[data-bac="' + k + '"]'); };
  // wait until both G and I take bets, bet 10 + 10 on each
  for (let tries = 0; tries < 60; tries++) {
    const ok = await h.evaluate(() => true);
    await open(0); const g = await h.evaluate(() => !document.querySelector('#v-baccarat .spot').disabled && /请下注/.test(document.querySelector('#bacMsg').innerText));
    if (g) { await betBoth(); await open(2); if (await h.evaluate(() => !document.querySelector('#v-baccarat .spot').disabled)) { await betBoth(); break; } }
    await h.waitForTimeout(1500);
  }
  console.log('bets placed: wallet', await h.textContent('#v-baccarat .bal-mirror'), '| msg', await h.textContent('#bacMsg'));
  // follow the account for ~60 s
  const seen = [];
  for (let i = 0; i < 30; i++) { seen.push(await h.textContent('#chips2') + '/' + await h.textContent('#v-baccarat .bal-mirror')); await h.waitForTimeout(2000); }
  console.log('account/wallet over time:', [...new Set(seen)].join(' -> '));
  const plays = await (await fetch('http://127.0.0.1:8089/v1/projects/imperialclub-53433/databases/(default)/documents/users/' + uid + '/plays', { headers: { authorization: 'Bearer owner' } })).json();
  console.log('play log:', (plays.documents || []).map(d => d.fields.kind.stringValue + ' ' + d.fields.table.stringValue + ' ' + (d.fields.amount.integerValue || d.fields.amount.doubleValue) + ' @' + d.fields.at.timestampValue.slice(14, 19)).sort((a, b) => a.slice(-5).localeCompare(b.slice(-5))).join(' | '));
  console.log('queue left on phone:', await h.evaluate((u) => localStorage.getItem('gbc-vipq-' + u), uid));
  console.log('errors', errs); await b.close();
})();

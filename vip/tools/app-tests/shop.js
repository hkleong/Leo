const { chromium, devices } = require('playwright');
const ADM = 'imperial26club@gmail.com', PW = 'secret1';
const api = (path, body, auth) => fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/' + path + '?key=fake', { method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { authorization: 'Bearer owner' } : {}) }, body: JSON.stringify(body) }).then(r => r.json());
(async () => {
  // the club account, with a verified email (as a Google sign-in would give)
  const su = await api('accounts:signUp', { email: ADM, password: PW, returnSecureToken: true });
  await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/imperialclub-53433/accounts:update', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' }, body: JSON.stringify({ localId: su.localId, emailVerified: true }) });
  const b = await chromium.launch();
  const url = process.argv[2] + '/index.html?emu';
  const mk = async (dev) => { const ctx = await b.newContext({ ...devices[dev], deviceScaleFactor: 2 }); const h = await ctx.newPage(); h.errs = []; h.on('pageerror', e => h.errs.push(e.message)); h.on('console', m => { if (m.type() === 'warning' || m.type() === 'error') console.log('console', m.text().slice(0, 200)); }); await h.addInitScript(() => { localStorage.setItem('gbc-sync-note', '1'); }); await h.goto(url); await h.waitForTimeout(2500); await h.evaluate(() => document.querySelectorAll('.sheet:not([hidden])').forEach(s => { s.hidden = true; })); return h; };
  const waitNum = async (h) => { const t0 = Date.now(); while (Date.now() - t0 < 15000 && !/^[0-9,]+$/.test(await h.textContent('#chips2'))) await h.waitForTimeout(200); await h.waitForTimeout(500); };
  const login = async (h, email, pw, signup, name) => {
    await h.click('#menuBtn'); await h.waitForTimeout(350); await h.click('#drLogin'); await h.waitForTimeout(300);
    if (signup) { await h.click('#acTabUp'); await h.fill('#acName', name); await h.fill('#acPass2', pw); }
    await h.fill('#acEmail', email); await h.fill('#acPass', pw); await h.click('#acGo'); await waitNum(h); console.log('login', email, '->', await h.textContent('#acMsg'), '| chips', await h.textContent('#chips2'));
  };
  const A = await mk('iPhone 13');
  await login(A, ADM, PW, false);
  await A.click('#menuBtn'); await A.waitForTimeout(350);
  console.log('admin menu: shop', await A.isVisible('#drShop'), '| 管理', await A.isVisible('#drAdmin'));
  await A.click('#drShop'); await A.waitForTimeout(800);
  console.log('admin sees 上架 button', await A.isVisible('#shNew'));
  await A.click('#shNew'); await A.waitForTimeout(300);
  await A.setInputFiles('#shFile', '/home/user/Leo/casino/art/promo-xmas.webp'); await A.waitForTimeout(800);
  await A.fill('#shName', '圣诞写真'); await A.fill('#shDescIn', '高清圣诞写真一张'); await A.fill('#shPriceIn', '300');
  await A.screenshot({ path: 'qa/shop_add.png' });
  await A.click('#shAddGo');
  for (let i = 0; i < 40 && !(await A.isHidden('#shAdd')); i++) await A.waitForTimeout(250);
  console.log('upload msg', await A.textContent('#shAddMsg'), '| form closed', await A.isHidden('#shAdd'));
  await A.waitForTimeout(800);
  console.log('admin grid', await A.evaluate(() => [...document.querySelectorAll('#shGrid .sh-card b')].map(x => x.textContent).join(',')));
  await A.screenshot({ path: 'qa/shop_admin_grid.png' });
  await A.click('#shBack');

  // a player signs up, sees the shop, can't afford, gets chips from the admin, buys
  const P = await mk('iPhone SE');
  await login(P, 'pat@example.com', 'abcdef', true, 'Pat');
  const pid = await P.evaluate(() => document.querySelector('#payPid').textContent);
  await P.click('#menuBtn'); await P.waitForTimeout(350);
  console.log('player menu: shop', await P.isVisible('#drShop'), '| 管理', await P.isVisible('#drAdmin'));
  await P.click('#drShop'); await P.waitForTimeout(1000);
  console.log('player 上架 button', await P.isVisible('#shNew'));
  await P.screenshot({ path: 'qa/shop_player_grid.png' });
  await P.click('#shGrid .sh-card'); await P.waitForTimeout(500);
  console.log('locked', await P.isVisible('#shItLock'), '| buy btn', await P.textContent('#shItBuy'));
  P.on('dialog', d => d.accept());
  await P.click('#shItBuy'); await P.waitForTimeout(300); console.log('no chips:', await P.textContent('#shItMsg'));
  await P.screenshot({ path: 'qa/shop_item_locked.png' });
  // admin gives 1000
  await A.click('#menuBtn'); await A.waitForTimeout(350); await A.click('#drAdmin'); await A.waitForTimeout(400); await A.click('#adTabP');
  await A.fill('#adQ', pid); await A.click('#adSearch button'); await A.waitForTimeout(1500);
  await A.fill('#adAmt', '1000'); await A.fill('#adNote', '测试'); await A.click('#adAdd button[type=submit]'); await A.waitForTimeout(1500);
  console.log('admin:', await A.textContent('#adMsg'));
  await P.waitForTimeout(1500);
  console.log('player chips now', await P.textContent('#chips2'), '| shop shows', await P.textContent('#shChips'));
  await P.click('#shItBuy');
  for (let i = 0; i < 40 && /购买中/.test(await P.textContent('#shItMsg')); i++) await P.waitForTimeout(250);
  await P.waitForTimeout(1200);
  console.log('buy:', await P.textContent('#shItMsg'), '| chips', await P.textContent('#chips2'), '| lock', await P.isVisible('#shItLock'), '| full img', await P.evaluate(() => document.querySelector('#shItImg').src.length));
  await P.screenshot({ path: 'qa/shop_item_owned.png' });
  await P.click('#shItBuy'); await P.waitForTimeout(400); console.log('viewer open', await P.isVisible('#shViewer'));
  await P.click('#shViewX'); await P.click('#shItem [data-close]');
  await P.click('#shTabMine'); await P.waitForTimeout(300);
  console.log('my items', await P.evaluate(() => [...document.querySelectorAll('#shGrid .sh-card b')].map(x => x.textContent).join(',')));
  // admin takes it off the shelf: a new player no longer sees it, Pat keeps it
  await A.click('#adBack'); await A.click('#menuBtn'); await A.waitForTimeout(350); await A.click('#drShop'); await A.waitForTimeout(600);
  await A.click('#shGrid .sh-card'); await A.waitForTimeout(400); await A.click('#shItToggle'); await A.waitForTimeout(1200);
  console.log('admin toggle:', await A.textContent('#shItMsg'));
  await P.click('#shTabAll'); await P.waitForTimeout(800);
  console.log('player all items after 下架:', await P.evaluate(() => [...document.querySelectorAll('#shGrid .sh-card b')].map(x => x.textContent).join(',') || '(none)'));
  await P.click('#shTabMine'); await P.waitForTimeout(300);
  console.log('player mine after 下架:', await P.evaluate(() => [...document.querySelectorAll('#shGrid .sh-card b')].map(x => x.textContent).join(',')));
  console.log('errors', A.errs, P.errs);
  await b.close();
})();

const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch();
  for (const d of ['iPhone SE', 'iPhone 13', 'Pixel 7', 'iPhone 14 Pro Max', 'iPad Mini']) {
    const c = await b.newContext({ ...devices[d], deviceScaleFactor: 1 }); const h = await c.newPage();
    await h.route(/^https:/, (r) => r.abort());
    await h.goto('http://127.0.0.1:8766/index.html?emu'); await h.waitForTimeout(1500);
    await h.evaluate(() => { if (window.__boot) window.__boot.enter(); document.querySelectorAll('.sheet:not([hidden]), .promo:not([hidden])').forEach((s) => { s.hidden = true; }); location.hash = 'thor'; });
    await h.waitForTimeout(1200);
    const r = await h.evaluate(() => {
      const v = document.querySelector('#v-thor'), out = { vh: innerHeight, sh: document.scrollingElement.scrollHeight, view: v.hidden ? 'hidden' : 'shown' };
      out.parts = [...v.children].filter((e) => e.offsetParent || e.getClientRects().length).map((e) => (e.className || e.id).toString().slice(0, 18) + ':' + Math.round(e.getBoundingClientRect().top) + '+' + Math.round(e.getBoundingClientRect().height));
      const t = document.querySelector('#v-thor .btable'); out.inner = [...t.children].filter((e) => e.getClientRects().length).map((e) => (e.className || e.id).toString().slice(0, 16) + ':' + Math.round(e.getBoundingClientRect().height));
      return out;
    });
    console.log(d, JSON.stringify(r));
    await h.screenshot({ path: (process.env.WORK || '/tmp/vipwork') + '/qa/fit_' + d.replace(/ /g, '') + '.png' });
    await c.close();
  }
  await b.close();
})();

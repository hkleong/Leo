const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch();
  for (const d of ['iPhone SE', 'iPhone 13', 'iPhone 14 Pro Max']) {
    const c = await b.newContext({ ...devices[d], deviceScaleFactor: 1 }); const h = await c.newPage();
    await h.route(/^https:/, (r) => r.abort());
    await h.goto('http://127.0.0.1:8766/index.html?emu'); await h.waitForTimeout(1500);
    await h.evaluate(() => { document.querySelectorAll('.sheet:not([hidden]), .promo:not([hidden])').forEach((s) => { s.hidden = true; }); location.hash = 'thor'; });
    await h.waitForTimeout(1200);
    console.log(d, JSON.stringify(await h.evaluate(() => {
      const R = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; };
      const t = document.querySelector('#v-thor .btable'), cs = getComputedStyle(t);
      return { cab: R('#v-thor .btable'), pad: cs.padding, frame: cs.getPropertyValue('--frame-width'), board: R('#tnBoard'), crown: R('#v-thor .cabinet-crown'), msg: R('#tnMsg'), bar: R('#v-thor .tn-bar'), foot: R('#v-thor .bfoot') };
    })));
    await c.close();
  }
  await b.close();
})();

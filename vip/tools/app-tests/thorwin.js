// v1.6.3 雷神之锤: the multiplier in the sapphire and the big-win screen (Thor video in the top 2/3, money in the bottom 1/3).
// Needs the built test site on :8766 (no account needed). BROWSERS=chromium,msedge,webkit (default all three).
// Screenshots: qa/gem_<browser>_<device>_<page>.png, qa/bw_<browser>_<device>_<page>_<sec>s.png
const pw = require('playwright');
const QA = (process.env.WORK || '/tmp/vipwork') + '/qa/';
const errs = [];
(async () => {
  const want = (process.env.BROWSERS || 'chromium,msedge,webkit').split(',');
  for (const br of want) {
    const b = br === 'msedge' ? await pw.chromium.launch({ channel: 'msedge' }) : await pw[br].launch();
    for (const [d, pg] of [['iPhone 13', 'index'], ['iPhone SE', 'index'], ['iPhone 13', 'en'], ['iPhone SE', 'en']]) {
      const dev = { ...pw.devices[d] }; if (br === 'msedge' || br === 'chromium') delete dev.defaultBrowserType;
      if (br === 'webkit') { delete dev.isMobile; }   // webkit on Windows has no mobile emulation
      const c = await b.newContext({ ...dev, deviceScaleFactor: 2 }); const h = await c.newPage();
      const tag = br + '_' + d.replace(/ /g, '') + '_' + pg;
      h.on('pageerror', (e) => errs.push(tag + ': ' + e.message));
      await h.route(/^https:/, (r) => r.abort());
      await h.goto('http://127.0.0.1:8766/' + pg + '.html?emu'); await h.waitForTimeout(1500);
      await h.evaluate(() => { if (window.__boot) window.__boot.enter(); document.querySelectorAll('.sheet:not([hidden]), .promo:not([hidden])').forEach((s) => { s.hidden = true; }); location.hash = 'thor'; });
      await h.waitForTimeout(1200);
      // the multiplier: plain gem, then ×64 with the spin's win beside it
      const plain = await h.evaluate(() => { const g = document.querySelector('#tnGem').getBoundingClientRect(); return [Math.round(g.width), Math.round(g.height)]; });
      await h.evaluate(() => { window.__tn.tnMultShow(64); document.querySelector('#tnWinNow').textContent = '+36.8'; });
      await h.waitForTimeout(900);
      const gem = await h.evaluate(() => {
        const r = (s) => { const q = document.querySelector(s).getBoundingClientRect(); return [Math.round(q.left), Math.round(q.top), Math.round(q.right), Math.round(q.bottom)]; };
        return { gem: r('#tnGem'), mult: r('#tnMult'), win: r('#tnWinNow'), board: r('#tnBoard'), banner: r('#v-thor .tn-banner'), vh: innerHeight, sh: document.scrollingElement.scrollHeight };
      });
      console.log(tag, 'plain', plain, 'gem', JSON.stringify(gem));
      await h.screenshot({ path: QA + 'gem_' + tag + '.png' });
      await h.evaluate(() => { window.__tn.tnMultShow(1250); });
      await h.waitForTimeout(800);
      await h.screenshot({ path: QA + 'gem4_' + tag + '.png', clip: { x: 0, y: gem.banner[3] - 60, width: 390, height: 120 } });
      // big win: 1,234.5 on a bet of 5 (247× = 超级巨奖)
      await h.evaluate(() => { window.__bwDone = false; window.__tn.bigWin(1234.5, 5, 1, '', 'thor').then(() => { window.__bwDone = true; }); });
      const states = [];
      for (const [ms, shot] of [[1500, 0], [2200, 1], [500, 0], [500, 1], [1500, 0]]) {   // ~1.5 s, 3.7 s, 4.2 s, 4.7 s, 6.2 s
        await h.waitForTimeout(ms);
        const s = await h.evaluate(() => {
          const st = window.__tn.bwHero().state(), cv = document.querySelector('#bigwin .bw-hero canvas'), g = cv.getContext('2d').getImageData(0, 0, 360, 540).data;
          let n = 0; for (let i = 3; i < g.length; i += 16) if (g[i] > 0) n++;
          const r = (q) => { const e = document.querySelector(q).getBoundingClientRect(); return [Math.round(e.top), Math.round(e.bottom)]; };
          return { ...st, t: Math.round(st.t * 100) / 100, opaque: n, zap: document.querySelector('#bigwin').classList.contains('zap'), title: document.querySelector('.bw-t').textContent, hero: r('#bigwin .bw-hero canvas'), text: r('#bigwin .bw-t'), amt: r('#bigwin .bw-amt'), skip: r('#bigwin .bw-skip'), vh: innerHeight };
        });
        states.push(s);
        if (shot) await h.screenshot({ path: QA + 'bw_' + tag + '_' + (states.length) + '.png' });
      }
      console.log(tag, 'bigwin', JSON.stringify(states));
      // v1.6.6: early in the fly-in most of the canvas is empty; a wrong levels decision shows as a haze over all of it
      if (!(states[0].opaque < 40000)) errs.push(tag + ': haze over the whole Thor canvas (opaque ' + states[0].opaque + ', lim ' + states[0].lim + ')');
      if (states.some((x) => x.zaps === 0) && states[states.length - 1].zaps < 2) errs.push(tag + ': the strike flashes did not fire');
      await h.click('#bigwin'); await h.waitForTimeout(1500);
      const after = await h.evaluate(() => ({ hidden: document.querySelector('#bigwin').hidden, done: window.__bwDone, hero: window.__tn.bwHero().state().on }));
      console.log(tag, 'skip', JSON.stringify(after));
      if (!after.hidden || !after.done || after.hero) errs.push(tag + ': tap did not close the big win');
      await c.close();
    }
    await b.close();
  }
  console.log(errs.length ? 'ERRORS\n' + errs.join('\n') : 'no errors');
})();

const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const ROOT = (process.env.WORK || '/tmp/vipwork') + '/pages/docs/';
(async () => {
  const b = await chromium.launch();
  for (const [u, shot] of [['https://hkleong.github.io/Leo/vip/', 'moved_zh'], ['https://hkleong.github.io/Leo/vip/en.html', 'moved_en'], ['https://hkleong.github.io/Leo/vip-test/', 'moved_test']]) {
    const c = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 2 }); const h = await c.newPage();
    let went = null;
    await h.route(/.*/, (r) => {
      const url = new URL(r.request().url());
      if (url.hostname === 'imperial-club.web.app') { went = url.href; return r.fulfill({ status: 200, contentType: 'text/html', body: 'NEW SITE' }); }
      if (url.hostname !== 'hkleong.github.io') return r.abort();
      let p = decodeURIComponent(url.pathname.replace(/^\/Leo\//, '')); if (p.endsWith('/')) p += 'index.html';
      const f = path.join(ROOT, p); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
      r.fulfill({ status: 200, body: fs.readFileSync(f), contentType: f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : undefined });
    });
    await h.goto(u); await h.waitForTimeout(1500);
    await h.screenshot({ path: ROOT + '../../qa/' + shot + '.png' });
    await h.waitForTimeout(5500);
    console.log(u, '→', went || 'stayed');
    await c.close();
  }
  await b.close();
})();

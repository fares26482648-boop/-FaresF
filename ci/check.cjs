const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  // لا نلمس قاعدة بيانات اللعبة الحقيقية أثناء الاختبار
  await page.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => /GL_INVALID|Shader Error|THREE\.WebGLProgram/.test(m.text()) && console.log('CONSOLE', m.text().slice(0, 900)));
  await page.addInitScript(() => {
    localStorage.setItem('fares_racer_name_v1', 'test');
    localStorage.setItem('fares_player_id_v1', 'FR-TEST1234');
    localStorage.setItem('fares_racing_state_v4', JSON.stringify({ settings: { quality: 'high', adaptiveQuality: false } }));
    const gp = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (p) {
      return p === 0x9246 ? 'ANGLE (NVIDIA GeForce)' : gp.call(this, p);
    };
    const s = (window.__stats = { calls: 0, tris: 0, frames: [] });
    const wrap = (name, count) => {
      const f = WebGL2RenderingContext.prototype[name];
      WebGL2RenderingContext.prototype[name] = function (...a) { s.calls++; s.tris += count(a) / 3; return f.apply(this, a); };
    };
    wrap('drawArrays', (a) => a[2]); wrap('drawElements', (a) => a[1]);
    wrap('drawArraysInstanced', (a) => a[2] * a[3]); wrap('drawElementsInstanced', (a) => a[1] * a[4]);
    const tick = () => { if (s.calls) s.frames.push([s.calls, Math.round(s.tris)]); s.calls = 0; s.tris = 0; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  await page.goto('http://localhost:4173/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__dbg, null, { timeout: 600000 });
  await page.waitForTimeout(20000);
  await page.locator('text=ابدأ القيادة الحرة').first().click({ timeout: 120000 }).catch(() => console.log('NO START BUTTON'));
  const places = [['city'], ['dunes', -3480, -900, 0.95], ['desert', -2000, 300, 1.57], ['giza', -1750, -1000, -1.57], ['delta', 0, -2600, 3.14]];
  for (const [name, x, z, h] of places) {
    try {
      if (x !== undefined) await page.evaluate(([x, z, h]) => window.__dbg.teleportTo(x, z, 'test', h), [x, z, h]);
      await page.waitForTimeout(14000);
      await page.screenshot({ path: `/tmp/out/${name}.jpg`, type: 'jpeg', quality: 85, timeout: 180000 });
      console.log('STATS', name, JSON.stringify(await page.evaluate(() => window.__stats.frames.splice(0).slice(-3))));
    } catch (e) { console.log('FAILED', name, e.message.split('\n')[0]); }
  }
  await browser.close();
})();

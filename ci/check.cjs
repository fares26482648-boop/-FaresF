const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const run = async (tag, opts, places, quality = 'high') => {
  const page = await browser.newPage(opts);
  // لا نلمس قاعدة بيانات اللعبة الحقيقية أثناء الاختبار
  await page.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => /GL_INVALID|Shader Error|THREE\.WebGLProgram/.test(m.text()) && console.log('CONSOLE', m.text().slice(0, 900)));
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.log('LOG', m.type(), m.text().slice(0, 700)));
  await page.addInitScript((q) => {
    localStorage.setItem('fares_racer_name_v1', 'test');
    localStorage.setItem('fares_player_id_v1', 'FR-TEST1234');
    localStorage.setItem('fares_racing_state_v4', JSON.stringify({ settings: { quality: q, adaptiveQuality: false } }));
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
  }, quality);
  await page.goto('http://localhost:4173/', { waitUntil: 'load' });
  try { await page.waitForFunction(() => window.__dbg, null, { timeout: 150000 }); }
  catch (e) { console.log('NOENGINE', (await page.evaluate(() => document.body.innerText)).slice(0, 600)); await page.screenshot({ path: `/tmp/out/${tag}-fail.jpg`, timeout: 180000 }); throw e; }
  await page.waitForTimeout(18000);
  await page.locator('text=ابدأ القيادة الحرة').first().click({ timeout: 120000 }).catch(() => console.log('NO START BUTTON'));
  for (const [name, x, z, h, drive, clock] of places) {
    try {
      if (typeof x === 'string') {
        const info = await page.evaluate(([kind, n]) => {
          const all = window.__dbg.scene.children.filter((o) => o.type === 'Group');
          const pick = (s) => all.filter((o) => Math.abs(o.scale.x - s) < 0.001);
          let list, dist;
          if (kind === 'MOSQUE') { list = pick([54, 42, 52][n]); dist = 58; }
          else if (kind === 'BRICK') { list = pick(11); dist = 17; n = 0; }
          else { list = pick(5.1); dist = 9; n = 0; }
          if (!list.length) return 'NONE ' + kind;
          const o = list[0];
          window.__dbg.teleportTo(o.position.x, o.position.z + dist, 'test', Math.PI);
          return kind + ' count ' + list.length + ' at ' + o.position.x.toFixed(0) + ',' + o.position.z.toFixed(0);
        }, [x, z]);
        console.log('SPOT', info);
      } else if (x !== undefined) await page.evaluate(([x, z, h]) => window.__dbg.teleportTo(x, z, 'test', h), [x, z, h]);
      await page.waitForTimeout(9000);
      if (clock !== undefined && clock !== null) await page.evaluate((c) => { window.__dbg.dayClock = c; }, clock);
      if (clock !== undefined && clock !== null) await page.waitForTimeout(5000);
      if (drive) { await page.keyboard.down('ArrowUp'); await page.waitForTimeout(12000); }
      await page.screenshot({ path: `/tmp/out/${tag}-${name}.jpg`, type: 'jpeg', quality: 85, timeout: 180000 });
      if (drive) await page.keyboard.up('ArrowUp');
      console.log('STATS', tag, name, JSON.stringify(await page.evaluate(() => window.__stats.frames.splice(0).slice(-2))));
    } catch (e) { console.log('FAILED', name, e.message.split('\n')[0]); }
  }
  await page.close();
  };
  await run('pc', { viewport: { width: 1280, height: 720 } }, [['city'], ['sea', -900, -3748, 3.1416], ['nile', 330, 400, 1.5708], ['mosque0', 445, -1050, 3.1416]]);
  await run('spots', { viewport: { width: 1280, height: 720 } }, [['m1', 'MOSQUE', 0], ['m2', 'MOSQUE', 1], ['m3', 'MOSQUE', 2], ['brick', 'BRICK', 0], ['bus', 'BUS', 0]]);
  await browser.close();
})();

const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  await page.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.addInitScript(() => {
    localStorage.setItem('fares_racer_name_v1', 'test');
    localStorage.setItem('fares_player_id_v1', 'FR-TEST1234');
    localStorage.setItem('fares_racing_state_v4', JSON.stringify({ settings: { quality: 'medium', adaptiveQuality: false } }));
    const gp = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (p) { return p === 0x9246 ? 'ANGLE (NVIDIA GeForce)' : gp.call(this, p); };
  });
  await page.goto('http://localhost:4173/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__dbg, null, { timeout: 200000 });
  await page.waitForTimeout(15000);
  await page.locator('text=ابدأ القيادة الحرة').first().click({ timeout: 120000 }).catch(() => console.log('NO START BUTTON'));
  await page.waitForTimeout(30000);
  // draw-call breakdown
  console.log('BREAKDOWN', JSON.stringify(await page.evaluate(() => {
    const e = window.__dbg, out = {};
    e.cam.updateMatrixWorld();
    const walk = (o, key) => {
      if (!o.visible) return;
      if (o.isMesh || o.isSprite || o.isPoints || o.isLine) {
        const k = key + '|' + (o.isInstancedMesh ? 'inst' : o.type) + '|' + (o.material?.type || 'multi').replace('Mesh', '').replace('Material', '');
        out[k] = (out[k] || 0) + 1;
      }
      o.children.forEach((c) => walk(c, key));
    };
    const cars = new Map();
    e.traffic.forEach((t) => cars.set(t.car.group, 'traffic')); e.rivals.forEach((r) => cars.set(r.car.group, 'rival')); cars.set(e.playerCar.group, 'player');
    e.scene.children.forEach((c) => walk(c, cars.get(c) || (c.isGroup ? 'group' : c.type)));
    return { info: { calls: e.renderer.info.render.calls, tris: e.renderer.info.render.triangles, geos: e.renderer.info.memory.geometries, tex: e.renderer.info.memory.textures, programs: e.renderer.info.programs.length }, pr: e.renderer.getPixelRatio(), meshes: Object.entries(out).sort((a, b) => b[1] - a[1]).slice(0, 30) };
  })));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
  await page.evaluate(() => window.__dbg.teleportTo(160, -700, 'test', 0));
  await page.waitForTimeout(3000);
  await cdp.send('Profiler.start');
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(40000);
  const { profile } = await cdp.send('Profiler.stop');
  const self = new Map(), byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map(); profile.nodes.forEach((n) => (n.children || []).forEach((c) => parent.set(c, n.id)));
  const total = new Map();
  let all = 0;
  profile.samples.forEach((id, i) => {
    const dt = profile.timeDeltas[i] || 0; all += dt;
    const n = byId.get(id), k = n.callFrame.functionName + ' @' + n.callFrame.url.split('/').pop() + ':' + n.callFrame.lineNumber;
    self.set(k, (self.get(k) || 0) + dt);
    const seen = new Set(); let c = id;
    while (c) { const m = byId.get(c), kk = m.callFrame.functionName + ':' + m.callFrame.lineNumber + ':' + m.callFrame.columnNumber; if (m.callFrame.functionName && !seen.has(kk)) { seen.add(kk); total.set(kk, (total.get(kk) || 0) + dt); } c = parent.get(c); }
  });
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => (v / all * 100).toFixed(1) + '% ' + k);
  console.log('SELF\n' + top(self, 45).join('\n'));
  console.log('TOTAL\n' + top(total, 45).join('\n'));
  await browser.close();
})();

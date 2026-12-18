const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
  await page.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  page.setDefaultTimeout(240000);
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('CONSOLE', m.type(), m.text().slice(0, 300)); });
  await page.addInitScript(() => {
    localStorage.setItem('fares_racer_name_v1', 'test');
    localStorage.setItem('fares_player_id_v1', 'FR-TEST1234');
    localStorage.setItem('fares_racing_state_v4', JSON.stringify({ settings: { quality: 'medium', adaptiveQuality: false } }));
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 });
    const gp = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (p) { return p === 0x9246 ? 'ANGLE (NVIDIA GeForce)' : gp.call(this, p); };
  });
  await page.goto('http://localhost:4173/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__dbg, null, { timeout: 240000 });
  await page.waitForTimeout(20000);
  await page.screenshot({ path: '/tmp/out/00_menu.png', timeout: 240000 });
  await page.locator('text=ابدأ القيادة الحرة').first().click({ timeout: 120000 }).catch(() => console.log('NO START BUTTON'));
  await page.waitForTimeout(30000);
  await page.screenshot({ path: '/tmp/out/01_start.png', timeout: 240000 });
  const stats = (tag) => page.evaluate((tag) => {
    const e = window.__dbg, a = e.ambient, p = e.playerCar.group.position;
    if (!a) return tag + ' NO AMBIENT';
    const pr = e.city.probeRoad;
    const cars = a.cars.map((c) => ({ off: c.group.visible && pr(c.group.position.x, c.group.position.z, c.group.position.y) === null, ready: c.modelReady, vis: c.group.visible, parked: c.parked, d: Math.round(Math.hypot(c.group.position.x - p.x, c.group.position.z - p.z)), dy: +(c.group.position.y - p.y).toFixed(2) }));
    return tag + ' ' + JSON.stringify({ map: e.city.mapId, pathLen: Math.round(a.path.length), total: cars.length, ready: cars.filter((c) => c.ready).length, visible: cars.filter((c) => c.vis).length, parked: cars.filter((c) => c.parked).length, parkedVisible: cars.filter((c) => c.parked && c.vis).length, within100: cars.filter((c) => c.vis && c.d < 100).length, within250: cars.filter((c) => c.vis && c.d < 250).length, player: [p.x | 0, p.y.toFixed(2), p.z | 0], offRoad: cars.filter((c) => c.off).length, probed: a.path.probed, playerVisible: e.playerCar.group.visible, dyRange: [Math.min(...cars.map((c) => c.dy)), Math.max(...cars.map((c) => c.dy))] });
  }, tag);
  const diag = (tag) => page.evaluate((tag) => {
    const e = window.__dbg, w = e.city, a = e.ambient;
    const wp = w.waypoints, out = [];
    for (let i = 0; i < wp.length; i += Math.max(1, Math.floor(wp.length / 8))) {
      const q = wp[i];
      out.push([Math.round(q.x), +q.y.toFixed(1), Math.round(q.z), w.probeRoad(q.x, q.z, q.y), w.probeRoad(q.x, q.z, q.y + 15)]);
    }
    const bad = a ? a.cars.filter((c) => c.group.visible && w.probeRoad(c.group.position.x, c.group.position.z, c.group.position.y) === null).slice(0, 6).map((c) => ({ parked: c.parked, lane: +c.lane.toFixed(1), x: Math.round(c.group.position.x), z: Math.round(c.group.position.z) })) : [];
    const parked = a ? a.cars.filter((c) => c.parked).map((c) => ({ lane: +c.lane.toFixed(1), along: Math.round(c.along), vis: c.group.visible })) : [];
    return tag + ' DIAG ' + JSON.stringify({ roadMeshes: w.roadMeshCount, wpCount: wp.length, probes: out, bad, parked });
  }, tag);
  const shots = async (id) => {
    console.log(await diag('DIAG ' + id));
    await page.locator('text=رفض').first().click({ timeout: 1500 }).catch(() => {});
    console.log(await stats('STATS ' + id));
    await page.screenshot({ path: `/tmp/out/${id}_chase.png` });
    // overview camera
    await page.evaluate(() => {
      const e = window.__dbg;
      if (!e.__hooked) {
        e.__hooked = true;
        const orig = e.renderer.render.bind(e.renderer);
        e.renderer.render = (s, c) => { if (e.__ov) { const p = e.playerCar.group.position; c.position.set(p.x + e.__ov[0], p.y + e.__ov[1], p.z + e.__ov[2]); c.lookAt(p.x, p.y + 1, p.z); c.updateMatrixWorld(); } return orig(s, c); };
        if (e.composer) { const oc = e.composer.render.bind(e.composer); e.composer.render = (d) => { if (e.__ov) { const c = e.cam, p = e.playerCar.group.position; c.position.set(p.x + e.__ov[0], p.y + e.__ov[1], p.z + e.__ov[2]); c.lookAt(p.x, p.y + 1, p.z); c.updateMatrixWorld(); } return oc(d); }; }
      }
      e.__ov = [0, 70, 60];
    });
    await page.waitForTimeout(4000);
    await page.screenshot({ path: `/tmp/out/${id}_overview.png` });
    await page.evaluate(() => { window.__dbg.__ov = [30, 12, -40]; });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: `/tmp/out/${id}_ahead.png` });
    await page.evaluate(() => { window.__dbg.__ov = null; });
  };
  await shots('detroit');
  for (const map of ['highway', 'paris', 'rio']) {
    await page.evaluate((m) => window.__dbg.setRaceMap(m), map).catch((e) => console.log('SETMAP FAIL', map, e.message));
    await page.waitForTimeout(25000);
    await shots(map);
  }
  // drive forward on the last map and check collisions don't throw
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(15000);
  console.log(await stats('STATS drive'));
  await page.screenshot({ path: '/tmp/out/zz_drive.png', timeout: 240000 });
  await browser.close();
})();

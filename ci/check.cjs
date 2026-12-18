const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const cars = async (opts) => {
    opts = opts;
    const page = await browser.newPage(opts); page.setDefaultTimeout(240000);
    await page.route((u) => u.hostname !== 'localhost', (r) => r.abort());
    page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|irestore|Firebase/.test(m.text()) && console.log('LOG', m.text().slice(0, 500)));
    await page.addInitScript(() => {
      localStorage.setItem('fares_racer_name_v1', 'test');
      localStorage.setItem('fares_player_id_v1', 'FR-TEST1234');
      localStorage.setItem('fares_racing_state_v4', JSON.stringify({ settings: { quality: 'high', adaptiveQuality: false } }));
      const gp = WebGL2RenderingContext.prototype.getParameter;
      WebGL2RenderingContext.prototype.getParameter = function (p) { return p === 0x9246 ? 'ANGLE (NVIDIA GeForce)' : gp.call(this, p); };
    });
    await page.goto('http://localhost:4173/', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__dbg, null, { timeout: 150000 });
    await page.waitForTimeout(15000);
    await page.locator('text=ابدأ القيادة الحرة').first().click({ timeout: 120000 }).catch(() => console.log('NO START BUTTON'));

    await page.waitForTimeout(20000);

    const dbgRes = await page.evaluate(() => { const e = window.__dbg, c = e.city; const seen = new Set(); const boxes = [];
      for (const k in c.solids) for (const b of c.solids[k]) if (!seen.has(b)) { seen.add(b); boxes.push(b); }
      let onRoad = 0; const bad = [];
      for (const b of boxes) { const r = c.getRoadSurfaceAt(b.x, b.z, 0.6); if (r && r.y >= b.minY - 0.3 && r.y <= b.maxY - 0.3 && r.y + 2.2 > b.minY && b.maxY - r.y > 0.5) { onRoad++; if (bad.length < 12) bad.push([Math.round(b.x), Math.round(b.z), +b.minY.toFixed(1), +b.maxY.toFixed(1), +r.y.toFixed(1)]); } }
      const W = 640, H = 860, sc = 0.355; const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'); g.fillStyle = '#111'; g.fillRect(0, 0, W, H);
      const X = (x) => W / 2 + x * sc, Z = (z) => H / 2 + z * sc;
      g.fillStyle = '#556'; for (let x = -900; x <= 900; x += 4) for (let z = -1200; z <= 1200; z += 4) if (c.getRoadSurfaceAt(x, z, 1.5)) g.fillRect(X(x), Z(z), 2, 2);
      g.strokeStyle = '#f33'; g.lineWidth = 1; for (const b of boxes) g.strokeRect(X(b.x - b.hw), Z(b.z - b.hd), Math.max(1, b.hw * 2 * sc), Math.max(1, b.hd * 2 * sc));
      return { n: boxes.length, onRoad, bad, png: cv.toDataURL('image/png') }; });
    require('fs').writeFileSync('/tmp/out/solids.png', Buffer.from(dbgRes.png.split(',')[1], 'base64'));
    console.log('SOLIDS', dbgRes.n, 'onRoad', dbgRes.onRoad, JSON.stringify(dbgRes.bad));
    console.log('TRAFFIC', await page.evaluate(() => { const a = window.__dbg.ambient; return a ? a.cars.length + ' cov ' + a.roadCoverage.toFixed(2) + ' cars, ready ' + a.cars.filter(c => c.modelReady).length + ', visible ' + a.cars.filter(c => c.group.visible).length : 'NO AMBIENT'; }));
    await page.screenshot({ path: '/tmp/out/traffic-start.jpg', type: 'jpeg', quality: 85, timeout: 180000 });
    for (let k = 0; k < 3; k++) {
      const ok = await page.evaluate((k) => { const e = window.__dbg; const c = e.ambient.cars.filter(c => c.modelReady && !c.parked)[k * 3]; if (!c) return false; const p = c.group.position; const h = c.group.rotation.y; e.teleportTo(p.x + Math.sin(h) * 14, p.z + Math.cos(h) * 14, 'test', h); return true; }, k);
      await page.waitForTimeout(6000);
      await page.screenshot({ path: `/tmp/out/traffic-behind${k}.jpg`, type: 'jpeg', quality: 85, timeout: 180000 });
      console.log('BEHIND', k, ok);
    }
    for (let k = 0; k < 2; k++) {
      const ok = await page.evaluate((k) => { const e = window.__dbg; const c = e.ambient.cars.filter(c => c.modelReady && c.parked)[k * 2]; if (!c) return false; const p = c.group.position; const h = c.group.rotation.y; e.teleportTo(p.x + Math.sin(h) * 12, p.z + Math.cos(h) * 12, 'test', h); return true; }, k);
      await page.waitForTimeout(6000);
      await page.screenshot({ path: `/tmp/out/traffic-parked${k}.jpg`, type: 'jpeg', quality: 85, timeout: 180000 });
      console.log('PARKED', k, ok);
    }
    await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
    await page.evaluate(() => {
      const e = window.__dbg;
      const hook = (obj) => {
        const orig = obj.render.bind(obj);
        obj.render = (...a) => {
          const g = e.playerCar.group;
          if (window.__side) {
            const h = g.rotation.y, c = Math.cos(h), s = Math.sin(h);
            const [dx, dy, dz] = window.__side;
            e.cam.position.set(g.position.x + dx * c + dz * s, g.position.y + dy, g.position.z - dx * s + dz * c);
            e.cam.lookAt(g.position.x, g.position.y + 0.6, g.position.z);
            e.cam.updateMatrixWorld(true);
          }
          return orig(...a);
        };
      };
      hook(e.renderer);
      if (e.composer) hook(e.composer);
    });
    const ids = ['chevrolet_camaro_1le', 'renault_megane_grand_tour_2009', 'ford_e450_ambulance_2003', 'lotus_exige_cup_380_2017',
      'aston_martin_vantage_gte_2018', 'tuktuk_classic', 'jeep_gladiator_2020', 'brisbane_metro_bus_25', 'toyota_hiace_microbus'];
    for (const id of ids) {
      try {
        await page.evaluate((id) => { window.__dbg.selectCar(id); {const w=window.__dbg.city.waypoints[0]; window.__dbg.teleportTo(w.x, w.z, 'test', window.__dbg.city.startHeading);}; }, id);
        await page.waitForTimeout(14000);
        const big = id.includes('bus');
        await page.evaluate((v) => { window.__side = v; }, big ? [-15, 2.2, 0] : [-6, 1.1, -0.6]);
        await page.waitForTimeout(3000);
        const info = await page.evaluate(() => {
          const e = window.__dbg, car = e.playerCar;
          car.group.updateMatrixWorld(true);
          const V = e.cam.position.constructor;
          return car.wheels.map((w) => {
            const p = new V(); w.spinGroup.getWorldPosition(p);
            const r = w.actualRadius || e.playerSpec.wheelRadius;
            return +(p.y - r).toFixed(3);
          }).join(' ') + ' | bodyLift ' + (car.group.userData.lift ?? 0).toFixed(3) + ' road y ' + e.roadSurfaceAt(car.group.position.x, car.group.position.z, car.group.position.y).toFixed(3);
        });
        console.log('CAR', id, 'tyre bottom:', info);
        await page.screenshot({ path: `/tmp/out/car-${id}.jpg`, type: 'jpeg', quality: 88, timeout: 180000 });
        await page.evaluate(() => { window.__side = null; });
      } catch (err) { console.log('FAILED', id, err.message.split('\n')[0]); }
    }
    await page.close();
  };
  await cars({ viewport: { width: 1000, height: 560 } });
  await browser.close();
})();

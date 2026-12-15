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
          else { list = pick(5.1); dist = 7; n = 0; }
          if (!list.length) return 'NONE ' + kind;
          const o = list[0];
          window.__dbg.teleportTo(o.position.x, o.position.z + dist, 'test', 0);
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
  const cars = async (opts) => {
    const page = await browser.newPage(opts);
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
        await page.evaluate((id) => { window.__dbg.selectCar(id); window.__dbg.teleportTo(445, -1055, 'test', 0); }, id);
        await page.waitForTimeout(16000);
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
        if (id === 'chevrolet_camaro_1le' || id === 'toyota_hiace_microbus') {
          await page.evaluate(() => window.__dbg.teleportTo(445, -900, 'test', 0));
          await page.waitForTimeout(3000);
          await page.keyboard.down('ArrowUp'); await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(9000);
          const drive = await page.evaluate(() => {
            const e = window.__dbg;
            const low = (car) => { car.group.updateMatrixWorld(true); const V = e.cam.position.constructor;
              return car.wheels.map((w) => { const p = new V(); w.spinGroup.getWorldPosition(p);
                return +(p.y - (w.actualRadius || 0.34) - e.roadSurfaceAt(p.x, p.z, car.group.position.y)).toFixed(3); }).join(' '); };
            return 'player ' + low(e.playerCar) + ' | tilt ' + e.playerCar.bodyTiltGroup.rotation.z.toFixed(3) +
              ' | traffic ' + e.traffic.filter((t) => t.car.group.visible).slice(0, 5).map((t) => '[' + low(t.car) + ']').join(' ');
          });
          console.log('CAR', id, 'driving, gap to road:', drive);
          await page.keyboard.up('ArrowUp'); await page.keyboard.up('ArrowLeft');
        }
      } catch (err) { console.log('FAILED', id, err.message.split('\n')[0]); }
    }
    await page.close();
  };
  await cars({ viewport: { width: 1000, height: 560 } });
  await browser.close();
})();

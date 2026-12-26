const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 900, height: 560 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    const patch = (proto) => { const orig = proto.getParameter; proto.getParameter = function (p) { if (p === 0x9246) return 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060, OpenGL 4.5)'; if (p === 0x9245) return 'Google Inc. (NVIDIA)'; return orig.call(this, p); }; };
    patch(WebGLRenderingContext.prototype); if (window.WebGL2RenderingContext) patch(WebGL2RenderingContext.prototype);
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 }); Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 });
    window.__manual = false; window.__vt = 0; window.__q = [];
    const realNow = performance.now.bind(performance); const realRaf = window.requestAnimationFrame.bind(window);
    performance.now = () => (window.__manual ? window.__vt : realNow()); window.__realNow = realNow;
    window.requestAnimationFrame = (cb) => { if (window.__manual) { window.__q.push(cb); return 1; } return realRaf(cb); };
  });
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  page.on('pageerror', (e) => errors.push('PAGEERR ' + e.message));
  await page.goto('http://localhost:4173/', { waitUntil: 'load' });
  try { await page.waitForFunction(() => window.__fr, null, { timeout: 300000 }); } catch (e) { console.log('NO ENGINE'); await browser.close(); return; }
  fs.mkdirSync('/tmp/out', { recursive: true });
  const CARS = (process.env.CARS || 'chevrolet_camaro_1le,renault_megane_grand_tour_2009,lotus_exige_cup_380_2017,aston_martin_vantage_gte_2018,jeep_gladiator_2020,toyota_hiace_microbus,ford_e450_ambulance_2003,tuktuk_classic,brisbane_metro_bus_25').split(',');
  for (const id of CARS) {
    const t0 = Date.now();
    await page.evaluate(async (id) => {
      const e = window.__fr; window.__manual = false;
      e.setShowroomMode(false); e.selectCar(id, undefined); e.startFreeDrive();
      const wps = e.city.waypoints; const a = wps[0], b = wps[3];
      e.teleportTo(a.x, a.z, '', Math.atan2(-(b.x - a.x), -(b.z - a.z)));
      let last = -1, stable = 0;
      for (let k = 0; k < 60 && stable < 4; k++) { await new Promise((r) => setTimeout(r, 700)); let n = 0; e.playerCar.group.traverse((o) => { if (o.isMesh) n++; }); if (n === last && n > 4) stable++; else stable = 0; last = n; }
      await new Promise((r) => setTimeout(r, 1500));
    }, id);
    const res = await page.evaluate(async ({ id, NS }) => {
      const e = window.__fr;
      window.__vt = window.__realNow(); window.__manual = true; window.__q.length = 0;
      const realRender = e.renderer.render.bind(e.renderer);
      const ZERO = { gas: false, brake: false, left: false, right: false, hb: false, nitro: false, speedBoost: false };
      const step = (n, inp) => { e.renderer.render = () => {}; for (let k = 0; k < n; k++) { e.setInputs({ ...ZERO, ...inp }); window.__vt += 1000 / 60; e.tick(); window.__q.length = 0; } e.renderer.render = realRender; };
      const g = e.playerCar.group; const V = e.cam.position.constructor;
      const out = []; const info = {};
      const idxs = []; const seen = new Set();
      e.playerCar.wheels.forEach((w, i) => { const k = (w.isFront ? 'F' : 'R') + w.side; if (!seen.has(k) && seen.size < 4) { seen.add(k); idxs.push(i); } });

      const measure = (tag) => {
        g.updateMatrixWorld(true);
        const V3 = e.cam.position.constructor, M4 = e.cam.matrixWorld.constructor;
        const wheelSet = new Set(); e.playerCar.wheels.forEach((w) => { w.steerPivot.traverse((o) => wheelSet.add(o)); });
        const bodyMeshes = []; g.traverse((o) => { if (!o.isMesh || wheelSet.has(o) || !o.geometry) return; let v = o.visible, p = o.parent; while (p && v) { v = p.visible; p = p.parent; } if (v && !/caliper|rotor|brake|disc|disk/i.test((o.name || '') + ' ' + (o.parent?.name || ''))) bodyMeshes.push(o); });
        const res = [];
        const inv = new M4(); const v = new V3();
        e.playerCar.wheels.forEach((w, wi) => {
          w.suspPivot.updateMatrixWorld(true); inv.copy(w.suspPivot.matrixWorld).invert();
          // tire extents in suspPivot-local frame (spin ignored: radial only)
          let R = 0, x0 = 1e9, x1 = -1e9; const rel = new M4();
          w.spinGroup.traverse((o) => { if (!o.isMesh || !o.visible || o === w.blurDisc || o === w.contactPatch || !o.geometry) return; const pos = o.geometry.getAttribute('position'); rel.multiplyMatrices(inv, o.matrixWorld); const st = Math.max(1, Math.floor(pos.count / 3000)); for (let i = 0; i < pos.count; i += st) { v.fromBufferAttribute(pos, i).applyMatrix4(rel); const r = Math.hypot(v.y, v.z); if (r > R) R = r; if (r > 0.6 * R || true) { if (v.x < x0) x0 = v.x; if (v.x > x1) x1 = v.x; } } });
          // restrict x-range to the outermost tire only: use tire (largest radius) vertices
          let tx0 = 1e9, tx1 = -1e9;
          w.spinGroup.traverse((o) => { if (!o.isMesh || !o.visible || o === w.blurDisc || o === w.contactPatch || !o.geometry) return; const pos = o.geometry.getAttribute('position'); rel.multiplyMatrices(inv, o.matrixWorld); const st = Math.max(1, Math.floor(pos.count / 3000)); for (let i = 0; i < pos.count; i += st) { v.fromBufferAttribute(pos, i).applyMatrix4(rel); if (Math.hypot(v.y, v.z) > 0.93 * R) { if (v.x < tx0) tx0 = v.x; if (v.x > tx1) tx1 = v.x; } } });
          let n = 0, maxD = 0, worst = '', worstAt = null; const rimR = 0.56 * R; const hist = {};
          const m2 = new M4();
          for (const bm of bodyMeshes) {
            const pos = bm.geometry.getAttribute('position'); if (!pos) continue; m2.multiplyMatrices(inv, bm.matrixWorld);
            for (let i = 0; i < pos.count; i++) {
              v.fromBufferAttribute(pos, i).applyMatrix4(m2);
              if (v.x < tx0 + 0.004 || v.x > tx1 - 0.004) continue;
              const r = Math.hypot(v.y, v.z); if (r > R - 0.004 || r < rimR) continue;
              if (v.y < -R * 0.55) continue; // road-level skirt/shadow bits below hub
              n++; const d = R - r; hist[bm.name || bm.parent?.name || '?'] = (hist[bm.name || bm.parent?.name || '?'] || 0) + 1;
              if (d > maxD) { maxD = d; worst = bm.name || bm.parent?.name || '?'; worstAt = [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)]; }
            }
          }
          res.push({ w: (w.isFront ? 'F' : 'R') + (w.side > 0 ? 'R' : 'L') + wi, R: +R.toFixed(3), tire: [+tx0.toFixed(3), +tx1.toFixed(3)], n, maxD: +maxD.toFixed(3), worst, worstAt, top: Object.entries(hist).sort((a, b) => b[1] - a[1]).slice(0, 3) });
        });
        info['m_' + tag] = res;
      };
      const capture = (tag, kinds) => {
        measure(tag);
        if (NS) return;
        g.updateMatrixWorld(true);
        for (const wi of idxs) {
          const w = e.playerCar.wheels[wi]; const wp = new V(); w.spinGroup.getWorldPosition(wp);
          const loc = g.worldToLocal(wp.clone());
          if (!w.isFront && kinds.length > 1) continue;
          const sx = loc.x >= 0 ? 1 : -1, sz = loc.z >= 0 ? 1 : -1;
          const s = Math.max(0.6, Math.abs(loc.z) * 2 / 2.7);
          for (const kind of kinds) {
            const off = kind === 'side' ? new V(sx * 2.4 * s, 0.05 * s, 0) : new V(sx * 1.7 * s, 0.4 * s, sz * 1.6 * s);
            const camW = g.localToWorld(loc.clone().add(off));
            e.cam.fov = 26; e.cam.updateProjectionMatrix(); e.cam.position.copy(camW); e.cam.lookAt(wp.x, wp.y, wp.z);
            e.renderer.render(e.scene, e.cam);
            out.push({ name: `${id}__${tag}_${kind}_${w.isFront ? 'F' : 'R'}${w.side > 0 ? 'R' : 'L'}${wi}`, data: e.renderer.domElement.toDataURL('image/jpeg', 0.86) });
          }
        }
      };
      const wps = e.city.waypoints; const a = wps[0], b = wps[3];
      e.teleportTo(a.x, a.z, '', Math.atan2(-(b.x - a.x), -(b.z - a.z)));
      step(150, {});
      capture('rest', ['side', 'tq']);
      step(200, { gas: true }); info.v1 = e.vf;
      capture('accel', ['side']);
      step(35, { brake: true }); info.v2 = e.vf;
      capture('brake', ['side']);
      step(200, { gas: true });
      step(55, { gas: true, left: true }); info.v3 = e.vf;
      capture('cornerL', ['side']);
      step(160, { gas: true });
      step(55, { gas: true, right: true });
      capture('cornerR', ['side']);
      window.__manual = false; e.snapCam = true;
      return { out, info };
    }, { id, NS: !!process.env.NOSHOTS });
    for (const o of res.out) fs.writeFileSync(`/tmp/out/${o.name}.jpg`, Buffer.from(o.data.split(',')[1], 'base64'));
    for (const k of Object.keys(res.info)) if (k.startsWith('m_')) console.log('MEAS', id, k, JSON.stringify(res.info[k]));
    console.log('CAR', id, JSON.stringify(res.info).slice(0, 120), res.out.length, 'shots', ((Date.now() - t0) / 1000).toFixed(0) + 's');
  }
  console.log('ERRORS ' + JSON.stringify(errors.slice(0, 10)));
  await browser.close();
})();

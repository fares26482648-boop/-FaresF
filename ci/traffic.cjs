const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + String(e).slice(0, 300)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console ' + m.text().slice(0, 300)); });
  await page.addInitScript(() => {
    const patch = (proto) => { const orig = proto.getParameter; proto.getParameter = function (p) { if (p === 0x9246) return 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060, OpenGL 4.5)'; if (p === 0x9245) return 'Google Inc. (NVIDIA)'; return orig.call(this, p); }; };
    patch(WebGLRenderingContext.prototype); if (window.WebGL2RenderingContext) patch(WebGL2RenderingContext.prototype);
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 }); Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 });
    window.__manual = false; window.__vt = 0; window.__q = [];
    const realNow = performance.now.bind(performance); const realRaf = window.requestAnimationFrame.bind(window);
    performance.now = () => (window.__manual ? window.__vt : realNow()); window.__realNow = realNow;
    window.requestAnimationFrame = (cb) => { if (window.__manual) { window.__q.push(cb); return 1; } return realRaf(cb); };
  });
  await page.goto('http://localhost:4173/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__fr, null, { timeout: 300000 });
  await page.evaluate(async () => { const e = window.__fr; window.__manual = false; await e.setRaceMap('practice'); e.setShowroomMode(false); e.selectCar('chevrolet_camaro_1le', undefined); e.startFreeDrive(); });
  // let the pool build in real time (one car per ~0.4 s of frame time)
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(2000); const n = await page.evaluate(() => window.__fr.traffic ? window.__fr.traffic.cars.length : -1); if (n >= 50) break; }
  const shots = [];
  const res = await page.evaluate(async () => {
    const e = window.__fr; const out = { log: [] };
    window.__vt = window.__realNow(); window.__manual = true; window.__q.length = 0;
    const ZERO = { gas: false, brake: false, left: false, right: false, hb: false, nitro: false, speedBoost: false };
    const realRender = e.renderer.render.bind(e.renderer);
    const step = (n, inp) => { e.renderer.render = () => {}; for (let k = 0; k < n; k++) { e.setInputs({ ...ZERO, ...inp }); window.__vt += 1000 / 60; e.tick(); window.__q.length = 0; } e.renderer.render = realRender; };
    const snap = (name) => { window.__vt += 1000 / 60; e.tick(); window.__q.length = 0; out[name] = e.renderer.domElement.toDataURL('image/jpeg', 0.9); };
    const px = () => e.playerCar.group.position.x;
    const dump = (tag) => { const p = e.playerCar.group.position; out.log.push(tag + ' px=' + p.x.toFixed(0) + ' v=' + (Math.hypot(e.vx, e.vz) * 3.6).toFixed(0) + ' | ' + e.traffic.cars.map((c) => c.spec.id.slice(0, 8) + ':' + c.persona.slice(0, 4) + ':' + (c.speed * 3.6).toFixed(0) + ':z' + c.z.toFixed(1) + ':dx' + (c.x - p.x).toFixed(0) + (c.car && c.car.group.visible ? 'F' : c.proxy.visible ? 'p' : 'h')).join(' ')); };
    out.count = e.traffic.cars.length;
    out.models = [...new Set(e.traffic.cars.map((c) => c.spec.id))].length;
    // drive and watch the traffic behave
    e.elapsedSec = 60;
    step(240, { gas: true }); dump('t4s');
    step(300, { gas: true }); dump('t9s');
    snap('chase');
    step(300, { gas: true }); dump('t14s');
    step(300, { gas: true }); dump('t19s');
    // speed variance of each car over 20 s
    const track = e.traffic.cars.map(() => ({ min: 1e9, max: 0, zmin: 1e9, zmax: -1e9 }));
    for (let k = 0; k < 1200; k++) { step(1, { gas: true }); e.traffic.cars.forEach((c, i) => { if (!track[i]) return; const t = track[i]; t.min = Math.min(t.min, c.speed * 3.6); t.max = Math.max(t.max, c.speed * 3.6); t.zmin = Math.min(t.zmin, c.z); t.zmax = Math.max(t.zmax, c.z); }); }
    out.variance = track.map((t, i) => e.traffic.cars[i].persona + ' v=' + t.min.toFixed(0) + '-' + t.max.toFixed(0) + ' z=' + t.zmin.toFixed(1) + '..' + t.zmax.toFixed(1));
    dump('t39s');
    // challenge: place the player behind a challengeable car and honk until accepted
    const cand = e.traffic.cars.find((c) => c.dir === 1 && c.persona !== 'oncoming');
    const hs = { x: cand.x, z: cand.z };
    e.teleportTo(cand.x - 25, cand.z, '', -Math.PI / 2);
    e.vx = cand.speed; e.vz = 0;
    step(30, { gas: true });
    snap('near');
    let accepted = false; let toasts = [];
    for (let h = 0; h < 12 && !accepted; h++) { e.honkHorn(); step(5, { gas: true }); toasts.push(e.toastText); if (e.traffic.racing) accepted = true; else { cand.declineUntil = 0; } }
    out.accepted = accepted; out.toasts = toasts;
    if (accepted) {
      step(60, { gas: true }); out.toastCountdown = e.toastText; snap('countdown');
      step(200, { gas: true }); out.toastGo = e.toastText;
      snap('race');
      // drive until the race ends or 120 s
      let k = 0; let last = '';
      const earned = []; e.onEarnEgp = (a, r) => earned.push([a, r]);
      for (; k < 5400 && e.traffic.racing; k++) {
        // hold the player in the open lane nearest the rival's opposite side so the test measures racing, not crashing
        const pg = e.playerCar.group.position; const rz = e.traffic.cars.find((c) => c === e.traffic.race?.rival)?.z ?? 8; pg.z = rz < 7 ? 14.2 : 3.0; e.vz = 0;
        step(1, { gas: true, nitro: k > 300 }); if (k % 600 === 0) out.log.push('race t=' + (k / 60).toFixed(0) + ' ' + e.toastText);
      }
      out.earned = earned;
      out.raceEnded = !e.traffic.racing; out.raceFrames = k; out.finalToast = e.toastText;
      snap('finish');
    }
    // night look + cost of the visible traffic cars
    e.elapsedSec = 430; step(120, { gas: true }); snap('night');
    let meshes = 0, tris = 0, vis = 0; e.traffic.cars.forEach((c) => { if (!c.car || !c.car.group.visible) return; vis++; c.car.group.traverse((o) => { if (o.isMesh && o.visible) { let q = o, ok = true; while (q) { if (!q.visible) ok = false; q = q.parent; } if (!ok) return; meshes++; const g = o.geometry; tris += g.index ? g.index.count / 3 : g.attributes.position.count / 3; } }); });
    out.trafficCost = { visibleCars: vis, meshes, tris: Math.round(tris), perCarMeshes: vis ? +(meshes / vis).toFixed(1) : 0, perCarKTris: vis ? +(tris / vis / 1000).toFixed(1) : 0 };
    // perf: draw calls
    out.crowd = { total: e.traffic.cars.length, full: e.traffic.cars.filter((c) => c.car && c.car.group.visible).length, models: e.traffic.cars.filter((c) => c.car).length, proxies: e.traffic.cars.filter((c) => c.proxy.visible).length, shown: e.traffic.cars.filter((c) => c.shown).length };
    { const pp = e.playerCar.group.position; out.crowd.within100 = e.traffic.cars.filter((c) => Math.abs(c.x - pp.x) < 100).length; out.crowd.within300 = e.traffic.cars.filter((c) => Math.abs(c.x - pp.x) < 300).length; }
    const info = e.renderer.info.render; out.calls = info.calls; out.tris = info.triangles;
    e.renderer.render = realRender; window.__manual = false;
    return out;
  });
  for (const k of ['chase', 'near', 'countdown', 'race', 'finish', 'night']) if (res[k]) { fs.writeFileSync(`/tmp/out/${k}.jpg`, Buffer.from(res[k].split(',')[1], 'base64')); delete res[k]; }
  console.log('RES ' + JSON.stringify(res));
  console.log('ERRS ' + JSON.stringify(errs.slice(0, 20)));
  await browser.close();
})();

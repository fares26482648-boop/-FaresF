const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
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
  await page.goto('http://localhost:4173/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__fr, null, { timeout: 300000 });
  await page.evaluate(async () => { const e = window.__fr; await e.setRaceMap('practice'); });
  const CARS = (process.env.CARS || 'chevrolet_camaro_1le,jeep_gladiator_2020,toyota_hiace_microbus').split(',');
  for (const id of CARS) {
    await page.evaluate(async (id) => { const e = window.__fr; window.__manual = false; e.setShowroomMode(false); e.selectCar(id, undefined); e.startFreeDrive(); await new Promise((r) => setTimeout(r, 6000)); }, id);
    const res = await page.evaluate(async ({ id, mode, assists }) => {
      const e = window.__fr;
      window.__vt = window.__realNow(); window.__manual = true; window.__q.length = 0;
      const ZERO = { gas: false, brake: false, left: false, right: false, hb: false, nitro: false, speedBoost: false };
      const realRender = e.renderer.render.bind(e.renderer); e.renderer.render = () => {};
      const step = (n, inp, extra) => { for (let k = 0; k < n; k++) { e.setInputs({ ...ZERO, ...inp, ...(extra || {}) }); window.__vt += 1000 / 60; e.tick(); window.__q.length = 0; } };
      const out = [];
      for (const assist of assists) {
      e.steerAssist = assist;
      for (const kmh of [60, 100, 140]) {
        e.startFreeDrive(); const wps = e.city.waypoints; e.teleportTo(wps[0].x, wps[0].z, '', e.city.startHeading);
        e.vx = 0; e.vz = 0; e.yawRate = 0; e.steer = 0; e.angularVel = 0;
        step(90, {});
        const v = kmh / 3.6;
        const hold = () => { const h = e.heading; e.vx = -Math.sin(h) * v; e.vz = -Math.cos(h) * v; };
        for (let k = 0; k < 40; k++) { hold(); step(1, { gas: true }); }
        const h0 = e.heading;
        let maxSlip = 0, maxYaw = 0, maxHead = 0, minSpeed = 1e9;
        const track = () => { const sp = Math.hypot(e.vx, e.vz); minSpeed = Math.min(minSpeed, sp); const velH = Math.atan2(-e.vx, -e.vz); let d = velH - e.heading; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; if (sp > 3) maxSlip = Math.max(maxSlip, Math.abs(d)); maxYaw = Math.max(maxYaw, Math.abs(e.yawRate)); let dh = e.heading - h0; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI; maxHead = Math.max(maxHead, Math.abs(dh)); };
        // slalom: alternate full lock every 0.7 s, 6 reversals
        for (let seg = 0; seg < 6; seg++) { for (let k = 0; k < 42; k++) { step(1, seg % 2 ? { left: true, gas: true } : { right: true, gas: true }); track(); } }
        // release and settle
        let settle = null; for (let k = 0; k < 180; k++) { step(1, { gas: false }); track(); if (settle === null && Math.abs(e.yawRate) < 0.05) settle = +(k / 60).toFixed(2); }
        out.push({ assist, kmh, maxSlipDeg: +(maxSlip * 57.3).toFixed(1), maxYaw: +maxYaw.toFixed(2), maxHeadDeg: +(maxHead * 57.3).toFixed(0), minKmh: +(minSpeed * 3.6).toFixed(0), settleS: settle });
      }
      }
      e.renderer.render = realRender; window.__manual = false;
      return out;
    }, { id, mode: process.env.MODE || 'key', assists: (process.env.ASSISTS || '0,0.65').split(',').map(Number) });
    console.log('CAR', id);
    for (const r of res) console.log('  ', JSON.stringify(r));
  }
  await browser.close();
})();

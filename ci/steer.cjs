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
      for (const kmh of [20, 40, 60, 100, 150]) {
        e.startFreeDrive(); const wps = e.city.waypoints; e.teleportTo(wps[0].x, wps[0].z, '', e.city.startHeading);
        e.vx = 0; e.vz = 0; e.yawRate = 0; e.steer = 0; e.angularVel = 0;
        step(90, {});
        const v = kmh / 3.6;
        const hold = () => { const h = e.heading; e.vx = -Math.sin(h) * v; e.vz = -Math.cos(h) * v; };
        for (let k = 0; k < 40; k++) { hold(); step(1, { gas: true }); }
        const rows = [];
        const inp = mode === 'key' ? { right: true, gas: true } : { gas: true };
        const extra = mode === 'wheel' ? { wheelAngle: 35, wheelDragging: true } : null;
        for (let k = 0; k < 90; k++) {
          // keep the speed constant (the throttle holds it) by re-projecting velocity onto the heading each tick
          const h = e.heading; const sp = Math.hypot(e.vx, e.vz); const sc = v / Math.max(0.1, sp); e.vx *= sc; e.vz *= sc;
          step(1, inp, extra);
          if (k % 10 === 9) rows.push({ t: +((k + 1) / 60).toFixed(2), steer: +e.steer.toFixed(2), yaw: +e.yawRate.toFixed(3), ay: +(Math.abs(Math.hypot(e.vx, e.vz) * e.yawRate) / 9.81).toFixed(2) });
        }
        const last = rows[rows.length - 1];
        const r63 = rows.find((r) => Math.abs(r.yaw) >= 0.63 * Math.abs(last.yaw));
        out.push({ assist, kmh, t63: r63 && r63.t, yaw: last.yaw, ay: last.ay, radius: last.yaw ? +(Math.abs(v / last.yaw)).toFixed(0) : null, yawSeries: rows.map((r) => r.yaw).join(','), x: +e.vx.toFixed(1), z: +e.vz.toFixed(1) });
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

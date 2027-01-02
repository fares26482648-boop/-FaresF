// Drives the real FaresRacingEngine on Hong Kong with a virtual clock (no App, no cloud database).
import * as THREE from 'three';
import { FaresRacingEngine } from '../../src/game/engine';
import { getGraphicsPresetOverrides } from '../../src/game/types';

const w = window as any;
async function run() {
  const quality = (new URLSearchParams(location.search).get('q') ?? 'medium') as any;
  const settings = { ...getGraphicsPresetOverrides(quality), quality, adaptiveQuality: false, weatherMode: 'clear', steeringUi: 'buttons' } as any;
  const t0 = performance.now();
  const e: any = await FaresRacingEngine.create(document.getElementById('c')!, 'ford_f150_raptor_2024', undefined, settings, null, () => {});
  const loadMs = performance.now() - t0;
  cancelAnimationFrame(e.frameId);
  let clock = performance.now();
  performance.now = () => clock;
  window.requestAnimationFrame = () => 0;
  e.isSoftwareGl = false;
  const draw = e.renderSceneFrame.bind(e);
  let drawing = false;
  e.renderSceneFrame = () => { if (drawing) draw(); };

  const car = () => e.playerCar.group.position as THREE.Vector3;
  const speed = () => Math.hypot(e.vx, e.vz);
  const ground = (x: number, z: number) => e.city.getRoadSurfaceAt(x, z, 30, e.visualRideY)?.y ?? null;
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const step = () => { clock += 1000 / 60; e.tick(); };
  const idle = (sec: number) => { for (let i = 0; i < sec * 60; i++) step(); };
  const input = (p: any) => { e.clearInputs(); e.setInputs(p); };

  function wheels() {
    e.playerCar.group.updateMatrixWorld(true);
    return e.playerCar.wheels.map((wh: any) => {
      let meshes = 0;
      wh.spinGroup.traverse((o: any) => { if (o.isMesh && o !== wh.blurDisc && o.visible) meshes++; });
      const box = new THREE.Box3().setFromObject(wh.spinGroup);
      const c = box.getCenter(new THREE.Vector3());
      const g = ground(c.x, c.z);
      return { front: wh.isFront, meshes, gapToGround: g === null ? null : r2(box.min.y - g), radius: r2((box.max.y - box.min.y) / 2), spinX: r2(wh.spinGroup.rotation.x), steerY: r2(wh.steerPivot.rotation.y) };
    });
  }
  const pose = () => { const p = car(); return { x: r2(p.x), y: r2(p.y), z: r2(p.z), heading: r2(e.heading), kmh: r2(speed() * 3.6), ground: r2(ground(p.x, p.z) ?? NaN) }; };
  const reset = () => { e.clearInputs(); e.startFreeDrive(); idle(2); };

  const tests: Record<string, () => unknown> = {
    load: () => ({ loadMs: Math.round(loadMs), map: e.city.mapId, waypoints: e.city.waypoints.length, assetMissing: e.isHongKongAssetMissing() }),
    standing: () => {
      reset(); const a = pose(); let minY = car().y, maxY = car().y;
      for (let i = 0; i < 300; i++) { step(); minY = Math.min(minY, car().y); maxY = Math.max(maxY, car().y); }
      const b = pose(); return { drift: r2(Math.hypot(b.x - a.x, b.z - a.z)), yRange: r2(maxY - minY), pose: b, wheels: wheels() };
    },
    forwardReverse: () => {
      reset(); const a = pose(); input({ gas: true }); idle(3); const fwd = pose(); const wh = wheels();
      input({ brake: true }); idle(3); const stopped = pose(); input({}); idle(0.5); input({ brake: true }); idle(3); const rev = pose();
      return { start: a, afterGas3s: fwd, brake3s: stopped, brake6s: rev, reverseVf: r2(e.vf), wheelsMoving: wh };
    },
    turns: () => ['left', 'right'].map((dir) => {
      reset(); input({ gas: true }); idle(1.5); const h0 = e.heading; input({ gas: true, [dir]: true }); idle(0.8);
      const out = { dir, headingChange: r2(wrap(e.heading - h0)), wheels: wheels().map((x: any) => x.steerY) };
      input({}); idle(1.5); return { ...out, steerAfterRelease: wheels().map((x: any) => x.steerY) };
    }),
    highSpeedBrake: () => {
      reset(); input({ gas: true }); let n = 0;
      while (speed() < 100 / 3.6 && n < 900) { step(); n++; }
      const top = r2(speed() * 3.6); const a = car().clone(); input({ brake: true }); let m = 0;
      while (e.vf > 0.5 && m < 900) { step(); m++; }
      return { secondsToTop: r2(n / 60), topKmh: top, brakeSeconds: r2(m / 60), brakeDistance: r2(Math.hypot(car().x - a.x, car().z - a.z)) };
    },
    lapTight: () => (tests as any).lap(5, 0.25, 35),
    lap: (lookBase = 7, lookV = 0.55, cruise = 50) => {
      reset();
      const pts = e.city.waypoints; let idx = 0;
      const events: any[] = []; let maxYJump = 0, noGround = 0, maxGap = 0, camMin = 1e9, camMax = 0, camJump = 0, stuck = 0, dist = 0;
      let prevCam = -1, prevY = car().y, prevV = 0, prevP = car().clone(), i = 0;
      for (; i < 60 * 400; i++) {
        const p = car();
        for (let k = 0; k < 6; k++) { const n = pts[(idx + 1) % pts.length]; if (Math.hypot(n.x - p.x, n.z - p.z) < Math.hypot(pts[idx].x - p.x, pts[idx].z - p.z)) idx = (idx + 1) % pts.length; }
        let t = idx, acc = 0;
        const look = lookBase + speed() * lookV;
        while (acc < look) { const a = pts[t], b = pts[(t + 1) % pts.length]; acc += Math.hypot(b.x - a.x, b.z - a.z); t = (t + 1) % pts.length; }
        const err = wrap(Math.atan2(-(pts[t].x - p.x), -(pts[t].z - p.z)) - e.heading);
        const target = Math.abs(err) > 0.5 ? 18 : Math.abs(err) > 0.2 ? Math.min(30, cruise) : cruise;
        input({ gas: speed() * 3.6 < target, brake: speed() * 3.6 > target + 12 && e.vf > 3, wheelAngle: THREE.MathUtils.clamp(-err * 2, -1, 1) * 62, wheelDragging: true });
        step();
        const q = car(); const v = speed(); dist += q.distanceTo(prevP);
        if (prevV - v > 1.5) events.push({ t: r2(i / 60), wp: idx, x: r2(q.x), y: r2(q.y), z: r2(q.z), lostKmh: r2((prevV - v) * 3.6) });
        const dy = Math.abs(q.y - prevY); maxYJump = Math.max(maxYJump, dy);
        if (dy > 0.35) events.push({ t: r2(i / 60), wp: idx, x: r2(q.x), z: r2(q.z), yJump: r2(q.y - prevY) });
        const g = ground(q.x, q.z); if (g === null) noGround++; else maxGap = Math.max(maxGap, Math.abs(q.y - g));
        const cd = e.cam.position.distanceTo(q); if (i > 120) { camMin = Math.min(camMin, cd); camMax = Math.max(camMax, cd); if (prevCam >= 0) camJump = Math.max(camJump, Math.abs(cd - prevCam)); } prevCam = cd;
        stuck = v < 0.8 && i > 180 ? stuck + 1 : 0;
        if (stuck > 240) { events.push({ stuckAtWp: idx, x: r2(q.x), y: r2(q.y), z: r2(q.z) }); const j = pts[(idx + 3) % pts.length], k = pts[(idx + 4) % pts.length]; e.teleportTo(j.x, j.z, 'skip', Math.atan2(-(k.x - j.x), -(k.z - j.z))); idx = (idx + 3) % pts.length; stuck = 0; }
        prevY = car().y; prevV = speed(); prevP = car().clone();
        if (dist > 300 && idx < 3) break;
      }
      return { completed: idx < 3 && dist > 300, seconds: r2(i / 60), distance: Math.round(dist), lastWp: idx, eventCount: events.length, stuckCount: events.filter((x) => x.stuckAtWp !== undefined).length, maxYJump: r2(maxYJump), noGroundFrames: noGround, maxGapCarToGround: r2(maxGap), camMin: r2(camMin), camMax: r2(camMax), camMaxStepChange: r2(camJump), carHealth: e.carHealth, events: events.slice(0, 60) };
    },
  };

  function frame() { const info = e.renderer.info; info.autoReset = false; info.reset(); drawing = true; step(); drawing = false; return { calls: info.render.calls, triangles: info.render.triangles, textures: info.memory.textures, geometries: info.memory.geometries }; }
  w.__test = (n: string) => tests[n]();
  w.__names = Object.keys(tests);
  w.__shot = (name: string) => {
    e.photoMode = false;
    const [tod, rest] = name.includes('@') ? name.split('@') : ['0.32', name];
    e.elapsedSec = ((Number(tod) - 0.32 + 1) % 1) * 720; e.dayPhase = Number(tod); e.lastDayCyclePhase = -1; name = rest;
    if (name === 'start') { reset(); return frame(); }
    if (name === 'driving') { reset(); input({ gas: true }); idle(4); return frame(); }
    if (name === 'turning') { reset(); input({ gas: true }); idle(2); input({ gas: true, left: true }); idle(0.6); return frame(); }
    if (name.startsWith('wp')) { const pts = e.city.waypoints, n = Math.floor(pts.length * Number(name.slice(2)) / 100), a = pts[n], b = pts[(n + 1) % pts.length]; e.teleportTo(a.x, a.z, 'shot', Math.atan2(-(b.x - a.x), -(b.z - a.z))); e.snapCam = false; idle(2); return frame(); }
    reset(); e.photoMode = true; e.photoYaw = e.heading + (name === 'side' ? Math.PI / 2 : name === 'front' ? Math.PI * 1.2 : 0.4); e.photoPitch = 0.08; e.photoDist = 9; return frame();
  };
  w.__ready = true;
}
run().catch((err) => { w.__failed = String(err?.stack ?? err); });

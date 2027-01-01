// Renders the straight highway from fixed viewpoints so CI can screenshot it and count draw calls.
import * as THREE from 'three';
import { buildTrackWorld } from '../../src/game/trackWorld';
import { SkyCloudSystem } from '../../src/game/skySystem';
import { HorizonRidge } from '../../src/game/detail';

async function run() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const sky = new THREE.Color(0x9bd3ff);
  scene.background = sky;
  scene.fog = new THREE.Fog(0x8cc2eb, 720, 5400);
  const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x8a7d68, 0.9);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.25);
  sun.position.set(120, 180, 90);
  scene.add(hemi, sun);

  const map = (new URLSearchParams(location.search).get('map') ?? 'practice') as 'practice' | 'hongkong' | 'extreme_city';
  const world = await buildTrackWorld(scene, map);
  await world.ready;
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 7800);
  world.setDrawDistance('medium');

  const views: Record<string, { pos: [number, number, number]; look: [number, number, number]; night?: boolean; wet?: number; foggy?: boolean }> = {
    road: { pos: [0, 3.2, 3], look: [80, 2.2, 0] },
    side: { pos: [0, 14, 10], look: [90, 4, -140] },
    wet: { pos: [500, 3.2, 3], look: [580, 1.6, 0], wet: 0.85 },
    night: { pos: [0, 3.2, 3], look: [80, 2.2, 0], night: true },
    fog: { pos: [0, 3.2, 3], look: [80, 2.2, 0], foggy: true },
  };
  if (map !== 'practice') {
    const a = world.waypoints[0];
    const b = world.waypoints[3];
    const eye: [number, number, number] = [a.x, (a.y ?? 0) + 3.2, a.z];
    const ahead: [number, number, number] = [b.x, (b.y ?? 0) + 2, b.z];
    for (const name of Object.keys(views)) delete views[name];
    Object.assign(views, {
      road: { pos: eye, look: ahead },
      high: { pos: [a.x, (a.y ?? 0) + 60, a.z], look: ahead },
      wet: { pos: eye, look: ahead, wet: 0.85 },
      night: { pos: eye, look: ahead, night: true },
      side: { pos: [a.x, (a.y ?? 0) + 9, a.z + 6], look: [b.x, (b.y ?? 0) + 4, b.z - 30] },
      sideNight: { pos: [a.x, (a.y ?? 0) + 9, a.z + 6], look: [b.x, (b.y ?? 0) + 4, b.z - 30], night: true },
    });
  }
  // The game's own sky and horizon, so their shaders are compiled and checked too.
  const skySystem = new SkyCloudSystem(scene, 0.5);
  const horizon = new HorizonRidge(scene);
  console.log('streetscape', JSON.stringify(scene.getObjectByName('ExtremeCityRaceWorld')?.userData.streetscape ?? null));
  const stats: Record<string, { calls: number; triangles: number }> = {};

  (window as any).__show = (name: string) => {
    const view = views[name];
    const night = Boolean(view.night);
    sun.intensity = night ? 0.2 : 2.25;
    hemi.intensity = night ? 0.25 : 0.9;
    sky.set(night ? 0x0a1224 : 0x9bd3ff);
    (scene.fog as THREE.Fog).color.copy(sky);
    world.setDayNightState(night ? 1 : 0, 0);
    const fog = scene.fog as THREE.Fog;
    fog.near = view.foggy ? 25 : 720;
    fog.far = view.foggy ? 420 : 5400;
    camera.position.set(...view.pos);
    camera.lookAt(...view.look);
    world.update(1.3, 0, 1, view.pos[0], view.pos[2], view.wet ?? 0);
    const cycle = skySystem.setDayCycle(night ? 0 : 0.5);
    if (view.foggy) fog.color.copy(cycle.fogColor);
    skySystem.update(1.3, camera.position, 0, 0, view.foggy ? 1 : 0);
    horizon.update(view.pos[0], view.pos[2]);
    renderer.render(scene, camera);
    stats[name] = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    return stats[name];
  };
  (window as any).__views = Object.keys(views);
}

run().catch((error) => {
  console.error(error);
  (window as any).__failed = String(error);
});

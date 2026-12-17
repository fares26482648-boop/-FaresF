/** Builds the drivable Egypt map: ground, Nile and seas, winding roads, lamps, cities and landmarks. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  createAsphaltTextures,
  createSoftGlowTexture,
  createWeatheredConcreteTextures,
} from './textures';
import { createModelSpot, updateModelSpots, type ModelSpot } from './worldModels';
import { buildGizaPlateau, getGizaPyramids, isInsideGizaPlateau } from './gizaPlateau';
import { CITY_BUILDINGS } from './cityModels';
import { bakeModel, createCrowd } from './cityPeople';
import {
  BAY, DEPTH, FACADE_VARIANTS, FLOOR, facadeSize, layoutBuildings, layoutLandmarks, type Building,
} from './egyptLayout';
import { SWATCH_BAND, SWATCHES, drawFacade } from './egyptFacades';
import { getNileCenterX } from './egyptData';
import {
  CITIES, ROADS, WORLD_MAX_X, WORLD_MAX_Z, WORLD_MIN_X, WORLD_MIN_Z,
  getMinRoadDistance, isWaterWorld, pointAt, toEgypt, type EgyptRoad,
} from './egyptRoads';

export * from './egyptRoads';

export interface SolidBox {
  x: number;
  z: number;
  hw: number;
  hd: number;
  h: number;
  obb?: { hw: number; hl: number; heading: number };
}
export interface FuelStationZone { x: number; z: number; radius: number; nameAr: string }
export interface CheckpointZone { id: string; x: number; z: number; speedLimit: number; nameAr: string }
export interface SpeedBumpZone { x: number; z: number; radius: number; ux: number; uz: number; halfW: number; halfL: number }
export interface ChallengeGateZone { id: string; x: number; z: number; kind: 'speed' | 'drift'; targetVal: number; labelAr: string }

export interface CityWorld {
  fuelStations: FuelStationZone[];
  checkpoints: CheckpointZone[];
  solids: Record<string, SolidBox[]>;
  speedBumps: SpeedBumpZone[];
  challengeGates: ChallengeGateZone[];
  checkLampHit: (
    px: number, pz: number, speedMs: number, vx: number, vz: number, onCrash?: (strength: number) => void
  ) => { hit: boolean; vx: number; vz: number };
  setDrawDistance: (dist: string | number) => void;
  setDayNightState: (nightBlend: number, goldenBlend: number) => void;
  setTextureAnisotropy: (anisotropy: number) => void;
  update: (dt: number, now: number, reflectionStrength: number, px: number, pz: number, roadWetness?: number) => void;
  dispose: () => void;
  /** Resolves when the imported models are ready. */
  ready: Promise<void>;
  prewarm: (px: number, pz: number) => void;
}

const TILE = 600;

/** Box for one drawn building type, with balconies, awnings and rooftop clutter, using a single atlas. */
function buildFacadeGeometry(v: number): THREE.BufferGeometry {
  const { bays, floors, style } = FACADE_VARIANTS[v];
  const { w, d, h } = facadeSize(v);
  const top = 1 - SWATCH_BAND;
  const parts: THREE.BufferGeometry[] = [];
  const swatchUv = (g: THREE.BufferGeometry, name: (typeof SWATCHES)[number]) => {
    const uv = g.attributes.uv;
    const u = (SWATCHES.indexOf(name) + 0.5) / SWATCHES.length;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u, 1 - SWATCH_BAND / 2);
    return g;
  };
  const box = (name: (typeof SWATCHES)[number], bw: number, bh: number, bd: number, x: number, y: number, z: number) => {
    parts.push(swatchUv(new THREE.BoxGeometry(bw, bh, bd).translate(x, y, z), name));
  };
  const wall = (width: number, uMax: number, x: number, z: number, yaw: number) => {
    const g = new THREE.PlaneGeometry(width, h);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uMax, uv.getY(i) * top);
    g.rotateY(yaw).translate(x, h / 2, z);
    parts.push(g);
  };
  wall(w, 1, 0, d / 2, 0);
  wall(w, 1, 0, -d / 2, Math.PI);
  wall(d, Math.min(1, d / w), w / 2, 0, Math.PI / 2);
  wall(d, Math.min(1, d / w), -w / 2, 0, -Math.PI / 2);
  parts.push(swatchUv(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(0, h, 0), 'roof'));
  for (const s of [-1, 1]) {
    box('wall', w, 0.7, 0.3, 0, h + 0.35, s * (d / 2 - 0.15));
    box('wall', 0.3, 0.7, d - 0.6, s * (w / 2 - 0.15), h + 0.35, 0);
  }
  if (style !== 'glass') {
    if (style !== 'nubian' && style !== 'sand') {
      for (let f = 0; f < floors - 1; f++) {
        const y = h - (f + 1) * FLOOR + 0.12;
        for (let b = 1; b < bays; b += 2) {
          const x = -w / 2 + (b + 0.5) * BAY;
          box('slab', BAY * 0.86, 0.16, 0.95, x, y, d / 2 + 0.47);
          box('rail', BAY * 0.86, 0.07, 0.06, x, y + 1.0, d / 2 + 0.91);
          for (let p = -2; p <= 2; p++) box('rail', 0.05, 0.95, 0.05, x + p * BAY * 0.2, y + 0.5, d / 2 + 0.91);
        }
      }
    }
    // shop awning and entrance door
    box('awning', w * 0.92, 0.12, 1.3, 0, 3.15, d / 2 + 0.6);
    box('wood', 1.5, 2.6, 0.12, -w / 2 + 1.2, 1.3, -d / 2 - 0.02);
    // stair hut, water tank and satellite dishes
    box('wall', 3, 2.4, 3.4, w / 2 - 2.4, h + 1.2, -d / 4);
    parts.push(swatchUv(new THREE.CylinderGeometry(0.9, 0.9, 1.5, 10).translate(-w / 2 + 2, h + 1.5, -d / 5), 'tank'));
    for (let i = 0; i < 3; i++) {
      const dish = new THREE.SphereGeometry(0.62, 10, 4, 0, Math.PI * 2, 0, Math.PI * 0.32);
      dish.rotateX(Math.PI * 0.75).translate(-w / 3 + i * (w / 3), h + 1.2, d / 4);
      parts.push(swatchUv(dish, 'dish'));
      box('rail', 0.07, 0.9, 0.07, -w / 3 + i * (w / 3), h + 0.45, d / 4);
    }
    if (style === 'nubian') {
      parts.push(swatchUv(new THREE.SphereGeometry(DEPTH * 0.28, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, h, 0), 'slab'));
    }
  } else {
    box('slab', w * 0.5, 2.2, d * 0.5, 0, h + 1.1, 0);
  }
  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  merged.computeBoundingSphere();
  return merged;
}

/** Road ribbon between distances s0 and s1, offset sideways. */
function ribbon(road: EgyptRoad, s0: number, s1: number, from: number, to: number, y: number, vScale: number): THREE.BufferGeometry {
  const stops = [s0, ...road.cum.filter((c) => c > s0 && c < s1), s1];
  const pos: number[] = [];
  const uv: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  stops.forEach((s, i) => {
    const p = pointAt(road, s);
    // Average the direction either side of a bend so consecutive pieces meet.
    const a = pointAt(road, s - 4);
    const b = pointAt(road, s + 4);
    let tx = b.x - a.x;
    let tz = b.z - a.z;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    // Low offset first keeps every ribbon facing up.
    for (const off of [Math.min(from, to), Math.max(from, to)]) pos.push(p.x - tz * off, y, p.z + tx * off);
    uv.push(0, s / vScale, 1, s / vScale);
    nor.push(0, 1, 0, 0, 1, 0);
    if (i) {
      const k = i * 2;
      idx.push(k - 2, k - 1, k, k - 1, k + 1, k);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function noiseTexture(base: string, specks: string[], repeat: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  let seed = 11;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = specks[i % specks.length];
    g.fillRect(rand() * 256, rand() * 256, 1 + rand() * 4, 1 + rand() * 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  return t;
}

export function buildEgyptWorld(scene: THREE.Scene, anisotropy = 4, mobile = false): CityWorld {
  const root = new THREE.Group();
  root.name = 'EgyptWorld';
  scene.add(root);
  let disposed = false;
  let drawScale = 1;
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => (geos.push(g), g);
  const mat = <T extends THREE.Material>(m: T): T => (mats.push(m), m);
  const tex = <T extends THREE.Texture>(t: T): T => {
    t.anisotropy = Math.max(1, Math.min(16, Math.round(anisotropy)));
    textures.push(t);
    return t;
  };

  // Everything placed in tiles so only what is near the camera is drawn.
  const tiles: { g: THREE.Group; x: number; z: number; range: number }[] = [];
  const tileMap = new Map<string, THREE.Group>();
  const tileAt = (x: number, z: number, range: number) => {
    const tx = Math.floor(x / TILE);
    const tz = Math.floor(z / TILE);
    const k = `${tx},${tz},${range}`;
    let g = tileMap.get(k);
    if (!g) {
      g = new THREE.Group();
      g.visible = false;
      root.add(g);
      tileMap.set(k, g);
      tiles.push({ g, x: (tx + 0.5) * TILE, z: (tz + 0.5) * TILE, range });
    }
    return g;
  };
  const dummy = new THREE.Object3D();
  const instanced = <I extends { x: number; z: number }>(
    items: I[], geo: THREE.BufferGeometry, material: THREE.Material, range: number,
    write: (it: I, o: THREE.Object3D) => void, shadow = false
  ) => {
    const buckets = new Map<THREE.Group, I[]>();
    for (const it of items) {
      const g = tileAt(it.x, it.z, range);
      const list = buckets.get(g);
      if (list) list.push(it);
      else buckets.set(g, [it]);
    }
    buckets.forEach((list, g) => {
      const mesh = new THREE.InstancedMesh(geo, material, list.length);
      list.forEach((it, i) => {
        dummy.position.set(it.x, 0, it.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        write(it, dummy);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.computeBoundingSphere();
      mesh.castShadow = shadow && !mobile;
      mesh.receiveShadow = true;
      g.add(mesh);
    });
  };

  // === Ground, farmland and water ===
  const sand = tex(noiseTexture('#c2a472', ['rgba(255,238,200,0.2)', 'rgba(110,84,50,0.18)'], 900));
  const ground = new THREE.Mesh(
    track(new THREE.PlaneGeometry(WORLD_MAX_X - WORLD_MIN_X, WORLD_MAX_Z - WORLD_MIN_Z).rotateX(-Math.PI / 2)),
    mat(new THREE.MeshStandardMaterial({ map: sand, roughness: 1, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }))
  );
  ground.position.y = -0.03;
  ground.receiveShadow = true;
  root.add(ground);

  const CELL = 80;
  const water: number[] = [];
  const farm: number[] = [];
  const palms: { x: number; z: number; s: number }[] = [];
  let palmSeed = 3;
  const rand = () => {
    palmSeed = (palmSeed * 1664525 + 1013904223) >>> 0;
    return palmSeed / 4294967296;
  };
  const quad = (list: number[], x: number, z: number, y: number) =>
    list.push(x, y, z, x, y, z + CELL, x + CELL, y, z, x + CELL, y, z, x, y, z + CELL, x + CELL, y, z + CELL);
  for (let x = WORLD_MIN_X; x < WORLD_MAX_X; x += CELL) {
    for (let z = WORLD_MIN_Z; z < WORLD_MAX_Z; z += CELL) {
      const cx = x + CELL / 2;
      const cz = z + CELL / 2;
      if (isWaterWorld(cx, cz)) {
        quad(water, x, z, 0.03);
        continue;
      }
      const [ex, ez] = toEgypt(cx, cz);
      // The green Nile valley and the Delta.
      const valley = ez >= -1420 && ez < 4300 && Math.abs(ex - getNileCenterX(ez)) < 170;
      const t = (-1420 - ez) / 2380;
      const delta = ez < -1420 && ez > -3800 && ex > 405 - t * 1070 - 120 && ex < 405 + t * 550 + 120;
      if (valley || delta) {
        quad(farm, x, z, 0.012);
        if (rand() < (mobile ? 0.04 : 0.16)) {
          const px = x + rand() * CELL;
          const pz = z + rand() * CELL;
          if (getMinRoadDistance(px, pz).dist > 30 && !isWaterWorld(px, pz)) palms.push({ x: px, z: pz, s: 0.8 + rand() * 0.6 });
        }
      }
    }
  }
  const flat = (list: number[], material: THREE.Material, uvScale: number) => {
    const g = track(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
    const uv: number[] = [];
    const nor: number[] = [];
    for (let i = 0; i < list.length; i += 3) {
      uv.push(list[i] / uvScale, list[i + 2] / uvScale);
      nor.push(0, 1, 0);
    }
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true;
    root.add(mesh);
  };
  flat(farm, mat(new THREE.MeshStandardMaterial({ map: tex(noiseTexture('#56793a', ['#6f9444', '#3f5f2c', '#8c9a4c'], 1)), roughness: 1, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 })), 40);
  flat(water, mat(new THREE.MeshStandardMaterial({ color: 0x1d6f93, roughness: 0.18, metalness: 0.35 })), 40);

  // === Roads ===
  const { map: roadMap, normalMap: roadNormal } = createAsphaltTextures(anisotropy);
  tex(roadMap);
  tex(roadNormal);
  roadMap.repeat.set(1, 1);
  roadNormal.repeat.set(1, 1);
  const { map: concrete } = createWeatheredConcreteTextures(anisotropy);
  tex(concrete);
  concrete.wrapS = concrete.wrapT = THREE.RepeatWrapping;
  const decal = (o: THREE.MeshStandardMaterialParameters, f: number) =>
    mat(new THREE.MeshStandardMaterial({ roughness: 0.92, ...o, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -f, polygonOffsetUnits: -f }));
  const roadMat = decal({ map: roadMap, normalMap: roadNormal }, 2);
  const walkMat = decal({ map: concrete, color: 0xcfc6b4 }, 1);
  const whiteMat = decal({ color: 0xe8e6de }, 3);
  const yellowMat = decal({ color: 0xd9a521 }, 3);
  const layers = new Map<THREE.Group, Map<THREE.Material, THREE.BufferGeometry[]>>();
  const add = (x: number, z: number, material: THREE.Material, g: THREE.BufferGeometry) => {
    const t = tileAt(x, z, mobile ? 2200 : 4200);
    let m = layers.get(t);
    if (!m) layers.set(t, (m = new Map()));
    const list = m.get(material);
    if (list) list.push(g);
    else m.set(material, [g]);
  };
  ROADS.forEach((road, ri) => {
    const hw = road.width / 2;
    // Tiny per-road height differences stop crossing asphalt from flickering.
    const y = (road.kind === 'highway' ? 0.11 : 0.094) + (ri % 7) * 0.002;
    for (let s0 = 0; s0 < road.length; s0 += 160) {
      const s1 = Math.min(road.length, s0 + 160);
      const mid = pointAt(road, (s0 + s1) / 2);
      add(mid.x, mid.z, roadMat, ribbon(road, s0, s1, -hw, hw, y, 16));
      const walk = road.kind === 'highway' ? 2.2 : 4.2;
      for (const side of [-1, 1]) {
        add(mid.x, mid.z, walkMat, ribbon(road, s0, s1, side * (hw - 0.05), side * (hw + walk), 0.06, 6));
        if (!mobile) add(mid.x, mid.z, whiteMat, ribbon(road, s0, s1, side * (hw - 0.75), side * (hw - 0.55), 0.13, 1));
      }
      if (road.kind === 'highway') {
        for (const side of [-1, 1]) add(mid.x, mid.z, yellowMat, ribbon(road, s0, s1, side * 0.12, side * 0.3, 0.132, 1));
      }
      for (let d = s0 + 2; d + 3 < s1; d += mobile ? 20 : 11) {
        const offs = road.kind === 'highway' ? [-hw / 2, hw / 2] : [0];
        for (const off of offs) add(mid.x, mid.z, whiteMat, ribbon(road, d, d + 3.5, off - 0.08, off + 0.08, 0.133, 1));
      }
    }
  });
  layers.forEach((byMat, group) => {
    byMat.forEach((list, material) => {
      const merged = track(mergeGeometries(list, false)!);
      list.forEach((g) => g.dispose());
      const mesh = new THREE.Mesh(merged, material);
      mesh.receiveShadow = true;
      group.add(mesh);
    });
  });

  // === Buildings ===
  const giza = buildGizaPlateau(scene, anisotropy);
  const landmarks = layoutLandmarks();
  const blocked = (x: number, z: number) =>
    isInsideGizaPlateau(x, z) || landmarks.some((l) => Math.hypot(l.x - x, l.z - z) < l.radius);
  // Phones skip the imported model that has dozens of separate materials.
  const buildings = layoutBuildings(mobile, blocked).filter((b) => !(mobile && b.model >= 0 && 'heavy' in CITY_BUILDINGS[b.model]));
  const range = mobile ? 550 : 1100;
  const nightMats: THREE.MeshStandardMaterial[] = [];
  FACADE_VARIANTS.forEach((_, v) => {
    const mine = buildings.filter((b) => b.variant === v);
    if (!mine.length) return;
    const size = mobile ? 512 : 1024;
    const canvas = document.createElement('canvas');
    const lit = document.createElement('canvas');
    canvas.width = canvas.height = lit.width = lit.height = size;
    drawFacade(canvas.getContext('2d')!, lit.getContext('2d')!, size, v);
    const map = tex(new THREE.CanvasTexture(canvas));
    const glow = tex(new THREE.CanvasTexture(lit));
    map.colorSpace = glow.colorSpace = THREE.SRGBColorSpace;
    const material = mat(new THREE.MeshStandardMaterial({
      map, emissiveMap: glow, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.86, side: THREE.DoubleSide,
    }));
    nightMats.push(material);
    instanced(mine, track(buildFacadeGeometry(v)), material, range, (b, o) => o.rotation.set(0, b.yaw, 0), true);
  });

  const loader = new GLTFLoader();
  const loads = CITY_BUILDINGS.map(async (building, model) => {
    const mine = buildings.filter((b) => b.model === model);
    if (!mine.length) return;
    try {
      const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}${building.file}`);
      if (disposed) return;
      for (const part of bakeModel(gltf.scene)) {
        geos.push(part.geo);
        instanced(mine, part.geo, part.mat, range, (b: Building, o) => {
          o.rotation.set(0, b.yaw + b.modelYaw, 0);
          o.scale.setScalar(b.size);
        }, true);
      }
    } catch (error) {
      console.warn(`City building failed to load: ${building.id}`, error);
    }
  });

  // === Palms ===
  for (const c of CITIES) {
    for (let i = 0; i < (mobile ? 12 : 60) && c.r > 0; i++) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * c.r * 1.3;
      const x = c.x + Math.cos(a) * d;
      const z = c.z + Math.sin(a) * d;
      const rd = getMinRoadDistance(x, z).dist;
      if (rd > 2 && rd < 5.5 && !isWaterWorld(x, z)) palms.push({ x, z, s: 0.8 + rand() * 0.4 });
    }
  }
  const trunk = new THREE.CylinderGeometry(0.18, 0.32, 7, 7).translate(0, 3.5, 0);
  const fronds: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const leaf = new THREE.PlaneGeometry(0.9, 3.8, 1, 4).rotateX(-Math.PI / 2).translate(0, 0, 1.9);
    const p = leaf.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const t = p.getZ(k) / 3.8;
      p.setXYZ(k, p.getX(k) * (1 - t * 0.85), 1.1 * Math.sin(t * Math.PI) - t * 1.2, p.getZ(k));
    }
    leaf.computeVertexNormals();
    fronds.push(leaf.rotateY((i / 9) * Math.PI * 2).translate(0, 7, 0));
  }
  const crown = mergeGeometries(fronds, false)!;
  const palmRange = mobile ? 500 : 1000;
  const grow = (p: { x: number; z: number; s: number }, o: THREE.Object3D) => {
    o.scale.setScalar(p.s);
    o.rotation.set(0, p.x + p.z, 0);
  };
  instanced(palms, track(trunk), mat(new THREE.MeshStandardMaterial({ color: 0x7a5c3a, roughness: 1 })), palmRange, grow, true);
  instanced(palms, track(crown), mat(new THREE.MeshStandardMaterial({ color: 0x3f7a2e, roughness: 0.9, side: THREE.DoubleSide })), palmRange, grow);

  // === Lamps and traffic lights (repository GLB models up close, simple poles far away) ===
  const spots: ModelSpot[] = [];
  const lamps: { x: number; z: number; yaw: number; hx: number; hz: number }[] = [];
  for (const road of ROADS) {
    const step = (road.kind === 'highway' ? 170 : 55) * (mobile ? 2 : 1);
    let side = 1;
    for (let s = step / 2; s < road.length; s += step, side = -side) {
      const p = pointAt(road, s);
      const off = road.width / 2 + 1.1;
      const x = p.x - p.tz * off * side;
      const z = p.z + p.tx * off * side;
      if (getMinRoadDistance(x, z).dist < 0.6) continue;
      // The pole's arm (local +Z) reaches back over the road.
      const ax = p.tz * side;
      const az = -p.tx * side;
      lamps.push({ x, z, yaw: Math.atan2(ax, az), hx: x + ax * 4, hz: z + az * 4 });
    }
  }
  for (const l of lamps) spots.push(createModelSpot('street-light-pole', l.x, 0, l.z, l.yaw, 9, mobile ? 220 : 380));
  const farPole = mergeGeometries([
    new THREE.CylinderGeometry(0.06, 0.1, 9, 5).translate(0, 4.5, 0),
    new THREE.BoxGeometry(0.1, 0.1, 4).translate(0, 8.9, 2),
  ], false)!;
  instanced(lamps, track(farPole), mat(new THREE.MeshStandardMaterial({ color: 0x5b6670, metalness: 0.6, roughness: 0.5 })), mobile ? 700 : 1400,
    (l, o) => o.rotation.set(0, l.yaw, 0));
  const glowTex = tex(createSoftGlowTexture());
  const poolMat = mat(new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffc680, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  instanced(lamps.map((l) => ({ x: l.hx, z: l.hz })), track(new THREE.PlaneGeometry(17, 17).rotateX(-Math.PI / 2).translate(0, 0.17, 0)),
    poolMat, mobile ? 700 : 1400, () => {});
  for (const c of CITIES) {
    if (!c.r) continue;
    for (const [dx, dz] of [[15, 15], [-15, -15]]) {
      if (getMinRoadDistance(c.x + dx, c.z + dz).dist > 0.5) spots.push(createModelSpot('traffic-light', c.x + dx, 0, c.z + dz, dx > 0 ? 0 : Math.PI, 7, 300));
    }
  }

  // === Landmarks and city name signs ===
  const stone = mat(new THREE.MeshStandardMaterial({ color: 0xd9bd8c, roughness: 0.9 }));
  const landmarkSolids: { x: number; z: number; half: number; h: number }[] = [];
  const solidPart = (x: number, z: number, geo: THREE.BufferGeometry, y: number, half: number, h: number) => {
    const mesh = new THREE.Mesh(track(geo), stone);
    mesh.position.set(x, y, z);
    mesh.castShadow = !mobile;
    tileAt(x, z, 2600).add(mesh);
    if (half) landmarkSolids.push({ x, z, half, h });
  };
  for (const l of landmarks) {
    if (l.kind === 'mosque-city' || l.kind === 'mosque-grand') {
      spots.push(createModelSpot(l.kind, l.x, 0, l.z, 0, 46, mobile ? 500 : 900));
      landmarkSolids.push({ x: l.x, z: l.z, half: 21, h: 20 });
    } else if (l.kind === 'cairo-tower') {
      solidPart(l.x, l.z, new THREE.CylinderGeometry(5.5, 7, 150, 16, 20, true), 75, 6, 150);
      for (let i = 0; i < 18; i++) solidPart(l.x, l.z, new THREE.TorusGeometry(7 - i * 0.08, 0.35, 6, 24).rotateX(Math.PI / 2), 6 + i * 8, 0, 0);
      solidPart(l.x, l.z, new THREE.CylinderGeometry(12, 7, 14, 20), 156, 0, 0);
      solidPart(l.x, l.z, new THREE.ConeGeometry(2.5, 24, 8), 175, 0, 0);
    } else if (l.kind === 'obelisks') {
      for (const dx of [-9, 9]) {
        solidPart(l.x + dx, l.z, new THREE.CylinderGeometry(1.1, 2, 26, 4).rotateY(Math.PI / 4), 13, 1.6, 26);
        solidPart(l.x + dx, l.z, new THREE.ConeGeometry(1.1, 2.6, 4).rotateY(Math.PI / 4), 27.3, 0, 0);
      }
      for (let i = -3; i <= 3; i++) solidPart(l.x + i * 6, l.z - 12, new THREE.CylinderGeometry(1.6, 1.9, 13, 12), 6.5, 1.8, 13);
      solidPart(l.x, l.z - 12, new THREE.BoxGeometry(42, 2, 4.5), 14, 0, 0);
    } else {
      solidPart(l.x, l.z, new THREE.BoxGeometry(34, 12, 34), 6, 17, 12);
      for (const dx of [-17, 17]) for (const dz of [-17, 17]) solidPart(l.x + dx, l.z + dz, new THREE.CylinderGeometry(5, 5.5, 17, 14), 8.5, 0, 0);
      solidPart(l.x, l.z, new THREE.BoxGeometry(14, 14, 14), 19, 0, 0);
    }
  }
  for (const c of CITIES) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 96;
    const g = canvas.getContext('2d')!;
    g.fillStyle = 'rgba(8,60,40,0.88)';
    g.fillRect(0, 0, 512, 96);
    g.fillStyle = '#fff';
    g.font = 'bold 46px Cairo, Tahoma, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.direction = 'rtl';
    g.fillText(c.nameAr, 256, 50, 490);
    const map = tex(new THREE.CanvasTexture(canvas));
    map.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(mat(new THREE.SpriteMaterial({ map })));
    sprite.scale.set(42, 7.9, 1);
    sprite.position.set(c.x, 45, c.z);
    tileAt(c.x, c.z, 1500).add(sprite);
  }

  const crowd = createCrowd(scene, mobile);

  // === Solid collision ===
  const solids: Record<string, SolidBox[]> = {};
  const registerWall = (x: number, z: number, halfAlong: number, halfThick: number, heading: number, h: number) => {
    const c = Math.abs(Math.cos(heading));
    const sn = Math.abs(Math.sin(heading));
    const box: SolidBox = { x, z, hw: c * halfThick + sn * halfAlong, hd: sn * halfThick + c * halfAlong, h, obb: { hw: halfThick, hl: halfAlong, heading } };
    for (let cx = Math.floor((x - box.hw) / 80); cx <= Math.floor((x + box.hw) / 80); cx++)
      for (let cz = Math.floor((z - box.hd) / 80); cz <= Math.floor((z + box.hd) / 80); cz++) (solids[`${cx},${cz}`] ||= []).push(box);
  };
  for (const b of buildings) registerWall(b.x, b.z, b.d / 2, b.w / 2, b.yaw, b.h);
  for (const l of lamps) registerWall(l.x, l.z, 0.3, 0.3, 0, 9);
  for (const l of landmarkSolids) registerWall(l.x, l.z, l.half, l.half, 0, l.h);
  for (const p of getGizaPyramids()) registerWall(p.x, p.z, p.half, p.half, p.heading, 220);

  const cull = (px: number, pz: number) => {
    for (const t of tiles) {
      const dx = Math.max(0, Math.abs(t.x - px) - TILE / 2);
      const dz = Math.max(0, Math.abs(t.z - pz) - TILE / 2);
      const r = t.range * drawScale;
      t.g.visible = dx * dx + dz * dz < r * r;
    }
  };
  let tick = 0;

  return {
    fuelStations: [],
    checkpoints: [],
    speedBumps: [],
    challengeGates: [],
    solids,
    ready: Promise.all([giza.ready, ...loads]).then(() => undefined),
    prewarm: (px, pz) => {
      cull(px, pz);
      updateModelSpots(spots, px, pz, 1.4, root);
      crowd.update(0, px, pz);
    },
    checkLampHit: (_px, _pz, _speed, vx, vz) => ({ hit: false, vx, vz }),
    setDrawDistance: (dist) => {
      drawScale = mobile ? 0.8 : dist === 'short' ? 0.6 : dist === 'medium' ? 0.85 : typeof dist === 'number' ? Math.max(0.4, Math.min(1, dist)) : 1;
    },
    setDayNightState: (nightBlend, goldenBlend) => {
      const night = Math.max(0, Math.min(1, nightBlend + goldenBlend * 0.4));
      giza.setNight(night);
      poolMat.opacity = night * 0.34;
      for (const m of nightMats) m.emissiveIntensity = night * 0.9;
    },
    setTextureAnisotropy: (a) => {
      const value = Math.max(1, Math.min(16, Math.round(a)));
      for (const t of textures) {
        t.anisotropy = value;
        t.needsUpdate = true;
      }
    },
    update: (dt, _now, _reflection, px, pz) => {
      crowd.update(Math.min(dt, 0.05), px, pz);
      if (++tick % 6) return;
      cull(px, pz);
      updateModelSpots(spots, px, pz, drawScale, root);
    },
    dispose: () => {
      disposed = true;
      scene.remove(root);
      giza.dispose();
      crowd.dispose();
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}

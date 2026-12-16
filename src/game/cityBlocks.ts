import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EGYPT_GOVERNORATES, type HubKind } from './egyptData';
import { GIZA_CENTER, GIZA_PLATEAU_HALF } from './gizaPlateau';

/**
 * Dense city blocks for every governorate, built from the repository's real 3D building models
 * (photo-textured). Buildings are drawn with InstancedMesh: one draw call per model part per city,
 * so hundreds of towers cost almost nothing, and whole cities are hidden when you are far away.
 * Every building is solid (cars crash into it instead of driving through).
 */

interface ModelDef {
  url: string;
  weight: number;
  /** lighter models only on phones */
  mobile: boolean;
}

const MODEL_DEFS: ModelDef[] = [
  { url: 'models/brick-building.glb', weight: 4, mobile: true },
  { url: 'assets/building_apartment_13.glb', weight: 4, mobile: true },
  { url: 'assets/brooklyn_street_building_low_poly.glb', weight: 3, mobile: false },
  { url: 'assets/panelka.glb', weight: 2, mobile: true },
  { url: 'assets/chicago_buildings.glb', weight: 2, mobile: true },
  { url: 'assets/realistic_building.glb', weight: 1.5, mobile: true },
  { url: 'assets/realistic_chicago_buildings%20(1).glb', weight: 1.5, mobile: false },
];

interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  matrix: THREE.Matrix4; // part matrix inside the model, already centred on the footprint with its base at y = 0
}

interface LoadedModel {
  parts: Part[];
  sizeX: number;
  sizeY: number;
  sizeZ: number;
}

export interface CityCollider {
  x: number;
  z: number;
  halfAlong: number;
  halfThick: number;
  heading: number;
  h: number;
}

export interface CityBlocksWorld {
  ready: Promise<void>;
  update: (x: number, z: number, drawScale: number) => void;
  dispose: () => void;
}

function heightRange(kind: HubKind, radius: number): [number, number] {
  if (kind === 'capital') return [26, radius > 330 ? 78 : 60];
  if (kind === 'coastal') return [18, 46];
  if (kind === 'nile') return [14, 32];
  if (kind === 'canal') return [14, 30];
  return [9, 20]; // oasis / sinai
}

function cityRadius(kind: HubKind, radius: number): number {
  const base = kind === 'capital' ? 760 : kind === 'coastal' ? 560 : kind === 'nile' ? 470 : 360;
  return Math.max(base, radius + 160);
}

export function buildCityBlocks(
  scene: THREE.Scene,
  mobile: boolean,
  roadDistance: (x: number, z: number) => number,
  addCollider: (c: CityCollider) => void
): CityBlocksWorld {
  const cities: { group: THREE.Group; x: number; z: number; radius: number }[] = [];
  const disposables: { dispose: () => void }[] = [];
  let disposed = false;
  const defs = MODEL_DEFS.filter((d) => !mobile || d.mobile);

  const loadOne = (def: ModelDef): Promise<LoadedModel | null> =>
    new GLTFLoader()
      .loadAsync(`${import.meta.env.BASE_URL}${def.url}`)
      .then((gltf) => {
        const root = gltf.scene;
        root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const recentre = new THREE.Matrix4().makeTranslation(-center.x, -box.min.y, -center.z);
        const parts: Part[] = [];
        root.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            const mm = m as THREE.MeshStandardMaterial;
            if (mm.map) {
              mm.map.anisotropy = 8;
              mm.map.needsUpdate = true;
            }
            disposables.push(mm);
          }
          disposables.push(mesh.geometry);
          parts.push({
            geometry: mesh.geometry,
            material: mesh.material,
            matrix: new THREE.Matrix4().multiplyMatrices(recentre, mesh.matrixWorld),
          });
        });
        return { parts, sizeX: size.x, sizeY: size.y, sizeZ: size.z };
      })
      .catch((err) => {
        console.warn('City building model failed:', def.url, err);
        return null;
      });

  const ready = Promise.all(defs.map(loadOne)).then((loaded) => {
    if (disposed) return;
    const models: { m: LoadedModel; weight: number }[] = [];
    loaded.forEach((m, i) => {
      if (m && m.sizeY > 0.001) models.push({ m, weight: defs[i].weight });
    });
    if (!models.length) return;
    const totalW = models.reduce((a, b) => a + b.weight, 0);

    const tmp = new THREE.Matrix4();
    const place = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const col = new THREE.Color();

    EGYPT_GOVERNORATES.forEach((gov, gi) => {
      let seed = (0xc17e + gi * 104729) >>> 0;
      const rnd = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      const R = cityRadius(gov.hubKind, gov.radius);
      const [hLo, hHi] = heightRange(gov.hubKind, gov.radius);
      const fill = (gov.hubKind === 'capital' ? 0.9 : 0.72) * (mobile ? 0.5 : 1);
      const cell = 84;

      interface Inst {
        mi: number;
        x: number;
        z: number;
        yaw: number;
        s: number;
        tint: number;
      }
      const insts: Inst[] = [];
      for (let gx = -R; gx <= R; gx += cell) {
        for (let gz = -R; gz <= R; gz += cell) {
          const x = gov.x + gx + (rnd() - 0.5) * 20;
          const z = gov.z + gz + (rnd() - 0.5) * 20;
          const dc = Math.hypot(x - gov.x, z - gov.z);
          if (dc > R * (0.8 + rnd() * 0.2)) continue;
          if (rnd() > fill * (dc < R * 0.6 ? 1 : 0.7)) continue;
          // spawn area and Giza plateau stay clear
          if (Math.hypot(x, z) < 140) continue;
          if (
            Math.abs(x - GIZA_CENTER.x) < GIZA_PLATEAU_HALF.x + 120 &&
            Math.abs(z - GIZA_CENTER.z) < GIZA_PLATEAU_HALF.z + 120
          )
            continue;
          // pick a model by weight
          let r = rnd() * totalW;
          let mi = 0;
          for (let k = 0; k < models.length; k++) {
            r -= models[k].weight;
            if (r <= 0) {
              mi = k;
              break;
            }
          }
          const mod = models[mi].m;
          // taller towards the centre
          const centreBias = 1 - Math.min(1, dc / R);
          const targetH = hLo + (hHi - hLo) * Math.pow(rnd(), 1.6 - centreBias * 0.9);
          const s = Math.min(targetH / mod.sizeY, 58 / Math.max(mod.sizeX, mod.sizeZ));
          const yaw = Math.floor(rnd() * 4) * (Math.PI / 2);
          const halfX = (mod.sizeX * s) / 2;
          const halfZ = (mod.sizeZ * s) / 2;
          const rotated = yaw % Math.PI !== 0;
          const reach = Math.max(halfX, halfZ);
          if (roadDistance(x, z) < reach + 22) continue;
          insts.push({ mi, x, z, yaw, s, tint: rnd() });
          addCollider({
            x,
            z,
            halfAlong: halfZ * 0.92,
            halfThick: halfX * 0.92,
            heading: yaw,
            h: Math.max(8, mod.sizeY * s),
          });
          void rotated;
        }
      }
      if (!insts.length) return;

      const group = new THREE.Group();
      group.name = `City_${gov.id}`;
      group.visible = false;
      group.matrixAutoUpdate = false;
      for (let mi = 0; mi < models.length; mi++) {
        const list = insts.filter((i) => i.mi === mi);
        if (!list.length) continue;
        for (const part of models[mi].m.parts) {
          const im = new THREE.InstancedMesh(part.geometry, part.material, list.length);
          im.matrixAutoUpdate = false;
          im.castShadow = false;
          im.receiveShadow = true;
          list.forEach((it, k) => {
            q.setFromAxisAngle(up, it.yaw);
            pos.set(it.x, 0, it.z);
            scl.set(it.s, it.s, it.s);
            place.compose(pos, q, scl);
            tmp.multiplyMatrices(place, part.matrix);
            im.setMatrixAt(k, tmp);
            // gentle per-building facade variation (warm sand to light grey)
            const v = 0.84 + it.tint * 0.3;
            col.setRGB(v * (1 + (it.tint - 0.5) * 0.12), v, v * (1 - (it.tint - 0.5) * 0.14));
            im.setColorAt(k, col);
          });
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
          im.computeBoundingSphere();
          group.add(im);
        }
      }
      scene.add(group);
      cities.push({ group, x: gov.x, z: gov.z, radius: R });
    });
  });

  let lastX = Infinity;
  let lastZ = Infinity;
  let lastScale = -1;
  return {
    ready,
    update: (x, z, drawScale) => {
      if (Math.abs(x - lastX) < 50 && Math.abs(z - lastZ) < 50 && Math.abs(drawScale - lastScale) < 0.01) return;
      lastX = x;
      lastZ = z;
      lastScale = drawScale;
      for (const c of cities) {
        const dx = c.x - x;
        const dz = c.z - z;
        const range = c.radius + 1100 * drawScale;
        c.group.visible = dx * dx + dz * dz < range * range;
      }
    },
    dispose: () => {
      disposed = true;
      cities.forEach((c) => scene.remove(c.group));
      cities.length = 0;
      disposables.forEach((d) => d.dispose());
    },
  };
}

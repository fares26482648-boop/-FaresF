import * as THREE from 'three';
import { EGYPT_GOVERNORATES } from './egyptData';

type District = { group: THREE.Group; x: number; z: number; radius: number };
export interface EgyptianDistrictWorld {
  update: (x: number, z: number, drawScale: number) => void;
  dispose: () => void;
}

const PALETTES = [
  [0xd8bd91, 0xb8875e, 0xe8d7b7], // old Cairo limestone
  [0xe7e0d0, 0xc5b49a, 0xf4eee2], // Alexandria stucco
  [0xc98b55, 0x9d603d, 0xe0b27b], // Delta brick
  [0xd5b77f, 0xb58e58, 0xead9ac], // Upper Egypt
  [0xc6a078, 0x986d4a, 0xe0c29b], // rural adobe
];

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function transform(x: number, y: number, z: number, sx: number, sy: number, sz: number, ry: number): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)),
    new THREE.Vector3(sx, sy, sz),
  );
}

/**
 * Batched Egyptian urban and rural architecture. Each governorate is a separately
 * culled district; facade details are instanced so the phone does not create
 * thousands of independent draw calls.
 */
export function buildEgyptianDistricts(
  scene: THREE.Scene,
  mobile: boolean,
  roadDistance: (x: number, z: number) => number,
): EgyptianDistrictWorld {
  const districts: District[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const box = (w: number, h: number, d: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    geometries.push(g);
    return g;
  };
  const bodyGeo = box(1, 1, 1);
  const roofGeo = box(1, 0.12, 1);
  const windowGeo = box(0.23, 0.42, 0.045);
  const balconyGeo = box(0.58, 0.10, 0.34);
  const parapetGeo = box(1, 0.28, 0.10);
  const tankGeo = new THREE.CylinderGeometry(0.22, 0.25, 0.62, 8);
  geometries.push(tankGeo);
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x354e5b, roughness: 0.28, metalness: 0.18 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf0e5d0, roughness: 0.86 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x9a8064, roughness: 0.94 });
  const tankMat = new THREE.MeshStandardMaterial({ color: 0x8b9699, roughness: 0.62, metalness: 0.24 });
  materials.push(glassMat, trimMat, roofMat, tankMat);

  EGYPT_GOVERNORATES.forEach((gov, index) => {
    const rnd = seeded(0xE670 + index * 7919);
    const palette = PALETTES[
      gov.hubKind === 'coastal' ? 1 :
      gov.hubKind === 'oasis' || gov.hubKind === 'sinai' ? 4 :
      gov.hubKind === 'nile' ? 2 :
      gov.hubKind === 'capital' ? 0 : 3
    ];
    const wallMat = new THREE.MeshStandardMaterial({ color: palette[0], roughness: 0.92 });
    const accentMat = new THREE.MeshStandardMaterial({ color: palette[1], roughness: 0.94 });
    const topMat = new THREE.MeshStandardMaterial({ color: palette[2], roughness: 0.9 });
    materials.push(wallMat, accentMat, topMat);

    const countBase = gov.id === 'cairo' ? 82 : gov.id === 'giza' || gov.id === 'alexandria' ? 58 :
      gov.hubKind === 'nile' ? 34 : gov.hubKind === 'oasis' ? 17 : 23;
    const count = mobile ? Math.round(countBase * 0.72) : countBase;
    const bodyMatrices: THREE.Matrix4[] = [];
    const roofMatrices: THREE.Matrix4[] = [];
    const trimMatrices: THREE.Matrix4[] = [];
    const windowMatrices: THREE.Matrix4[] = [];
    const balconyMatrices: THREE.Matrix4[] = [];
    const tankMatrices: THREE.Matrix4[] = [];
    const centerClear = gov.id === 'cairo' || gov.id === 'giza' ? 64 : 38;

    for (let i = 0, tries = 0; i < count && tries < count * 12; tries++) {
      const angle = rnd() * Math.PI * 2;
      const radius = centerClear + Math.sqrt(rnd()) * Math.max(30, gov.radius * 0.88);
      const x = gov.x + Math.cos(angle) * radius;
      const z = gov.z + Math.sin(angle) * radius;
      if (roadDistance(x, z) < 27) continue;
      const w = 9 + rnd() * 9;
      const d = 8 + rnd() * 9;
      const floors = gov.hubKind === 'capital' ? 3 + Math.floor(rnd() * 5) :
        gov.hubKind === 'coastal' ? 2 + Math.floor(rnd() * 4) :
        gov.hubKind === 'nile' ? 2 + Math.floor(rnd() * 3) : 1 + Math.floor(rnd() * 2);
      const h = floors * (gov.hubKind === 'oasis' ? 2.8 : 3.15);
      const yaw = Math.round(rnd() * 3) * Math.PI * 0.5;
      bodyMatrices.push(transform(x, h * 0.5, z, w, h, d, yaw));
      roofMatrices.push(transform(x, h + 0.08, z, w + 0.5, 0.16, d + 0.5, yaw));
      // Four parapet edges make a recognizable Egyptian rooftop silhouette.
      for (const side of [-1, 1]) {
        trimMatrices.push(transform(x, h + 0.28, z + side * d * 0.5, w + 0.35, 0.55, 0.18, yaw));
        trimMatrices.push(transform(x + side * w * 0.5, h + 0.28, z, 0.18, 0.55, d + 0.35, yaw));
      }
      const rows = Math.max(1, floors);
      for (let row = 0; row < rows; row++) {
        const wy = 1.15 + row * 3.05;
        for (const side of [-1, 1]) {
          for (let col = -1; col <= 1; col++) {
            const ox = col * Math.min(2.4, w * 0.25);
            const oz = side * (d * 0.5 + 0.026);
            const wx = x + ox * Math.cos(yaw) + oz * Math.sin(yaw);
            const wz = z - ox * Math.sin(yaw) + oz * Math.cos(yaw);
            windowMatrices.push(transform(wx, wy, wz, 1, 1, 1, yaw));
            if (row > 0 && rnd() > 0.48) {
              const bx = x + ox * Math.cos(yaw) + side * (d * 0.5 + 0.22) * Math.sin(yaw);
              const bz = z - ox * Math.sin(yaw) + side * (d * 0.5 + 0.22) * Math.cos(yaw);
              balconyMatrices.push(transform(bx, wy - 0.48, bz, 1, 1, 1, yaw));
            }
          }
        }
      }
      // Rooftop water tanks and satellite dishes are characteristic of Egyptian blocks.
      if (rnd() > 0.28) tankMatrices.push(transform(
        x + (rnd() - 0.5) * w * 0.42, h + 0.52, z + (rnd() - 0.5) * d * 0.42,
        1, 1, 1, yaw
      ));
      i++;
    }

    const group = new THREE.Group();
    group.name = 'EgyptDistrict_' + gov.id;
    const addInstances = (geo: THREE.BufferGeometry, mat: THREE.Material, matrices: THREE.Matrix4[]) => {
      if (!matrices.length) return;
      const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
      matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    };
    addInstances(bodyGeo, wallMat, bodyMatrices);
    addInstances(roofGeo, topMat, roofMatrices);
    addInstances(parapetGeo, accentMat, trimMatrices);
    addInstances(windowGeo, glassMat, windowMatrices);
    addInstances(balconyGeo, trimMat, balconyMatrices);
    addInstances(tankGeo, tankMat, tankMatrices);
    group.visible = false;
    scene.add(group);
    districts.push({ group, x: gov.x, z: gov.z, radius: gov.radius + 420 });
  });

  // Historic and rural silhouettes add variety beyond modern apartment blocks.
  // Low, single-storey mud-brick homes are batched in the Delta, Upper Egypt and oases.
  const ruralGeo = box(1, 1, 1);
  const ruralRoofGeo = new THREE.ConeGeometry(0.72, 0.22, 4);
  geometries.push(ruralRoofGeo);
  const ruralMat = new THREE.MeshStandardMaterial({ color: 0xb98553, roughness: 0.98 });
  const ruralRoofMat = new THREE.MeshStandardMaterial({ color: 0x8c6849, roughness: 0.98 });
  materials.push(ruralMat, ruralRoofMat);
  for (const gov of EGYPT_GOVERNORATES.filter(g => g.hubKind === 'nile' || g.hubKind === 'oasis')) {
    const rnd = seeded(0xA991 + gov.x * 3 + gov.z * 5);
    const homes: THREE.Matrix4[] = [];
    const roofs: THREE.Matrix4[] = [];
    const n = mobile ? 5 : 9;
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const r = gov.radius * (0.9 + rnd() * 0.7);
      const x = gov.x + Math.cos(a) * r;
      const z = gov.z + Math.sin(a) * r;
      if (roadDistance(x, z) < 22) continue;
      const w = 7 + rnd() * 4, d = 6 + rnd() * 4;
      homes.push(transform(x, 2.1, z, w, 4.2, d, Math.round(rnd() * 3) * Math.PI / 2));
      roofs.push(transform(x, 4.35, z, w + 0.35, 0.22, d + 0.35, 0));
    }
    const g = new THREE.Group();
    g.name = 'EgyptRural_' + gov.id;
    if (homes.length) {
      const m = new THREE.InstancedMesh(ruralGeo, ruralMat, homes.length);
      homes.forEach((v, i) => m.setMatrixAt(i, v));
      m.instanceMatrix.needsUpdate = true;
      g.add(m);
      const roof = new THREE.InstancedMesh(ruralRoofGeo, ruralRoofMat, roofs.length);
      roofs.forEach((v, i) => roof.setMatrixAt(i, v));
      roof.instanceMatrix.needsUpdate = true;
      g.add(roof);
    }
    g.visible = false;
    scene.add(g);
    districts.push({ group: g, x: gov.x, z: gov.z, radius: gov.radius + 700 });
  }
  let lastX = Infinity, lastZ = Infinity, lastScale = -1;
  const update = (x: number, z: number, drawScale: number) => {
    if (Math.abs(x-lastX) < 65 && Math.abs(z-lastZ) < 65 && Math.abs(drawScale-lastScale) < 0.01) return;
    lastX=x; lastZ=z; lastScale=drawScale;
    for (const d of districts) {
      const dx=d.x-x, dz=d.z-z;
      const range=d.radius + 760 * drawScale;
      d.group.visible = dx*dx + dz*dz < range*range;
    }
  };
  return {
    update,
    dispose: () => {
      districts.forEach(d => scene.remove(d.group));
      geometries.forEach(g => g.dispose());
      materials.forEach(m => m.dispose());
      districts.length = 0;
    },
  };
}

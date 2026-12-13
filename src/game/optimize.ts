/**
 * تقليل أوامر الرسم: دمج القطع الثابتة المتشابهة، وتقسيم العناصر المكررة إلى مناطق
 * حتى لا يُرسم ما هو خارج الكاميرا.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const MAX_VERTS = 6000;

function isMergeable(o: THREE.Object3D): o is THREE.Mesh {
  const m = o as THREE.Mesh;
  if (o.type !== 'Mesh' || !o.visible || o.children.length > 0) return false;
  // قطع يتحكم الكود في إظهارها لاحقاً (مثل الطرق أثناء رسم الانعكاس)
  if (o.userData.noMerge) return false;
  if (Array.isArray(m.material) || m.material.transparent || !m.material.visible) return false;
  if (Object.keys(m.geometry.morphAttributes).length > 0) return false;
  const pos = m.geometry.attributes.position;
  return Boolean(pos) && pos.count < MAX_VERTS;
}

function batchKey(m: THREE.Mesh): string {
  const attrs = Object.keys(m.geometry.attributes)
    .sort()
    .map((k) => `${k}${m.geometry.attributes[k].itemSize}`)
    .join(',');
  return [(m.material as THREE.Material).uuid, m.castShadow, m.receiveShadow, m.renderOrder, attrs, Boolean(m.geometry.index)].join('|');
}

/** يدمج قائمة قطع داخل حاوية واحدة (بإحداثيات الحاوية) */
function mergeInto(
  container: THREE.Object3D,
  meshes: THREE.Mesh[],
  track: (g: THREE.BufferGeometry) => void
): THREE.Mesh[] {
  const batches = new Map<string, THREE.Mesh[]>();
  for (const m of meshes) {
    const key = batchKey(m);
    const list = batches.get(key);
    if (list) list.push(m);
    else batches.set(key, [m]);
  }
  const inverse = container.matrixWorld.clone().invert();
  const rel = new THREE.Matrix4();
  const out: THREE.Mesh[] = [];
  batches.forEach((list) => {
    if (list.length < 2) return;
    const usable: THREE.Mesh[] = [];
    const parts: THREE.BufferGeometry[] = [];
    for (const m of list) {
      rel.multiplyMatrices(inverse, m.matrixWorld);
      // الانعكاس يقلب اتجاه المثلثات، فتبقى هذه القطعة كما هي
      if (rel.determinant() <= 0) continue;
      parts.push(m.geometry.clone().applyMatrix4(rel));
      usable.push(m);
    }
    if (parts.length < 2) return;
    const geo = mergeGeometries(parts, false);
    parts.forEach((p) => p.dispose());
    if (!geo) return;
    track(geo);
    const src = usable[0];
    const merged = new THREE.Mesh(geo, src.material);
    merged.castShadow = src.castShadow;
    merged.receiveShadow = src.receiveShadow;
    merged.renderOrder = src.renderOrder;
    usable.forEach((m) => m.removeFromParent());
    container.add(merged);
    merged.updateMatrixWorld(true);
    out.push(merged);
  });
  return out;
}

/** دمج قطع السيارة داخل كل مجموعة على حدة، فيبقى دوران العجل والتوجيه كما هو */
export function mergeCarMeshes(
  root: THREE.Object3D,
  track: (g: THREE.BufferGeometry) => void,
  keep?: Set<unknown>
) {
  root.updateMatrixWorld(true);
  const groups: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o.children.length > 1) groups.push(o);
  });
  for (const g of groups) mergeInto(g, g.children.filter((c): c is THREE.Mesh => !keep?.has(c) && isMergeable(c)), track);
}

function freeze(o: THREE.Object3D) {
  o.updateMatrix();
  o.updateMatrixWorld(true);
  o.matrixAutoUpdate = false;
  o.matrixWorldAutoUpdate = false;
}

function collect(root: THREE.Object3D, out: THREE.Mesh[]) {
  if (!root.visible) return;
  if (isMergeable(root)) out.push(root);
  else for (const c of root.children) collect(c, out);
}

export function optimizeStaticScene(
  scene: THREE.Scene,
  sectorGroups: THREE.Group[],
  distanceGroups: { obj: THREE.Object3D; x: number; z: number }[],
  track: (g: THREE.BufferGeometry) => void
) {
  scene.updateMatrixWorld(true);

  // 1) دمج داخل القطاعات ومجموعات المسافة (تبقى آلية الإخفاء تعمل)
  const owned = new Set<THREE.Object3D>(sectorGroups);
  distanceGroups.forEach((d) => owned.add(d.obj));
  owned.forEach((container) => {
    const meshes: THREE.Mesh[] = [];
    container.children.forEach((c) => collect(c, meshes));
    mergeInto(container, meshes, track).forEach(freeze);
  });

  // 2) بقية القطع الثابتة في المشهد، مقسمة إلى مربعات 400 متر
  const CELL = 400;
  const cells = new Map<string, THREE.Mesh[]>();
  const centre = new THREE.Vector3();
  const instanced: THREE.InstancedMesh[] = [];
  for (const child of scene.children) {
    if (owned.has(child) || child.matrixAutoUpdate) continue;
    if ((child as THREE.InstancedMesh).isInstancedMesh) {
      instanced.push(child as THREE.InstancedMesh);
      continue;
    }
    const meshes: THREE.Mesh[] = [];
    collect(child, meshes);
    for (const m of meshes) {
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      m.geometry.boundingBox!.getCenter(centre).applyMatrix4(m.matrixWorld);
      const key = `${Math.floor(centre.x / CELL)},${Math.floor(centre.z / CELL)}`;
      const list = cells.get(key);
      if (list) list.push(m);
      else cells.set(key, [m]);
    }
  }
  cells.forEach((meshes) => {
    const group = new THREE.Group();
    scene.add(group);
    freeze(group);
    mergeInto(group, meshes, track).forEach(freeze);
  });

  // 3) تقسيم العناصر المكررة على مستوى الخريطة كلها (مسامير الطريق، الحواجز...)
  for (const inst of instanced) splitInstances(scene, inst, distanceGroups);
}

/** يقسم InstancedMesh ثابت إلى مربعات حتى يعمل إخفاء ما خارج الكاميرا */
export function splitInstances(
  scene: THREE.Scene,
  inst: THREE.InstancedMesh,
  distanceGroups: { obj: THREE.Object3D; x: number; z: number }[]
) {
  if (inst.count <= 24 || inst.matrixWorld.determinant() === 0) return;
  const CELL = 900;
  const m = new THREE.Matrix4();
  const colour = new THREE.Color();
  const cells = new Map<string, number[]>();
  for (let i = 0; i < inst.count; i++) {
    inst.getMatrixAt(i, m);
    const key = `${Math.floor(m.elements[12] / CELL)},${Math.floor(m.elements[14] / CELL)}`;
    const list = cells.get(key);
    if (list) list.push(i);
    else cells.set(key, [i]);
  }
  if (!inst.geometry.boundingSphere) inst.geometry.computeBoundingSphere();
  // القطع الصغيرة جداً لا تُرى من بعيد
  const tiny = inst.geometry.boundingSphere!.radius < 0.6;
  cells.forEach((ids, key) => {
    const part = new THREE.InstancedMesh(inst.geometry, inst.material, ids.length);
    ids.forEach((id, i) => {
      inst.getMatrixAt(id, m);
      part.setMatrixAt(i, m);
      if (inst.instanceColor) {
        inst.getColorAt(id, colour);
        part.setColorAt(i, colour);
      }
    });
    part.castShadow = inst.castShadow;
    part.receiveShadow = inst.receiveShadow;
    part.renderOrder = inst.renderOrder;
    part.computeBoundingSphere();
    scene.add(part);
    freeze(part);
    if (tiny) {
      const [cx, cz] = key.split(',').map(Number);
      distanceGroups.push({ obj: part, x: (cx + 0.5) * CELL, z: (cz + 0.5) * CELL });
    }
  });
  inst.removeFromParent();
}

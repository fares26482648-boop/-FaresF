/** Walking people and the helper that bakes imported building models for instancing. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROADS, getMinRoadDistance, pointAt, roadsNear, type EgyptRoad } from './egyptRoads';

export type Part = { geo: THREE.BufferGeometry; mat: THREE.Material };

/** Float copy of an attribute: GLB files may store quantised integers that cannot be transformed in place. */
function toFloat(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.BufferAttribute {
  const out = new THREE.BufferAttribute(new Float32Array(attr.count * attr.itemSize), attr.itemSize);
  for (let i = 0; i < attr.count; i++) {
    out.setX(i, attr.getX(i));
    if (attr.itemSize > 1) out.setY(i, attr.getY(i));
    if (attr.itemSize > 2) out.setZ(i, attr.getZ(i));
    if (attr.itemSize > 3) out.setW(i, attr.getW(i));
  }
  return out;
}

/** Bakes a model into one geometry per material, centred on the ground with its largest side = 1. */
export function bakeModel(root: THREE.Object3D): Part[] {
  root.updateMatrixWorld(true);
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const src = mesh.geometry;
    const geo = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv']) {
      if (src.attributes[name]) geo.setAttribute(name, toFloat(src.attributes[name]));
    }
    const count = geo.attributes.position.count;
    const index = src.index ? Array.from(src.index.array) : Array.from({ length: count }, (_, i) => i);
    if (mesh.matrixWorld.determinant() < 0) {
      for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
    }
    geo.setIndex(index);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    geo.applyMatrix4(mesh.matrixWorld);
    const list = byMat.get(mat);
    if (list) list.push(geo);
    else byMat.set(mat, [geo]);
  });

  const parts: Part[] = [];
  const box = new THREE.Box3();
  byMat.forEach((geos, mat) => {
    const geo = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (!geo) return;
    geo.computeBoundingBox();
    box.union(geo.boundingBox!);
    parts.push({ geo, mat });
  });
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const k = 1 / Math.max(size.x, size.y, size.z, 0.001);
  for (const { geo } of parts) {
    geo.translate(-center.x, -box.min.y, -center.z);
    geo.scale(k, k, k);
    geo.computeBoundingSphere();
  }
  return parts;
}

interface Walker {
  road: EgyptRoad;
  side: number;
  lane: number;
  s: number;
  dir: number;
  speed: number;
  phase: number;
  scale: number;
  robe: boolean;
  active: boolean;
}

export function createCrowd(scene: THREE.Scene, mobile: boolean) {
  const COUNT = mobile ? 32 : 96;
  const NEAR = mobile ? 110 : 180;
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const group = new THREE.Group();
  group.name = 'CityCrowd';
  scene.add(group);

  const part = (geo: THREE.BufferGeometry) => {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = !mobile;
    geos.push(geo);
    mats.push(mat);
    group.add(mesh);
    return mesh;
  };
  // Limb geometries hang from their joint, so a rotation about X swings them.
  const limb = (r1: number, r2: number, len: number) => new THREE.CapsuleGeometry((r1 + r2) / 2, len - r1 - r2, 3, 8).translate(0, -len / 2, 0);
  const legs = [part(limb(0.085, 0.065, 0.86)), part(limb(0.085, 0.065, 0.86))];
  const arms = [part(limb(0.055, 0.04, 0.62)), part(limb(0.055, 0.04, 0.62))];
  const torso = part(new THREE.CapsuleGeometry(0.17, 0.34, 4, 10).scale(1.15, 1, 0.75).translate(0, 1.16, 0));
  const robe = part(new THREE.CylinderGeometry(0.19, 0.29, 0.9, 12).translate(0, 0.6, 0));
  const head = part(new THREE.SphereGeometry(0.125, 14, 12).scale(0.92, 1.08, 0.96).translate(0, 1.62, 0));
  const hair = part(new THREE.SphereGeometry(0.133, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52).rotateX(-0.25).translate(0, 1.64, -0.012));

  let seed = 7;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pick = (list: number[]) => list[Math.floor(rand() * list.length)];
  const color = new THREE.Color();
  const walkers: Walker[] = [];
  for (let i = 0; i < COUNT; i++) {
    const inRobe = rand() < 0.35;
    const top = pick(inRobe ? [0xe8e2d0, 0x2f3b52, 0x6b5b4a, 0x1f2937, 0x8a9a8c, 0x5b2333] : [0x1d68c4, 0xd62828, 0xf2f2f2, 0x0e8c7f, 0xe69f00, 0x1e293b, 0x7c3aed]);
    const pants = pick([0x1f2a44, 0x2b2b2b, 0x4a5568, 0x6b5b3e]);
    const skin = pick([0xd6a37c, 0xb8815b, 0x8f5d3e, 0xe2b793]);
    torso.setColorAt(i, color.setHex(top));
    robe.setColorAt(i, color.setHex(top));
    arms.forEach((a) => a.setColorAt(i, color.setHex(top)));
    legs.forEach((l) => l.setColorAt(i, color.setHex(pants)));
    head.setColorAt(i, color.setHex(skin));
    hair.setColorAt(i, color.setHex(pick([0x14100c, 0x2b1d12, 0x4a3120, 0x8c8c8c, 0xf0ead8])));
    walkers.push({ road: ROADS[0], side: 1, lane: 4, s: 0, dir: 1, speed: 1, phase: rand() * 6.28, scale: 0.94 + rand() * 0.12, robe: inRobe, active: false });
  }

  // People stay on the pavement: a few metres beyond the asphalt edge.
  const place = (w: Walker) => {
    const p = pointAt(w.road, w.s);
    const off = w.side * (w.road.width / 2 + w.lane);
    return { x: p.x - p.tz * off, z: p.z + p.tx * off, tx: p.tx, tz: p.tz };
  };

  /** Puts a walker on a city sidewalk near the camera. */
  const respawn = (w: Walker, near: EgyptRoad[], x: number, z: number, minDist: number): boolean => {
    if (!near.length) return false;
    for (let tries = 0; tries < 8; tries++) {
      w.road = near[Math.floor(rand() * near.length)];
      // Start from the point of that road closest to the camera.
      let best = Infinity;
      let centre = 0;
      for (let k = 0; k < w.road.pts.length; k++) {
        const d = Math.hypot(w.road.pts[k][0] - x, w.road.pts[k][1] - z);
        if (d < best) {
          best = d;
          centre = w.road.cum[k];
        }
      }
      w.s = centre + (rand() * 2 - 1) * NEAR * 0.8;
      if (w.s < 0 || w.s > w.road.length) continue;
      w.side = rand() < 0.5 ? -1 : 1;
      w.lane = 1.3 + rand() * 2.6;
      w.dir = rand() < 0.5 ? -1 : 1;
      w.speed = 1 + rand() * 0.6;
      const p = place(w);
      const dist = Math.hypot(p.x - x, p.z - z);
      if (dist < minDist || dist > NEAR || getMinRoadDistance(p.x, p.z).dist < 0.5) continue;
      return true;
    }
    return false;
  };

  const base = new THREE.Object3D();
  const joint = new THREE.Object3D();
  const m = new THREE.Matrix4();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const setJoint = (mesh: THREE.InstancedMesh, i: number, x: number, y: number, swing: number) => {
    joint.position.set(x, y, 0);
    joint.rotation.set(swing, 0, 0);
    joint.updateMatrix();
    mesh.setMatrixAt(i, m.multiplyMatrices(base.matrix, joint.matrix));
  };
  const all = [...legs, ...arms, torso, robe, head, hair];
  let started = false;
  let crowdAcc = 0;

  return {
    update(dt: number, x: number, z: number) {
      if (started) {
        crowdAcc += dt;
        if (crowdAcc < 1 / 30) return;
        dt = Math.min(crowdAcc, 0.08);
        crowdAcc = 0;
      }
      const near = roadsNear(x, z).filter((r) => r.kind !== 'highway');
      for (let i = 0; i < COUNT; i++) {
        const w = walkers[i];
        if (w.active) {
          const before = w.s;
          w.s += w.dir * w.speed * dt;
          const next = place(w);
          // Turn back at the kerb instead of walking into crossing traffic.
          if (w.s < 0 || w.s > w.road.length || getMinRoadDistance(next.x, next.z).dist < 0.5) {
            w.s = before;
            w.dir = -w.dir;
          }
          if (Math.hypot(next.x - x, next.z - z) > NEAR) w.active = false;
        }
        if (!w.active) w.active = respawn(w, near, x, z, started ? NEAR * 0.4 : 8);
        if (!w.active) {
          for (const mesh of all) mesh.setMatrixAt(i, hidden);
          continue;
        }
        w.phase += dt * w.speed * 4.6;
        const swing = Math.sin(w.phase) * 0.5;
        const p = place(w);
        base.position.set(p.x, 0.08 + Math.abs(Math.cos(w.phase)) * 0.03, p.z);
        base.rotation.y = Math.atan2(p.tx * w.dir, p.tz * w.dir);
        base.scale.setScalar(w.scale);
        base.updateMatrix();
        setJoint(legs[0], i, -0.095, 0.88, swing);
        setJoint(legs[1], i, 0.095, 0.88, -swing);
        setJoint(arms[0], i, -0.25, 1.42, -swing * 0.7);
        setJoint(arms[1], i, 0.25, 1.42, swing * 0.7);
        torso.setMatrixAt(i, base.matrix);
        robe.setMatrixAt(i, w.robe ? base.matrix : hidden);
        head.setMatrixAt(i, base.matrix);
        hair.setMatrixAt(i, base.matrix);
      }
      started = true;
      for (const mesh of all) mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      scene.remove(group);
      all.forEach((mesh) => mesh.dispose());
      geos.forEach((g) => g.dispose());
      mats.forEach((mat) => mat.dispose());
    },
  };
}


import * as THREE from 'three';
import { createMudPlasterMaterial } from './textures';
import { getEgyptTerrainHeight, NEW_LANDMARKS } from './egyptData';

interface Ctx {
  anisotropy: number;
  lightweight: boolean;
  rand: () => number;
  track: <T extends { dispose: () => void }>(d: T) => T;
  merge: (items: [THREE.BufferGeometry, THREE.Matrix4][]) => THREE.BufferGeometry;
  addToSector: (x: number, z: number, obj: THREE.Object3D) => void;
  addCollider: (x: number, z: number, hw: number, hd: number, h: number) => void;
  reserve: (x: number, z: number, r: number) => void;
}

const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz)
  );
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (top: number, bottom: number, h: number, seg = 16) => new THREE.CylinderGeometry(top, bottom, h, seg);
const ball = (r: number, seg = 16) => new THREE.SphereGeometry(r, seg, Math.ceil(seg * 0.7));
const dome = (r: number) => new THREE.SphereGeometry(r, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2);

/** Hand-built Egyptian landmarks. Returns the materials that light up at night. */
export function buildNewLandmarks(ctx: Ctx): THREE.MeshStandardMaterial[] {
  const { track, merge, rand } = ctx;
  const std = (color: number, roughness = 0.85, metalness = 0.03, extra: THREE.MeshStandardMaterialParameters = {}) =>
    track(new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));
  const plaster = (c: string) => track(createMudPlasterMaterial(c, ctx.anisotropy));

  const sandstone = plaster('#c9a06a');
  const limestone = plaster('#e3d4b0');
  const mud = plaster('#b98a58');
  const chalk = std(0xf3eee2, 0.95);
  const granite = plaster('#9a6a4c');
  const dark = std(0x241a12, 0.9);
  const silver = std(0xc9d3dc, 0.28, 0.85);
  const gold = std(0xe2b53d, 0.25, 0.9);
  const glass = std(0x2a4f6e, 0.12, 0.8, { emissive: 0x7fb8ff, emissiveIntensity: 0.05 });
  const lamp = std(0xffe2b0, 0.5, 0, { emissive: 0xffb85c, emissiveIntensity: 0.2 });

  for (const mark of NEW_LANDMARKS) {
    const { x: ox, z: oz } = mark;
    const gy = Math.max(0, getEgyptTerrainHeight(ox, oz));
    const bins = new Map<THREE.Material, [THREE.BufferGeometry, THREE.Matrix4][]>();
    const put = (m: THREE.Material, g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
      let list = bins.get(m);
      if (!list) bins.set(m, (list = []));
      list.push([g, at(ox + x, gy + y, oz + z, rx, ry, rz, sx, sy, sz)]);
    };
    const solid = (x: number, z: number, w: number, d: number, h: number) => ctx.addCollider(ox + x, oz + z, w / 2, d / 2, gy + h);
    ctx.reserve(ox, oz, mark.radius);

    if (mark.id === 'abu_simbel_temple') {
      // Rock cliff with four seated colossi, facing the visitor (+z)
      put(sandstone, box(62, 30, 18), 0, 15, -14);
      put(sandstone, ball(30, 24), 0, 6, -24, 0, 0, 0, 1.25, 1, 0.6);
      put(granite, box(46, 3, 12), 0, 1.5, 0);
      put(dark, box(5, 11, 0.6), 0, 8.5, -4.8);
      put(limestone, box(8, 1.4, 1.6), 0, 14.8, -4.6);
      for (const sx of [-17, -8.5, 8.5, 17]) {
        put(sandstone, box(6, 5, 6), sx, 5.5, -3);
        for (const leg of [-1.3, 1.3]) {
          put(sandstone, box(2, 7, 2), sx + leg, 6.5, 0.8);
          put(sandstone, box(2.1, 1, 3), sx + leg, 3.5, 1.6);
          put(sandstone, box(2.1, 2, 5.5), sx + leg, 10.4, -1.6);
          put(sandstone, box(1.3, 7, 1.6), sx + leg * 2.3, 13, -3.2);
        }
        put(sandstone, cyl(2.5, 1.9, 8, 12), sx, 14.5, -3.6);
        put(sandstone, ball(1.9), sx, 20.4, -3.2, 0, 0, 0, 1, 1.15, 1);
        put(sandstone, box(5.2, 3.4, 1.4), sx, 20.2, -4.3);
        put(limestone, cyl(0.9, 1.7, 3, 12), sx, 23.4, -3.4);
        put(sandstone, box(0.8, 1.8, 0.7), sx, 18.4, -1.5);
      }
      for (let i = -11; i <= 11; i++) put(limestone, box(1.6, 1.8, 1.6), i * 2.5, 30.9, -6);
      solid(0, -13, 66, 22, 30);
      solid(0, 0, 44, 8, 8);
    } else if (mark.id === 'saladin_citadel') {
      // Curtain walls, round towers and the Muhammad Ali mosque
      for (const [wx, wz, w, d] of [[0, -44, 88, 4], [-44, 0, 4, 88], [44, 0, 4, 88], [-27, 44, 34, 4], [27, 44, 34, 4]]) {
        put(sandstone, box(w, 11, d), wx, 5.5, wz);
        solid(wx, wz, w, d, 11);
        const along = Math.max(w, d);
        for (let i = -along / 2 + 2; i < along / 2; i += 4) put(sandstone, box(2, 1.6, 2), wx + (w > d ? i : 0), 11.8, wz + (w > d ? 0 : i));
      }
      for (const [tx, tz] of [[-44, -44], [44, -44], [-44, 44], [44, 44], [-10, 44], [10, 44]]) {
        put(sandstone, cyl(5, 5.8, 16, 18), tx, 8, tz);
        put(sandstone, cyl(5.8, 5.8, 1.4, 18), tx, 16.5, tz);
        solid(tx, tz, 10, 10, 16);
      }
      put(limestone, box(34, 18, 30), 0, 9, -12);
      put(limestone, cyl(11.5, 11.5, 6, 28), 0, 21, -12);
      put(silver, dome(11.5), 0, 24, -12);
      put(gold, cyl(0.15, 0.35, 5, 8), 0, 37.5, -12);
      for (const [sx, sz] of [[-13, 0], [13, 0], [0, -13], [0, 13]]) {
        put(silver, dome(6), sx, 19, -12 + sz * 0.92);
        put(limestone, cyl(6, 6, 2, 20), sx, 18, -12 + sz * 0.92);
      }
      for (const [sx, sz] of [[-13, -11], [13, -11], [-13, 11], [13, 11]]) {
        put(limestone, cyl(4, 4, 5, 16), sx, 20.5, -12 + sz);
        put(silver, dome(4), sx, 23, -12 + sz);
      }
      for (const mx of [-17, 17]) {
        put(limestone, cyl(1.3, 1.7, 52, 12), mx, 26, 4);
        for (const by of [34, 45]) put(limestone, cyl(2.6, 1.6, 1.4, 12), mx, by, 4);
        put(silver, new THREE.ConeGeometry(1.5, 9, 12), mx, 56.5, 4);
        put(lamp, new THREE.TorusGeometry(2.5, 0.18, 6, 20), mx, 45.8, 4, Math.PI / 2);
      }
      for (let i = -12; i <= 12; i += 6) put(lamp, box(2, 4, 0.4), i, 6, 3.2);
      solid(0, -12, 36, 32, 30);
    } else if (mark.id === 'st_catherine') {
      // Walled monastery below the mountain
      put(sandstone, ball(32, 9), 8, -4, -34, 0, 0.4, 0, 1.3, 1.9, 0.8);
      put(granite, ball(22, 7), -26, -3, -30, 0, 1.3, 0, 1, 1.6, 0.9);
      for (const [wx, wz, w, d] of [[0, -8, 44, 2.5], [-22, 8, 2.5, 34], [22, 8, 2.5, 34], [-13, 25, 18, 2.5], [13, 25, 18, 2.5]]) {
        put(granite, box(w, 9, d), wx, 4.5, wz);
        solid(wx, wz, w, d, 9);
      }
      put(limestone, box(12, 9, 18), -6, 4.5, 6);
      put(dark, new THREE.CylinderGeometry(0.1, 8.6, 4, 4), -6, 11, 6, 0, Math.PI / 4, 0, 1, 1, 1.45);
      put(limestone, box(5, 22, 5), 8, 11, 2);
      put(dark, new THREE.ConeGeometry(4, 5, 4), 8, 24.5, 2, 0, Math.PI / 4);
      put(gold, box(0.35, 3, 0.35), 8, 28, 2);
      put(gold, box(1.8, 0.35, 0.35), 8, 28.5, 2);
      put(limestone, box(10, 6, 8), 9, 3, 16);
      for (let i = 0; i < 5; i++) put(std(0x2f4a22), new THREE.ConeGeometry(1.4, 8, 8), -17 + i * 2.5, 4, 17);
      solid(-6, 6, 12, 18, 11);
      solid(8, 2, 5, 5, 22);
      solid(9, 16, 10, 8, 6);
    } else if (mark.id === 'shali_fortress') {
      // Siwa's salt-mud citadel: a mound of crumbling towers
      put(mud, cyl(17, 27, 8, 14), 0, 4, 0);
      for (let i = 0; i < 46; i++) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * 19;
        const h = 4 + (1 - r / 19) * 15 + rand() * 4;
        const w = 2.5 + rand() * 3;
        const px = Math.cos(a) * r;
        const pz = Math.sin(a) * r;
        put(mud, cyl(w * 0.45, w * 0.68, h, 6), px, 6 + h / 2, pz, 0, a);
        put(mud, box(w * 0.3, 1.8 + rand() * 2, w * 0.3), px + w * 0.25, 6.6 + h, pz);
        if (rand() < 0.6) put(rand() < 0.4 ? lamp : dark, box(0.6, 1, 0.25), px, 7 + h * 0.6, pz + w * 0.56);
      }
      solid(0, 0, 44, 44, 20);
    } else if (mark.id === 'white_desert') {
      // Wind-carved chalk mushrooms and pinnacles of Farafra
      for (let i = 0; i < 70; i++) {
        const a = rand() * Math.PI * 2;
        const r = 14 + Math.sqrt(rand()) * (mark.radius - 14);
        const px = Math.cos(a) * r;
        const pz = Math.sin(a) * r;
        const y = Math.max(0, getEgyptTerrainHeight(ox + px, oz + pz)) - gy;
        const s = 0.7 + rand() * 1.5;
        if (rand() < 0.55) {
          put(chalk, cyl(1.1 * s, 2.1 * s, 4 * s, 8), px, y + 2 * s, pz, 0, rand() * 3);
          put(chalk, ball(2.7 * s, 10), px + rand() - 0.5, y + 4.9 * s, pz, rand() * 0.2, rand() * 3, rand() * 0.2, 1.2, 0.55, 1);
          solid(px, pz, 3 * s, 3 * s, y + 6 * s);
        } else {
          put(chalk, new THREE.ConeGeometry(2.3 * s, 7 * s, 7), px, y + 3.2 * s, pz, (rand() - 0.5) * 0.15, rand() * 3);
          solid(px, pz, 3 * s, 3 * s, y + 6 * s);
        }
      }
    } else if (mark.id === 'iconic_tower') {
      // The New Capital's Iconic Tower: tapering faceted glass with a slender crown
      let y = 0;
      for (let i = 0; i < 9; i++) {
        const h = 24 - i;
        const r = 17 - i * 1.35;
        put(glass, cyl(r - 1.2, r, h, 8), 0, y + h / 2, 0, 0, i * 0.11);
        put(silver, cyl(r - 0.9, r - 0.9, 0.9, 8), 0, y + h, 0, 0, i * 0.11);
        y += h;
      }
      put(silver, new THREE.ConeGeometry(5, 34, 8), 0, y + 17, 0);
      put(lamp, ball(1.4), 0, y + 35, 0);
      put(limestone, box(44, 5, 44), 0, 2.5, 0);
      for (const px of [-15, -5, 5, 15]) put(lamp, box(3, 2.5, 0.4), px, 2.6, 22.2);
      solid(0, 0, 44, 44, 190);
    }

    bins.forEach((items, mat) => {
      const mesh = new THREE.Mesh(track(merge(items)), mat);
      mesh.receiveShadow = true;
      mesh.castShadow = !ctx.lightweight;
      ctx.addToSector(ox, oz, mesh);
    });
  }

  return [lamp, glass];
}

/** Hot-air balloons drifting over Luxor. They animate themselves while on screen. */
export function buildBalloons(scene: THREE.Scene, track: Ctx['track']) {
  const colours = [0xd7263d, 0xf5b700, 0x1b77c5, 0x2a9d5c, 0xf46036, 0x7b4bb7];
  const profile = [[1.4, 0], [3.4, 2], [6.6, 6], [7.6, 9.5], [6.8, 13], [4.4, 15.4], [0.01, 16.4]].map(
    ([r, y]) => new THREE.Vector2(r, y)
  );
  const gores = 12;
  const envelope = track(new THREE.LatheGeometry(profile, gores * 2));
  const basket = track(new THREE.BoxGeometry(2, 1.5, 2));
  const basketMat = track(new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.95 }));
  const white = new THREE.Color(0xfdf6e3);

  colours.forEach((hex, n) => {
    const geo = track(envelope.clone());
    const pos = geo.attributes.position;
    const tint = new Float32Array(pos.count * 3);
    const main = new THREE.Color(hex);
    for (let i = 0; i < pos.count; i++) {
      const a = Math.atan2(pos.getZ(i), pos.getX(i)) + Math.PI;
      const c = Math.floor((a / (Math.PI * 2)) * gores) % 2 ? main : white;
      tint.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    const mat = track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide }));

    const balloon = new THREE.Group();
    const skin = new THREE.Mesh(geo, mat);
    skin.position.y = 4;
    const car = new THREE.Mesh(basket, basketMat);
    balloon.add(skin, car);

    const homeX = 120 + ((n % 3) - 1) * 150 + n * 17;
    const homeZ = 2780 + Math.floor(n / 3) * 420 + (n % 3) * 90;
    const homeY = 55 + (n % 4) * 24;
    balloon.position.set(homeX, homeY, homeZ);
    skin.onBeforeRender = () => {
      const t = performance.now() * 0.001 + n * 11;
      balloon.position.set(homeX + Math.sin(t * 0.045) * 60, homeY + Math.sin(t * 0.21) * 7, homeZ + Math.cos(t * 0.037) * 60);
    };
    scene.add(balloon);
  });
}

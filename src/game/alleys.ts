import * as THREE from 'three';
import { createMudPlasterMaterial, createRuralBrickMaterial, makeCanvasTex } from './textures';
import {
  EGYPT_GOVERNORATES,
  EGYPT_ROADS,
  getMinRoadDistance,
  HARAS,
  isWaterAt,
  STREET_RACE_END_Z,
  STREET_RACE_START_Z,
  STREET_RACE_X,
} from './egyptData';

interface Ctx {
  rand: () => number;
  anisotropy: number;
  lightweight: boolean;
  track: <T extends { dispose: () => void }>(d: T) => T;
  merge: (items: [THREE.BufferGeometry, THREE.Matrix4][]) => THREE.BufferGeometry;
  addToSector: (x: number, z: number, obj: THREE.Object3D) => void;
  addCollider: (x: number, z: number, hw: number, hd: number, h: number) => void;
  reserve: (x: number, z: number, r: number) => void;
}

type Items = [THREE.BufferGeometry, THREE.Matrix4][];

const SHOP_SIGNS: [string, string][] = [
  ['بقالة الحاج فارس', '#14532d'],
  ['قهوة البلد', '#7c2d12'],
  ['فول وطعمية', '#9a3412'],
  ['عصير قصب', '#166534'],
  ['كشري التحرير', '#991b1b'],
  ['صيدلية الشفاء', '#1e3a8a'],
  ['مخبز عيش بلدي', '#92400e'],
  ['ورشة المعلم', '#334155'],
];

const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1)
  );

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** Builds the popular quarters. Returns the materials that glow at night. */
export function buildPopularQuarters(ctx: Ctx): THREE.MeshStandardMaterial[] {
  const { rand, track, merge } = ctx;
  const std = (color: number, roughness = 0.85, extra: THREE.MeshStandardMaterialParameters = {}) =>
    track(new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.04, ...extra }));

  const walls: THREE.Material[] = [
    ...['#d8b98a', '#c98a63', '#e5d6b4', '#9fb4a6', '#c7a06a'].map((c) =>
      track(createMudPlasterMaterial(c, ctx.anisotropy))
    ),
    track(createRuralBrickMaterial(ctx.anisotropy)),
  ];
  const litGlass = std(0x2b2417, 0.35, { emissive: 0xffb45e, emissiveIntensity: 0.05 });
  const darkGlass = std(0x1a2430, 0.25);
  const bulbs = std(0xfff1c2, 0.4, { emissive: 0xffc966, emissiveIntensity: 0.2 });
  const paint: THREE.Material[] = [
    std(0x2f6b4f), // shutters
    std(0x5b3a22), // wood
    std(0x8b8d8a), // concrete
    std(0x2a2b2e, 0.6), // iron
    std(0xb3261e),
    std(0x1d5fa8),
    std(0xe0a526),
    std(0xf2efe6),
    std(0x4a443d, 0.95), // paving
    std(0x6a6258, 0.95), // cross paving
  ];
  const [SHUT, WOOD, CONC, IRON, RED, BLUE, YELLOW, WHITE, PAVE, PAVE2] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  const cloth = [RED, BLUE, YELLOW, WHITE, SHUT];

  const signMats = SHOP_SIGNS.map(([text, bg]) => {
    const tex = track(
      makeCanvasTex(
        256,
        64,
        (g, w, h) => {
          g.fillStyle = bg;
          g.fillRect(0, 0, w, h);
          g.strokeStyle = '#f5d67b';
          g.lineWidth = w * 0.02;
          g.strokeRect(w * 0.02, h * 0.08, w * 0.96, h * 0.84);
          g.fillStyle = '#fff6dc';
          g.font = `bold ${Math.round(h * 0.52)}px sans-serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.direction = 'rtl';
          g.fillText(text, w / 2, h / 2);
        },
        { anisotropy: ctx.anisotropy, clamp: true }
      )
    );
    return track(new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.25 }));
  });

  for (const hara of HARAS) {
    const bins = new Map<THREE.Material, Items>();
    const put = (m: THREE.Material, g: THREE.BufferGeometry, mx: THREE.Matrix4) => {
      let list = bins.get(m);
      if (!list) bins.set(m, (list = []));
      list.push([g, mx]);
    };
    const { x: ox, z: oz } = hara;
    const P = (m: number, g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
      put(paint[m], g, at(ox + x, y, oz + z, rx, ry, rz));
    ctx.reserve(ox, oz, 74);

    // Paving: three alleys plus one cross alley
    for (const ax of [-27, 0, 27]) P(PAVE, box(9, 0.08, 120), ax, 0.04, 0);
    P(PAVE2, box(86, 0.07, 10), 0, 0.05, 0);

    // [front x, facing] for every row of houses
    const strips: [number, number][] = [
      [-31.5, 1], [-22.5, -1], [-4.5, 1], [4.5, -1], [22.5, 1], [31.5, -1],
    ];
    for (const [fx, f] of strips) {
      for (const [z0, z1] of [[-57, -6], [6, 57]]) {
        let z = z0;
        while (z1 - z > 7) {
          const len = Math.min(z1 - z, 7.5 + rand() * 4);
          const floors = 3 + Math.floor(rand() * 4);
          const h = floors * 3.1;
          const depth = 8.6;
          const cx = fx - f * depth * 0.5;
          const cz = z + len * 0.5;
          const wall = walls[Math.floor(rand() * walls.length)];
          const body = box(depth, h, len - 0.12);
          const uv = body.attributes.uv;
          for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * (floors / 3));
          put(wall, body, at(ox + cx, h * 0.5, oz + cz));
          ctx.addCollider(ox + cx, oz + cz, depth * 0.5, len * 0.5, h);
          const out = (d: number) => fx + f * d;

          // Ground floor: shop with awning and sign, or a wooden door
          if (rand() < 0.55) {
            P(IRON, box(0.12, 2.5, len * 0.62), out(0.06), 1.25, cz);
            P(cloth[Math.floor(rand() * 3)], box(1.5, 0.08, len * 0.7), out(0.7), 2.75, cz, 0, 0, -f * 0.28);
            const s = Math.floor(rand() * signMats.length);
            put(signMats[s], new THREE.PlaneGeometry(Math.min(5.6, len * 0.75), 1), at(ox + out(0.14), 3.4, oz + cz, 0, f * Math.PI * 0.5));
          } else {
            P(WOOD, box(0.16, 2.5, 1.5), out(0.07), 1.25, cz);
            P(CONC, box(0.5, 0.2, 2), out(0.2), 2.62, cz);
          }

          for (let fl = 1; fl < floors; fl++) {
            const y = fl * 3.1 + 1.5;
            const balcony = rand() < 0.42;
            for (const wz of [-len * 0.25, len * 0.25]) {
              put(rand() < 0.35 ? litGlass : darkGlass, box(0.08, 1.45, 1.15), at(ox + out(0.05), y, oz + cz + wz));
              P(SHUT, box(0.07, 1.5, 0.45), out(0.1), y, cz + wz - 0.82);
              P(SHUT, box(0.07, 1.5, 0.45), out(0.1), y, cz + wz + 0.82);
              P(CONC, box(0.3, 0.12, 1.5), out(0.1), y - 0.8, cz + wz);
            }
            if (balcony) {
              P(CONC, box(1.15, 0.16, len * 0.78), out(0.56), y - 1.1, cz);
              P(IRON, box(0.06, 0.08, len * 0.78), out(1.1), y - 0.15, cz);
              for (let b = -3; b <= 3; b++) P(IRON, box(0.05, 0.9, 0.05), out(1.1), y - 0.62, cz + b * len * 0.12);
              if (rand() < 0.5) {
                for (let c = 0; c < 4; c++) {
                  P(cloth[Math.floor(rand() * cloth.length)], box(0.03, 0.7, 0.55), out(1.16), y - 0.55, cz - 1.2 + c * 0.75);
                }
              }
            }
            if (rand() < 0.18) P(WHITE, box(0.35, 0.55, 0.85), out(0.2), y + 0.9, cz);
          }

          // Roof: parapet, water tank, satellite dish
          P(CONC, box(0.25, 0.8, len - 0.12), out(-0.12), h + 0.4, cz);
          if (rand() < 0.5) P(BLUE, new THREE.CylinderGeometry(0.7, 0.7, 1.3, 8), cx, h + 0.65, cz);
          if (rand() < 0.55) {
            P(WHITE, new THREE.ConeGeometry(0.6, 0.22, 10), cx + f * 2, h + 0.9, cz + 1.5, 0.9, 0, -f * 0.3);
            P(IRON, box(0.08, 0.9, 0.08), cx + f * 2, h + 0.45, cz + 1.5);
          }
          z += len;
        }
      }
    }

    // Laundry ropes and festive lights strung across the alleys
    for (const ax of [-27, 0, 27]) {
      for (let z = -48; z <= 48; z += 16) {
        if (Math.abs(z) < 8) continue;
        P(IRON, box(9, 0.03, 0.03), ax, 7.2, z);
        if (rand() < 0.5) {
          for (let c = -3; c <= 3; c++) {
            if (rand() < 0.75) P(cloth[Math.floor(rand() * cloth.length)], box(0.75, 0.85, 0.03), ax + c * 1.1, 6.72, z);
          }
        } else {
          for (let c = -4; c <= 4; c++) put(bulbs, box(0.16, 0.2, 0.16), at(ox + ax + c, 7.05, oz + z));
        }
      }
    }

    // Food carts and café tables hugging the alley walls
    for (const ax of [-27, 0, 27]) {
      const z = (rand() < 0.5 ? -1 : 1) * (16 + rand() * 30);
      const cx = ax - 3.4;
      P(cloth[Math.floor(rand() * 3)], box(1.3, 0.8, 2.3), cx, 0.95, z);
      for (const wz of [-0.8, 0.8]) {
        P(IRON, new THREE.CylinderGeometry(0.42, 0.42, 0.14, 10), cx + 0.7, 0.42, z + wz, 0, 0, Math.PI / 2);
      }
      P(IRON, box(0.08, 1.6, 0.08), cx, 2.1, z);
      P(YELLOW, new THREE.ConeGeometry(1.5, 0.55, 8), cx, 3, z);
      ctx.addCollider(ox + cx, oz + z, 0.8, 1.3, 2);
      for (let t = 0; t < 3; t++) {
        const tz = -z + t * 2.6;
        const tx = ax + 3.5;
        P(WOOD, new THREE.CylinderGeometry(0.5, 0.5, 0.07, 10), tx, 0.78, tz);
        P(IRON, box(0.09, 0.76, 0.09), tx, 0.39, tz);
        P(WOOD, box(0.45, 0.5, 0.45), tx, 0.25, tz + 0.85);
      }
    }

    // Name arches at both ends of the middle alley
    const nameTex = track(
      makeCanvasTex(
        512,
        96,
        (g, w, h) => {
          g.fillStyle = '#0b3b63';
          g.fillRect(0, 0, w, h);
          g.fillStyle = '#ffe9a8';
          g.font = `bold ${Math.round(h * 0.48)}px sans-serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.direction = 'rtl';
          g.fillText(hara.nameAr, w / 2, h / 2);
        },
        { anisotropy: ctx.anisotropy, clamp: true }
      )
    );
    const nameMat = track(
      new THREE.MeshStandardMaterial({ map: nameTex, emissiveMap: nameTex, emissive: 0xffffff, emissiveIntensity: 0.35 })
    );
    for (const [z, ry] of [[-59, Math.PI], [59, 0]]) {
      P(WOOD, box(0.4, 7, 0.4), -4.7, 3.5, z);
      P(WOOD, box(0.4, 7, 0.4), 4.7, 3.5, z);
      P(WOOD, box(9.8, 1.9, 0.2), 0, 7.2, z);
      put(nameMat, new THREE.PlaneGeometry(9.4, 1.7), at(ox, 7.2, oz + z + (ry ? -0.13 : 0.13), 0, ry));
    }

    bins.forEach((items, mat) => {
      const mesh = new THREE.Mesh(track(merge(items)), mat);
      mesh.receiveShadow = true;
      mesh.castShadow = !ctx.lightweight;
      ctx.addToSector(ox, oz, mesh);
    });
  }

  return [litGlass, bulbs, ...signMats];
}

/** Parked cars along city kerbs. Cheap: two instanced meshes per sector. */
export function buildParkedCars(ctx: Ctx, getSector: (x: number, z: number) => number) {
  const { rand, track, merge } = ctx;
  const body = track(
    merge([
      [box(1.95, 0.55, 4.4), at(0, 0.66, 0)],
      [box(1.7, 0.16, 1.2), at(0, 0.99, -1.45, 0.07)],
      [box(1.62, 0.1, 1.9), at(0, 1.52, 0.25)],
      [box(1.99, 0.22, 4.1), at(0, 0.48, 0)],
    ])
  );
  const dark: Items = [[box(1.66, 0.48, 2.25), at(0, 1.21, 0.22)]];
  for (const x of [-0.92, 0.92]) {
    for (const z of [-1.45, 1.45]) dark.push([new THREE.CylinderGeometry(0.38, 0.38, 0.3, 10), at(x, 0.38, z, 0, 0, Math.PI / 2)]);
  }
  const trim = track(merge(dark));
  const bodyMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.45 }));
  const trimMat = track(new THREE.MeshStandardMaterial({ color: 0x14181f, roughness: 0.3, metalness: 0.4 }));
  const colors = [0xf1f5f9, 0x1f2937, 0x9ca3af, 0x8a1c2b, 0x1d4ed8, 0xd6d3d1, 0x3f6212, 0xf5c518];

  const spots = new Map<number, { x: number; z: number; a: number; c: number }[]>();
  const perCity = ctx.lightweight ? 16 : 30;
  for (const gov of EGYPT_GOVERNORATES) {
    const roads = EGYPT_ROADS.filter((r) => {
      const dx = r.x2 - r.x1;
      const dz = r.z2 - r.z1;
      const t = Math.max(0, Math.min(1, ((gov.x - r.x1) * dx + (gov.z - r.z1) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(r.x1 + dx * t - gov.x, r.z1 + dz * t - gov.z) < gov.radius * 0.6;
    });
    if (!roads.length) continue;
    const taken: [number, number][] = [];
    let placed = 0;
    for (let tries = 0; tries < perCity * 14 && placed < perCity; tries++) {
      const r = roads[Math.floor(rand() * roads.length)];
      const len = Math.hypot(r.x2 - r.x1, r.z2 - r.z1) || 1;
      const ux = (r.x2 - r.x1) / len;
      const uz = (r.z2 - r.z1) / len;
      const s = ((gov.x - r.x1) * ux + (gov.z - r.z1) * uz) + (rand() - 0.5) * gov.radius * 1.7;
      if (s < 25 || s > len - 25) continue;
      const side = rand() < 0.5 ? 1 : -1;
      const off = r.width * 0.5 + 3.1;
      const x = r.x1 + ux * s + uz * side * off;
      const z = r.z1 + uz * s - ux * side * off;
      if (isWaterAt(x, z) || getMinRoadDistance(x, z).dist < 7) continue;
      if (Math.abs(x - STREET_RACE_X) < 45 && z > STREET_RACE_END_Z - 60 && z < STREET_RACE_START_Z + 60) continue;
      if (HARAS.some((h) => Math.hypot(h.x - x, h.z - z) < 80)) continue;
      if (taken.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 6)) continue;
      taken.push([x, z]);
      placed++;
      const a = Math.atan2(ux, uz) + (side > 0 ? Math.PI : 0);
      const sec = getSector(x, z);
      let list = spots.get(sec);
      if (!list) spots.set(sec, (list = []));
      list.push({ x, z, a, c: colors[Math.floor(rand() * colors.length)] });
      ctx.reserve(x, z, 3);
      // Collider box aligned to the axes, sized from the parked heading
      const hw = Math.abs(Math.cos(a)) * 1 + Math.abs(Math.sin(a)) * 2.2;
      const hd = Math.abs(Math.sin(a)) * 1 + Math.abs(Math.cos(a)) * 2.2;
      ctx.addCollider(x, z, hw, hd, 1.6);
    }
  }

  const tint = new THREE.Color();
  spots.forEach((list) => {
    const bodies = new THREE.InstancedMesh(body, bodyMat, list.length);
    const trims = new THREE.InstancedMesh(trim, trimMat, list.length);
    list.forEach((s, i) => {
      const m = at(s.x, 0, s.z, 0, s.a);
      bodies.setMatrixAt(i, m);
      trims.setMatrixAt(i, m);
      bodies.setColorAt(i, tint.setHex(s.c));
    });
    for (const inst of [bodies, trims]) {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      ctx.addToSector(list[0].x, list[0].z, inst);
    }
  });
}

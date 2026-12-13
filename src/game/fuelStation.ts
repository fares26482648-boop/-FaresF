import * as THREE from 'three';
import { makeCanvasTex } from './textures';

interface Ctx {
  anisotropy: number;
  lightweight: boolean;
  track: <T extends { dispose: () => void }>(d: T) => T;
  merge: (items: [THREE.BufferGeometry, THREE.Matrix4][]) => THREE.BufferGeometry;
}

/** Island footprints in station space (x, z, halfWidth, halfLength) for collisions. */
export const FUEL_ISLANDS: [number, number, number, number][] = [
  [-2.4, -6, 0.8, 3.1],
  [-2.4, 6, 0.8, 3.1],
];

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/**
 * One detailed service station, built once and cloned (clones share geometry).
 * Local -x faces the road; the refuel bay stays clear at x = -7.5.
 */
export function createFuelStationTemplate(ctx: Ctx): THREE.Group {
  const { track, merge, anisotropy } = ctx;
  const std = (p: THREE.MeshStandardMaterialParameters) => track(new THREE.MeshStandardMaterial(p));
  const tex = (w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) =>
    track(makeCanvasTex(w, h, draw, { anisotropy, clamp: true }));
  const label = (g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string) => {
    g.fillStyle = color;
    g.font = `bold ${Math.round(size)}px sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.direction = 'rtl';
    g.fillText(text, x, y);
  };
  const glow = (map: THREE.Texture, k = 0.45) =>
    std({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: k, roughness: 0.35 });

  const forecourt = std({
    roughness: 0.82,
    map: tex(512, 512, (g, w, h) => {
      g.fillStyle = '#50555c';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 5000; i++) {
        const v = 60 + ((i * 47) % 55);
        g.fillStyle = `rgb(${v},${v},${v + 4})`;
        g.fillRect((i * 193.7) % w, (i * 71.3) % h, 2, 2);
      }
      for (let i = 0; i < 18; i++) {
        g.fillStyle = 'rgba(15,15,18,0.28)';
        g.beginPath();
        g.ellipse(w * 0.12 + ((i * 37) % (w * 0.45)), (i * 131) % h, 8 + (i % 5) * 4, 5 + (i % 3) * 3, i, 0, 7);
        g.fill();
      }
      g.fillStyle = '#e8e4d8';
      for (const x of [0.07, 0.3]) g.fillRect(w * x, 0, 4, h);
      for (let y = 0.2; y < 1; y += 0.3) {
        g.beginPath();
        g.moveTo(w * 0.185, h * y);
        g.lineTo(w * 0.155, h * (y + 0.06));
        g.lineTo(w * 0.215, h * (y + 0.06));
        g.fill();
        g.fillRect(w * 0.178, h * (y + 0.055), w * 0.014, h * 0.06);
      }
      g.fillStyle = '#d9a514';
      for (let y = 8; y < h; y += 34) g.fillRect(w * 0.7, y, w * 0.18, 4);
    }),
  });
  const white = std({ color: 0xf4f5f2, roughness: 0.32, metalness: 0.2 });
  const red = std({ color: 0xc1202a, roughness: 0.3, metalness: 0.25 });
  const navy = std({ color: 0x14315c, roughness: 0.35, metalness: 0.3 });
  const steel = std({ color: 0xaeb6bd, roughness: 0.28, metalness: 0.85 });
  const rubber = std({ color: 0x101114, roughness: 0.7 });
  const curb = std({ color: 0xc9c5ba, roughness: 0.9 });
  const yellow = std({ color: 0xf2b705, roughness: 0.45 });
  const wall = std({ color: 0xe7dcc3, roughness: 0.85 });
  const glass = std({ color: 0x24465c, roughness: 0.06, metalness: 0.7, emissive: 0xffdca6, emissiveIntensity: 0.22 });
  const light = std({ color: 0xffffff, emissive: 0xfff2d6, emissiveIntensity: 0.9 });

  const brand = glow(
    tex(1024, 128, (g, w, h) => {
      g.fillStyle = '#c1202a';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffffff';
      g.fillRect(0, h * 0.82, w, h * 0.07);
      label(g, 'وقود مصر', w * 0.5, h * 0.43, h * 0.6, '#ffffff');
      label(g, '95 · 92 · 80', w * 0.15, h * 0.43, h * 0.4, '#ffd54a');
      label(g, '24 ساعة', w * 0.85, h * 0.43, h * 0.4, '#ffd54a');
    })
  );
  const market = glow(
    tex(512, 96, (g, w, h) => {
      g.fillStyle = '#14315c';
      g.fillRect(0, 0, w, h);
      label(g, 'ميني ماركت المحطة', w / 2, h / 2, h * 0.55, '#ffffff');
    })
  );
  const totem = glow(
    tex(256, 512, (g, w, h) => {
      g.fillStyle = '#14315c';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#c1202a';
      g.fillRect(0, 0, w, h * 0.2);
      label(g, 'وقود مصر', w / 2, h * 0.1, w * 0.18, '#ffffff');
      ['بنزين 95', 'بنزين 92', 'بنزين 80', 'سولار'].forEach((t, i) => {
        const y = h * (0.3 + i * 0.17);
        g.fillStyle = '#0a1a33';
        g.fillRect(w * 0.08, y - h * 0.065, w * 0.84, h * 0.13);
        label(g, t, w / 2, y, w * 0.17, i === 3 ? '#7dffb0' : '#ffd54a');
      });
    })
  );
  const screen = glow(
    tex(128, 128, (g, w, h) => {
      g.fillStyle = '#0d1410';
      g.fillRect(0, 0, w, h);
      label(g, 'لتر', w * 0.5, h * 0.14, h * 0.16, '#8fa89a');
      label(g, '00.00', w / 2, h * 0.34, h * 0.24, '#63ffa0');
      label(g, 'جنيه', w * 0.5, h * 0.62, h * 0.16, '#8fa89a');
      label(g, '000.0', w / 2, h * 0.82, h * 0.24, '#63ffa0');
    }),
    0.7
  );

  const bins = new Map<THREE.Material, [THREE.BufferGeometry, THREE.Matrix4][]>();
  const put = (m: THREE.Material, g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    let list = bins.get(m);
    if (!list) bins.set(m, (list = []));
    list.push([g, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z)]);
  };

  put(forecourt, new THREE.PlaneGeometry(24, 30), 0, 0.22, 0, -Math.PI / 2);
  put(curb, box(24, 0.2, 30), 0, 0.1, 0);

  // Canopy with branded fascia and recessed lights
  put(white, box(11.6, 0.35, 20.4), -4.2, 5.75, 0);
  for (const x of [-10.1, 1.7]) put(brand, box(0.18, 1.05, 20.8), x, 5.55, 0);
  for (const z of [-10.4, 10.4]) put(red, box(11.8, 1.05, 0.18), -4.2, 5.55, z);
  for (const x of [-7.6, -4.2, -0.8]) for (const z of [-7, -2.4, 2.4, 7]) put(light, box(1.2, 0.08, 1.2), x, 5.53, z);

  for (const [ix, iz] of FUEL_ISLANDS) {
    put(curb, box(1.6, 0.25, 6.2), ix, 0.34, iz);
    for (const dz of [-3.15, 3.15]) {
      put(yellow, new THREE.CylinderGeometry(0.8, 0.8, 0.28, 16, 1, false, 0, Math.PI), ix, 0.34, iz + dz, 0, dz > 0 ? -Math.PI / 2 : Math.PI / 2);
      put(yellow, new THREE.CylinderGeometry(0.1, 0.1, 1, 10), ix, 0.95, iz + dz * 1.12);
    }
    put(white, box(0.42, 5.4, 0.42), ix, 2.9, iz);
    put(red, box(0.5, 0.5, 0.5), ix, 0.72, iz);
    for (const dz of [-1.9, 1.9]) {
      const z = iz + dz;
      put(white, box(0.7, 1.75, 1.25), ix, 1.34, z);
      put(red, box(0.8, 0.34, 1.35), ix, 2.38, z);
      put(navy, box(0.76, 0.3, 1.3), ix, 0.62, z);
      for (const s of [-1, 1]) {
        put(screen, new THREE.PlaneGeometry(0.62, 0.62), ix + s * 0.356, 1.72, z, 0, (s * Math.PI) / 2);
        put(steel, box(0.1, 0.3, 0.16), ix + s * 0.39, 1.14, z + 0.42);
        put(rubber, box(0.3, 0.1, 0.09), ix + s * 0.52, 1.24, z + 0.42, 0, 0, s * -0.5);
        const hose = new THREE.CatmullRomCurve3([
          new THREE.Vector3(ix + s * 0.36, 2.0, z - 0.45),
          new THREE.Vector3(ix + s * 0.72, 0.75, z - 0.2),
          new THREE.Vector3(ix + s * 0.62, 0.62, z + 0.35),
          new THREE.Vector3(ix + s * 0.45, 1.15, z + 0.42),
        ]);
        put(rubber, new THREE.TubeGeometry(hose, 18, 0.045, 6), 0, 0, 0);
      }
    }
    put(red, new THREE.CylinderGeometry(0.16, 0.16, 0.6, 12), ix + 0.45, 0.78, iz + 0.6);
    put(navy, new THREE.CylinderGeometry(0.28, 0.24, 0.8, 12), ix + 0.45, 0.86, iz - 0.6);
  }

  // Shop with a glazed front
  put(wall, box(8, 4.2, 16), 7, 2.3, 0);
  put(glass, box(0.12, 2.7, 13), 2.95, 1.75, 0);
  for (const z of [-6.5, -4.3, -2.1, -0.75, 0.75, 2.1, 4.3, 6.5]) put(steel, box(0.2, 2.8, 0.1), 2.92, 1.8, z);
  put(steel, box(0.24, 0.12, 13.2), 2.9, 3.14, 0);
  put(red, box(1.4, 0.16, 15), 2.4, 3.5, 0);
  put(market, box(0.14, 0.9, 9), 2.92, 4.0, 0);
  put(curb, box(8.5, 0.35, 16.5), 7, 4.55, 0);
  for (const z of [-5, -1.5, 4]) put(steel, box(1.3, 0.7, 1.5), 8.3, 5.05, z);
  put(white, new THREE.CylinderGeometry(0.9, 0.9, 1.6, 16), 8, 5.5, 6.2);

  // Price pylon beside the entrance
  put(curb, box(1.8, 0.5, 3.4), -10.6, 0.45, -12.4);
  put(steel, box(0.55, 7.6, 3.1), -10.6, 4.4, -12.4);
  for (const s of [-1, 1]) {
    put(totem, new THREE.PlaneGeometry(2.8, 6.8), -10.6 + s * 0.29, 4.5, -12.4, 0, (s * Math.PI) / 2);
  }

  const group = new THREE.Group();
  bins.forEach((items, mat) => {
    const mesh = new THREE.Mesh(track(merge(items)), mat);
    mesh.receiveShadow = true;
    mesh.castShadow = !ctx.lightweight && mat !== forecourt;
    group.add(mesh);
  });
  return group;
}

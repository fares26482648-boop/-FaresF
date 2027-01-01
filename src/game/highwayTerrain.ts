/**
 * تضاريس وغطاء نباتي لطريق السباق المستقيم.
 * دالة الارتفاع دورية كل `period` متر، فهندسة واحدة تتكرر على كل أقسام الطريق بدون أي فاصل.
 */
import * as THREE from 'three';

function hash(ix: number, iz: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise that wraps along x every `period` metres. */
function noise(x: number, z: number, cell: number, period: number): number {
  const cols = Math.max(1, Math.round(period / cell));
  const gx = (x / period) * cols;
  const gz = z / cell;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = ((ix % cols) + cols) % cols;
  const b = (a + 1) % cols;
  const top = hash(a, iz) * (1 - u) + hash(b, iz) * u;
  const bottom = hash(a, iz + 1) * (1 - u) + hash(b, iz + 1) * u;
  return top * (1 - v) + bottom * v;
}

/** 0 inside the flat road corridor, then plains, dry wadis and hills further out. */
export function highwayHeight(x: number, z: number, flatHalf: number, period: number): number {
  const out = Math.abs(z) - flatHalf;
  if (out <= 0) return 0;
  const rise = THREE.MathUtils.smoothstep(out, 0, 220);
  const seedZ = z < 0 ? z - 5000 : z;
  const hills = noise(x, seedZ, 250, period);
  const ridges = 1 - Math.abs(noise(x, seedZ, 111, period) * 2 - 1);
  const detail = noise(x, seedZ, 40, period);
  const wadi = 1 - THREE.MathUtils.smoothstep(Math.abs(noise(x, seedZ, 180, period) - 0.5), 0.015, 0.09);
  return rise * (hills * hills * 46 + ridges * ridges * 13 + detail * 3.2 - wadi * 7);
}

/** Both sides of the road in one geometry, local to a section centred on x = 0. */
export function createHighwayTerrainGeometry(
  length: number,
  flatHalf: number,
  farHalf: number,
  lowDetail: boolean,
): THREE.BufferGeometry {
  const xSegments = lowDetail ? 64 : 125;
  // Rows are dense where hills start and sparse towards the horizon.
  const rowCount = lowDetail ? 14 : 24;
  const rows: number[] = [0, flatHalf];
  for (let i = 1; i <= rowCount; i++) rows.push(flatHalf + (farHalf - flatHalf) * Math.pow(i / rowCount, 1.6));

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const zs = [...rows.slice(1).reverse().map((z) => -z), ...rows];
  const stride = xSegments + 1;

  for (const z of zs) {
    for (let i = 0; i <= xSegments; i++) {
      const x = -length / 2 + (i / xSegments) * length;
      const worldPhase = x + length / 2;
      positions.push(x, highwayHeight(worldPhase, z, flatHalf, length), z);
      uvs.push(x / 14.4, z / 15);
    }
  }
  for (let row = 0; row < zs.length - 1; row++) {
    for (let i = 0; i < xSegments; i++) {
      const a = row * stride + i;
      const b = a + stride;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  // Colour by slope and height: pale sand in wadis, darker bare rock on steep faces.
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const sand = new THREE.Color(1.07, 1.01, 0.9);
  const gravel = new THREE.Color(0.9, 0.87, 0.82);
  const rock = new THREE.Color(0.66, 0.57, 0.5);
  const tint = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) + length / 2;
    const y = position.getY(i);
    const patch = noise(x, position.getZ(i), 70, length);
    tint.copy(sand).lerp(gravel, THREE.MathUtils.smoothstep(patch, 0.4, 0.7));
    const steep = THREE.MathUtils.smoothstep(1 - normal.getY(i), 0.015, 0.14);
    const high = THREE.MathUtils.smoothstep(y, 16, 48);
    tint.lerp(rock, Math.max(steep, high * 0.65));
    colors.push(tint.r, tint.g, tint.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

/** A clump of thin curved blades: reads as dry desert grass instead of a solid blob. */
export function createGrassTuftGeometry(blades = 26): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  for (let b = 0; b < blades; b++) {
    const angle = hash(b, 1) * Math.PI * 2;
    const radius = hash(b, 2) * 0.6;
    const height = 0.6 + hash(b, 3) * 0.9;
    const lean = 0.25 + hash(b, 4) * 0.55;
    const ox = Math.cos(angle) * radius;
    const oz = Math.sin(angle) * radius;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const wx = -dz * 0.07;
    const wz = dx * 0.07;
    const mid = [ox + dx * lean * 0.35, height * 0.65, oz + dz * lean * 0.35];
    const tip = [ox + dx * lean, height, oz + dz * lean];
    positions.push(
      ox - wx, 0, oz - wz, ox + wx, 0, oz + wz, mid[0] + wx * 0.6, mid[1], mid[2] + wz * 0.6,
      ox - wx, 0, oz - wz, mid[0] + wx * 0.6, mid[1], mid[2] + wz * 0.6, mid[0] - wx * 0.6, mid[1], mid[2] - wz * 0.6,
      mid[0] - wx * 0.6, mid[1], mid[2] - wz * 0.6, mid[0] + wx * 0.6, mid[1], mid[2] + wz * 0.6, tip[0], tip[1], tip[2],
    );
    for (const h of [0, 0, 0.65, 0, 0.65, 0.65, 0.65, 0.65, 1]) colors.push(0.5 + h * 0.6, 0.5 + h * 0.55, 0.45 + h * 0.3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Sways the blades; the base stays planted and each instance gets its own phase. */
export function addWindSway(material: THREE.Material, time: { value: number }): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float windPhase = instanceMatrix[3].x * 0.11 + instanceMatrix[3].z * 0.17;
          float gust = sin(uWindTime * 1.7 + windPhase) + 0.45 * sin(uWindTime * 4.3 + windPhase * 2.3);
          float bend = position.y * position.y * 0.09;
          transformed.x += gust * bend;
          transformed.z += gust * bend * 0.4;
        #endif`,
      );
  };
  material.customProgramCacheKey = () => 'wind-sway';
}

// تفاصيل إضافية رخيصة الأداء: بيئة انعكاس خارجية، زلط وحشائش، جبال الأفق، وتنويع لون الأرض.
import * as THREE from 'three';
import { palmBillboardGeometry, palmBillboardMaterial } from './palmTree';
import {
  getEgyptTerrainHeight,
  getMinRoadDistance,
  getNearestGovernorate,
  getNileCenterX,
  isWaterAt,
} from './egyptData';
import { getDuneFieldAt } from './dunes';

/** سماء وأرض وشمس نقية تنعكس بوضوح على دهان السيارات والزجاج (تُحسب مرة واحدة). */
export function createOutdoorEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(50, 64, 48);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 sky = mix(vec3(1.06, 1.12, 1.18), vec3(0.06, 0.36, 0.96), pow(max(d.y, 0.0), 0.52));
        vec3 ground = mix(vec3(0.68, 0.50, 0.28), vec3(0.18, 0.14, 0.10), pow(max(-d.y, 0.0), 0.45));
        vec3 c = d.y > 0.0 ? sky : ground;
        float s = max(dot(d, normalize(vec3(0.5, 0.65, 0.35))), 0.0);
        c += vec3(1.0, 0.94, 0.80) * (pow(s, 720.0) * 5.8 + pow(s, 16.0) * 0.28);
        float band = smoothstep(0.58, 0.98, sin(d.x * 7.0 + d.z * 3.0) * sin(d.z * 9.0 - d.x * 2.0));
        c += vec3(0.58) * band * smoothstep(0.08, 0.3, d.y) * smoothstep(0.75, 0.4, d.y);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(geo, mat));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(scene, 0.008).texture;
  pmrem.dispose();
  geo.dispose();
  mat.dispose();
  return tex;
}

/** تنويع ناعم ونقي للرمال والأرض بدون تشويش بكسلي أو بريق متقطع. */
export function addGroundVariation(mat: THREE.MeshStandardMaterial, strength: number) {
  const isTerrainShader = strength > 0.2;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vGroundXZ;
        varying vec3 vGroundWPos;
        varying vec3 vGroundWNorm;
        varying vec3 vViewWindDir;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 gWp = modelMatrix * vec4(transformed, 1.0);
        vGroundXZ = gWp.xz;
        vGroundWPos = gWp.xyz;
        vGroundWNorm = normalize(mat3(modelMatrix) * objectNormal);
        vViewWindDir = normalize((viewMatrix * modelMatrix * vec4(-0.94, 0.0, 0.34, 0.0)).xyz);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vGroundXZ;
        varying vec3 vGroundWPos;
        varying vec3 vGroundWNorm;
        varying vec3 vViewWindDir;
        float gHash(vec2 p) { p = fract(p * vec2(0.3183099, 0.3678794)); p *= 17.0; return fract(p.x * p.y * (p.x + p.y)); }
        float gNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + 1.0), f.x), f.y);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float gCamDist = length(vViewPosition);
        float gSandMask = 0.0;
        float gNearFade = 0.0;
        float gMicroFade = 0.0;
        float gRipWave = 0.0;
        float gRipCos = 0.0;
        float gRipDetailCos = 0.0;
        {
          float broad = gNoise(vGroundXZ / 52.0) - 0.5;
          float patchy = gNoise(vGroundXZ / 9.5) - 0.5;
          float grain = gNoise(vGroundXZ * 0.55) - 0.5;
          float near = 1.0 - smoothstep(22.0, 80.0, gCamDist);
          diffuseColor.rgb *= 1.0 + (broad * 0.85 + patchy * 0.45 + grain * 0.35 * near) * ${strength.toFixed(3)};
          diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, ${isTerrainShader ? '1.34' : '1.14'});

          ${isTerrainShader ? `
          gSandMask = clamp((diffuseColor.r - diffuseColor.g * 0.96) * 5.2, 0.0, 1.0) * smoothstep(-0.35, 0.55, vGroundWPos.y + 0.6);
          if (gSandMask > 0.01) {
            gNearFade = 1.0 - smoothstep(14.0, 68.0, gCamDist);
            gMicroFade = 1.0 - smoothstep(4.0, 24.0, gCamDist);
            vec2 windCoord = vec2(dot(vGroundXZ, vec2(-0.94, 0.34)), dot(vGroundXZ, vec2(-0.34, -0.94)));
            float wWarp = gNoise(vGroundXZ * 0.085) * 3.8 + gNoise(vGroundXZ * 0.28) * 1.3;
            float ripPhase = windCoord.x * 7.2 + wWarp;
            gRipWave = pow(0.5 + 0.5 * sin(ripPhase), 1.45) * 2.0 - 1.0;
            gRipCos = cos(ripPhase);
            gRipDetailCos = cos(windCoord.x * 14.0 + wWarp * 1.6);

            // تباين واقعي نقي بين الوجه المظلل للكثيب والوجه المشمس
            float sandSlope = clamp(1.0 - max(vGroundWNorm.y, 0.0), 0.0, 1.0);
            vec2 horizN = normalize(vGroundWNorm.xz + vec2(0.0001));
            float leeward = smoothstep(-0.15, 0.55, dot(horizN, vec2(0.94, -0.34))) * sandSlope;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.58, 0.38), gSandMask * leeward * 0.64);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.10, 1.04, 0.92), gSandMask * clamp(vGroundWPos.y / 14.0, 0.0, 0.38));

            // تموجات الريح القريبة الناعمة بدون مربعات تشويش
            diffuseColor.rgb *= 1.0 + gSandMask * gNearFade * (gRipWave * 0.095 + gRipDetailCos * 0.02);
            float fineSand = gNoise(vGroundXZ * 3.6) - 0.5;
            diffuseColor.rgb *= 1.0 + gSandMask * gMicroFade * fineSand * 0.045;
          }` : ''}
        }`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        ${isTerrainShader ? `
        if (gSandMask > 0.01 && gNearFade > 0.01) {
          float ripTilt = (gRipCos * 0.26 + gRipDetailCos * 0.08) * gNearFade * gSandMask;
          normal = normalize(normal + vViewWindDir * ripTilt);
        }` : ''}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        ${isTerrainShader ? `
        if (gSandMask > 0.01) {
          roughnessFactor = mix(roughnessFactor, clamp(0.88 - gMicroFade * 0.12 - gRipWave * 0.05, 0.65, 0.96), gSandMask);
        }` : ''}`
      );
  };
  mat.customProgramCacheKey = () => `ground-var-v4-${strength}`;
}

/** ملمس أسفلت نقي وواضح بإحداثيات العالم بدون تشويش أو ضوضاء عالية التردد. */
export function addRoadGrain(mat: THREE.MeshStandardMaterial) {
  addGroundVariation(mat, 0.06);
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    base.call(mat, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float rDist = length(vViewPosition);
        float rFine = gNoise(vGroundXZ * 7.5);
        float rStone = gNoise(vGroundXZ * 2.8 + 17.0);
        {
          float a = (1.0 - smoothstep(5.0, 20.0, rDist));
          float b = (1.0 - smoothstep(18.0, 58.0, rDist));
          diffuseColor.rgb *= 1.0 + (rFine - 0.5) * 0.11 * a + (rStone - 0.5) * 0.09 * b;
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (rStone - 0.5) * 0.14, 0.58, 0.98);`
      );
  };
  mat.customProgramCacheKey = () => 'road-grain-clean-v2';
}

const CELL = 3.6;
const LAKES = [
  [-940, -385, 199],
  [-4220, -2160, 150],
];
const RADIUS = 44;

const hash = (x: number, z: number, k: number) => {
  const v = Math.sin(x * 127.1 + z * 311.7 + k * 74.7) * 43758.5453;
  return v - Math.floor(v);
};

// بحيرة قارون وبحيرة سيوة (غير مشمولتين في isWaterAt)
const inLake = (x: number, z: number) => LAKES.some(([lx, lz, r]) => Math.hypot(x - lx, z - lz) < r);

function grassGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const bx = Math.cos(a) * 0.16;
    const bz = Math.sin(a) * 0.16;
    const sx = -Math.sin(a) * 0.045;
    const sz = Math.cos(a) * 0.045;
    const h = 0.34 + (i % 3) * 0.12;
    pos.push(bx - sx, 0, bz - sz, bx + sx, 0, bz + sz, bx * 2.4, h, bz * 2.4);
    col.push(0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 1.2, 1.2, 1.2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // إضاءة من أعلى للوجهين حتى لا تظهر الأوراق سوداء
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return g;
}

const PALM_CELL = 13;
const PALM_RADIUS = 185;
const PALM_MAX = 140;

/** نخيل على جانبي الطرق خارج المدن: يملأ المشهد ويُظهر السرعة. */
export class RoadsidePalms {
  private mesh: THREE.InstancedMesh;
  private cache = new Map<number, number[] | null>();
  private lastX = Infinity;
  private lastZ = Infinity;
  private dummy = new THREE.Object3D();

  constructor(private scene: THREE.Scene) {
    this.mesh = new THREE.InstancedMesh(palmBillboardGeometry(), palmBillboardMaterial(), PALM_MAX);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  /** [x, y, z, حجم, دوران] أو null */
  private cell(ix: number, iz: number): number[] | null {
    const key = (ix + 4096) * 8192 + (iz + 4096);
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    let out: number[] | null = null;
    const x = (ix + 0.15 + hash(ix, iz, 7) * 0.7) * PALM_CELL;
    const z = (iz + 0.15 + hash(ix, iz, 8) * 0.7) * PALM_CELL;
    const road = getMinRoadDistance(x, z).dist;
    if (
      road > 4.5 &&
      road < 15 &&
      hash(ix, iz, 9) < 0.7 &&
      !isWaterAt(x, z) &&
      !inLake(x, z) &&
      !getDuneFieldAt(x, z) &&
      getNearestGovernorate(x, z).dist > 180
    ) {
      const y = Math.max(0, getEgyptTerrainHeight(x, z)) - 0.1;
      if (y < 4) out = [x, y, z, 0.8 + hash(ix, iz, 10) * 0.5, hash(ix, iz, 11) * 6.283];
    }
    if (this.cache.size > 30000) this.cache.clear();
    this.cache.set(key, out);
    return out;
  }

  update(px: number, pz: number) {
    if (Math.hypot(px - this.lastX, pz - this.lastZ) < 20) return;
    this.lastX = px;
    this.lastZ = pz;
    let n = 0;
    const cx = Math.floor(px / PALM_CELL);
    const cz = Math.floor(pz / PALM_CELL);
    const span = Math.ceil(PALM_RADIUS / PALM_CELL);
    for (let ix = cx - span; ix <= cx + span && n < PALM_MAX; ix++) {
      for (let iz = cz - span; iz <= cz + span && n < PALM_MAX; iz++) {
        const d = Math.hypot((ix + 0.5) * PALM_CELL - px, (iz + 0.5) * PALM_CELL - pz);
        if (d > PALM_RADIUS) continue;
        const c = this.cell(ix, iz);
        if (!c) continue;
        const [x, y, z, size, rot] = c;
        this.dummy.position.set(x, y, z);
        this.dummy.rotation.set(0, rot, 0);
        this.dummy.scale.setScalar(size * THREE.MathUtils.clamp((PALM_RADIUS - d) / 40, 0, 1));
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(n++, this.dummy.matrix);
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    // Geometry and material are shared with the town palms
    this.scene.remove(this.mesh);
    this.mesh.dispose();
  }
}

/** زلط وحشائش تتبع اللاعب، برسمتين فقط (InstancedMesh). */
export class GroundClutter {
  private rocks: THREE.InstancedMesh;
  private grass: THREE.InstancedMesh;
  private cache = new Map<number, number[] | null>();
  private lastX = Infinity;
  private lastZ = Infinity;
  private dummy = new THREE.Object3D();
  private color = new THREE.Color();

  constructor(private scene: THREE.Scene) {
    const rockGeo = new THREE.DodecahedronGeometry(0.3, 0);
    rockGeo.scale(1, 0.62, 0.85);
    this.rocks = new THREE.InstancedMesh(
      rockGeo,
      new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true }),
      200
    );
    this.grass = new THREE.InstancedMesh(
      grassGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }),
      420
    );
    for (const m of [this.rocks, this.grass]) {
      m.frustumCulled = false;
      m.count = 0;
      m.receiveShadow = false;
      scene.add(m);
    }
  }

  /** [x, y, z, نوع (0 زلط / 1 حشيش), حجم, دوران, لون] أو null */
  private cell(ix: number, iz: number): number[] | null {
    const key = (ix + 4096) * 8192 + (iz + 4096);
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    let out: number[] | null = null;
    const pick = hash(ix, iz, 1);
    if (pick < 0.62) {
      const x = (ix + hash(ix, iz, 2)) * CELL;
      const z = (iz + hash(ix, iz, 3)) * CELL;
      if (getMinRoadDistance(x, z).dist > 2.2 && !isWaterAt(x, z) && !inLake(x, z) && getNearestGovernorate(x, z).dist > 150) {
        const fertile = Math.abs(x - getNileCenterX(z)) < 260 || (z < -1500 && z > -2900 && Math.abs(x + 1100) < 900);
        const dune = getDuneFieldAt(x, z) !== null;
        const grass = !dune && pick < (fertile ? 0.48 : 0.14);
        if (!dune || pick < 0.055) {
          const y = Math.max(0, getEgyptTerrainHeight(x, z)) - 0.05;
          const size = (dune ? 0.65 : 0.52) + Math.pow(hash(ix, iz, 4), 2.7) * (grass ? 1.3 : 1.45);
          out = [x, y, z, grass ? 1 : 0, size, hash(ix, iz, 5) * 6.283, hash(ix, iz, 6) + (fertile ? 2 : 0)];
        }
      }
    }
    if (this.cache.size > 24000) this.cache.clear();
    this.cache.set(key, out);
    return out;
  }

  update(px: number, pz: number) {
    if (Math.hypot(px - this.lastX, pz - this.lastZ) < 12) return;
    this.lastX = px;
    this.lastZ = pz;
    let nr = 0;
    let ng = 0;
    const cx = Math.floor(px / CELL);
    const cz = Math.floor(pz / CELL);
    const span = Math.ceil(RADIUS / CELL);
    for (let ix = cx - span; ix <= cx + span; ix++) {
      for (let iz = cz - span; iz <= cz + span; iz++) {
        const d = Math.hypot((ix + 0.5) * CELL - px, (iz + 0.5) * CELL - pz);
        if (d > RADIUS) continue;
        const c = this.cell(ix, iz);
        if (!c) continue;
        const [x, y, z, kind, size, rot, tint] = c;
        const mesh = kind === 1 ? this.grass : this.rocks;
        const i = kind === 1 ? ng : nr;
        if (i >= (kind === 1 ? 420 : 200)) continue;
        const fade = THREE.MathUtils.clamp((RADIUS - d) / 18, 0, 1);
        this.dummy.position.set(x, y, z);
        this.dummy.rotation.set(0, rot, 0);
        this.dummy.scale.setScalar(size * fade);
        this.dummy.updateMatrix();
        mesh.setMatrixAt(i, this.dummy.matrix);
        const v = tint % 1;
        if (kind === 1) {
          if (tint >= 2) this.color.setHSL(0.26 + v * 0.05, 0.78, 0.24 + v * 0.1, THREE.SRGBColorSpace);
          else this.color.setHSL(0.11 + v * 0.05, 0.58, 0.36 + v * 0.12, THREE.SRGBColorSpace);
          ng++;
        } else {
          this.color.setHSL(0.08 + v * 0.03, 0.34 + v * 0.2, 0.38 + v * 0.16, THREE.SRGBColorSpace);
          nr++;
        }
        mesh.setColorAt(i, this.color);
      }
    }
    this.rocks.count = nr;
    this.grass.count = ng;
    for (const m of [this.rocks, this.grass]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    for (const m of [this.rocks, this.grass]) {
      this.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.dispose();
    }
  }
}

/** سلسلتا جبال بعيدتان تعطيان عمقاً للأفق، ولونهما يتبع لون الضباب ليلاً ونهاراً. */
export class HorizonRidge {
  private layers: { mesh: THREE.Mesh; tint: THREE.Color }[] = [];

  constructor(private scene: THREE.Scene) {
    const defs = [
      { r: 6400, base: 150, amp: 300, phase: 1.7, tint: new THREE.Color(0.86, 0.86, 0.9) },
      { r: 5700, base: 40, amp: 170, phase: 4.2, tint: new THREE.Color(0.82, 0.72, 0.64) },
    ];
    for (const d of defs) {
      const segs = 360;
      const pos: number[] = [];
      const col: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const n =
          Math.abs(Math.sin(a * 7 + d.phase)) * 0.45 +
          Math.abs(Math.sin(a * 17 + d.phase * 3)) * 0.25 +
          Math.abs(Math.sin(a * 43 + d.phase * 5)) * 0.1 +
          Math.max(0, Math.sin(a * 3 + d.phase)) * 0.35;
        const x = Math.cos(a) * d.r;
        const z = Math.sin(a) * d.r;
        pos.push(x, -20, z, x, d.base + d.amp * n, z);
        col.push(1.04, 1.04, 1.04, 0.86, 0.86, 0.86);
        if (i < segs) {
          const k = i * 2;
          idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      const mesh = new THREE.Mesh(
        g,
        new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide, toneMapped: false })
      );
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.layers.push({ mesh, tint: d.tint });
    }
  }

  update(px: number, pz: number) {
    const fog = this.scene.fog;
    for (const { mesh, tint } of this.layers) {
      mesh.position.set(px, 0, pz);
      if (fog) (mesh.material as THREE.MeshBasicMaterial).color.copy(fog.color).multiply(tint);
    }
  }

  dispose() {
    for (const { mesh } of this.layers) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  }
}

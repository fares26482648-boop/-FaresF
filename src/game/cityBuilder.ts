import * as THREE from 'three';
import {
  addMicroNoise,
  createAsphaltTextures,
  createCurbPaintTexture,
  createBillboardTexture,
  createBuildingMaterial,
  createCheckpointSignTexture,
  createDesertTerrainTexture,
  createFuelBrandTexture,
  createGovernorateSignTexture,
  createGravelShoulderTextures,
  createGuardrailSteelTextures,
  createHighwaySignTexture,
  createJerseyBarrierTextures,
  createMosqueDomeTextures,
  createMosqueStoneTextures,
  createMudPlasterMaterial,
  createOldVillageMaterial,
  createPyramidStoneTextures,
  createRuralBrickMaterial,
  createShopMaterial,
  createSidewalkTexture,
  createTempleSandstoneTextures,
  createTerrainNormalMap,
  createThatchRoofMaterial,
  createTollSignTexture,
  createVolumetricBeamTexture,
  createWaterNormalMap,
  createWeatheredConcreteTextures,
  makeCanvasTex,
} from './textures';
import {
  EGYPT_GOVERNORATES,
  EGYPT_ROADS,
  evalFlyoverDeckY,
  getDeltaDamiettaX,
  getDeltaRosettaX,
  getEgyptTerrainHeight,
  getMedCoastZ,
  getMinRoadDistance,
  getNearestGovernorate,
  getNileCenterX,
  getRedSeaCoastX,
  getSuezCanalX,
  isWaterAt,
  RING_FLYOVERS,
  STREET_RACE_END_Z,
  STREET_RACE_START_Z,
  STREET_RACE_X,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
} from './egyptData';
import { optimizeStaticScene } from './optimize';
import { DUNE_FIELDS, getDuneFieldAt, getDuneMask, getDuneProfile } from './dunes';
import { buildParkedCars, buildPopularQuarters } from './alleys';

export interface BuildingCollider {
  x: number;
  z: number;
  hw: number;
  hd: number;
  h: number;
}

export interface LampItem {
  x: number;
  z: number;
  rot: number;
  hx: number;
  hz: number;
  st: number;
  sec: number;
  loc: number;
}

interface FallingLamp {
  i: number;
  t: number;
  fx: number;
  fz: number;
  landed: number;
  on: boolean;
}

export interface FuelStationZone {
  x: number;
  z: number;
  radius: number;
  nameAr: string;
}

export interface CheckpointZone {
  x: number;
  z: number;
  nameAr: string;
  speedLimit: number;
}

export interface SpeedBumpZone {
  x: number;
  z: number;
  radius: number;
}

export interface ChallengeGateZone {
  id: string;
  x: number;
  z: number;
  kind: 'speed' | 'drift';
  labelAr: string;
  targetVal: number;
}

export interface CityWorld {
  solids: Record<string, BuildingCollider[]>;
  fuelStations: FuelStationZone[];
  checkpoints: CheckpointZone[];
  speedBumps: SpeedBumpZone[];
  challengeGates: ChallengeGateZone[];
  update: (dt: number, now: number, reflectionStrength: number, camX: number, camZ: number) => void;
  checkLampHit: (
    px: number,
    pz: number,
    sv: number,
    vx: number,
    vz: number,
    onImpact: (scale: number) => void
  ) => { vx: number; vz: number; hit: boolean };
  setDayNightState: (nightBlend: number, goldenBlend: number) => void;
  setDrawDistance: (mode: 'short' | 'medium' | 'far') => void;
  setTextureAnisotropy: (aniso: number) => void;
  setPlanarReflection: (tex: THREE.Texture | null, matrix: THREE.Matrix4, mix: number) => void;
  setGroundRoadsVisible: (visible: boolean) => void;
  dispose: () => void;
}

function mergeGeos(items: [THREE.BufferGeometry, THREE.Matrix4][]): THREE.BufferGeometry {
  let count = 0;
  const gs = items.map(([geo, mat]) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(mat);
    count += g.attributes.position.count;
    return g;
  });
  const P = new Float32Array(count * 3);
  const N = new Float32Array(count * 3);
  const U = new Float32Array(count * 2);
  let offset = 0;
  for (const g of gs) {
    P.set(g.attributes.position.array, offset * 3);
    N.set(g.attributes.normal.array, offset * 3);
    U.set(g.attributes.uv.array, offset * 2);
    offset += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  out.computeBoundingSphere();
  return out;
}

const mat4 = (
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = sx,
  sz = sx
) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz)
  );

function buildRiverRibbon(
  zStart: number,
  zEnd: number,
  steps: number,
  halfWidthFn: (z: number) => number,
  centerXFn: (z: number) => number,
  yLevel: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const z = zStart + (zEnd - zStart) * t;
    const cx = centerXFn(z);
    const hw = halfWidthFn(z);
    positions.push(cx - hw, yLevel, z, cx + hw, yLevel, z);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, t * 44, 1, t * 44);
    if (i < steps) {
      const b = i * 2;
      indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

export function buildCityWorld(
  scene: THREE.Scene,
  softGlowTex: THREE.CanvasTexture,
  anisotropy: number,
  createPoliceCruiser?: () => { group: THREE.Object3D; dispose: () => void },
  lightweightMode = false
): CityWorld {
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(d: T): T => {
    disposables.push(d);
    return d;
  };

  let seed = 42;
  const rand = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  const uTime = { value: 0 };
  const uReflectionBoost = { value: 1.0 };
  const dummyReflectTex = track(new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1));
  dummyReflectTex.needsUpdate = true;
  const uReflectMap = { value: dummyReflectTex as THREE.Texture };
  const uReflectMatrix = { value: new THREE.Matrix4() };
  const uPlanarReflMix = { value: 0.0 };
  const groundRoadMeshes: THREE.Mesh[] = [];
  let drawDistMode: 'short' | 'medium' | 'far' = 'far';
  const anisoTextures: THREE.Texture[] = [];
  const trackAniso = <T extends THREE.Texture>(tex: T): T => {
    track(tex);
    anisoTextures.push(tex);
    return tex;
  };
  const freezeStatic = <T extends THREE.Object3D>(obj: T): T => {
    obj.updateMatrix();
    obj.updateMatrixWorld(true);
    obj.matrixAutoUpdate = false;
    obj.matrixWorldAutoUpdate = false;
    return obj;
  };
  const distanceGroups: { obj: THREE.Object3D; x: number; z: number }[] = [];

  const WORLD_SPAN_X = WORLD_MAX_X - WORLD_MIN_X;
  const WORLD_SPAN_Z = WORLD_MAX_Z - WORLD_MIN_Z;
  const SECTORS_X = 10;
  const SECTORS_Z = 10;
  const TOTAL_SECTORS = SECTORS_X * SECTORS_Z;
  const sectorGroups: THREE.Group[] = Array.from({ length: TOTAL_SECTORS }, () => {
    const g = new THREE.Group();
    g.matrixAutoUpdate = false;
    g.matrixWorldAutoUpdate = false;
    scene.add(g);
    return g;
  });
  const sectorCenters: { x: number; z: number }[] = [];
  for (let sx = 0; sx < SECTORS_X; sx++) {
    for (let sz = 0; sz < SECTORS_Z; sz++) {
      sectorCenters.push({
        x: WORLD_MIN_X + (sx + 0.5) * (WORLD_SPAN_X / SECTORS_X),
        z: WORLD_MIN_Z + (sz + 0.5) * (WORLD_SPAN_Z / SECTORS_Z),
      });
    }
  }
  const getSectorFromPos = (x: number, z: number) => {
    const sx = THREE.MathUtils.clamp(Math.floor(((x - WORLD_MIN_X) / WORLD_SPAN_X) * SECTORS_X), 0, SECTORS_X - 1);
    const sz = THREE.MathUtils.clamp(Math.floor(((z - WORLD_MIN_Z) / WORLD_SPAN_Z) * SECTORS_Z), 0, SECTORS_Z - 1);
    return sx * SECTORS_Z + sz;
  };

  // 1. Sculpted multi-biome Egypt terrain (deserts, Sinai, Nile Delta)
  const terrainNormal = trackAniso(createTerrainNormalMap(anisotropy));
  terrainNormal.repeat.set(230, 230);
  const terrainDetailTex = trackAniso(createDesertTerrainTexture(anisotropy));

  {
    const segsX = lightweightMode ? 120 : 200;
    const segsZ = lightweightMode ? 120 : 200;
    const tGeo = new THREE.PlaneGeometry(11600, 11600, segsX, segsZ);
    tGeo.rotateX(-Math.PI / 2);
    tGeo.translate(100, 0, 100);
    const pos = tGeo.attributes.position;
    const cols = new Float32Array(pos.count * 3);

    const colDelta = new THREE.Color('#42682f');
    const colDeltaCrop = new THREE.Color('#577a3b');
    const colWestSand = new THREE.Color('#d2a66a');
    const colWestDuneCrest = new THREE.Color('#e4c694');
    const colCoastSand = new THREE.Color('#dfcaa0');
    const colSinaiRock = new THREE.Color('#a86848');
    const colRedRock = new THREE.Color('#91694b');
    const colPeakCap = new THREE.Color('#cbb192');
    const colRiverBed = new THREE.Color('#192c34');
    const tmp = new THREE.Color();
    const tmpFarm = new THREE.Color();

    const paintTerrain = (x: number, z: number, h: number) => {
      if (h < -0.6) {
        tmp.copy(colRiverBed);
      } else {
        const medDist = z - getMedCoastZ(x);
        const redDist = z > -1160 ? getRedSeaCoastX(z) - x : 999;

        if (x > 2050 && z < -480) {
          tmp.copy(colWestSand).lerp(colSinaiRock, THREE.MathUtils.clamp(h / 135 + 0.18, 0, 1));
        } else if (x > 960 && z > -480) {
          tmp.copy(colWestSand).lerp(colRedRock, THREE.MathUtils.clamp(h / 120 + 0.15, 0, 1));
        } else {
          const duneCrest = 0.5 + 0.5 * Math.sin(x * 0.0085 + z * 0.0062);
          const heightSun = THREE.MathUtils.clamp(h / 28, 0, 0.55);
          tmp.copy(colWestSand).lerp(colWestDuneCrest, THREE.MathUtils.clamp(duneCrest * 0.42 + heightSun, 0, 0.85));
        }

        // Lush green Nile Delta triangle & Nile Valley fertile farmland mosaic
        let greenFactor = 0;
        if (z < -1420 && z >= getMedCoastZ(x) && x > -1800 && x < 1800) {
          const rx = getDeltaRosettaX(z) - 130;
          const dx = getDeltaDamiettaX(z) + 130;
          if (x > rx && x < dx) {
            const edgeFade = Math.min((x - rx) / 180, (dx - x) / 180, 1);
            greenFactor = Math.max(greenFactor, edgeFade * 0.94);
          }
        } else if (z >= -1420 && x > -1500) {
          const nx = getNileCenterX(z);
          const bankDist = Math.abs(x - nx);
          const stripW = z < -680 ? 280 : z < 4450 ? 175 : 135;
          if (bankDist < stripW) {
            greenFactor = Math.max(greenFactor, (1 - bankDist / stripW) * 0.88);
          }
        }

        // Fayoum and the Western Desert oases
        for (const [ox, oz, or, og] of [
          [-750, -250, 260, 0.8], [-4040, -2120, 220, 0.84], [-2840, 2460, 210, 0.7], [-2750, -150, 190, 0.7],
          [-3400, 1100, 180, 0.65], [-3600, 2900, 240, 0.72], [-2900, 4450, 200, 0.6], [-900, 3900, 180, 0.6],
        ]) {
          if (Math.hypot(x - ox, z - oz) < or) greenFactor = Math.max(greenFactor, og);
        }

        if (greenFactor > 0) {
          const cropMix = ((Math.floor(x / 72) + Math.floor(z / 64)) & 3) === 0 ? 0.65 : 0.15;
          tmpFarm.copy(colDelta).lerp(colDeltaCrop, cropMix);
          tmp.lerp(tmpFarm, greenFactor);
        }

        // Warm beach sand along Mediterranean & Red Sea coasts
        if (medDist >= 0 && medDist < 240) {
          tmp.lerp(colCoastSand, (1 - medDist / 240) * 0.85);
        } else if (redDist >= 0 && redDist < 220 && (x < 2800 || z > -480)) {
          tmp.lerp(colCoastSand, (1 - redDist / 220) * 0.8);
        }

        // Sunlit mountain ridge caps
        if (h > 85) {
          tmp.lerp(colPeakCap, THREE.MathUtils.clamp((h - 85) / 150, 0, 0.65));
        }
      }

    };

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = getEgyptTerrainHeight(x, z);
      // داخل حقول الكثبان تنخفض الأرض الخشنة تحت الشبكة التفصيلية
      const underDunes = DUNE_FIELDS.some((f) => Math.abs(x - f.x) < f.radius && Math.abs(z - f.z) < f.radius);
      pos.setY(i, underDunes ? h - 3 : h);
      paintTerrain(x, z, h);

      cols[i * 3] = tmp.r;
      cols[i * 3 + 1] = tmp.g;
      cols[i * 3 + 2] = tmp.b;
    }

    tGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    tGeo.computeVertexNormals();

    const terrainMat = track(
      new THREE.MeshStandardMaterial({
        map: terrainDetailTex,
        normalMap: terrainNormal,
        normalScale: new THREE.Vector2(1.55, 1.55),
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.03,
      })
    );
    terrainMat.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'varying vec3 vTerrainWPos;\nvarying vec3 vTerrainWNrm;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vTerrainWPos = transformed;
           vTerrainWNrm = normalize(objectNormal);`
        );
      shader.fragmentShader =
        `varying vec3 vTerrainWPos;
         varying vec3 vTerrainWNrm;
         float terHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
         float terNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           f = f * f * (3.0 - 2.0 * f);
           return mix(mix(terHash(i), terHash(i + vec2(1.0, 0.0)), f.x),
                      mix(terHash(i + vec2(0.0, 1.0)), terHash(i + vec2(1.0, 1.0)), f.x), f.y);
         }\n` +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
             float macroN = terNoise(vTerrainWPos.xz * 0.012);
             float detailN = terNoise(vTerrainWPos.xz * 0.22);
             float slope = 1.0 - clamp(vTerrainWNrm.y, 0.0, 1.0);
             // Break up texture tiling across Sahara & Nile plains with minimal ALU
             diffuseColor.rgb *= 0.85 + macroN * 0.24 + (detailN - 0.5) * 0.14;
             // Sedimentary sandstone/limestone rock strata on mountain & escarpment slopes
             float strata = 0.5 + 0.5 * sin(vTerrainWPos.y * 0.68 + macroN * 3.8);
             vec3 rockTint = mix(vec3(0.42, 0.34, 0.26), vec3(0.68, 0.57, 0.44), strata);
             diffuseColor.rgb = mix(diffuseColor.rgb, rockTint, smoothstep(0.10, 0.38, slope) * 0.72);
             // Damp alluvial/coastal shoreline darkening near water level
             float wetBank = smoothstep(0.65, -0.35, vTerrainWPos.y) * step(-0.55, vTerrainWPos.y);
             diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.64, wetBank * 0.65);`
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
             float gritR = terNoise(vTerrainWPos.xz * 0.45);
             float wetBankR = smoothstep(0.45, -0.30, vTerrainWPos.y);
             roughnessFactor = clamp(mix(0.80 + gritR * 0.16, 0.28, wetBankR * 0.65), 0.22, 0.96);`
          );
    };
    const terrainMesh = new THREE.Mesh(track(tGeo), terrainMat);
    terrainMesh.receiveShadow = true;
    scene.add(freezeStatic(terrainMesh));

    // 1B. شبكة كثبان رملية عالية الدقة (مقسمة لمربعات حتى يُخفى ما خارج الكاميرا)
    const duneMat = track(terrainMat.clone());
    duneMat.onBeforeCompile = (shader, renderer) => {
      terrainMat.onBeforeCompile(shader, renderer);
      // خطوط الرمل التي ترسمها الرياح، تختفي مع المسافة لمنع التشويش
      shader.fragmentShader = shader.fragmentShader.replace(
        'float macroN = terNoise(vTerrainWPos.xz * 0.012);',
        `float ripplePhase = dot(vTerrainWPos.xz, vec2(-0.94, 0.34)) * 3.1 + terNoise(vTerrainWPos.xz * 0.11) * 7.0;
             float rippleFade = 1.0 - smoothstep(18.0, 75.0, length(vViewPosition));
             diffuseColor.rgb *= 1.0 + sin(ripplePhase) * 0.075 * rippleFade;
             float macroN = terNoise(vTerrainWPos.xz * 0.012);`
      );
    };
    duneMat.customProgramCacheKey = () => 'egypt-dunes';
    // خامة الأرض العامة فيها حصى مربع يظهر عن قرب، فالكثيب بلا صورة سطح
    duneMat.color.set('#c9a878');
    duneMat.map = null;
    duneMat.normalMap = null;

    const duneCell = lightweightMode ? 7.5 : 5;
    const colDuneDeep = new THREE.Color('#c98f4e');
    const colDuneRidge = new THREE.Color('#f1d3a0');
    for (const f of DUNE_FIELDS) {
      const half = f.radius + 70;
      const tiles = 6;
      const tileSize = (half * 2) / tiles;
      const segs = Math.ceil(tileSize / duneCell);
      for (let tx = 0; tx < tiles; tx++) {
        for (let tz = 0; tz < tiles; tz++) {
          const g = new THREE.PlaneGeometry(tileSize, tileSize, segs, segs);
          g.rotateX(-Math.PI / 2);
          g.translate(f.x - half + (tx + 0.5) * tileSize, 0, f.z - half + (tz + 0.5) * tileSize);
          const p = g.attributes.position;
          const uv = g.attributes.uv;
          const c = new Float32Array(p.count * 3);
          for (let i = 0; i < p.count; i++) {
            const x = p.getX(i);
            const z = p.getZ(i);
            const h = getEgyptTerrainHeight(x, z);
            // تحت الطرق تنزل قليلاً حتى لا تتداخل مع الأسفلت
            p.setY(i, h < 0.3 ? h - 0.08 : h);
            uv.setXY(i, (x - 100) / 11600 + 0.5, 0.5 - (z - 100) / 11600);
            paintTerrain(x, z, h);
            const mask = getDuneMask(f, x, z);
            const crest = getDuneProfile(x, z);
            tmp.lerp(colDuneDeep, mask * (1 - crest) * 0.55);
            tmp.lerp(colDuneRidge, mask * crest * crest * 0.8);
            c[i * 3] = tmp.r;
            c[i * 3 + 1] = tmp.g;
            c[i * 3 + 2] = tmp.b;
          }
          g.setAttribute('color', new THREE.BufferAttribute(c, 3));
          g.computeVertexNormals();
          // تظليل الوش المنحدر (عكس الريح) لإبراز القمم
          const nrm = g.attributes.normal;
          for (let i = 0; i < p.count; i++) {
            const lee = THREE.MathUtils.clamp((nrm.getX(i) * -0.94 + nrm.getZ(i) * 0.34) * 2.4, 0, 1);
            c[i * 3] *= 1 - lee * 0.3;
            c[i * 3 + 1] *= 1 - lee * 0.34;
            c[i * 3 + 2] *= 1 - lee * 0.38;
          }
          g.computeBoundingSphere();
          const tile = new THREE.Mesh(track(g), duneMat);
          tile.receiveShadow = true;
          scene.add(freezeStatic(tile));
        }
      }
    }
  }

  // 2. Animated Mediterranean Sea, Red Sea, Suez Canal & Winding Nile River + Delta Branches
  const waterNormal = trackAniso(createWaterNormalMap(anisotropy));
  const createWaterMaterial = (baseHex: number, shallowHex: string) => {
    const mat = track(
      new THREE.MeshStandardMaterial({
        color: baseHex,
        normalMap: waterNormal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.08,
        metalness: 0.76,
        envMapIntensity: 2.5,
      })
    );
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uTime;
      shader.vertexShader =
        'uniform float uTime;\nvarying vec3 vWorldW;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec4 wpW = modelMatrix * vec4(transformed, 1.0);
           vWorldW = wpW.xyz;
           transformed.y += sin(wpW.x * 0.04 + uTime * 1.6) * 0.16
                          + cos(wpW.z * 0.05 + uTime * 1.25) * 0.14;`
        );
      shader.fragmentShader =
        'uniform float uTime;\nvarying vec3 vWorldW;\n' +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
             float waveTone = 0.5 + 0.5 * sin(vWorldW.x * 0.045 + vWorldW.z * 0.035 + uTime * 1.3);
             diffuseColor.rgb = mix(${shallowHex}, diffuseColor.rgb, 0.45 + waveTone * 0.28);`
          )
          .replace(
            '#include <normal_fragment_maps>',
            `vec3 rip1 = texture2D(normalMap, vWorldW.xz / 27.0 + uTime * vec2(0.031, 0.019)).xyz * 2.0 - 1.0;
             vec3 rip2 = texture2D(normalMap, vWorldW.zx / 83.0 - uTime * vec2(0.012, 0.021)).xyz * 2.0 - 1.0;
             float ripFade = 1.0 / (1.0 + length(vViewPosition) * 0.004);
             vec2 rip = (rip1.xy + rip2.xy) * 0.38 * ripFade;
             normal = normalize((viewMatrix * vec4(rip.x, 1.0, rip.y, 0.0)).xyz);`
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
             float glint = sin(vWorldW.x * 0.38 + uTime * 2.5) * cos(vWorldW.z * 0.42 - uTime * 2.1);
             roughnessFactor = clamp(roughnessFactor + glint * 0.03, 0.04, 0.18);`
          );
    };
    return mat;
  };

  const seaMat = createWaterMaterial(0x0b7aa8, 'vec3(0.06, 0.62, 0.72)');
  const nileMat = createWaterMaterial(0x0b5f82, 'vec3(0.05, 0.48, 0.56)');

  // Mediterranean Sea 
  const medSea = new THREE.Mesh(track(new THREE.PlaneGeometry(12400, 4800, 110, 28)), seaMat);
  medSea.rotation.x = -Math.PI / 2;
  medSea.position.set(100, -0.52, -5250);
  scene.add(freezeStatic(medSea));

  // Red Sea & Gulf of Suez
  const redSeaSouth = new THREE.Mesh(track(new THREE.PlaneGeometry(4800, 7200, 44, 48)), seaMat);
  redSeaSouth.rotation.x = -Math.PI / 2;
  redSeaSouth.position.set(4750, -0.52, 2400);
  scene.add(freezeStatic(redSeaSouth));

  const gulfSuez = new THREE.Mesh(track(new THREE.PlaneGeometry(1400, 2500, 28, 36)), seaMat);
  gulfSuez.rotation.x = -Math.PI / 2;
  gulfSuez.position.set(2520, -0.52, -80);
  scene.add(freezeStatic(gulfSuez));

  // Nile River Main Channel (Egypt -> Wadi Halfa -> Dongola -> Khartoum Al-Mogran) + Blue & White Nile + Delta
  const nileMainGeo = track(
    buildRiverRibbon(
      -1420,
      5100,
      120,
      (z) => (z > 4320 && z < 5080 ? 105 : 46),
      (z) => getNileCenterX(z),
      -0.48
    )
  );
  scene.add(freezeStatic(new THREE.Mesh(nileMainGeo, nileMat)));

  const rosettaGeo = track(buildRiverRibbon(-3840, -1420, 54, () => 30, (z) => getDeltaRosettaX(z), -0.48));
  scene.add(freezeStatic(new THREE.Mesh(rosettaGeo, nileMat)));

  const damiettaGeo = track(buildRiverRibbon(-3840, -1420, 54, () => 30, (z) => getDeltaDamiettaX(z), -0.48));
  scene.add(freezeStatic(new THREE.Mesh(damiettaGeo, nileMat)));

  const canalGeo = track(buildRiverRibbon(-3840, -1160, 56, () => 42, (z) => getSuezCanalX(z), -0.48));
  scene.add(freezeStatic(new THREE.Mesh(canalGeo, seaMat)));

  // Lake Qarun (Fayoum) & Siwa Salt Lake
  const qarun = new THREE.Mesh(track(new THREE.CircleGeometry(130, 30)), nileMat);
  qarun.rotation.x = -Math.PI / 2;
  qarun.scale.set(1.5, 0.72, 1);
  qarun.position.set(-940, -0.44, -385);
  scene.add(freezeStatic(qarun));

  const siwaLake = new THREE.Mesh(track(new THREE.CircleGeometry(105, 26)), seaMat);
  siwaLake.rotation.x = -Math.PI / 2;
  siwaLake.scale.set(1.4, 0.85, 1);
  siwaLake.position.set(-4220, -0.44, -2160);
  scene.add(freezeStatic(siwaLake));

  // Mediterranean Shoreline Animated Surf Strip 
  const surfMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xf2fbff,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    })
  );
  const surfGeo = track(
    (() => {
      const steps = 110;
      const posArr: number[] = [];
      const uvArr: number[] = [];
      const idxArr: number[] = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = -5600 + t * 10000;
        const z = getMedCoastZ(x);
        posArr.push(x, 0.04, z - 7, x, 0.04, z + 7);
        uvArr.push(t * 60, 0, t * 60, 1);
        if (i < steps) {
          const b = i * 2;
          idxArr.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
      g.setIndex(idxArr);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      return g;
    })()
  );
  const surfStrip = new THREE.Mesh(surfGeo, surfMat);
  scene.add(surfStrip);

  // 3. Wide Multi-Lane Egyptian Highways + Jersey Medians + Toll Gates + Rest Stations + Billboards
  const {
    map: roadMapBase,
    roughnessMap: roadRoughBase,
    normalMap: roadNormalBase,
    intersectionMap,
  } = createAsphaltTextures(anisotropy);
  trackAniso(roadMapBase);
  trackAniso(roadRoughBase);
  trackAniso(roadNormalBase);
  trackAniso(intersectionMap);

  const {
    map: concreteMap,
    normalMap: concreteNorm,
  } = createWeatheredConcreteTextures(anisotropy);
  trackAniso(concreteMap);
  trackAniso(concreteNorm);
  const curbPaintMap = trackAniso(createCurbPaintTexture(anisotropy));
  const {
    map: guardrailMap,
    roughnessMap: guardrailRough,
    normalMap: guardrailNorm,
  } = createGuardrailSteelTextures(anisotropy);
  trackAniso(guardrailMap);
  trackAniso(guardrailRough);
  trackAniso(guardrailNorm);
  const {
    map: shoulderMap,
    normalMap: shoulderNorm,
  } = createGravelShoulderTextures(anisotropy);
  trackAniso(shoulderMap);
  trackAniso(shoulderNorm);

  const injectWetAsphaltShader = (mat: THREE.MeshPhysicalMaterial, baseRough: number, isStrip = true) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uRefl = uReflectionBoost;
      shader.uniforms.uRoadTime = uTime;
      shader.uniforms.uReflectMap = uReflectMap;
      shader.uniforms.uReflectMatrix = uReflectMatrix;
      shader.uniforms.uPlanarReflMix = uPlanarReflMix;
      shader.vertexShader =
        'uniform mat4 uReflectMatrix;\nvarying vec3 vWorldRoadPos;\nvarying vec2 vRoadStripUv;\nvarying vec4 vReflectCoord;\n' +
        shader.vertexShader.replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vec4 roadWorldPos4 = modelMatrix * vec4(transformed, 1.0);
           vWorldRoadPos = roadWorldPos4.xyz;
           vRoadStripUv = uv;
           vReflectCoord = uReflectMatrix * roadWorldPos4;`
        );
      shader.fragmentShader =
        `uniform float uRefl;
         uniform float uRoadTime;
         uniform sampler2D uReflectMap;
         uniform float uPlanarReflMix;
         varying vec3 vWorldRoadPos;
         varying vec2 vRoadStripUv;
         varying vec4 vReflectCoord;
         float roadHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
         float roadNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           f = f * f * (3.0 - 2.0 * f);
           return mix(mix(roadHash(i), roadHash(i + vec2(1.0, 0.0)), f.x),
                      mix(roadHash(i + vec2(0.0, 1.0)), roadHash(i + vec2(1.0, 1.0)), f.x), f.y);
         }
         float puddleMask(vec2 wp, float wetSpread) {
           float n = roadNoise(wp * 0.036) * 0.56 + roadNoise(wp * 0.115) * 0.30 + roadNoise(wp * 0.28) * 0.14;
           return smoothstep(0.55 - wetSpread, 0.74 - wetSpread * 0.62, n);
         }\n` +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
             float reflAmt = clamp(uRefl, 0.0, 1.0);
             float wetSpreadC = clamp((uRefl - 0.52) * 0.36, 0.0, 0.36);
             float macroWear = roadNoise(vWorldRoadPos.xz * 0.018) * 0.55 + roadNoise(vWorldRoadPos.xz * 0.085) * 0.30 + roadNoise(vWorldRoadPos.xz * 0.27) * 0.15;
             float fineAggregate = roadNoise(vWorldRoadPos.xz * 3.8);
             float microGrain = roadNoise(vWorldRoadPos.xz * 14.5);
             diffuseColor.rgb *= 0.85 + macroWear * 0.24 + (fineAggregate - 0.5) * 0.11 + (microGrain - 0.5) * 0.06;
             float quartz = smoothstep(0.915, 0.992, roadHash(floor(vWorldRoadPos.xz * 18.0)));
             diffuseColor.rgb += vec3(0.02) * quartz * (1.0 - wetSpreadC);
             ${
               isStrip
                 ? `float edgeDist = abs(vRoadStripUv.x - 0.5);
                    float edgeSand = smoothstep(0.435, 0.498, edgeDist) * (0.45 + 0.55 * roadNoise(vWorldRoadPos.xz * 0.28));
                    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.54, 0.45, 0.33), edgeSand * 0.38);
                    float lanePos = abs(fract(vRoadStripUv.x * 4.0) - 0.5);
                    float tireTrack = smoothstep(0.11, 0.02, abs(lanePos - 0.22));
                    diffuseColor.rgb *= mix(1.0, 0.84, tireTrack * 0.75);`
                 : ''
             }
             float pMaskCol = puddleMask(vWorldRoadPos.xz, wetSpreadC) * reflAmt;
             diffuseColor.rgb *= mix(1.0, 0.56, pMaskCol);`
          )
          .replace(
            '#include <normal_fragment_maps>',
            `#include <normal_fragment_maps>
             vec2 wpN = vWorldRoadPos.xz * 8.2;
             float hC = roadNoise(wpN) * 0.6 + roadNoise(wpN * 3.1) * 0.4;
             float hX = roadNoise(wpN + vec2(0.075, 0.0)) * 0.6 + roadNoise((wpN + vec2(0.075, 0.0)) * 3.1) * 0.4;
             float hZ = roadNoise(wpN + vec2(0.0, 0.075)) * 0.6 + roadNoise((wpN + vec2(0.0, 0.075)) * 3.1) * 0.4;
             vec3 microPerturbW = vec3((hC - hX) * 0.34, 0.0, (hC - hZ) * 0.34);
             vec3 microPerturbV = normalize((viewMatrix * vec4(microPerturbW, 0.0)).xyz + vec3(0.0, 0.0, 0.0001));
             normal = normalize(normal + microPerturbV * 0.05 * (1.0 - smoothstep(6.0, 26.0, length(vViewPosition))));

             float wetSpreadN = clamp((uRefl - 0.52) * 0.36, 0.0, 0.36);
             float pMaskN = puddleMask(vWorldRoadPos.xz, wetSpreadN) * clamp(uRefl, 0.0, 1.0);
             if (pMaskN > 0.02) {
               vec3 flatUpV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
               normal = normalize(mix(normal, flatUpV, pMaskN * 0.95));
               if (uRefl > 1.05) {
                 vec2 rp = vWorldRoadPos.xz * 1.45;
                 float rip1 = sin(length(fract(rp * 0.35) - 0.5) * 32.0 - uRoadTime * 9.0);
                 float rip2 = sin(length(fract(rp * 0.52 + 0.37) - 0.5) * 28.0 - uRoadTime * 7.5);
                 float rAmp = (rip1 + rip2) * 0.024 * pMaskN * clamp((uRefl - 1.05) * 1.35, 0.0, 1.0);
                 vec3 rippleV = normalize((viewMatrix * vec4(rAmp, 1.0, rAmp * 0.8, 0.0)).xyz);
                 normal = normalize(mix(normal, rippleV, 0.68));
               }
             }`
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
             float reflAmtR = clamp(uRefl, 0.0, 1.0);
             float wetSpreadR = clamp((uRefl - 0.52) * 0.36, 0.0, 0.36);
             float macroWearR = roadNoise(vWorldRoadPos.xz * 0.045);
             float pMaskR = puddleMask(vWorldRoadPos.xz, wetSpreadR) * reflAmtR;
             float wetMin = uRefl > 1.05 ? 0.012 : 0.036;
             float dryRough = clamp(roughnessFactor * (0.84 + macroWearR * 0.24), 0.20, 0.90);
             ${
               isStrip
                 ? `float lanePosR = abs(fract(vRoadStripUv.x * 4.0) - 0.5);
                    float tirePol = smoothstep(0.11, 0.02, abs(lanePosR - 0.22));
                    dryRough *= mix(1.0, 0.68, tirePol * 0.75);`
                 : ''
             }
             roughnessFactor = mix(${baseRough.toFixed(2)}, mix(dryRough * 0.55, wetMin, pMaskR), reflAmtR);`
          )
          .replace(
            '#include <opaque_fragment>',
            `if (uPlanarReflMix > 0.01 && vReflectCoord.w > 0.001) {
               float wetSpreadO = clamp((uRefl - 0.52) * 0.36, 0.0, 0.36);
               float pMaskOut = puddleMask(vWorldRoadPos.xz, wetSpreadO) * clamp(uRefl, 0.0, 1.0);
               vec2 rawUv = vReflectCoord.xy / vReflectCoord.w;
               if (rawUv.x > 0.0 && rawUv.x < 1.0 && rawUv.y > 0.0 && rawUv.y < 1.0) {
                 float nX = roadNoise(vWorldRoadPos.xz * 6.8) - 0.5;
                 float nZ = roadNoise(vWorldRoadPos.xz * 6.8 + 19.3) - 0.5;
                 float wave = sin(vWorldRoadPos.x * 2.2 + uRoadTime * 2.5) * cos(vWorldRoadPos.z * 1.9 - uRoadTime * 2.0) * 0.0014;
                 float jitter = mix(0.012, 0.0018, pMaskOut);
                 vec2 reflUv = clamp(rawUv + vec2(nX * jitter + wave, nZ * jitter * 0.65), vec2(0.002), vec2(0.998));
                 vec3 planarCol = texture2D(uReflectMap, reflUv).rgb;
                 float nDotV = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
                 float fresnelP = 0.20 + 0.80 * pow(1.0 - nDotV, 2.5);
                 float edgeFade = smoothstep(0.0, 0.06, rawUv.x) * smoothstep(1.0, 0.94, rawUv.x) * smoothstep(0.0, 0.08, rawUv.y) * smoothstep(1.0, 0.92, rawUv.y);
                 float paintLuma = smoothstep(0.55, 0.85, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
                 float mirrorMix = clamp(uPlanarReflMix * (0.26 + 0.74 * pMaskOut) * fresnelP * edgeFade * (1.0 - paintLuma * 0.52), 0.0, 0.88);
                 outgoingLight = mix(outgoingLight, planarCol * mix(0.78, 1.05, pMaskOut), mirrorMix);
               }
             }
             #include <opaque_fragment>`
          );
    };
  };

  const roadMap = trackAniso(roadMapBase.clone());
  roadMap.repeat.set(1, 1);
  roadMap.needsUpdate = true;
  const roadRough = trackAniso(roadRoughBase.clone());
  roadRough.repeat.set(1, 1);
  roadRough.needsUpdate = true;
  const roadNormal = trackAniso(roadNormalBase.clone());
  roadNormal.repeat.set(1, 1);
  roadNormal.needsUpdate = true;

  const roadMat = track(
    new THREE.MeshPhysicalMaterial({
      map: roadMap,
      roughnessMap: roadRough,
      normalMap: roadNormal,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: 0.82,
      metalness: 0.0,
      clearcoat: 0.0,
      clearcoatRoughness: 0.3,
      reflectivity: 0.3,
      envMapIntensity: 0.6,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  if (!lightweightMode) injectWetAsphaltShader(roadMat, 0.52, true);

  type GeoList = [THREE.BufferGeometry, THREE.Matrix4][];

  const junctionSet = new Map<string, { x: number; z: number; r: number }>();
  const sectorRoads: GeoList[] = Array.from({ length: TOTAL_SECTORS }, () => []);
  const sectorShoulders: GeoList[] = Array.from({ length: TOTAL_SECTORS }, () => []);
  const sectorCurbs: GeoList[] = Array.from({ length: TOTAL_SECTORS }, () => []);
  const roadStudPositions: [number, number][] = [];
  const guardrailTransforms: [number, number, number, 1 | -1][] = [];
  const jerseyBarrierTransforms: [number, number, number][] = [];
  const chevronPostTransforms: [number, number, number][] = [];

  const LP: LampItem[] = [];
  const LG: Record<string, number[]> = {};
  const sectorLampIndices: number[][] = Array.from({ length: TOTAL_SECTORS }, () => []);

  const makeShoulderRibbon = (halfW: number, segLen: number, side: 1 | -1) => {
    const g = new THREE.PlaneGeometry(3.8, segLen + 2.0);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const lx = p.getX(i);
      const isOuter = (side > 0 && lx > 0) || (side < 0 && lx < 0);
      p.setY(i, isOuter ? -0.22 : 0.055);
    }
    g.translate(side * (halfW + 1.65), 0, 0);
    g.computeVertexNormals();
    const uv = g.attributes.uv;
    const repY = Math.max(1, segLen / 18);
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * repY);
    return g;
  };

  for (const r of EGYPT_ROADS) {
    const dx = r.x2 - r.x1;
    const dz = r.z2 - r.z1;
    const len = Math.hypot(dx, dz);
    if (len < 1) continue;
    const angle = Math.atan2(dx, dz);
    const nx = dz / len;
    const nz = -dx / len;

    junctionSet.set(`${Math.round(r.x1)},${Math.round(r.z1)}`, { x: r.x1, z: r.z1, r: r.width * 0.72 });
    junctionSet.set(`${Math.round(r.x2)},${Math.round(r.z2)}`, { x: r.x2, z: r.z2, r: r.width * 0.72 });

    // Subdivide highways every ~400m across 10x10 sectors for crisp UV tiling & fast frustum culling
    const subSegs = Math.max(1, Math.ceil(len / 400));
    const subLen = len / subSegs;
    for (let s = 0; s < subSegs; s++) {
      const tMid = (s + 0.5) / subSegs;
      const mx = r.x1 + dx * tMid;
      const mz = r.z1 + dz * tMid;
      const g = new THREE.PlaneGeometry(r.width, subLen + 2.5);
      g.rotateX(-Math.PI / 2);
      const uv = g.attributes.uv;
      const repY = subLen / 16;
      for (let i = 0; i < uv.count; i++) {
        uv.setY(i, uv.getY(i) * repY);
      }
      const sec = getSectorFromPos(mx, mz);
      sectorRoads[sec].push([g, mat4(mx, 0.08, mz, 0, angle, 0)]);

      if (!isWaterAt(mx, mz)) {
        const hw = r.width * 0.5;
        sectorShoulders[sec].push([makeShoulderRibbon(hw, subLen, 1), mat4(mx, 0, mz, 0, angle, 0)]);
        sectorShoulders[sec].push([makeShoulderRibbon(hw, subLen, -1), mat4(mx, 0, mz, 0, angle, 0)]);

        if (r.kind === 'urban' && subLen > 60) {
          const curbLen = subLen - 34;
          if (curbLen > 12) {
            const curbMatL = mat4(mx - nx * (hw + 0.16), 0.14, mz - nz * (hw + 0.16), 0, angle, 0);
            const curbMatR = mat4(mx + nx * (hw + 0.16), 0.14, mz + nz * (hw + 0.16), 0, angle, 0);
            sectorCurbs[sec].push([new THREE.BoxGeometry(0.34, 0.22, curbLen), curbMatL]);
            sectorCurbs[sec].push([new THREE.BoxGeometry(0.34, 0.22, curbLen), curbMatR]);
          }
        }
      }
    }

    const overWater = (wx: number, wz: number) => isWaterAt(wx, wz);

    // 5 tracks of glowing Cat's-Eye Studs scaled across wide multi-lane highways
    for (let d = 32; d < len - 32; d += 34) {
      const px = r.x1 + (dx / len) * d;
      const pz = r.z1 + (dz / len) * d;
      roadStudPositions.push([px, pz]);
      const innerLaneW = r.width * 0.16;
      const outerLaneW = r.width * 0.34;
      roadStudPositions.push([px + nx * innerLaneW, pz + nz * innerLaneW]);
      roadStudPositions.push([px - nx * innerLaneW, pz - nz * innerLaneW]);
      roadStudPositions.push([px + nx * outerLaneW, pz + nz * outerLaneW]);
      roadStudPositions.push([px - nx * outerLaneW, pz - nz * outerLaneW]);
    }

    // Center Concrete Jersey Median Barriers along inter-city desert & coastal highways (clear of race lane & urban hubs)
    if (r.kind === 'desert' || r.kind === 'coastal') {
      for (let d = 120; d < len - 120; d += 22) {
        // Leave clean periodic crossover openings every ~198m
        if (Math.floor(d / 22) % 9 === 0) continue;
        const px = r.x1 + (dx / len) * d;
        const pz = r.z1 + (dz / len) * d;
        if (overWater(px, pz)) continue;
        if (Math.abs(px - STREET_RACE_X) < 30 && pz >= STREET_RACE_END_Z - 60 && pz <= STREET_RACE_START_Z + 60) {
          continue;
        }
        const { gov, dist: gDist } = getNearestGovernorate(px, pz);
        if (gDist < gov.radius + 75) continue;
        jerseyBarrierTransforms.push([px, pz, angle]);
      }
    }

    // Highway Steel Guardrails, Chevron Posts & Street Lamps
    const lampStep = lightweightMode ? 190 : 108;
    for (let d = 52; d < len - 52; d += lampStep) {
      const px = r.x1 + (dx / len) * d;
      const pz = r.z1 + (dz / len) * d;
      const side = ((Math.round(d / lampStep) % 2) * 2 - 1) as 1 | -1;
      const lx = px + nx * side * (r.width * 0.515);
      const lz = pz + nz * side * (r.width * 0.515);
      if (!overWater(lx, lz)) {
        const rot = Math.atan2(-(nx * side), nz * side);
        const sec = getSectorFromPos(lx, lz);
        const loc = sectorLampIndices[sec].length;
        const globalIdx = LP.length;
        sectorLampIndices[sec].push(globalIdx);
        const k = `${Math.floor(lx / 30)},${Math.floor(lz / 30)}`;
        (LG[k] = LG[k] || []).push(globalIdx);
        LP.push({
          x: lx,
          z: lz,
          rot,
          hx: lx + Math.cos(rot) * 2.05,
          hz: lz - Math.sin(rot) * 2.05,
          st: 0,
          sec,
          loc,
        });
      }
      if ((r.kind === 'coastal' || r.kind === 'desert') && d > 110 && d < len - 110) {
        for (const sgn of [-1, 1] as const) {
          if (Math.round(d / lampStep) % 2 === 0) {
            const cx = px + nx * sgn * (r.width * 0.575);
            const cz = pz + nz * sgn * (r.width * 0.575);
            if (!overWater(cx, cz)) {
              chevronPostTransforms.push([cx, cz, angle + (sgn > 0 ? 0 : Math.PI)]);
            }
          }
        }
      }
    }

    // Continuous realistic W-beam highway steel guardrail runs along coastal & desert roads
    if (r.kind === 'coastal' || r.kind === 'desert') {
      const railStep = 24;
      for (let d = 96; d < len - 96; d += railStep) {
        // Periodic emergency / side-track openings near crossover gaps
        if (Math.floor(d / railStep) % 10 === 0) continue;
        const px = r.x1 + (dx / len) * d;
        const pz = r.z1 + (dz / len) * d;
        const { gov, dist: gDist } = getNearestGovernorate(px, pz);
        if (gDist < gov.radius + 45) continue;
        for (const sgn of [-1, 1] as const) {
          const gx = px + nx * sgn * (r.width * 0.532);
          const gz = pz + nz * sgn * (r.width * 0.532);
          if (!overWater(gx, gz)) {
            guardrailTransforms.push([gx, gz, angle, sgn]);
          }
        }
      }
    }
  }

  const shoulderMat = track(
    new THREE.MeshStandardMaterial({
      map: shoulderMap,
      normalMap: shoulderNorm,
      normalScale: new THREE.Vector2(1.9, 1.9),
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    })
  );
  const curbConcreteMat = track(
    new THREE.MeshStandardMaterial({
      map: concreteMap,
      normalMap: concreteNorm,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughness: 0.82,
      metalness: 0.04,
    })
  );
  const curbPaintedMat = track(
    new THREE.MeshStandardMaterial({
      map: curbPaintMap,
      normalMap: concreteNorm,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughness: 0.72,
      metalness: 0.05,
    })
  );

  for (let s = 0; s < TOTAL_SECTORS; s++) {
    const sg = sectorGroups[s];
    if (sectorRoads[s].length) {
      const rm = new THREE.Mesh(track(mergeGeos(sectorRoads[s])), roadMat);
      rm.receiveShadow = true;
      rm.userData.noMerge = true;
      groundRoadMeshes.push(rm);
      sg.add(freezeStatic(rm));
    }
    if (sectorShoulders[s].length) {
      const shm = new THREE.Mesh(track(mergeGeos(sectorShoulders[s])), shoulderMat);
      shm.receiveShadow = true;
      sg.add(freezeStatic(shm));
    }
    if (sectorCurbs[s].length) {
      const cm = new THREE.Mesh(track(mergeGeos(sectorCurbs[s])), curbPaintedMat);
      cm.receiveShadow = true;
      sg.add(freezeStatic(cm));
    }
  }

  // Smooth Asphalt Roundabout Junction Discs
  const juncMat = track(
    new THREE.MeshPhysicalMaterial({
      map: intersectionMap,
      roughnessMap: roadRough,
      normalMap: roadNormal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.84,
      metalness: 0.0,
      clearcoat: 0.0,
      clearcoatRoughness: 0.32,
      reflectivity: 0.3,
      envMapIntensity: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  {
    if (!lightweightMode) injectWetAsphaltShader(juncMat, 0.56, false);
    const juncGeos: GeoList = [];
    const baseDisc = new THREE.CircleGeometry(1, 28);
    baseDisc.rotateX(-Math.PI / 2);
    junctionSet.forEach(({ x, z, r }) => {
      juncGeos.push([baseDisc, mat4(x, 0.1, z, 0, 0, 0, r, 1, r)]);
    });
    baseDisc.dispose();
    if (juncGeos.length) {
      const jm = new THREE.Mesh(track(mergeGeos(juncGeos)), juncMat);
      jm.receiveShadow = true;
      jm.userData.noMerge = true;
      groundRoadMeshes.push(jm);
      scene.add(freezeStatic(jm));
    }
  }

  // Animated Urban Intersection Traffic Signals (إشارات المرور الذكية بالمدن)
  const tlRedMatA = track(new THREE.MeshStandardMaterial({ color: 0x3a0505, emissive: 0xff1e22, emissiveIntensity: 3.4, roughness: 0.25 }));
  const tlAmberMatA = track(new THREE.MeshStandardMaterial({ color: 0x3b2404, emissive: 0xffaa00, emissiveIntensity: 0.1, roughness: 0.25 }));
  const tlGreenMatA = track(new THREE.MeshStandardMaterial({ color: 0x052e16, emissive: 0x10e868, emissiveIntensity: 0.1, roughness: 0.25 }));
  const tlRedMatB = track(new THREE.MeshStandardMaterial({ color: 0x3a0505, emissive: 0xff1e22, emissiveIntensity: 0.1, roughness: 0.25 }));
  const tlAmberMatB = track(new THREE.MeshStandardMaterial({ color: 0x3b2404, emissive: 0xffaa00, emissiveIntensity: 0.1, roughness: 0.25 }));
  const tlGreenMatB = track(new THREE.MeshStandardMaterial({ color: 0x052e16, emissive: 0x10e868, emissiveIntensity: 3.4, roughness: 0.25 }));

  // Retroreflective Road Cat's-Eyes / Highway Studs (عيون القطط المضيئة على الطرق السريعة)
  const studCenterMat = track(
    new THREE.MeshBasicMaterial({ color: 0xe6f6ff, transparent: true, opacity: 0.35 })
  );
  const studEdgeMat = track(
    new THREE.MeshBasicMaterial({ color: 0xffaa22, transparent: true, opacity: 0.32 })
  );
  {
    const studGeo = track(new THREE.BoxGeometry(0.24, 0.045, 0.24));
    const centerMatrices: THREE.Matrix4[] = [];
    const edgeMatrices: THREE.Matrix4[] = [];
    const tmpM = new THREE.Matrix4();
    const tmpQ = new THREE.Quaternion();
    const tmpY = new THREE.Vector3(0, 1, 0);
    const tmpS = new THREE.Vector3(1, 1, 1);
    const tmpP = new THREE.Vector3();
    for (const r of EGYPT_ROADS) {
      if (r.kind !== 'express' && r.kind !== 'urban') continue;
      const dx = r.x2 - r.x1;
      const dz = r.z2 - r.z1;
      const len = Math.hypot(dx, dz);
      if (len < 110) continue;
      const ux = dx / len;
      const uz = dz / len;
      const nx = uz;
      const nz = -ux;
      const angle = Math.atan2(dx, dz);
      tmpQ.setFromAxisAngle(tmpY, angle);
      const step = r.kind === 'express' ? 42 : 34;
      const halfEdge = r.width * 0.44;
      for (let d = 24; d < len - 24; d += step) {
        const cx = r.x1 + ux * d;
        const cz = r.z1 + uz * d;
        tmpP.set(cx, 0.16, cz);
        tmpM.compose(tmpP, tmpQ, tmpS);
        centerMatrices.push(tmpM.clone());
        if (centerMatrices.length >= 2400) break;
        if (r.kind === 'express' && edgeMatrices.length < 2800) {
          tmpP.set(cx + nx * halfEdge, 0.15, cz + nz * halfEdge);
          tmpM.compose(tmpP, tmpQ, tmpS);
          edgeMatrices.push(tmpM.clone());
          tmpP.set(cx - nx * halfEdge, 0.15, cz - nz * halfEdge);
          tmpM.compose(tmpP, tmpQ, tmpS);
          edgeMatrices.push(tmpM.clone());
        }
      }
      if (centerMatrices.length >= 2400) break;
    }
    if (centerMatrices.length > 0) {
      const cInst = new THREE.InstancedMesh(studGeo, studCenterMat, centerMatrices.length);
      centerMatrices.forEach((m, idx) => cInst.setMatrixAt(idx, m));
      cInst.instanceMatrix.needsUpdate = true;
      cInst.matrixAutoUpdate = false;
      cInst.frustumCulled = false;
      scene.add(freezeStatic(cInst));
    }
    if (edgeMatrices.length > 0) {
      const eInst = new THREE.InstancedMesh(studGeo, studEdgeMat, edgeMatrices.length);
      edgeMatrices.forEach((m, idx) => eInst.setMatrixAt(idx, m));
      eInst.instanceMatrix.needsUpdate = true;
      eInst.matrixAutoUpdate = false;
      eInst.frustumCulled = false;
      scene.add(freezeStatic(eInst));
    }
  }

  {
    const tlSpots: { x: number; z: number; rot: number; phaseB: boolean }[] = [];
    for (const r of EGYPT_ROADS) {
      if (r.kind !== 'urban') continue;
      const dx = r.x2 - r.x1;
      const dz = r.z2 - r.z1;
      const len = Math.hypot(dx, dz);
      if (len < 60) continue;
      const angle = Math.atan2(dx, dz);
      const nx = dz / len;
      const nz = -dx / len;
      const ends: [number, number, number][] = [
        [r.x1 + (dx / len) * 26, r.z1 + (dz / len) * 26, angle],
        [r.x2 - (dx / len) * 26, r.z2 - (dz / len) * 26, angle + Math.PI],
      ];
      for (const [ex, ez, erot] of ends) {
        const px = ex + nx * (r.width * 0.53);
        const pz = ez + nz * (r.width * 0.53);
        if (isWaterAt(px, pz)) continue;
        if (tlSpots.some((s) => (s.x - px) * (s.x - px) + (s.z - pz) * (s.z - pz) < 34 * 34)) continue;
        tlSpots.push({ x: px, z: pz, rot: erot, phaseB: tlSpots.length % 2 === 1 });
        if (tlSpots.length >= 72) break;
      }
      if (tlSpots.length >= 72) break;
    }

    if (tlSpots.length > 0) {
      const tlMastMat = track(new THREE.MeshStandardMaterial({ color: 0x1d2530, roughness: 0.42, metalness: 0.78 }));
      const tlMastGeo = track(
        mergeGeos([
          [new THREE.CylinderGeometry(0.14, 0.19, 6.2, 7), mat4(0, 3.1, 0)],
          [new THREE.CylinderGeometry(0.09, 0.11, 4.4, 6), mat4(-2.0, 5.95, 0, 0, 0, Math.PI / 2)],
          [new THREE.BoxGeometry(0.55, 1.48, 0.46), mat4(-3.4, 5.42, 0)],
          [new THREE.BoxGeometry(0.42, 0.85, 0.34), mat4(0, 3.3, 0)],
        ])
      );
      const bulbGeo = track(new THREE.SphereGeometry(0.145, 8, 6));
      const tlObj = new THREE.Object3D();
      const tlMastI = new THREE.InstancedMesh(tlMastGeo, tlMastMat, tlSpots.length);
      tlMastI.castShadow = false;
      const phaseASpots = tlSpots.filter((s) => !s.phaseB);
      const phaseBSpots = tlSpots.filter((s) => s.phaseB);

      tlSpots.forEach((s, idx) => {
        tlObj.position.set(s.x, 0, s.z);
        tlObj.rotation.set(0, s.rot, 0);
        tlObj.updateMatrix();
        tlMastI.setMatrixAt(idx, tlObj.matrix);
      });
      tlMastI.computeBoundingSphere();
      scene.add(freezeStatic(tlMastI));

      const addPhaseBulbs = (spots: typeof tlSpots, rMat: THREE.MeshStandardMaterial, aMat: THREE.MeshStandardMaterial, gMat: THREE.MeshStandardMaterial) => {
        if (!spots.length) return;
        const rI = new THREE.InstancedMesh(bulbGeo, rMat, spots.length);
        const aI = new THREE.InstancedMesh(bulbGeo, aMat, spots.length);
        const gI = new THREE.InstancedMesh(bulbGeo, gMat, spots.length);
        const localOff = new THREE.Vector3();
        spots.forEach((s, idx) => {
          const cos = Math.cos(s.rot);
          const sin = Math.sin(s.rot);
          const setBulb = (inst: THREE.InstancedMesh, ly: number) => {
            localOff.set(-3.4, ly, 0.24);
            const wx = s.x + localOff.x * cos + localOff.z * sin;
            const wz = s.z - localOff.x * sin + localOff.z * cos;
            tlObj.position.set(wx, ly, wz);
            tlObj.rotation.set(0, s.rot, 0);
            tlObj.updateMatrix();
            inst.setMatrixAt(idx, tlObj.matrix);
          };
          setBulb(rI, 5.84);
          setBulb(aI, 5.42);
          setBulb(gI, 5.0);
        });
        [rI, aI, gI].forEach((inst) => {
          inst.computeBoundingSphere();
          scene.add(freezeStatic(inst));
        });
      };
      addPhaseBulbs(phaseASpots, tlRedMatA, tlAmberMatA, tlGreenMatA);
      addPhaseBulbs(phaseBSpots, tlRedMatB, tlAmberMatB, tlGreenMatB);
    }
  }

  // Authentic Sloped F-Shape Precast Concrete Jersey Median Barriers (InstancedMesh)
  if (jerseyBarrierTransforms.length) {
    const jShape = new THREE.Shape();
    jShape.moveTo(-0.36, 0);
    jShape.lineTo(0.36, 0);
    jShape.lineTo(0.36, 0.10);
    jShape.lineTo(0.18, 0.34);
    jShape.lineTo(0.12, 0.86);
    jShape.lineTo(-0.12, 0.86);
    jShape.lineTo(-0.18, 0.34);
    jShape.lineTo(-0.36, 0.10);
    jShape.closePath();
    const jerseyGeo = track(
      new THREE.ExtrudeGeometry(jShape, {
        depth: 11.8,
        bevelEnabled: false,
      })
    );
    jerseyGeo.translate(0, 0, -5.9);
    jerseyGeo.computeVertexNormals();
    const jI = new THREE.InstancedMesh(jerseyGeo, curbConcreteMat, jerseyBarrierTransforms.length);
    const jCapGeo = track(new THREE.BoxGeometry(0.28, 0.06, 11.6).translate(0, 0.88, 0));
    const jCapMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.32,
        roughness: 0.36,
      })
    );
    const jCapI = new THREE.InstancedMesh(jCapGeo, jCapMat, jerseyBarrierTransforms.length);
    const jObj = new THREE.Object3D();
    jerseyBarrierTransforms.forEach(([bx, bz, ba], idx) => {
      jObj.position.set(bx, 0.06, bz);
      jObj.rotation.set(0, ba, 0);
      jObj.updateMatrix();
      jI.setMatrixAt(idx, jObj.matrix);
      jCapI.setMatrixAt(idx, jObj.matrix);
    });
    jI.instanceMatrix.needsUpdate = true;
    jCapI.instanceMatrix.needsUpdate = true;
    jI.castShadow = false;
    jI.receiveShadow = true;
    jI.computeBoundingSphere();
    jCapI.computeBoundingSphere();
    scene.add(freezeStatic(jI), freezeStatic(jCapI));
  }

  // Realistic Composite W-Beam Galvanized Steel Highway Guardrails (4 InstancedMesh hardware layers)
  if (guardrailTransforms.length) {
    // Authentic corrugated W-beam cross-section extruded smoothly along Z (facing +X inward toward road when rotated)
    const wShape = new THREE.Shape();
    // Outer curved face profile (bottom lip -> lower ridge -> center valley -> upper ridge -> top lip)
    const profPts: [number, number][] = [
      [-0.025, 0.39],
      [0.015, 0.42],
      [0.068, 0.47],
      [0.082, 0.52],
      [0.062, 0.56],
      [-0.008, 0.60],
      [-0.018, 0.63],
      [-0.008, 0.66],
      [0.062, 0.70],
      [0.082, 0.74],
      [0.068, 0.79],
      [0.015, 0.84],
      [-0.025, 0.87],
    ];
    wShape.moveTo(profPts[0][0], profPts[0][1]);
    for (let i = 1; i < profPts.length; i++) wShape.lineTo(profPts[i][0], profPts[i][1]);
    const thick = 0.022;
    for (let i = profPts.length - 1; i >= 0; i--) {
      wShape.lineTo(profPts[i][0] - thick, profPts[i][1]);
    }
    wShape.closePath();

    const beamLen = 24.16;
    const beamGeo = track(
      new THREE.ExtrudeGeometry(wShape, {
        depth: beamLen,
        bevelEnabled: false,
        curveSegments: 1,
      })
    );
    beamGeo.translate(0, 0, -beamLen * 0.5);
    // Normalize UVs cleanly along beam length (U) and profile height (V) so galvanized texture & bolts align
    {
      const pos = beamGeo.attributes.position;
      const uvAttr = beamGeo.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        const z = pos.getZ(i);
        uvAttr.setXY(i, (z + beamLen * 0.5) / 12.0, (y - 0.39) / 0.48);
      }
      uvAttr.needsUpdate = true;
    }
    beamGeo.computeVertexNormals();

    // Heavy galvanized I-beam support posts + offset spacer blockouts + base footing collars (every 4m)
    const postParts: GeoList = [];
    for (let pz = -10; pz <= 10; pz += 4) {
      // I-beam web + twin flanges planted firmly into road shoulder
      postParts.push([new THREE.BoxGeometry(0.14, 1.02, 0.028), mat4(-0.18, 0.43, pz)]);
      postParts.push([new THREE.BoxGeometry(0.032, 1.02, 0.13), mat4(-0.24, 0.43, pz)]);
      postParts.push([new THREE.BoxGeometry(0.032, 1.02, 0.13), mat4(-0.12, 0.43, pz)]);
      // Heavy steel/polymer offset spacer blockout separating rail from post
      postParts.push([new THREE.BoxGeometry(0.12, 0.34, 0.11), mat4(-0.075, 0.63, pz)]);
      // Chamfered steel ground anchor collar plate at shoulder level
      postParts.push([new THREE.BoxGeometry(0.28, 0.06, 0.28), mat4(-0.18, 0.015, pz)]);
    }
    const postGeo = track(mergeGeos(postParts));

    // Bright zinc mounting bolt heads & lap-splice brackets
    const boltParts: GeoList = [];
    for (let pz = -10; pz <= 10; pz += 4) {
      boltParts.push([new THREE.BoxGeometry(0.032, 0.045, 0.045), mat4(0.008, 0.63, pz)]);
      boltParts.push([new THREE.BoxGeometry(0.028, 0.034, 0.034), mat4(0.078, 0.74, pz)]);
      boltParts.push([new THREE.BoxGeometry(0.028, 0.034, 0.034), mat4(0.078, 0.52, pz)]);
    }
    // Splice cover straps at segment ends & midpoint
    for (const sz of [-12.0, 0.0, 12.0]) {
      boltParts.push([new THREE.BoxGeometry(0.026, 0.095, 0.26), mat4(0.088, 0.74, sz)]);
      boltParts.push([new THREE.BoxGeometry(0.026, 0.095, 0.26), mat4(0.088, 0.52, sz)]);
    }
    const hardwareGeo = track(mergeGeos(boltParts));

    // Retroreflective trapezoidal delineator tabs mounted on top of alternating posts
    const reflParts: GeoList = [];
    for (const rz of [-8, 0, 8]) {
      reflParts.push([new THREE.BoxGeometry(0.045, 0.16, 0.11), mat4(0.035, 0.90, rz)]);
      reflParts.push([new THREE.BoxGeometry(0.055, 0.04, 0.05), mat4(0.035, 0.80, rz)]);
    }
    const reflGeo = track(mergeGeos(reflParts));

    const beamMat = track(
      new THREE.MeshStandardMaterial({
        map: guardrailMap,
        roughnessMap: guardrailRough,
        normalMap: guardrailNorm,
        normalScale: new THREE.Vector2(1.65, 1.65),
        roughness: 0.42,
        metalness: 0.9,
        envMapIntensity: 2.15,
      })
    );
    const postMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x626b75,
        normalMap: guardrailNorm,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.58,
        metalness: 0.72,
        envMapIntensity: 1.25,
      })
    );
    const boltMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xdbe4ee,
        roughness: 0.2,
        metalness: 0.96,
        envMapIntensity: 2.35,
      })
    );
    const reflAmberMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xffd24a,
        emissive: 0xff9f1a,
        emissiveIntensity: 1.15,
        roughness: 0.18,
        metalness: 0.35,
      })
    );
    const reflWhiteMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xf4f8ff,
        emissive: 0xddeeff,
        emissiveIntensity: 0.95,
        roughness: 0.18,
        metalness: 0.35,
      })
    );

    const beamI = new THREE.InstancedMesh(beamGeo, beamMat, guardrailTransforms.length);
    const postI = new THREE.InstancedMesh(postGeo, postMat, guardrailTransforms.length);
    const boltI = new THREE.InstancedMesh(hardwareGeo, boltMat, guardrailTransforms.length);

    const leftRefls = guardrailTransforms.filter((g) => g[3] === -1);
    const rightRefls = guardrailTransforms.filter((g) => g[3] === 1);
    const reflLeftI = leftRefls.length ? new THREE.InstancedMesh(reflGeo, reflAmberMat, leftRefls.length) : null;
    const reflRightI = rightRefls.length ? new THREE.InstancedMesh(reflGeo, reflWhiteMat, rightRefls.length) : null;

    const rObj = new THREE.Object3D();
    let li = 0;
    let ri = 0;
    guardrailTransforms.forEach(([gx, gz, ga, sgn], idx) => {
      // Face the sculpted corrugated W-beam profile inward toward traffic!
      const yaw = sgn > 0 ? ga + Math.PI : ga;
      rObj.position.set(gx, 0.04, gz);
      rObj.rotation.set(0, yaw, 0);
      rObj.updateMatrix();
      beamI.setMatrixAt(idx, rObj.matrix);
      postI.setMatrixAt(idx, rObj.matrix);
      boltI.setMatrixAt(idx, rObj.matrix);
      if (sgn === -1 && reflLeftI) reflLeftI.setMatrixAt(li++, rObj.matrix);
      if (sgn === 1 && reflRightI) reflRightI.setMatrixAt(ri++, rObj.matrix);
    });
    beamI.castShadow = false;
    beamI.receiveShadow = true;
    postI.castShadow = false;
    postI.receiveShadow = true;
    beamI.instanceMatrix.needsUpdate = true;
    postI.instanceMatrix.needsUpdate = true;
    boltI.instanceMatrix.needsUpdate = true;
    beamI.computeBoundingSphere();
    postI.computeBoundingSphere();
    boltI.computeBoundingSphere();
    scene.add(freezeStatic(beamI), freezeStatic(postI), freezeStatic(boltI));
    if (reflLeftI) {
      reflLeftI.instanceMatrix.needsUpdate = true;
      reflLeftI.computeBoundingSphere();
      scene.add(freezeStatic(reflLeftI));
    }
    if (reflRightI) {
      reflRightI.instanceMatrix.needsUpdate = true;
      reflRightI.computeBoundingSphere();
      scene.add(freezeStatic(reflRightI));
    }
  }

  // Roadside Reflective Chevron / Kilometre Marker Posts
  if (chevronPostTransforms.length) {
    const postGeo = track(new THREE.BoxGeometry(0.18, 1.15, 0.18).translate(0, 0.58, 0));
    const postMat = track(new THREE.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.45 }));
    const bandGeo = track(new THREE.BoxGeometry(0.21, 0.20, 0.21).translate(0, 0.96, 0));
    const bandMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xff6b1a,
        emissive: 0xff5a00,
        emissiveIntensity: 0.7,
        roughness: 0.25,
      })
    );
    const pInst = new THREE.InstancedMesh(postGeo, postMat, chevronPostTransforms.length);
    const bInst = new THREE.InstancedMesh(bandGeo, bandMat, chevronPostTransforms.length);
    const cObj = new THREE.Object3D();
    chevronPostTransforms.forEach(([cx, cz, ca], idx) => {
      cObj.position.set(cx, 0.02, cz);
      cObj.rotation.set(0, ca, 0);
      cObj.updateMatrix();
      pInst.setMatrixAt(idx, cObj.matrix);
      bInst.setMatrixAt(idx, cObj.matrix);
    });
    pInst.computeBoundingSphere();
    bInst.computeBoundingSphere();
    scene.add(freezeStatic(pInst), freezeStatic(bInst));
  }

  // Cat's-Eye Studs (InstancedMesh)
  {
    const studGeo = track(new THREE.BoxGeometry(0.15, 0.035, 0.19));
    const studMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xffe096,
        emissive: 0xffb838,
        emissiveIntensity: 1.45,
        roughness: 0.14,
        metalness: 0.35,
      })
    );
    const studs = new THREE.InstancedMesh(studGeo, studMat, roadStudPositions.length);
    const dObj = new THREE.Object3D();
    roadStudPositions.forEach(([x, z], i) => {
      dObj.position.set(x, 0.095, z);
      dObj.updateMatrix();
      studs.setMatrixAt(i, dObj.matrix);
    });
    studs.instanceMatrix.needsUpdate = true;
    studs.computeBoundingSphere();
    scene.add(freezeStatic(studs));
  }

  // Wide 54m Overhead Egyptian Highway Gantries + 27 Governorate Totems + Toll Plazas + 12 Fuel Stations + 9 Police Checkpoints + Billboards
  const trimSteelMat = track(new THREE.MeshStandardMaterial({ color: 0x3b4452, roughness: 0.32, metalness: 0.85 }));
  const shopMat = track(createShopMaterial(anisotropy));
  const registerBuildingCollider = (bx: number, bz: number, hw: number, hd: number, h: number) => {
    const col: BuildingCollider = { x: bx, z: bz, hw, hd, h };
    const cx0 = Math.floor((bx - hw) / 80);
    const cx1 = Math.floor((bx + hw) / 80);
    const cz0 = Math.floor((bz - hd) / 80);
    const cz1 = Math.floor((bz + hd) / 80);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const key = `${cx},${cz}`;
        if (!solids[key]) solids[key] = [];
        solids[key].push(col);
      }
    }
  };
  const solids: Record<string, BuildingCollider[]> = {};
  const fuelStations: FuelStationZone[] = [];
  const checkpoints: CheckpointZone[] = [];
  const policeBeaconRedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0xff1e2d,
      emissiveIntensity: 6.0,
      roughness: 0.14,
    })
  );
  const policeBeaconBlueMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1e3a8a,
      emissive: 0x2563eb,
      emissiveIntensity: 0.4,
      roughness: 0.14,
    })
  );

  {
    const gantryGeo = track(
      mergeGeos([
        [new THREE.CylinderGeometry(0.26, 0.32, 9.2, 8).translate(-18.2, 4.6, 0), mat4(0, 0, 0)],
        [new THREE.CylinderGeometry(0.26, 0.32, 9.2, 8).translate(18.2, 4.6, 0), mat4(0, 0, 0)],
        [new THREE.BoxGeometry(37.0, 0.52, 0.52), mat4(0, 8.9, 0)],
        [new THREE.BoxGeometry(37.0, 0.34, 0.34), mat4(0, 7.8, 0)],
      ])
    );
    const signBoardGeo = track(new THREE.BoxGeometry(15.5, 3.1, 0.22).translate(0, 8.4, 0.32));

    const regionalSigns: { ar: string; en: string; spots: [number, number, number][] }[] = [
      {
        ar: 'الطريق الدائري ▲   محور روض الفرج ◄   القاهرة الجديدة ►',
        en: 'CAIRO RING ROAD  ·  ROD EL FARAG  ·  NEW CAIRO',
        spots: [[-340, -1380, Math.PI / 2], [630, -1000, 0], [-320, -600, Math.PI / 2], [-310, -820, 0.18]],
      },
      {
        ar: 'مطروح ◄   الإسكندرية ▲   بورسعيد ►',
        en: 'MATROUH  ·  ALEXANDRIA  ·  PORT SAID',
        spots: [[-2500, -3520, Math.PI / 2], [-810, -3440, Math.PI / 2], [1250, -3500, Math.PI / 2]],
      },
      {
        ar: 'أهرامات الجيزة ◄   القاهرة ▲   السويس ►',
        en: 'GIZA PYRAMIDS  ·  CAIRO  ·  SUEZ',
        spots: [[160, -580, 0], [160, -1420, 0], [-940, -2250, -0.35], [650, -1100, 1.37]],
      },
      {
        ar: 'شرم الشيخ ◄   الغردقة ▲   السويس',
        en: 'SHARM EL SHEIKH  ·  HURGHADA  ·  RED SEA',
        spots: [[3164, -868, 1.22], [2500, 415, 0.27], [2840, 2120, 0.16]],
      },
      {
        ar: 'الأقصر ▲   أسوان والسد العالي ▼   الخارجة ►',
        en: 'LUXOR  ·  ASWAN HIGH DAM  ·  NEW VALLEY',
        spots: [[160, 810, 0], [160, 2050, 0], [280, 3700, -0.07], [-1750, 1050, -0.85]],
      },
      {
        ar: 'الواحات البحرية ◄   الفرافرة ▼   أكتوبر ►',
        en: 'BAHARIYA  ·  FARAFRA  ·  6TH OF OCTOBER',
        spots: [[-1950, -750, -0.85], [-3080, 480, -0.48]],
      },
      {
        ar: 'توشكى ▲   أبو سمبل ▼   أسوان ►',
        en: 'TOSHKA  ·  ABU SIMBEL  ·  ASWAN',
        spots: [[-330, 4070, 1.28], [-1900, 4175, 1.83]],
      },
    ];

    const allSpots = regionalSigns.flatMap((r) => r.spots);
    const gantryI = new THREE.InstancedMesh(gantryGeo, trimSteelMat, allSpots.length);
    const dObj = new THREE.Object3D();
    allSpots.forEach(([gx, gz, grot], idx) => {
      dObj.position.set(gx, 0, gz);
      dObj.rotation.set(0, grot, 0);
      dObj.updateMatrix();
      gantryI.setMatrixAt(idx, dObj.matrix);
    });
    gantryI.computeBoundingSphere();
    scene.add(freezeStatic(gantryI));

    for (const reg of regionalSigns) {
      const tex = track(createHighwaySignTexture(anisotropy, reg.ar, reg.en));
      const mat = track(
        new THREE.MeshStandardMaterial({
          map: tex,
          emissiveMap: tex,
          emissive: 0xffffff,
          emissiveIntensity: 0.48,
          roughness: 0.3,
        })
      );
      const inst = new THREE.InstancedMesh(signBoardGeo, mat, reg.spots.length);
      reg.spots.forEach(([gx, gz, grot], idx) => {
        dObj.position.set(gx, 0, gz);
        dObj.rotation.set(0, grot, 0);
        dObj.updateMatrix();
        inst.setMatrixAt(idx, dObj.matrix);
      });
      inst.computeBoundingSphere();
      scene.add(freezeStatic(inst));
    }

    // Governorate Welcome Pylon Totems (clear of scaled highways)
    const totemPylonGeo = track(new THREE.BoxGeometry(0.4, 5.0, 0.4));
    const totemBoardGeo = track(new THREE.BoxGeometry(6.8, 1.65, 0.20));
    const totems = new THREE.InstancedMesh(totemPylonGeo, trimSteelMat, EGYPT_GOVERNORATES.length * 2);
    EGYPT_GOVERNORATES.forEach((gov, idx) => {
      const tx = gov.x + 24;
      const tz = gov.z + 24;
      dObj.position.set(tx - 2.9, 2.5, tz);
      dObj.rotation.set(0, 0, 0);
      dObj.updateMatrix();
      totems.setMatrixAt(idx * 2, dObj.matrix);
      dObj.position.set(tx + 2.9, 2.5, tz);
      dObj.updateMatrix();
      totems.setMatrixAt(idx * 2 + 1, dObj.matrix);

      const gTex = track(createGovernorateSignTexture(gov.nameAr, gov.cityAr, anisotropy));
      const gMat = track(
        new THREE.MeshStandardMaterial({
          map: gTex,
          emissiveMap: gTex,
          emissive: 0xffffff,
          emissiveIntensity: 0.48,
          roughness: 0.3,
        })
      );
      const sign = new THREE.Mesh(totemBoardGeo, gMat);
      sign.position.set(tx, 4.5, tz);
      scene.add(freezeStatic(sign));
    });
    totems.computeBoundingSphere();
    scene.add(freezeStatic(totems));

    // 4 Iconic Egyptian Highway Toll Plazas (بوابات الرسوم المصرية) calibrated to 1:1 highway scale
    const tollSpots: [number, number, number, string, string][] = [
      [-820, -1910, -0.34, 'بوابة رسوم طريق القاهرة - الإسكندرية', 'CAIRO - ALEX DESERT TOLL PLAZA'],
      [980, -1170, 1.37, 'بوابة رسوم طريق القاهرة - السويس', 'CAIRO - SUEZ EXPRESS TOLL PLAZA'],
      [-2360, -3525, 1.51, 'بوابة الساحل الشمالي والعلمين', 'NORTH COAST ALAMEIN GATE'],
      [160, 120, 0, 'بوابة طريق الصعيد الصحراوي الحر', 'UPPER EGYPT EXPRESSWAY GATE'],
    ];
    const tollBlueMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x0c345a,
        roughness: 0.28,
        metalness: 0.68,
        clearcoat: 0.65,
        clearcoatRoughness: 0.18,
      })
    );
    const tollGoldMat = track(new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.22, metalness: 0.88 }));
    const tollBoothMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        map: concreteMap,
        normalMap: concreteNorm,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.48,
      })
    );
    const tollGlassMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x0ea5e9,
        emissive: 0x0284c7,
        emissiveIntensity: 0.42,
        roughness: 0.06,
        metalness: 0.25,
        clearcoat: 1.0,
      })
    );
    const tollGreenLedMat = track(
      new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 1.6, roughness: 0.2 })
    );
    const tollLightStripMat = track(
      new THREE.MeshStandardMaterial({ color: 0xfff8eb, emissive: 0xffe6b8, emissiveIntensity: 1.35, roughness: 0.15 })
    );

    const canopyBullnoseShape = new THREE.Shape();
    canopyBullnoseShape.moveTo(-4.4, -0.55);
    canopyBullnoseShape.lineTo(4.4, -0.55);
    canopyBullnoseShape.quadraticCurveTo(5.1, 0.0, 4.4, 0.72);
    canopyBullnoseShape.lineTo(-4.4, 0.72);
    canopyBullnoseShape.quadraticCurveTo(-5.1, 0.0, -4.4, -0.55);
    const tollCanopyGeo = track(
      new THREE.ExtrudeGeometry(canopyBullnoseShape, { depth: 39, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.12, bevelSegments: 2 })
    );
    tollCanopyGeo.rotateY(Math.PI / 2);
    tollCanopyGeo.translate(-19.5, 0, 0);

    for (const [tx, tz, trot, tAr, tEn] of tollSpots) {
      const grp = new THREE.Group();
      grp.position.set(tx, 0, tz);
      grp.rotation.y = trot;

      // Sculpted aerodynamic cantilevered toll canopy + structural fascia ribs
      const canopy = new THREE.Mesh(tollCanopyGeo, tollBlueMat);
      canopy.position.set(0, 6.25, 0);
      canopy.castShadow = false;
      grp.add(canopy);

      const trimBand = new THREE.Mesh(track(new THREE.BoxGeometry(39.4, 0.28, 9.6)), tollGoldMat);
      trimBand.position.set(0, 7.08, 0);
      grp.add(trimBand);

      // Transverse truss ribs & overhead recessed LED canopy strips
      for (const rx of [-12, -4, 4, 12]) {
        const rib = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.26, 9.8)), trimSteelMat);
        rib.position.set(rx, 5.62, 0);
        grp.add(rib);
        const led = new THREE.Mesh(track(new THREE.BoxGeometry(3.2, 0.09, 0.45)), tollLightStripMat);
        led.position.set(rx, 5.56, 0);
        grp.add(led);
        // Illuminated lane-open emerald LED marker above every lane
        for (const lz of [-4.65, 4.65]) {
          const arrow = new THREE.Mesh(track(new THREE.BoxGeometry(1.15, 0.72, 0.14)), tollGreenLedMat);
          arrow.position.set(rx, 6.32, lz);
          grp.add(arrow);
        }
      }

      const tTex = track(createTollSignTexture(tAr, tEn, anisotropy));
      const tSignMat = track(
        new THREE.MeshStandardMaterial({
          map: tTex,
          emissiveMap: tTex,
          emissive: 0xffffff,
          emissiveIntensity: 0.62,
          roughness: 0.26,
        })
      );
      const tBoardFrame = new THREE.Mesh(track(new THREE.BoxGeometry(18.1, 2.55, 0.34)), trimSteelMat);
      tBoardFrame.position.set(0, 8.35, 4.35);
      grp.add(tBoardFrame);
      const tBoardF = new THREE.Mesh(track(new THREE.BoxGeometry(17.5, 2.2, 0.18)), tSignMat);
      tBoardF.position.set(0, 8.35, 4.52);
      grp.add(tBoardF);
      const tBoardFrameB = tBoardFrame.clone();
      tBoardFrameB.position.z = -4.35;
      grp.add(tBoardFrameB);
      const tBoardB = tBoardF.clone();
      tBoardB.position.z = -4.52;
      tBoardB.rotation.y = Math.PI;
      grp.add(tBoardB);

      // Shoulder toll booths at ±17.4m with concrete impact islands, steel bollards & panoramic windows
      for (const sx of [-17.4, 17.4]) {
        const island = new THREE.Mesh(track(new THREE.CylinderGeometry(1.55, 1.75, 0.42, 8)), tollBoothMat);
        island.scale.set(1, 1, 2.9);
        island.position.set(sx, 0.21, 0);
        grp.add(island);
        const pillar = new THREE.Mesh(track(new THREE.BoxGeometry(2.3, 5.9, 6.4)), tollBoothMat);
        pillar.position.set(sx, 3.25, 0);
        pillar.castShadow = false;
        grp.add(pillar);
        const boothCap = new THREE.Mesh(track(new THREE.BoxGeometry(2.8, 0.55, 7.1)), tollBlueMat);
        boothCap.position.set(sx, 5.9, 0);
        grp.add(boothCap);
        const boothGlass = new THREE.Mesh(track(new THREE.BoxGeometry(2.45, 1.65, 4.6)), tollGlassMat);
        boothGlass.position.set(sx, 2.8, 0);
        grp.add(boothGlass);
        for (const bz of [-4.1, 4.1]) {
          const bollard = new THREE.Mesh(track(new THREE.CylinderGeometry(0.16, 0.18, 1.15, 10)), tollGoldMat);
          bollard.position.set(sx, 0.58, bz);
          grp.add(bollard);
        }
      }
      scene.add(freezeStatic(grp));
    }

    const resolveRoadPoint = (roadId: string, tVal: number) => {
      const r = EGYPT_ROADS.find((item) => item.id === roadId);
      if (!r) return null;
      const dx = r.x2 - r.x1;
      const dz = r.z2 - r.z1;
      const len = Math.max(1, Math.hypot(dx, dz));
      const angle = Math.atan2(dx, dz);
      const nx = dz / len;
      const nz = -dx / len;
      const cx = r.x1 + dx * tVal;
      const cz = r.z1 + dz * tVal;
      return { r, angle, nx, nz, cx, cz };
    };

    // 28 Illuminated Roadside Fuel & Service Stations across Egypt
    const fuelSpecs: { id: string; t: number; side: 1 | -1; nameAr: string }[] = [
      { id: 'ring_north_w', t: 0.48, side: -1, nameAr: 'محطة بنزين الدائري الشمالي' },
      { id: 'ring_south_e', t: 0.16, side: 1, nameAr: 'محطة بنزين الدائري - المنيب' },
      { id: 'ring_west_n', t: 0.62, side: -1, nameAr: 'محطة بنزين محور المريوطية' },
      { id: 'cairo_alex_desert', t: 0.28, side: 1, nameAr: 'محطة بنزين القاهرة - الإسكندرية' },
      { id: 'cairo_alex_desert', t: 0.72, side: -1, nameAr: 'محطة بنزين وادي النطرون' },
      { id: 'cairo_suez', t: 0.45, side: -1, nameAr: 'محطة بنزين طريق السويس' },
      { id: 'nile_spine_n', t: 0.52, side: 1, nameAr: 'محطة بنزين بني سويف السريع' },
      { id: 'nile_spine_s', t: 0.3, side: 1, nameAr: 'محطة بنزين أسيوط الصحراوي' },
      { id: 'nile_spine_s', t: 0.72, side: -1, nameAr: 'محطة بنزين قنا السريع' },
      { id: 'coast_alamein', t: 0.45, side: 1, nameAr: 'محطة بنزين العلمين الساحلي' },
      { id: 'redsea_hurghada', t: 0.5, side: -1, nameAr: 'محطة بنزين طريق البحر الأحمر' },
      { id: 'luxor_aswan_2', t: 0.45, side: -1, nameAr: 'محطة بنزين طريق أسوان' },
      { id: 'bahariya_road', t: 0.5, side: 1, nameAr: 'محطة بنزين طريق الواحات' },
      { id: 'dakhla_road', t: 0.5, side: -1, nameAr: 'محطة بنزين الفرافرة - الداخلة' },
      { id: 'oweinat_toshka', t: 0.5, side: 1, nameAr: 'محطة بنزين توشكى' },
      { id: 'siwa_bahariya', t: 0.5, side: -1, nameAr: 'محطة بنزين درب سيوة' },
    ];

    const stationShopMat = shopMat;
    const canopyMat = track(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.32, metalness: 0.28 }));
    const stationGreenMat = track(
      new THREE.MeshStandardMaterial({ color: 0x059669, emissive: 0x10b981, emissiveIntensity: 0.75, roughness: 0.28 })
    );
    const fuelBayPadMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x064e3b,
        emissive: 0x10b981,
        emissiveIntensity: 0.55,
        roughness: 0.4,
      })
    );
    const fuelSignTex = track(createFuelBrandTexture('محطة بنزين مصر · 95 / 92', 'تزويد وقود + شحن نيترو فوري', anisotropy));
    const fuelSignMat = track(
      new THREE.MeshStandardMaterial({
        map: fuelSignTex,
        emissiveMap: fuelSignTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.75,
        roughness: 0.28,
      })
    );
    const pumpMat = track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.5 }));
    const stationBlockedSpots: [number, number][] = [];

    for (const fs of fuelSpecs) {
      const rp = resolveRoadPoint(fs.id, fs.t);
      if (!rp) continue;
      const stationOffset = rp.r.width * 0.5 + 13.5;
      const sx = rp.cx + rp.nx * fs.side * stationOffset;
      const sz = rp.cz + rp.nz * fs.side * stationOffset;
      if (isWaterAt(sx, sz)) continue;

      const srot = rp.angle + (fs.side < 0 ? Math.PI : 0);
      const stGrp = new THREE.Group();
      stGrp.position.set(sx, 0, sz);
      stGrp.rotation.y = srot;

      // Asphalt forecourt pad bridging right up to the road shoulder
      const pad = new THREE.Mesh(
        track(new THREE.BoxGeometry(24, 0.20, 30)),
        track(new THREE.MeshStandardMaterial({ color: 0x3f4956, roughness: 0.85 }))
      );
      pad.position.set(0, 0.10, 0);
      pad.receiveShadow = true;
      stGrp.add(pad);

      // Highlighted Emerald Green Refuel Bay on the road-facing side (-7.5m local X)
      const bayLocalX = -7.5;
      const refuelBay = new THREE.Mesh(track(new THREE.PlaneGeometry(7.0, 18)), fuelBayPadMat);
      refuelBay.rotation.x = -Math.PI / 2;
      refuelBay.position.set(bayLocalX, 0.22, 0);
      stGrp.add(refuelBay);

      // Glowing perimeter strip
      const bayTrim = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.14, 18)), stationGreenMat);
      bayTrim.position.set(bayLocalX - 3.35, 0.22, 0);
      stGrp.add(bayTrim);

      // Convenience store & cafe building set back at +7.0m local X
      const store = new THREE.Mesh(track(new THREE.BoxGeometry(8.0, 4.0, 16.0)), stationShopMat);
      store.position.set(7.0, 2.1, 0);
      store.castShadow = store.receiveShadow = true;
      stGrp.add(store);

      // Lit forecourt canopy with recessed soffit LED strips & steel bumper columns
      const roof = new THREE.Mesh(track(new THREE.BoxGeometry(11.8, 0.72, 20.6)), canopyMat);
      roof.position.set(-4.5, 4.95, 0);
      roof.castShadow = false;
      stGrp.add(roof);
      const fascia = new THREE.Mesh(track(new THREE.BoxGeometry(12.2, 0.56, 21.0)), stationGreenMat);
      fascia.position.set(-4.5, 5.45, 0);
      stGrp.add(fascia);
      for (const lz of [-6.0, 0, 6.0]) {
        const ledPanel = new THREE.Mesh(track(new THREE.BoxGeometry(7.2, 0.08, 0.85)), canopyMat);
        ledPanel.position.set(-4.5, 4.58, lz);
        stGrp.add(ledPanel);
      }

      const canopyBoard = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 1.55, 11.8)), fuelSignMat);
      canopyBoard.position.set(-10.65, 5.15, 0);
      stGrp.add(canopyBoard);

      // Raised concrete pump island plinth, composite dispensers & steel bumper bollards
      const islandMat = track(
        new THREE.MeshStandardMaterial({ map: concreteMap, normalMap: concreteNorm, roughness: 0.82 })
      );
      for (const pz of [-5.5, 5.5]) {
        const island = new THREE.Mesh(track(new THREE.BoxGeometry(2.1, 0.24, 5.2)), islandMat);
        island.position.set(-2.4, 0.30, pz + 1.0);
        stGrp.add(island);
        const colBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.46, 0.52, 0.85, 12)), islandMat);
        colBase.position.set(-2.4, 0.65, pz);
        stGrp.add(colBase);
        const col = new THREE.Mesh(track(new THREE.CylinderGeometry(0.28, 0.32, 4.6, 12)), canopyMat);
        col.position.set(-2.4, 2.7, pz);
        stGrp.add(col);
        // Multi-part fuel dispenser with screen & overhead arch
        const pumpBody = new THREE.Mesh(track(new THREE.BoxGeometry(0.86, 1.68, 1.18)), pumpMat);
        pumpBody.position.set(-2.4, 1.24, pz + 2.1);
        stGrp.add(pumpBody);
        const pumpHead = new THREE.Mesh(track(new THREE.BoxGeometry(0.96, 0.38, 1.32)), stationGreenMat);
        pumpHead.position.set(-2.4, 2.18, pz + 2.1);
        stGrp.add(pumpHead);
        const pumpScreen = new THREE.Mesh(track(new THREE.BoxGeometry(0.90, 0.42, 0.64)), canopyMat);
        pumpScreen.position.set(-2.4, 1.62, pz + 2.1);
        stGrp.add(pumpScreen);
        const bollard = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.11, 0.92, 8)), stationGreenMat);
        bollard.position.set(-2.4, 0.72, pz + 3.35);
        stGrp.add(bollard);
      }

      // Framed roadside fuel price totem pylon facing traffic
      const totemBase = new THREE.Mesh(track(new THREE.BoxGeometry(2.0, 0.95, 3.6)), islandMat);
      totemBase.position.set(-10.6, 0.48, -12.0);
      stGrp.add(totemBase);
      const totem = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 9.2, 2.8)), pumpMat);
      totem.position.set(-10.6, 5.1, -12.0);
      stGrp.add(totem);
      const totemFrame = new THREE.Mesh(track(new THREE.BoxGeometry(1.22, 8.8, 2.4)), stationGreenMat);
      totemFrame.position.set(-10.6, 5.2, -12.0);
      stGrp.add(totemFrame);
      const totemPrice = new THREE.Mesh(track(new THREE.BoxGeometry(1.30, 1.2, 1.9)), fuelSignMat);
      totemPrice.position.set(-10.6, 8.4, -12.0);
      stGrp.add(totemPrice);

      scene.add(freezeStatic(stGrp));
      distanceGroups.push({ obj: stGrp, x: sx, z: sz });

      // World position of the drive-through emerald refuel bay (shoulder-adjacent)
      const padWorldX = rp.cx + rp.nx * fs.side * (rp.r.width * 0.5 + 4.5);
      const padWorldZ = rp.cz + rp.nz * fs.side * (rp.r.width * 0.5 + 4.5);
      fuelStations.push({ x: padWorldX, z: padWorldZ, radius: 19, nameAr: fs.nameAr });
      stationBlockedSpots.push([sx, sz]);

      // Collider strictly around back shop building & columns so driving onto refuel bay is seamless!
      const storeWorldX = sx + Math.cos(srot) * 7.0;
      const storeWorldZ = sz - Math.sin(srot) * 7.0;
      registerBuildingCollider(storeWorldX, storeWorldZ, 5.2, 9.0, 5.5);
    }

    // 26 Police Checkpoints & Speed Radars across Egypt
    const checkpointSpecs: { id: string; t: number; nameAr: string; limit: number }[] = [
      { id: 'ring_north_e', t: 0.52, nameAr: 'رادار الطريق الدائري · شبرا', limit: 110 },
      { id: 'ring_east_s', t: 0.52, nameAr: 'رادار الدائري · القاهرة الجديدة', limit: 110 },
      { id: 'ring_south_w', t: 0.5, nameAr: 'رادار الدائري · المريوطية', limit: 110 },
      { id: 'ring_north_w', t: 0.48, nameAr: 'رادار الدائري · محور 26 يوليو', limit: 110 },
      { id: 'cairo_downtown_e', t: 0.36, nameAr: 'رادار كورنيش القاهرة · وسط البلد', limit: 95 },
      { id: 'cairo_giza_axis', t: 0.46, nameAr: 'رادار محور الأهرامات · الجيزة', limit: 100 },
      { id: 'cairo_alex_desert', t: 0.48, nameAr: 'رادار الإسكندرية الصحراوي', limit: 120 },
      { id: 'cairo_suez', t: 0.34, nameAr: 'رادار طريق السويس · مدينتي', limit: 120 },
      { id: 'cairo_suez', t: 0.72, nameAr: 'كمين طريق السويس الحر', limit: 120 },
      { id: 'nile_spine_n', t: 0.28, nameAr: 'رادار طريق الصعيد الحر', limit: 120 },
      { id: 'nile_spine_s', t: 0.52, nameAr: 'كمين محور سوهاج', limit: 120 },
      { id: 'coast_alamein', t: 0.62, nameAr: 'رادار العلمين الدولي', limit: 120 },
      { id: 'redsea_hurghada', t: 0.5, nameAr: 'رادار البحر الأحمر · الغردقة', limit: 120 },
      { id: 'luxor_aswan_1', t: 0.5, nameAr: 'كمين الأقصر - أسوان', limit: 110 },
      { id: 'bahariya_road', t: 0.3, nameAr: 'رادار طريق الواحات', limit: 120 },
      { id: 'korimat_road', t: 0.55, nameAr: 'رادار طريق الكريمات', limit: 120 },
    ];

    const policeWhiteMat = track(
      new THREE.MeshPhysicalMaterial({ color: 0xf4f7fb, roughness: 0.08, metalness: 0.58, clearcoat: 1.0, clearcoatRoughness: 0.02 })
    );
    const policeNavyMat = track(new THREE.MeshStandardMaterial({ color: 0x0b244e, roughness: 0.28, metalness: 0.55 }));
    const policeGlassMat = track(
      new THREE.MeshPhysicalMaterial({ color: 0x091322, roughness: 0.04, metalness: 0.25, clearcoat: 1.0 })
    );
    const policeSilverMat = track(new THREE.MeshStandardMaterial({ color: 0xdbe3ed, roughness: 0.2, metalness: 0.88 }));
    const policeHeadMat = track(
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e0, emissiveIntensity: 1.8 })
    );
    const policeTailMat = track(
      new THREE.MeshStandardMaterial({ color: 0x450000, emissive: 0xff1e22, emissiveIntensity: 1.6 })
    );
    const coneOrangeMat = track(
      new THREE.MeshStandardMaterial({ color: 0xff5a0a, emissive: 0xff4500, emissiveIntensity: 0.35, roughness: 0.32 })
    );
    const coneReflectMat = track(
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0xffe8c2, emissiveIntensity: 0.85, roughness: 0.16, metalness: 0.25 })
    );
    const { map: jerseyMap, normalMap: jerseyNorm } = createJerseyBarrierTextures(anisotropy);
    trackAniso(jerseyMap);
    trackAniso(jerseyNorm);
    const jerseyMat = track(
      new THREE.MeshStandardMaterial({
        map: jerseyMap,
        normalMap: jerseyNorm,
        normalScale: new THREE.Vector2(1.45, 1.45),
        roughness: 0.84,
      })
    );
    const darkRubberMat = track(new THREE.MeshStandardMaterial({ color: 0x11151b, roughness: 0.88 }));
    const cpFloodMat = track(
      new THREE.MeshStandardMaterial({ color: 0xfffdf2, emissive: 0xffefb5, emissiveIntensity: 2.0, roughness: 0.15 })
    );
    const rumbleYellowMat = track(
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.58, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    );

    // Extruded authentic NJ-profile trapezoidal concrete Jersey Barrier
    const njShape = new THREE.Shape();
    njShape.moveTo(-0.38, 0);
    njShape.lineTo(0.38, 0);
    njShape.lineTo(0.36, 0.16);
    njShape.lineTo(0.22, 0.42);
    njShape.lineTo(0.14, 1.02);
    njShape.lineTo(-0.14, 1.02);
    njShape.lineTo(-0.22, 0.42);
    njShape.lineTo(-0.36, 0.16);
    njShape.closePath();
    const njBarrierGeo = track(
      new THREE.ExtrudeGeometry(njShape, { depth: 5.2, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.025, bevelSegments: 1 })
    );
    njBarrierGeo.translate(0, 0, -2.6);

    // Composite weighted safety cone with reflective twin white collar bands
    const coneBaseGeo = track(new THREE.CylinderGeometry(0.30, 0.34, 0.08, 8).translate(0, 0.04, 0));
    const coneBodyGeo = track(new THREE.CylinderGeometry(0.065, 0.25, 0.72, 14).translate(0, 0.44, 0));
    const coneBandGeo = track(
      mergeGeos([
        [new THREE.CylinderGeometry(0.115, 0.135, 0.09, 14).translate(0, 0.62, 0), mat4(0, 0, 0)],
        [new THREE.CylinderGeometry(0.168, 0.188, 0.09, 14).translate(0, 0.41, 0), mat4(0, 0, 0)],
      ])
    );

    for (const cp of checkpointSpecs) {
      const rp = resolveRoadPoint(cp.id, cp.t);
      if (!rp || isWaterAt(rp.cx, rp.cz)) continue;

      const grp = new THREE.Group();
      grp.position.set(rp.cx, 0, rp.cz);
      grp.rotation.y = rp.angle;

      const archSpan = rp.r.width + 4.8;
      const halfSpan = archSpan * 0.5;

      // Concrete bolted foundation plinths under both truss towers
      const plinthGeo = track(new THREE.BoxGeometry(1.85, 0.72, 1.85));
      for (const sx of [-halfSpan, halfSpan]) {
        const pl = new THREE.Mesh(plinthGeo, jerseyMat);
        pl.position.set(sx, 0.36, 0);
        pl.castShadow = pl.receiveShadow = true;
        grp.add(pl);
      }

      // Multi-part steel space-frame truss arch (4-chord columns + overhead truss chords + diagonal bracing)
      const trussParts: GeoList = [];
      for (const sx of [-halfSpan, halfSpan]) {
        for (const ox of [-0.38, 0.38]) {
          for (const oz of [-0.38, 0.38]) {
            trussParts.push([new THREE.CylinderGeometry(0.09, 0.10, 8.2, 8), mat4(sx + ox, 4.75, oz)]);
          }
        }
        // Horizontal column collars & diagonal cross braces
        for (let hy = 1.6; hy <= 8.2; hy += 1.65) {
          trussParts.push([new THREE.BoxGeometry(0.86, 0.10, 0.86), mat4(sx, hy, 0)]);
          if (hy < 7.2) {
            trussParts.push([new THREE.BoxGeometry(0.08, 1.78, 0.08), mat4(sx, hy + 0.82, 0.38, 0, 0, 0.44)]);
            trussParts.push([new THREE.BoxGeometry(0.08, 1.78, 0.08), mat4(sx, hy + 0.82, -0.38, 0, 0, -0.44)]);
          }
        }
      }
      // Overhead space-frame chord beams & diagonal web members
      for (const oy of [6.95, 8.55]) {
        for (const oz of [-0.46, 0.46]) {
          trussParts.push([new THREE.BoxGeometry(archSpan + 1.2, 0.22, 0.22), mat4(0, oy, oz)]);
        }
      }
      const trussStep = 3.2;
      for (let tx = -halfSpan + 1.6; tx < halfSpan - 0.8; tx += trussStep) {
        trussParts.push([new THREE.BoxGeometry(0.11, 1.62, 0.11), mat4(tx, 7.75, 0.46)]);
        trussParts.push([new THREE.BoxGeometry(0.11, 1.62, 0.11), mat4(tx, 7.75, -0.46)]);
        trussParts.push([new THREE.BoxGeometry(0.10, 2.25, 0.10), mat4(tx + trussStep * 0.5, 7.75, 0.46, 0, 0, Math.atan2(trussStep * 0.5, 1.6) * ((Math.round(tx / trussStep) % 2) === 0 ? 1 : -1))]);
        trussParts.push([new THREE.BoxGeometry(0.10, 2.25, 0.10), mat4(tx + trussStep * 0.5, 7.75, -0.46, 0, 0, Math.atan2(trussStep * 0.5, 1.6) * ((Math.round(tx / trussStep) % 2) === 0 ? -1 : 1))]);
      }
      const archMesh = new THREE.Mesh(track(mergeGeos(trussParts)), policeNavyMat);
      archMesh.castShadow = false;
      grp.add(archMesh);

      // Framed double-sided LED checkpoint gantry sign with hood visors & downlight floodlights
      const cpTex = track(createCheckpointSignTexture('كمين شرطة · مرور مصر', `${cp.nameAr} · RADAR ${cp.limit}`, anisotropy));
      const cpSignMat = track(
        new THREE.MeshStandardMaterial({
          map: cpTex,
          emissiveMap: cpTex,
          emissive: 0xffffff,
          emissiveIntensity: 0.72,
          roughness: 0.24,
        })
      );
      const signHousing = new THREE.Mesh(track(new THREE.BoxGeometry(17.4, 3.35, 1.05)), trimSteelMat);
      signHousing.position.set(0, 7.75, 0);
      grp.add(signHousing);
      const cpBoardF = new THREE.Mesh(track(new THREE.BoxGeometry(16.8, 3.05, 0.16)), cpSignMat);
      cpBoardF.position.set(0, 7.75, 0.58);
      grp.add(cpBoardF);
      const cpBoardB = cpBoardF.clone();
      cpBoardB.position.z = -0.58;
      cpBoardB.rotation.y = Math.PI;
      grp.add(cpBoardB);

      // Overhead gantry strobe lightbars & downlight floodlight hoods
      for (const bx of [-10.5, -5.0, 0, 5.0, 10.5]) {
        const bRed = new THREE.Mesh(track(new THREE.BoxGeometry(0.84, 0.34, 0.56)), policeBeaconRedMat);
        bRed.position.set(bx - 0.46, 9.58, 0);
        grp.add(bRed);
        const bBlue = new THREE.Mesh(track(new THREE.BoxGeometry(0.84, 0.34, 0.56)), policeBeaconBlueMat);
        bBlue.position.set(bx + 0.46, 9.58, 0);
        grp.add(bBlue);
      }
      for (const fx of [-8.0, 0, 8.0]) {
        const flood = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 0.22, 0.55)), cpFloodMat);
        flood.position.set(fx, 6.72, 0);
        grp.add(flood);
      }

      // Detailed Composite Egyptian Police Guardhouse Booth (plinth, livery, panoramic windows, canopy, A/C, lightbar)
      const shoulderBoothX = halfSpan + 3.6;
      const bPlinth = new THREE.Mesh(track(new THREE.BoxGeometry(4.4, 0.38, 5.6)), jerseyMat);
      bPlinth.position.set(shoulderBoothX, 0.19, 0);
      grp.add(bPlinth);
      const booth = new THREE.Mesh(track(new THREE.BoxGeometry(3.8, 3.05, 4.8)), policeWhiteMat);
      booth.position.set(shoulderBoothX, 1.90, 0);
      booth.castShadow = booth.receiveShadow = true;
      grp.add(booth);
      const liveryStripe = new THREE.Mesh(track(new THREE.BoxGeometry(3.88, 0.44, 4.88)), policeNavyMat);
      liveryStripe.position.set(shoulderBoothX, 1.15, 0);
      grp.add(liveryStripe);
      const boothGlass = new THREE.Mesh(track(new THREE.BoxGeometry(3.92, 1.18, 4.92)), policeGlassMat);
      boothGlass.position.set(shoulderBoothX, 2.25, 0);
      grp.add(boothGlass);
      // Corner aluminum window mullions
      for (const mx of [-1.96, 1.96]) {
        for (const mz of [-2.46, 2.46]) {
          const mul = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 1.24, 0.14)), policeSilverMat);
          mul.position.set(shoulderBoothX + mx, 2.25, mz);
          grp.add(mul);
        }
      }
      // Cantilevered overhanging roof canopy + rooftop A/C condenser + police beacon bar
      const boothRoof = new THREE.Mesh(track(new THREE.BoxGeometry(4.85, 0.46, 6.0)), policeNavyMat);
      boothRoof.position.set(shoulderBoothX, 3.65, 0);
      grp.add(boothRoof);
      const roofRim = new THREE.Mesh(track(new THREE.BoxGeometry(4.92, 0.14, 6.08)), policeSilverMat);
      roofRim.position.set(shoulderBoothX, 3.92, 0);
      grp.add(roofRim);
      const acUnit = new THREE.Mesh(track(new THREE.BoxGeometry(1.15, 0.52, 0.85)), policeSilverMat);
      acUnit.position.set(shoulderBoothX + 0.85, 4.18, -1.2);
      grp.add(acUnit);
      const boothBeaconR = new THREE.Mesh(track(new THREE.BoxGeometry(0.62, 0.24, 0.34)), policeBeaconRedMat);
      boothBeaconR.position.set(shoulderBoothX - 0.35, 4.10, 1.8);
      grp.add(boothBeaconR);
      const boothBeaconB = new THREE.Mesh(track(new THREE.BoxGeometry(0.62, 0.24, 0.34)), policeBeaconBlueMat);
      boothBeaconB.position.set(shoulderBoothX + 0.35, 4.10, 1.8);
      grp.add(boothBeaconB);

      // Composite Radar Speed Camera Mast (concrete footing, tapered mast, junction box, dual-lens radar head, solar panel)
      const rX = -halfSpan - 2.3;
      const rZ = -5.2;
      const rBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.45, 0.56, 0.65, 8)), jerseyMat);
      rBase.position.set(rX, 0.32, rZ);
      grp.add(rBase);
      const radarMast = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.19, 5.2, 12)), trimSteelMat);
      radarMast.position.set(rX, 3.1, rZ);
      grp.add(radarMast);
      const jBox = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.62, 0.38)), policeSilverMat);
      jBox.position.set(rX + 0.26, 2.1, rZ);
      grp.add(jBox);
      const radarBox = new THREE.Mesh(track(new THREE.BoxGeometry(0.88, 0.68, 1.18)), policeWhiteMat);
      radarBox.position.set(rX, 5.45, rZ + 0.36);
      grp.add(radarBox);
      const radarLens = new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.18, 0.16, 12).rotateX(Math.PI / 2)), policeGlassMat);
      radarLens.position.set(rX - 0.16, 5.42, rZ + 0.96);
      grp.add(radarLens);
      const flashDome = new THREE.Mesh(track(new THREE.CylinderGeometry(0.14, 0.14, 0.14, 12).rotateX(Math.PI / 2)), cpFloodMat);
      flashDome.position.set(rX + 0.20, 5.48, rZ + 0.96);
      grp.add(flashDome);
      const solar = new THREE.Mesh(track(new THREE.BoxGeometry(1.35, 0.08, 0.92)), policeNavyMat);
      solar.position.set(rX, 6.25, rZ - 0.15);
      solar.rotation.x = 0.45;
      grp.add(solar);

      // Painted yellow approach rumble strips along both shoulders
      for (const sgn of [-1, 1]) {
        for (const rz of [-18, -16.4, 16.4, 18]) {
          const strip = new THREE.Mesh(track(new THREE.BoxGeometry(3.2, 0.06, 0.55)), rumbleYellowMat);
          strip.position.set(sgn * (rp.r.width * 0.42), 0.18, rz);
          grp.add(strip);
        }
      }

      // Weighted composite safety cones & NJ-profile red/white concrete Jersey inspection barriers
      const parkedX = rp.r.width * 0.415;
      for (const sgn of [-1, 1]) {
        for (let ci = -2; ci <= 2; ci++) {
          const cx = sgn * (rp.r.width * 0.465);
          const cz = ci * 7.2;
          const cBase = new THREE.Mesh(coneBaseGeo, darkRubberMat);
          cBase.position.set(cx, 0, cz);
          grp.add(cBase);
          const cBody = new THREE.Mesh(coneBodyGeo, coneOrangeMat);
          cBody.position.set(cx, 0, cz);
          grp.add(cBody);
          const cBand = new THREE.Mesh(coneBandGeo, coneReflectMat);
          cBand.position.set(cx, 0, cz);
          grp.add(cBand);
        }
        for (const bz of [-11.5, 11.5]) {
          const jBar = new THREE.Mesh(njBarrierGeo, jerseyMat);
          jBar.position.set(sgn * (rp.r.width * 0.48), 0, bz);
          jBar.castShadow = jBar.receiveShadow = true;
          grp.add(jBar);
        }

        // Full AAA Sculpted Parked Egyptian Police Interceptor Cruiser (zero boxy primitives!)
        if (createPoliceCruiser) {
          const cruiser = createPoliceCruiser();
          cruiser.group.position.set(sgn * parkedX, 0.08, sgn > 0 ? -3.5 : 3.5);
          cruiser.group.rotation.y = sgn > 0 ? 0.12 : Math.PI - 0.12;
          grp.add(cruiser.group);
          disposables.push({ dispose: cruiser.dispose });
        } else {
          const pCar = new THREE.Group();
          pCar.position.set(sgn * parkedX, 0.08, sgn > 0 ? -3.5 : 3.5);
          pCar.rotation.y = sgn > 0 ? 0.12 : Math.PI - 0.12;
          const lowerBody = new THREE.Mesh(track(new THREE.BoxGeometry(1.90, 0.54, 4.55)), policeWhiteMat);
          lowerBody.position.y = 0.50;
          lowerBody.castShadow = false;
          pCar.add(lowerBody);
          const cabinGlass = new THREE.Mesh(track(new THREE.BoxGeometry(1.52, 0.42, 2.05)), policeGlassMat);
          cabinGlass.position.set(0, 1.02, 0.12);
          pCar.add(cabinGlass);
          grp.add(pCar);
        }
      }

      scene.add(freezeStatic(grp));
      distanceGroups.push({ obj: grp, x: rp.cx, z: rp.cz });
      checkpoints.push({ x: rp.cx, z: rp.cz, nameAr: cp.nameAr, speedLimit: cp.limit });
      stationBlockedSpots.push([rp.cx, rp.cz]);

      const boothWorldX = rp.cx + Math.cos(rp.angle) * shoulderBoothX;
      const boothWorldZ = rp.cz - Math.sin(rp.angle) * shoulderBoothX;
      registerBuildingCollider(boothWorldX, boothWorldZ, 2.6, 3.0, 4.2);
    }

    // Large Illuminated Highway Billboards across Egypt
    const billboardAds: [string, string, string, string, string][] = [
      ['اكتشف روعة مصر', 'طرق مفتوحة عبر 27 محافظة', '#0b2545', '#134074', '#f59e0b'],
      ['الساحل الشمالي · العلمين', 'أجمل شواطئ البحر المتوسط', '#06394c', '#0e7490', '#38bdf8'],
      ['العاصمة الإدارية', 'البرج الأيقوني ينتظرك', '#0b3b2c', '#14532d', '#fbbf24'],
      ['الأقصر وأسوان', 'حضارة 7000 سنة على النيل', '#3b1c0a', '#7c2d12', '#eab308'],
      ['سيوة والواحات', 'سحر الصحراء الغربية', '#142c1a', '#064e3b', '#ef4444'],
      ['شرم ودهب', 'غوص في أجمل بحر', '#2e1e0c', '#713f12', '#facc15'],
    ];
    const billboardSpots: [number, number, number][] = [];
    const bbRoadIds = [
      'coast_alamein',
      'coast_delta_e',
      'cairo_alex_desert',
      'cairo_suez',
      'nile_spine_n',
      'nile_spine_s',
      'redsea_hurghada',
      'sinai_south',
      'luxor_aswan_1',
      'ring_north_w',
      'ring_east_s',
      'bahariya_road',
      'capital_road',
      'dakhla_road',
      'korimat_road',
    ];
    for (const id of bbRoadIds) {
      const r = EGYPT_ROADS.find((item) => item.id === id);
      if (!r) continue;
      const dx = r.x2 - r.x1;
      const dz = r.z2 - r.z1;
      const len = Math.hypot(dx, dz);
      const angle = Math.atan2(dx, dz);
      const nx = dz / len;
      const nz = -dx / len;
      for (const t of [0.33, 0.67]) {
        const side = t < 0.5 ? 1 : -1;
        const off = r.width * 0.5 + 15;
        const bx = r.x1 + dx * t + nx * side * off;
        const bz = r.z1 + dz * t + nz * side * off;
        if (
          !isWaterAt(bx, bz) &&
          getMinRoadDistance(bx, bz).dist >= 12 &&
          !stationBlockedSpots.some(([sx, sz]) => Math.hypot(bx - sx, bz - sz) < 75)
        ) {
          billboardSpots.push([bx, bz, angle]);
        }
      }
    }
    const bbPillarGeo = track(
      mergeGeos([
        [new THREE.CylinderGeometry(0.62, 0.72, 0.65, 8).translate(0, -3.78, 0), mat4(0, 0, 0)],
        [new THREE.CylinderGeometry(0.28, 0.36, 8.2, 10), mat4(0, 0, 0)],
      ])
    );
    const bbBoardGeo = track(new THREE.BoxGeometry(13.6, 5.0, 0.36));
    const bbFrameGeo = track(
      mergeGeos([
        [new THREE.BoxGeometry(14.1, 0.28, 0.58), mat4(0, 2.6, 0)],
        [new THREE.BoxGeometry(14.1, 0.28, 0.58), mat4(0, -2.6, 0)],
        [new THREE.BoxGeometry(0.28, 5.4, 0.58), mat4(-6.95, 0, 0)],
        [new THREE.BoxGeometry(0.28, 5.4, 0.58), mat4(6.95, 0, 0)],
        // Maintenance catwalk bar
        [new THREE.BoxGeometry(13.8, 0.12, 1.35), mat4(0, -2.85, 0.75)],
        // Overhead gooseneck floodlight bars
        [new THREE.BoxGeometry(0.24, 0.16, 1.25), mat4(-4.0, 2.85, 0.65)],
        [new THREE.BoxGeometry(0.24, 0.16, 1.25), mat4(0, 2.85, 0.65)],
        [new THREE.BoxGeometry(0.24, 0.16, 1.25), mat4(4.0, 2.85, 0.65)],
      ])
    );
    const bbMats = billboardAds.map(([h1, h2, bg1, bg2, acc]) => {
      const tex = track(createBillboardTexture(h1, h2, bg1, bg2, acc, anisotropy));
      return track(
        new THREE.MeshStandardMaterial({
          map: tex,
          emissiveMap: tex,
          emissive: 0xffffff,
          emissiveIntensity: 0.52,
          roughness: 0.30,
        })
      );
    });
    const bbPillarInst = new THREE.InstancedMesh(bbPillarGeo, trimSteelMat, billboardSpots.length * 2);
    const bbFrameInst = new THREE.InstancedMesh(bbFrameGeo, trimSteelMat, billboardSpots.length);
    billboardSpots.forEach(([bx, bz, brot], idx) => {
      const rx = Math.cos(brot) * 4.0;
      const rz = -Math.sin(brot) * 4.0;
      dObj.position.set(bx - rx, 4.1, bz - rz);
      dObj.rotation.set(0, brot, 0);
      dObj.updateMatrix();
      bbPillarInst.setMatrixAt(idx * 2, dObj.matrix);
      dObj.position.set(bx + rx, 4.1, bz + rz);
      dObj.updateMatrix();
      bbPillarInst.setMatrixAt(idx * 2 + 1, dObj.matrix);

      dObj.position.set(bx, 9.2, bz);
      dObj.rotation.set(0, brot, 0);
      dObj.updateMatrix();
      bbFrameInst.setMatrixAt(idx, dObj.matrix);

      const board = new THREE.Mesh(bbBoardGeo, bbMats[idx % bbMats.length]);
      board.position.set(bx, 9.2, bz);
      board.rotation.y = brot;
      board.castShadow = false;
      scene.add(freezeStatic(board));
      distanceGroups.push({ obj: board, x: bx, z: bz });
    });
    bbPillarInst.computeBoundingSphere();
    bbFrameInst.computeBoundingSphere();
    scene.add(freezeStatic(bbPillarInst));
    scene.add(freezeStatic(bbFrameInst));
  }

  // 4. Bridges Across Nile, Delta Branches & Suez Canal (10km Scale, Wide 36m Decks & Cable Pylons)
  {
    const bridgeStoneMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xd0c2a8,
        map: concreteMap,
        normalMap: concreteNorm,
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughness: 0.78,
      })
    );
    const bridgeSteelMat = track(new THREE.MeshStandardMaterial({ color: 0x263442, roughness: 0.32, metalness: 0.82 }));
    const bridgeCableMat = track(new THREE.MeshStandardMaterial({ color: 0xd8e2ec, roughness: 0.28, metalness: 0.85 }));
    const bridgeStoneGeos: GeoList = [];
    const bridgeSteelGeos: GeoList = [];
    const bridgeCableGeos: GeoList = [];

    const addBridgeAt = (bx: number, bz: number, spanW: number, deckHalfW = 16.5, rotY = 0, tallPylon = false) => {
      const hw = spanW * 0.5;
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);
      const part = (dx: number, y: number, dz: number, rz = 0) =>
        mat4(bx + dx * cosR + dz * sinR, y, bz - dx * sinR + dz * cosR, 0, rotY, rz);
      for (const dz of [-deckHalfW, deckHalfW]) {
        for (let dx = -hw + 2; dx <= hw - 2; dx += 4) {
          bridgeSteelGeos.push([new THREE.BoxGeometry(0.18, 0.75, 0.18), part(dx, 1.4, dz)]);
        }
        for (let dx = -hw + 8; dx <= hw - 8; dx += 24) {
          bridgeSteelGeos.push([new THREE.CylinderGeometry(0.1, 0.16, 7, 6), part(dx, 4.5, dz)]);
          bridgeCableGeos.push([new THREE.BoxGeometry(0.9, 0.3, 0.45), part(dx, 8.1, dz)]);
        }
      }
      bridgeStoneGeos.push([new THREE.BoxGeometry(spanW, 1.05, 0.72), part(0, 0.52, -deckHalfW)]);
      bridgeStoneGeos.push([new THREE.BoxGeometry(spanW, 1.05, 0.72), part(0, 0.52, deckHalfW)]);
      // River piers with pointed hydrodynamic cutwater noses facing the current
      for (const px of [-hw * 0.42, hw * 0.42]) {
        bridgeStoneGeos.push([new THREE.BoxGeometry(3.8, 3.6, deckHalfW * 2 + 1.0), part(px, -1.45, 0)]);
        bridgeStoneGeos.push([new THREE.CylinderGeometry(1.9, 2.25, 3.6, 6), part(px, -1.45, -deckHalfW - 0.5)]);
        bridgeStoneGeos.push([new THREE.CylinderGeometry(1.9, 2.25, 3.6, 6), part(px, -1.45, deckHalfW + 0.5)]);
      }
      bridgeSteelGeos.push([new THREE.BoxGeometry(spanW, 0.45, 0.45), part(0, 1.85, -deckHalfW)]);
      bridgeSteelGeos.push([new THREE.BoxGeometry(spanW, 0.45, 0.45), part(0, 1.85, deckHalfW)]);
      bridgeSteelGeos.push([new THREE.BoxGeometry(spanW, 0.24, 0.28), part(0, 1.32, -deckHalfW)]);
      bridgeSteelGeos.push([new THREE.BoxGeometry(spanW, 0.24, 0.28), part(0, 1.32, deckHalfW)]);
      if (tallPylon) {
        for (const ox of [-hw * 0.32, hw * 0.32]) {
          bridgeStoneGeos.push([new THREE.CylinderGeometry(1.15, 1.65, 35, 6), part(ox, 17.5, -deckHalfW - 0.95)]);
          bridgeStoneGeos.push([new THREE.CylinderGeometry(1.15, 1.65, 35, 6), part(ox, 17.5, deckHalfW + 0.95)]);
          bridgeStoneGeos.push([new THREE.BoxGeometry(2.4, 2.2, deckHalfW * 2 + 3.8), part(ox, 32.5, 0)]);
          bridgeStoneGeos.push([new THREE.BoxGeometry(1.8, 1.4, deckHalfW * 2 + 2.6), part(ox, 20.5, 0)]);
          bridgeSteelGeos.push([new THREE.BoxGeometry(1.4, 1.2, deckHalfW * 2 + 4.4), part(ox, 35.1, 0)]);
          // Diagonal steel suspension cables radiating from pylon top
          for (const sideZ of [-deckHalfW - 0.7, deckHalfW + 0.7]) {
            for (const cOff of [-22, -15, -9, 9, 15, 22]) {
              const cabLen = Math.hypot(cOff, 30);
              const cabAng = Math.atan2(cOff, 30);
              bridgeCableGeos.push([
                new THREE.CylinderGeometry(0.095, 0.095, cabLen, 6),
                part(ox + cOff * 0.5, 17.0, sideZ, -cabAng),
              ]);
            }
          }
        }
      }
    };

    addBridgeAt(345, -1000, 118, 13.2, 0, true); // Cairo Tahya Misr / Qasr El Nil Bridge
    addBridgeAt(337, -1380, 126, 17.4, 0, true); // Rod El Farag Cairo Ring Bridge
    addBridgeAt(363, -600, 118, 17.4, 0, true); // El Monib Cairo Ring Bridge
    addBridgeAt(386, -250, 110, 14.5, 0, false); // Beni Suef Nile Bridge
    addBridgeAt(572, 2500, 112, 14.5, 0, false); // Qena Nile Bridge
    addBridgeAt(1930, -1340, 124, 17.6, 0, true); // Suez Canal Peace Bridge (El Salam)
    addBridgeAt(1880, -3500, 114, 15.2, 0, false); // Port Said Canal Crossing
    addBridgeAt(850, -3500, 94, 15.2, 0, false); // Damietta Nile Bridge
    addBridgeAt(-510, -3540, 96, 15.2, 0, false); // Rosetta Nile Bridge
    addBridgeAt(335, 4320, 168, 14.5, 0, false); // Aswan High Dam Crest Bridge

    const bStone = new THREE.Mesh(track(mergeGeos(bridgeStoneGeos)), bridgeStoneMat);
    bStone.castShadow = bStone.receiveShadow = true;
    scene.add(freezeStatic(bStone));
    const bSteel = new THREE.Mesh(track(mergeGeos(bridgeSteelGeos)), bridgeSteelMat);
    bSteel.castShadow = false;
    scene.add(freezeStatic(bSteel));
    if (bridgeCableGeos.length) {
      scene.add(freezeStatic(new THREE.Mesh(track(mergeGeos(bridgeCableGeos)), bridgeCableMat)));
    }
  }

  // 4B. Ring Road Elevated Flyover Viaducts (كوبري الطريق الدائري العلوي)
  {
    const flyDeckMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xa4acb6,
        map: concreteMap,
        normalMap: concreteNorm,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.82,
      })
    );
    const flyWallMat = track(curbConcreteMat);
    const flyRoadGeos: GeoList = [];
    const flyDeckGeos: GeoList = [];
    const flyWallGeos: GeoList = [];

    for (const f of RING_FLYOVERS) {
      const step = 10;
      const fz = f.fixedCoord;
      for (let x0 = f.start; x0 < f.end; x0 += step) {
        const x1 = Math.min(f.end, x0 + step);
        const segLen = x1 - x0;
        const xMid = (x0 + x1) * 0.5;
        const y0 = evalFlyoverDeckY(f, x0, fz).y;
        const y1 = evalFlyoverDeckY(f, x1, fz).y;
        const yMid = (y0 + y1) * 0.5;
        const slopeAng = Math.atan2(y1 - y0, segLen);
        const hyp = Math.hypot(segLen, y1 - y0);

        const rg = new THREE.PlaneGeometry(f.width, hyp + 0.16);
        rg.rotateX(-Math.PI / 2);
        rg.rotateY(Math.PI / 2);
        const uv = rg.attributes.uv;
        const repY = hyp / 22;
        for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * repY);
        flyRoadGeos.push([rg, mat4(xMid, yMid + 0.08, fz, 0, 0, slopeAng)]);

        if (yMid > 1.2) {
          flyDeckGeos.push([
            new THREE.BoxGeometry(hyp + 0.25, 1.3, f.width + 0.8),
            mat4(xMid, yMid - 0.65, fz, 0, 0, slopeAng),
          ]);
        } else {
          flyDeckGeos.push([
            new THREE.BoxGeometry(hyp + 0.25, Math.max(0.4, yMid + 0.2), f.width + 1.4),
            mat4(xMid, (yMid - 0.1) * 0.5, fz, 0, 0, slopeAng),
          ]);
        }

        const wallOffZ = f.width * 0.5 - 0.25;
        flyWallGeos.push([
          new THREE.BoxGeometry(hyp + 0.18, 0.95, 0.55),
          mat4(xMid, yMid + 0.48, fz - wallOffZ, 0, 0, slopeAng),
        ]);
        flyWallGeos.push([
          new THREE.BoxGeometry(hyp + 0.18, 0.95, 0.55),
          mat4(xMid, yMid + 0.48, fz + wallOffZ, 0, 0, slopeAng),
        ]);
      }

      // Reinforced concrete support piers (clear of x=-40 and x=160 crossing avenues!)
      for (let px = f.start + f.rampLen; px <= f.end - f.rampLen; px += 36) {
        if (Math.abs(px - -40) < 24 || Math.abs(px - 160) < 26) continue;
        const deckY = evalFlyoverDeckY(f, px, fz).y;
        if (deckY < 2.6) continue;
        const capH = 1.4;
        const pierH = deckY - 1.2 - capH;
        if (pierH > 0.5) {
          flyDeckGeos.push([new THREE.CylinderGeometry(1.05, 1.2, pierH, 12), mat4(px, pierH * 0.5, fz - f.width * 0.24)]);
          flyDeckGeos.push([new THREE.CylinderGeometry(1.05, 1.2, pierH, 12), mat4(px, pierH * 0.5, fz + f.width * 0.24)]);
        }
        flyDeckGeos.push([new THREE.BoxGeometry(2.4, capH, f.width * 0.78), mat4(px, deckY - 1.2 - capH * 0.5, fz)]);
      }
    }

    if (flyRoadGeos.length) {
      const fr = new THREE.Mesh(track(mergeGeos(flyRoadGeos)), roadMat);
      fr.receiveShadow = true;
      scene.add(freezeStatic(fr));
    }
    if (flyDeckGeos.length) {
      const fd = new THREE.Mesh(track(mergeGeos(flyDeckGeos)), flyDeckMat);
      fd.castShadow = fd.receiveShadow = true;
      scene.add(freezeStatic(fd));
    }
    if (flyWallGeos.length) {
      const fw = new THREE.Mesh(track(mergeGeos(flyWallGeos)), flyWallMat);
      fw.castShadow = fw.receiveShadow = true;
      scene.add(freezeStatic(fw));
    }
  }

  // 5. All 27 Governorate Hubs — Upgraded High-Detail Multi-Tier Architecture
  const buildingMaterials = [
    ['#d9c5a3', 0], // 0: Cairo Cream Sandstone
    ['#c8ad86', 0], // 1: Upper Egypt Limestone
    ['#345773', 1], // 2: Curtain Glass Blue
    ['#e8dec9', 0], // 3: Mediterranean White Stucco
    ['#263746', 1], // 4: Dark Steel Glass
    ['#86aec0', 1], // 5: Coastal Azure Glass
    ['#b87858', 2], // 6: Terracotta Nile Brick
  ].map(([hex, st]) => track(createBuildingMaterial(hex as string, st as number, anisotropy)));

  const sidewalkTex = track(createSidewalkTexture(anisotropy));
  const swMat = track(
    new THREE.MeshStandardMaterial({
      map: sidewalkTex,
      normalMap: roadNormalBase,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.84,
    })
  );

  // ── Dedicated Next-Gen Architectural Contrast Materials (Zero Flat Cubes!) ──
  const balconySlabMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf1ebe0,
      map: concreteMap,
      normalMap: concreteNorm,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.62,
      metalness: 0.08,
    })
  );
  const archGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x103658,
      roughness: 0.04,
      metalness: 0.9,
      clearcoat: 1.0,
      clearcoatRoughness: 0.025,
      iridescence: 0.35,
      envMapIntensity: 3.45,
    })
  );
  const archRailGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x9ecae8,
      transparent: true,
      opacity: 0.44,
      roughness: 0.06,
      metalness: 0.65,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  const copperDomeMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x3b7a6b,
      roughness: 0.34,
      metalness: 0.76,
      clearcoat: 0.45,
      envMapIntensity: 2.2,
    })
  );
  const archGoldLedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffdf96,
      emissive: 0xffb347,
      emissiveIntensity: 1.9,
      roughness: 0.2,
      metalness: 0.4,
    })
  );
  const archCyanLedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xa5f3fc,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.85,
      roughness: 0.2,
      metalness: 0.4,
    })
  );

  // ── Sculptural Non-Box Parametric Geometry Generators ──
  const zeroUv = (g: THREE.BufferGeometry) => {
    const u = g.attributes.uv;
    for (let i = 0; i < u.count; i++) u.setXY(i, 0.5, 0.003);
    return g;
  };

  /** Rounded/chamfered extruded architectural floor slab (zero sharp 90° box corners!) */
  const makeRoundedRectShape = (w: number, d: number, r: number) => {
    const hw = w * 0.5;
    const hd = d * 0.5;
    const cr = Math.min(r, hw * 0.45, hd * 0.45);
    const sh = new THREE.Shape();
    sh.moveTo(-hw + cr, -hd);
    sh.lineTo(hw - cr, -hd);
    sh.quadraticCurveTo(hw, -hd, hw, -hd + cr);
    sh.lineTo(hw, hd - cr);
    sh.quadraticCurveTo(hw, hd, hw - cr, hd);
    sh.lineTo(-hw + cr, hd);
    sh.quadraticCurveTo(-hw, hd, -hw, hd - cr);
    sh.lineTo(-hw, -hd + cr);
    sh.quadraticCurveTo(-hw, -hd, -hw + cr, -hd);
    return sh;
  };

  const makeRoundedRectHole = (w: number, d: number, r: number) => {
    const hw = w * 0.5;
    const hd = d * 0.5;
    const cr = Math.min(r, hw * 0.45, hd * 0.45);
    const hole = new THREE.Path();
    hole.moveTo(-hw + cr, -hd);
    hole.quadraticCurveTo(-hw, -hd, -hw, -hd + cr);
    hole.lineTo(-hw, hd - cr);
    hole.quadraticCurveTo(-hw, hd, -hw + cr, hd);
    hole.lineTo(hw - cr, hd);
    hole.quadraticCurveTo(hw, hd, hw, hd - cr);
    hole.lineTo(hw, -hd + cr);
    hole.quadraticCurveTo(hw, -hd, hw - cr, -hd);
    hole.lineTo(-hw + cr, -hd);
    return hole;
  };

  const makeHollowRectGeo = (w: number, d: number, thickness: number, h: number, cr: number) => {
    const sh = makeRoundedRectShape(w, d, cr);
    const iw = Math.max(0.6, w - thickness * 2);
    const id = Math.max(0.6, d - thickness * 2);
    const icr = Math.max(0.15, Math.min(cr - thickness, iw * 0.42, id * 0.42));
    sh.holes.push(makeRoundedRectHole(iw, id, icr));
    const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 3 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, -h * 0.5, 0);
    zeroUv(g);
    return g;
  };

  const makeHollowOctagonRingGeo = (outerR: number, thickness: number, h: number) => {
    const sh = new THREE.Shape();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const x = Math.cos(a) * outerR;
      const y = Math.sin(a) * outerR;
      if (i === 0) sh.moveTo(x, y);
      else sh.lineTo(x, y);
    }
    sh.closePath();
    const innerR = Math.max(0.5, outerR - thickness);
    const hole = new THREE.Path();
    for (let i = 7; i >= 0; i--) {
      const a = (i / 8) * Math.PI * 2;
      const x = Math.cos(a) * innerR;
      const y = Math.sin(a) * innerR;
      if (i === 7) hole.moveTo(x, y);
      else hole.lineTo(x, y);
    }
    hole.closePath();
    sh.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    g.translate(0, -h * 0.5, 0);
    zeroUv(g);
    return g;
  };

  const makeRoundedSlabGeo = (
    w: number,
    h: number,
    d: number,
    cr: number,
    uvMode: boolean | 'bldg' | 'shop' = false
  ) => {
    const sh = makeRoundedRectShape(w, d, cr);
    const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 4 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, -h * 0.5, 0);
    if (uvMode) {
      const p = g.attributes.position;
      const n = g.attributes.normal;
      const u = g.attributes.uv;
      const isShop = uvMode === 'shop';
      const baysX = isShop ? Math.max(1, Math.round(w / 4.2)) : Math.max(2, Math.round(w / 3.4));
      const baysZ = isShop ? Math.max(1, Math.round(d / 4.2)) : Math.max(2, Math.round(d / 3.4));
      const floors = Math.max(1, Math.round(h / 3.45));
      for (let i = 0; i < p.count; i++) {
        const nx = Math.abs(n.getX(i));
        const nz = Math.abs(n.getZ(i));
        const ny = Math.abs(n.getY(i));
        if (ny > 0.7) {
          u.setXY(i, 0.5, 0.003);
        } else if (nx > nz) {
          const uCoord = ((p.getZ(i) + d * 0.5) / Math.max(0.1, d)) * (baysZ * 0.25);
          const vCoord = isShop
            ? (p.getY(i) + h * 0.5) / Math.max(0.1, h)
            : ((p.getY(i) + h * 0.5) / Math.max(0.1, h)) * (floors / 6);
          u.setXY(i, uCoord, vCoord);
        } else {
          const uCoord = ((p.getX(i) + w * 0.5) / Math.max(0.1, w)) * (baysX * 0.25);
          const vCoord = isShop
            ? (p.getY(i) + h * 0.5) / Math.max(0.1, h)
            : ((p.getY(i) + h * 0.5) / Math.max(0.1, h)) * (floors / 6);
          u.setXY(i, uCoord, vCoord);
        }
      }
    } else {
      zeroUv(g);
    }
    return g;
  };

  /** Twisted Parametric Superellipse Skyscraper (inspired by Cayan Tower / New Capital Iconic Towers) */
  const makeTwistedTowerGeo = (
    rx: number,
    rz: number,
    h: number,
    twistRad: number,
    taperTop: number,
    waistPinch: number,
    radialSegs = 20,
    heightSegs = 12
  ) => {
    const g = new THREE.CylinderGeometry(1, 1, h, radialSegs, heightSegs, false);
    const p = g.attributes.position;
    const u = g.attributes.uv;
    const perim = Math.PI * (rx + rz);
    const repU = Math.max(2, Math.round(perim / 9.0));
    const repV = Math.max(1, Math.round(h / 19.5));
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const t = (y + h * 0.5) / h; // 0 bottom .. 1 top
      const ox = p.getX(i);
      const oz = p.getZ(i);
      const ang = Math.atan2(oz, ox);
      const rad = Math.hypot(ox, oz);
      if (rad > 0.001) {
        // Superellipse rounded-square cross section twisted smoothly along height!
        const sq = Math.pow(Math.abs(Math.cos(ang)), 0.72) + Math.pow(Math.abs(Math.sin(ang)), 0.72);
        const rShape = 1.0 / Math.max(0.75, sq * 0.85);
        const pinch = 1.0 - waistPinch * Math.sin(t * Math.PI);
        const scale = (1.0 + (taperTop - 1.0) * t) * pinch * rShape;
        const rot = t * twistRad;
        const lx = Math.cos(ang) * rx * scale;
        const lz = Math.sin(ang) * rz * scale;
        const c = Math.cos(rot);
        const s = Math.sin(rot);
        p.setXYZ(i, lx * c - lz * s, y, lx * s + lz * c);
        u.setXY(i, u.getX(i) * repU, u.getY(i) * repV);
      } else {
        u.setXY(i, 0.5, 0.003);
      }
    }
    g.computeVertexNormals();
    return g;
  };

  /** Curved Sail / Aerodynamic Airfoil Tower (inspired by Burj Al Arab & Alamein Gate Towers) */
  const makeSailTowerGeo = (w: number, d: number, h: number, taperTop = 0.58) => {
    const sh = new THREE.Shape();
    const hw = w * 0.5;
    const hd = d * 0.5;
    sh.moveTo(-hw, 0);
    sh.bezierCurveTo(-hw * 0.45, hd * 1.15, hw * 0.55, hd * 1.05, hw, 0);
    sh.bezierCurveTo(hw * 0.55, -hd * 1.05, -hw * 0.45, -hd * 1.15, -hw, 0);
    const g = new THREE.ExtrudeGeometry(sh, { depth: h, steps: 8, bevelEnabled: false, curveSegments: 10 });
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    const u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const t = y / h;
      const bow = Math.sin(t * Math.PI * 0.85) * (1.0 - t * 0.35);
      const sc = Math.max(taperTop, 0.62 + bow * 0.46 - t * 0.28);
      const px = p.getX(i) * sc + t * (w * 0.14);
      const pz = p.getZ(i) * sc;
      p.setXYZ(i, px, y - h * 0.5, pz);
      const ang = Math.atan2(pz, px);
      u.setXY(i, (ang / (Math.PI * 2) + 0.5) * Math.max(2, Math.round((w + d) / 6.5)), t * Math.max(1, Math.round(h / 19.5)));
    }
    g.computeVertexNormals();
    return g;
  };

  /** Faceted Cut-Diamond Tower with slanted glass crown cut */
  const makeDiamondTowerGeo = (r: number, h: number, slant = 0.28, sides = 10) => {
    const g = new THREE.CylinderGeometry(r * 0.78, r * 1.05, h, sides, 4, false);
    const p = g.attributes.position;
    const u = g.attributes.uv;
    const repU = Math.max(2, Math.round((r * 6.28) / 9.2));
    const repV = Math.max(1, Math.round(h / 19.5));
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const t = (y + h * 0.5) / h;
      const px = p.getX(i);
      const pz = p.getZ(i);
      const topSlice = t > 0.72 ? ((t - 0.72) / 0.28) * (px * slant) : 0;
      p.setY(i, y + topSlice);
      u.setXY(i, u.getX(i) * repU, u.getY(i) * repV);
    }
    g.computeVertexNormals();
    return g;
  };

  const shopGeo = (w: number, d: number) => makeRoundedSlabGeo(w + 0.45, 3.85, d + 0.45, 2.1, 'shop');
  const bGeo = (w: number, h: number, d: number) => makeRoundedSlabGeo(w, h, d, 2.2, 'bldg');
  const cylTowerGeo = (r: number, h: number, segs: number) => {
    const g = new THREE.CylinderGeometry(r, r * 1.04, h, segs, 1);
    const u = g.attributes.uv;
    const tw = Math.max(2, Math.round((r * 6.28) / 13.6));
    const th = Math.max(1, Math.round(h / 20.7));
    for (let i = 0; i < u.count; i++) {
      u.setXY(i, u.getX(i) * tw, u.getY(i) * th);
    }
    return g;
  };

  const sectorBuildings: GeoList[][] = Array.from({ length: TOTAL_SECTORS }, () =>
    buildingMaterials.map(() => [])
  );
  const sectorShops: GeoList[] = Array.from({ length: TOTAL_SECTORS }, () => []);
  const sectorTrim: GeoList[] = Array.from({ length: TOTAL_SECTORS }, () => []);
  const sectorBalcony: GeoList[] = Array.from({ length: TOTAL_SECTORS }, () => []);
  const sectorGlassRail: GeoList[] = Array.from({ length: TOTAL_SECTORS }, () => []);
  const sectorHollowRail: GeoList[] = Array.from({ length: TOTAL_SECTORS }, () => []);
  const sectorCopper: GeoList[] = Array.from({ length: TOTAL_SECTORS }, () => []);
  const sectorGoldLed: GeoList[] = Array.from({ length: TOTAL_SECTORS }, () => []);
  const sectorCyanLed: GeoList[] = Array.from({ length: TOTAL_SECTORS }, () => []);
  const sectorPads: GeoList[] = Array.from({ length: TOTAL_SECTORS }, () => []);
  const beacons: number[] = [];
  const palms: [number, number][] = [];
  const oaks: [number, number][] = [];

  const placedBuildings: { x: number; z: number; r: number }[] = [];
  const canPlaceAt = (bx: number, bz: number, clearR: number) => {
    if (
      bx < WORLD_MIN_X + 140 ||
      bx > WORLD_MAX_X - 140 ||
      bz < WORLD_MIN_Z + 140 ||
      bz > WORLD_MAX_Z - 140
    ) {
      return false;
    }
    if (isWaterAt(bx, bz)) return false;
    const { dist } = getMinRoadDistance(bx, bz);
    if (dist < clearR + 10) return false;
    // Protect Giza Pyramids, Egypt Landmarks
    if (Math.hypot(bx + 1540, bz + 20) < 840) return false;
    if (Math.hypot(bx - 260, bz + 885) < 55) return false; // Cairo Tower
    if (Math.hypot(bx + 1280, bz + 3720) < 62) return false; // Bibliotheca Alexandrina
    if (Math.hypot(bx - 635, bz - 3160) < 92) return false; // Luxor Karnak Temple
    for (const p of placedBuildings) {
      if (Math.hypot(bx - p.x, bz - p.z) < clearR + p.r + 5) return false;
    }
    return true;
  };

  const quarterCtx = {
    rand,
    anisotropy,
    lightweight: lightweightMode,
    track,
    merge: mergeGeos,
    addToSector: (x: number, z: number, obj: THREE.Object3D) => {
      sectorGroups[getSectorFromPos(x, z)].add(freezeStatic(obj));
    },
    addCollider: registerBuildingCollider,
    reserve: (x: number, z: number, r: number) => {
      placedBuildings.push({ x, z, r });
    },
  };
  const quarterNightMats = buildPopularQuarters(quarterCtx);
  buildParkedCars(quarterCtx, getSectorFromPos);

  // ── 5B. Cairo Downtown Showcase Boulevard (x = 160, z = -830 .. -1760) ──
  let monorailTrain: THREE.Group | null = null;
  {
    const blvdMat = track(
      new THREE.MeshStandardMaterial({
        map: sidewalkTex,
        normalMap: roadNormalBase,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.72,
        metalness: 0.05,
      })
    );
    const soilMat = track(new THREE.MeshStandardMaterial({ color: 0x261c14, roughness: 0.96 }));
    const darkBronzeMat = track(
      new THREE.MeshStandardMaterial({ color: 0x1e2126, roughness: 0.32, metalness: 0.82 })
    );

    // Warm Golden Illuminated Luxury Mall Arcade Texture (glows richly even in daylight!)
    const mallWindowTex = track(
      makeCanvasTex(
        1024,
        512,
        (g, w, h) => {
          const bg = g.createLinearGradient(0, 0, 0, h);
          bg.addColorStop(0, '#1e1b18');
          bg.addColorStop(0.25, '#6b4720');
          bg.addColorStop(0.58, '#ffd480');
          bg.addColorStop(0.88, '#ffb649');
          bg.addColorStop(1, '#3a2410');
          g.fillStyle = bg;
          g.fillRect(0, 0, w, h);

          // 8 Illuminated luxury shop bays with recessed glass columns & warm interior ceiling glow
          const bays = 8;
          const bw = w / bays;
          for (let b = 0; b < bays; b++) {
            const x0 = b * bw;
            const grd = g.createRadialGradient(x0 + bw * 0.5, h * 0.58, 8, x0 + bw * 0.5, h * 0.56, bw * 0.65);
            grd.addColorStop(0, 'rgba(255, 248, 224, 0.98)');
            grd.addColorStop(0.5, 'rgba(255, 198, 108, 0.85)');
            grd.addColorStop(1, 'rgba(64, 42, 22, 0.95)');
            g.fillStyle = grd;
            g.fillRect(x0 + 8, 22, bw - 16, h - 44);

            // Interior ceiling warm spots & display silhouettes
            g.fillStyle = 'rgba(255, 252, 236, 0.95)';
            for (let s = 0; s < 3; s++) {
              g.beginPath();
              g.arc(x0 + bw * (0.28 + s * 0.22), 56, 7, 0, Math.PI * 2);
              g.fill();
            }
            // Dark bronze mullion framing
            g.fillStyle = '#17191d';
            g.fillRect(x0, 0, 12, h);
            g.fillRect(x0 + bw - 12, 0, 12, h);
            g.fillRect(x0, h * 0.48 - 7, bw, 14);
          }
          g.fillStyle = '#14161a';
          g.fillRect(0, 0, w, 24);
          g.fillRect(0, h - 18, w, 18);
        },
        { srgb: true, repeatX: 1, repeatY: 1, anisotropy }
      )
    );
    const mallWarmInteriorMat = track(
      new THREE.MeshStandardMaterial({
        map: mallWindowTex,
        emissiveMap: mallWindowTex,
        emissive: 0xffd28a,
        emissiveIntensity: 1.55,
        roughness: 0.14,
        metalness: 0.42,
        envMapIntensity: 2.2,
      })
    );

    const mallSignTex = track(
      makeCanvasTex(
        1024,
        192,
        (g, w, h) => {
          g.fillStyle = '#14171c';
          g.fillRect(0, 0, w, h);
          g.strokeStyle = '#d4af37';
          g.lineWidth = 4;
          g.strokeRect(10, 10, w - 20, h - 20);
          g.fillStyle = '#fff5db';
          g.font = 'bold 78px "Chakra Petch", "Cairo", sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText('FARES GRAND MALL', w * 0.5, h * 0.52);
        },
        { srgb: true, clamp: true, anisotropy }
      )
    );
    const mallSignMat = track(
      new THREE.MeshStandardMaterial({
        map: mallSignTex,
        emissiveMap: mallSignTex,
        emissive: 0xffe4a8,
        emissiveIntensity: 1.25,
        roughness: 0.22,
        metalness: 0.5,
      })
    );

    const tileUvBox = (w: number, h: number, d: number, stepU: number, stepV = 1) => {
      const g = new THREE.BoxGeometry(w, h, d);
      const n = g.attributes.normal;
      const u = g.attributes.uv;
      for (let i = 0; i < u.count; i++) {
        const ax = Math.abs(n.getX(i));
        const ay = Math.abs(n.getY(i));
        if (ax > 0.5) {
          u.setXY(i, u.getX(i) * (d / stepU), u.getY(i) * stepV);
        } else if (ay > 0.5) {
          u.setXY(i, u.getX(i) * (w / stepU), u.getY(i) * (d / stepU));
        } else {
          u.setXY(i, u.getX(i) * (w / stepU), u.getY(i) * stepV);
        }
      }
      return g;
    };

    const blvdCurbGeos: GeoList = [];
    const blvdSwGeos: GeoList = [];
    const blvdPlanterStoneGeos: GeoList = [];
    const blvdSoilGeos: GeoList = [];
    const shrubSpots: [number, number, number][] = [];
    const flowerSpots: [number, number, number][] = [];

    const blvdSegs: [number, number][] = [
      [-954, -826],
      [-1226, -1004],
      [-1352, -1274],
    ];

    for (const [z0, z1] of blvdSegs) {
      const segLen = z1 - z0;
      const zMid = (z0 + z1) * 0.5;
      // 3D Yellow & Black Painted Curbs directly flanking x = 142.78 and x = 177.22
      const curbBox = tileUvBox(0.44, 0.28, segLen, 2.2, 1);
      blvdCurbGeos.push([curbBox, mat4(142.78, 0.14, zMid)]);
      blvdCurbGeos.push([curbBox.clone(), mat4(177.22, 0.14, zMid)]);

      // Wide Tiled Pedestrian Sidewalk Esplanades
      const swG = tileUvBox(18.6, 0.22, segLen, 4.5, 1);
      blvdSwGeos.push([swG, mat4(133.4, 0.08, zMid)]);
      blvdSwGeos.push([swG.clone(), mat4(186.6, 0.08, zMid)]);

      // Roadside Stone Planters & Rich Dark Soil
      const bedLen = Math.max(12, segLen - 8);
      const pStoneG = tileUvBox(2.05, 0.36, bedLen, 4.0, 1);
      const soilG = new THREE.BoxGeometry(1.7, 0.1, bedLen - 0.6);
      blvdPlanterStoneGeos.push([pStoneG, mat4(141.35, 0.22, zMid)]);
      blvdPlanterStoneGeos.push([pStoneG.clone(), mat4(178.65, 0.22, zMid)]);
      blvdSoilGeos.push([soilG, mat4(141.35, 0.38, zMid)]);
      blvdSoilGeos.push([soilG.clone(), mat4(178.65, 0.38, zMid)]);

      // Dense Hedge Bushes & Magenta/Pink/Red Roadside Flowers
      for (let fz = z0 + 4.8; fz <= z1 - 4.8; fz += 1.05) {
        for (const fx of [141.35, 178.65]) {
          shrubSpots.push([fx + (rand() - 0.5) * 0.55, 0.52, fz + (rand() - 0.5) * 0.35]);
          flowerSpots.push([fx + (rand() - 0.5) * 0.72, 0.68 + rand() * 0.18, fz + (rand() - 0.5) * 0.4]);
          flowerSpots.push([fx + (rand() - 0.5) * 0.72, 0.72 + rand() * 0.18, fz + (rand() - 0.5) * 0.4]);
          if (rand() < 0.75) {
            flowerSpots.push([fx + (rand() - 0.5) * 0.75, 0.64 + rand() * 0.18, fz + (rand() - 0.5) * 0.45]);
          }
        }
      }

      // Tall Date Palms flanking both curbs
      for (let pz = z0 + 9; pz <= z1 - 8; pz += 18) {
        palms.push([141.35, pz]);
        palms.push([178.65, pz]);
      }
    }

    // Extra Plaza Palms framing FARES GRAND MALL Esplanade & North Boulevard Extension
    for (const pz of [-1032, -1074, -1115, -1158, -1200]) {
      palms.push([131.5, pz]);
    }
    for (let pz = -1432; pz >= -1730; pz -= 24) {
      palms.push([141.4, pz]);
      palms.push([178.6, pz]);
    }

    const pushStaticBlvd = (list: GeoList, mat: THREE.Material, cast = false) => {
      if (!list.length) return;
      const m = new THREE.Mesh(track(mergeGeos(list)), mat);
      m.castShadow = cast;
      m.receiveShadow = true;
      scene.add(freezeStatic(m));
    };
    pushStaticBlvd(blvdCurbGeos, curbPaintedMat, true);
    pushStaticBlvd(blvdSwGeos, blvdMat, false);
    pushStaticBlvd(blvdPlanterStoneGeos, curbConcreteMat, true);
    pushStaticBlvd(blvdSoilGeos, soilMat, false);

    // Instanced Hedges (1 draw call)
    if (shrubSpots.length) {
      const bushGeo = track(
        mergeGeos([
          [new THREE.IcosahedronGeometry(0.56, 1), mat4(0, 0, 0, 0, 0, 0, 1.15, 0.72, 1.1)],
          [new THREE.IcosahedronGeometry(0.42, 1), mat4(0.32, 0.08, 0.22, 0, 0.6, 0, 1.0, 0.78, 1.0)],
          [new THREE.IcosahedronGeometry(0.42, 1), mat4(-0.3, 0.06, -0.24, 0, 1.2, 0, 1.0, 0.75, 1.0)],
        ])
      );
      const bushMat = track(new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.02 }));
      const bushInst = new THREE.InstancedMesh(bushGeo, bushMat, shrubSpots.length);
      const tmp = new THREE.Object3D();
      const tint = new THREE.Color();
      shrubSpots.forEach(([sx, sy, sz], i) => {
        const sc = 0.82 + rand() * 0.42;
        tmp.position.set(sx, sy, sz);
        tmp.rotation.set(0, rand() * Math.PI * 2, 0);
        tmp.scale.set(sc, sc * (0.85 + rand() * 0.3), sc);
        tmp.updateMatrix();
        bushInst.setMatrixAt(i, tmp.matrix);
        tint.setHSL(0.28 + rand() * 0.07, 0.56 + rand() * 0.2, 0.24 + rand() * 0.14);
        bushInst.setColorAt(i, tint);
      });
      bushInst.instanceMatrix.needsUpdate = true;
      if (bushInst.instanceColor) bushInst.instanceColor.needsUpdate = true;
      bushInst.castShadow = false;
      bushInst.receiveShadow = true;
      scene.add(freezeStatic(bushInst));
    }

    // Instanced Vivid Pink/Magenta/Crimson Flowers (1 draw call)
    if (flowerSpots.length) {
      const flGeo = track(new THREE.DodecahedronGeometry(0.19, 0));
      const flMat = track(new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.04 }));
      const flInst = new THREE.InstancedMesh(flGeo, flMat, flowerSpots.length);
      const tmp = new THREE.Object3D();
      const flTint = new THREE.Color();
      const flowerColors = [0xec4899, 0xf43f5e, 0xdb2777, 0xe11d48, 0xfb7185, 0xc026d3];
      flowerSpots.forEach(([fx, fy, fz], i) => {
        const sc = 0.72 + rand() * 0.68;
        tmp.position.set(fx, fy, fz);
        tmp.rotation.set(rand() * 2, rand() * 3, rand() * 2);
        tmp.scale.set(sc * 1.15, sc * 0.78, sc * 1.15);
        tmp.updateMatrix();
        flInst.setMatrixAt(i, tmp.matrix);
        flTint.setHex(flowerColors[i % flowerColors.length]);
        flInst.setColorAt(i, flTint);
      });
      flInst.instanceMatrix.needsUpdate = true;
      if (flInst.instanceColor) flInst.instanceColor.needsUpdate = true;
      scene.add(freezeStatic(flInst));
    }

    // Left Side Fore-Gallery ("South Boutique Plaza" clear of Tahrir Obelisk at 90,-930)
    {
      const sbX = 115;
      const sbZ = -898;
      const sbW = 18;
      const sbD = 84;
      const sbGrp = new THREE.Group();
      const shell = new THREE.Mesh(track(new THREE.BoxGeometry(sbW, 15.5, sbD)), buildingMaterials[0]);
      shell.position.set(sbX, 7.75, sbZ);
      shell.castShadow = shell.receiveShadow = true;
      sbGrp.add(shell);

      const retailStrip = new THREE.Mesh(track(new THREE.BoxGeometry(0.6, 11.2, sbD - 4)), mallWarmInteriorMat);
      retailStrip.position.set(sbX + sbW * 0.5 + 0.15, 5.8, sbZ);
      sbGrp.add(retailStrip);

      const upperGlass = new THREE.Mesh(track(new THREE.BoxGeometry(0.65, 3.8, sbD - 2)), archGlassMat);
      upperGlass.position.set(sbX + sbW * 0.5 + 0.25, 13.4, sbZ);
      sbGrp.add(upperGlass);

      const canopy = new THREE.Mesh(track(new THREE.BoxGeometry(3.2, 0.55, sbD - 2)), darkBronzeMat);
      canopy.position.set(sbX + sbW * 0.5 + 1.5, 11.3, sbZ);
      sbGrp.add(canopy);

      scene.add(freezeStatic(sbGrp));
      registerBuildingCollider(sbX, sbZ, sbW * 0.5, sbD * 0.5, 16);
      placedBuildings.push({ x: sbX, z: sbZ, r: 46 });
    }

    // Left Side Flagship Luxury Mall ("FARES GRAND MALL", z = -1214 .. -1016)
    {
      const mx = 109;
      const mz = -1115;
      const mw = 30;
      const md = 198;
      const mallGrp = new THREE.Group();

      // Main Luxury Sandstone & Curtain-Glass Podium
      const podium = new THREE.Mesh(track(new THREE.BoxGeometry(mw, 19.5, md)), buildingMaterials[0]);
      podium.position.set(mx, 9.75, mz);
      podium.castShadow = podium.receiveShadow = true;
      mallGrp.add(podium);

      // Warm Golden Double-Height Illuminated Shopfronts Facing Boulevard (+X)
      const retailFacade = new THREE.Mesh(track(new THREE.PlaneGeometry(md - 6, 13.4)), mallWarmInteriorMat);
      retailFacade.rotation.y = Math.PI / 2;
      retailFacade.position.set(mx + mw * 0.5 + 0.18, 6.8, mz);
      mallGrp.add(retailFacade);

      // 3rd Floor Reflective Curtain-Wall Clerestory + Parapet Fascia
      const upperCurtain = new THREE.Mesh(track(new THREE.BoxGeometry(0.7, 5.2, md - 2)), archGlassMat);
      upperCurtain.position.set(mx + mw * 0.5 + 0.25, 16.4, mz);
      mallGrp.add(upperCurtain);

      // Architectural Dark Bronze Mullion Columns + Grand Cantilever Entrance Canopy
      const mullionParts: GeoList = [
        [new THREE.BoxGeometry(3.8, 0.75, md), mat4(mx + mw * 0.5 + 1.8, 13.7, mz)],
        [new THREE.BoxGeometry(4.2, 0.85, md + 1), mat4(mx + mw * 0.5 + 1.9, 19.3, mz)],
        [new THREE.BoxGeometry(5.6, 0.9, 44), mat4(mx + mw * 0.5 + 2.7, 13.8, mz + 16)],
      ];
      for (let dz = -md * 0.5 + 6; dz <= md * 0.5 - 6; dz += 12) {
        mullionParts.push([new THREE.BoxGeometry(0.95, 19.5, 0.95), mat4(mx + mw * 0.5 + 0.45, 9.75, mz + dz)]);
      }
      const mMesh = new THREE.Mesh(track(mergeGeos(mullionParts)), darkBronzeMat);
      mMesh.castShadow = mMesh.receiveShadow = true;
      mallGrp.add(mMesh);

      // Warm Canopy Soffit Glow
      const canopyGlow = new THREE.Mesh(track(new THREE.PlaneGeometry(42, 4.8)), archGoldLedMat);
      canopyGlow.rotation.x = Math.PI / 2;
      canopyGlow.rotation.z = Math.PI / 2;
      canopyGlow.position.set(mx + mw * 0.5 + 2.6, 13.32, mz + 16);
      mallGrp.add(canopyGlow);

      // Crisp Glowing Architectural Sign ("FARES GRAND MALL") facing both East & South-East
      const signBoard = new THREE.Mesh(track(new THREE.BoxGeometry(0.55, 4.4, 28)), mallSignMat);
      signBoard.position.set(mx + mw * 0.5 + 3.9, 16.6, mz + 16);
      mallGrp.add(signBoard);

      // Upper Luxury Hotel & Glass Atrium Towers rising above the Mall roof
      const t1 = new THREE.Mesh(track(makeRoundedSlabGeo(22, 48, 36, 2.5, 'bldg')), buildingMaterials[2]);
      t1.position.set(mx - 4, 19.5 + 24, mz - 42);
      t1.castShadow = t1.receiveShadow = true;
      const t2 = new THREE.Mesh(track(makeRoundedSlabGeo(22, 62, 34, 2.5, 'bldg')), buildingMaterials[4]);
      t2.position.set(mx - 4, 19.5 + 31, mz + 38);
      t2.castShadow = t2.receiveShadow = true;
      mallGrp.add(t1, t2);

      scene.add(freezeStatic(mallGrp));
      registerBuildingCollider(mx, mz, mw * 0.5, md * 0.5, 48);
      placedBuildings.push({ x: mx, z: mz, r: 106 });
    }

    // Showcase Sleek Curtain-Glass Skyscrapers Framing the Boulevard & Skyline Canyon
    const showcaseTowers: { x: number; z: number; w: number; d: number; h: number; matIdx: number; crown?: boolean }[] = [
      // Right side Seg B & C (clear of Cairo Tower at 260,-885)
      { x: 208, z: -1052, w: 22, d: 38, h: 72, matIdx: 2, crown: true },
      { x: 210, z: -1152, w: 24, d: 44, h: 98, matIdx: 5, crown: true },
      { x: 207, z: -1312, w: 22, d: 34, h: 64, matIdx: 4, crown: true },
      // North of Ring Flyover (z = -1450..-1750) flanking boulevard ahead
      { x: 118, z: -1472, w: 24, d: 34, h: 108, matIdx: 2, crown: true },
      { x: 204, z: -1468, w: 24, d: 36, h: 116, matIdx: 5, crown: true },
      { x: 116, z: -1588, w: 26, d: 38, h: 134, matIdx: 4, crown: true },
      { x: 206, z: -1584, w: 22, d: 32, h: 92, matIdx: 2, crown: true },
      { x: 120, z: -1705, w: 24, d: 34, h: 104, matIdx: 5, crown: true },
    ];
    for (const st of showcaseTowers) {
      const shGrp = new THREE.Group();
      const baseH = st.h * 0.72;
      const topH = st.h * 0.28;
      const mainBody = new THREE.Mesh(track(makeRoundedSlabGeo(st.w, baseH, st.d, 2.4, 'bldg')), buildingMaterials[st.matIdx]);
      mainBody.position.set(st.x, baseH * 0.5, st.z);
      mainBody.castShadow = mainBody.receiveShadow = true;
      shGrp.add(mainBody);

      const upperBody = new THREE.Mesh(
        track(makeRoundedSlabGeo(st.w * 0.78, topH, st.d * 0.78, 2.0, 'bldg')),
        archGlassMat
      );
      upperBody.position.set(st.x, baseH + topH * 0.5, st.z);
      upperBody.castShadow = upperBody.receiveShadow = true;
      shGrp.add(upperBody);

      // Ground double-height illuminated lobby glass + bronze mullions
      const lobby = new THREE.Mesh(track(new THREE.BoxGeometry(st.w + 0.5, 9.5, st.d + 0.5)), mallWarmInteriorMat);
      lobby.position.set(st.x, 4.75, st.z);
      shGrp.add(lobby);

      if (st.crown) {
        const crownLed = new THREE.Mesh(
          track(makeHollowRectGeo(st.w * 0.8 + 0.6, st.d * 0.8 + 0.6, 0.55, 0.65, 2.0)),
          archCyanLedMat
        );
        crownLed.position.set(st.x, st.h + 0.35, st.z);
        shGrp.add(crownLed);
      }
      scene.add(freezeStatic(shGrp));
      registerBuildingCollider(st.x, st.z, st.w * 0.5, st.d * 0.5, st.h);
      placedBuildings.push({ x: st.x, z: st.z, r: Math.hypot(st.w, st.d) * 0.6 });
    }

    // Iconic Skyline Mega-Spire Tower straight ahead on horizon (234, -1730)
    {
      const sx = 234;
      const sz = -1730;
      const spireGrp = new THREE.Group();
      const tierSpecs: [number, number, number][] = [
        [21, 56, 28],
        [16.5, 52, 82],
        [12.5, 48, 132],
        [8.8, 44, 178],
        [5.4, 38, 219],
        [2.6, 28, 252],
      ];
      tierSpecs.forEach(([rad, th, cy], idx) => {
        const tier = new THREE.Mesh(
          track(new THREE.CylinderGeometry(rad * 0.86, rad, th, 6, 1)),
          idx % 2 === 0 ? buildingMaterials[5] : archGlassMat
        );
        tier.position.set(sx, cy, sz);
        tier.rotation.y = idx * 0.22;
        tier.castShadow = tier.receiveShadow = true;
        spireGrp.add(tier);
      });
      const needle = new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 1.5, 46, 8)), archGlassMat);
      needle.position.set(sx, 288, sz);
      spireGrp.add(needle);
      beacons.push(sx, 312, sz);
      scene.add(freezeStatic(spireGrp));
      registerBuildingCollider(sx, sz, 22, 22, 310);
      placedBuildings.push({ x: sx, z: sz, r: 34 });
    }

    // Elevated Concrete Monorail Viaduct & Sleek Animated Train crossing ahead at z = -1408
    {
      const mz = -1408;
      const deckY = 10.6;
      const beam = new THREE.Mesh(track(new THREE.BoxGeometry(820, 1.45, 4.2)), curbConcreteMat);
      beam.position.set(160, deckY, mz);
      beam.castShadow = beam.receiveShadow = true;
      scene.add(freezeStatic(beam));

      const pierGeos: GeoList = [];
      for (let px = -140; px <= 460; px += 48) {
        if (Math.abs(px - 160) < 28) continue;
        pierGeos.push([new THREE.CylinderGeometry(0.95, 1.15, deckY - 0.6, 10), mat4(px, (deckY - 0.6) * 0.5, mz)]);
        pierGeos.push([new THREE.BoxGeometry(3.2, 1.0, 5.2), mat4(px, deckY - 1.1, mz)]);
      }
      if (pierGeos.length) {
        const pm = new THREE.Mesh(track(mergeGeos(pierGeos)), curbConcreteMat);
        pm.castShadow = pm.receiveShadow = true;
        scene.add(freezeStatic(pm));
      }

      // 3-Car Aerodynamic Cairo Monorail Train
      const tGrp = new THREE.Group();
      const bodyMat = track(
        new THREE.MeshPhysicalMaterial({ color: 0xeef4fa, roughness: 0.22, metalness: 0.45, clearcoat: 0.85 })
      );
      const stripeMat = track(
        new THREE.MeshStandardMaterial({ color: 0x0284c7, emissive: 0x0ea5e9, emissiveIntensity: 0.65, roughness: 0.3 })
      );
      for (const ox of [-18, 0, 18]) {
        const carShell = new THREE.Mesh(track(new THREE.BoxGeometry(16.8, 3.1, 3.2)), bodyMat);
        carShell.position.set(ox, deckY + 2.25, mz);
        const winBand = new THREE.Mesh(track(new THREE.BoxGeometry(15.4, 1.15, 3.28)), archGlassMat);
        winBand.position.set(ox, deckY + 2.55, mz);
        const accentLine = new THREE.Mesh(track(new THREE.BoxGeometry(16.9, 0.36, 3.3)), stripeMat);
        accentLine.position.set(ox, deckY + 1.55, mz);
        tGrp.add(carShell, winBand, accentLine);
      }
      scene.add(tGrp);
      monorailTrain = tGrp;
    }
  }

  for (const gov of EGYPT_GOVERNORATES) {
    let placed = 0;
    let attempts = 0;
    const secIdx = getSectorFromPos(gov.x, gov.z);
    const targetBlocks = Math.ceil(gov.blocks * (lightweightMode ? 0.8 : 1.4));
    while (placed < targetBlocks && attempts < gov.blocks * 24) {
      attempts++;
      const ang = rand() * Math.PI * 2;
      const rad = 44 + rand() * (gov.radius - 48);
      const bx = gov.x + Math.cos(ang) * rad;
      const bz = gov.z + Math.sin(ang) * rad;
      const w = 13 + rand() * (gov.hubKind === 'capital' ? 11.5 : 8.5);
      const d = 13 + rand() * (gov.hubKind === 'capital' ? 11.5 : 8.5);
      const clearR = Math.hypot(w, d) * 0.58;
      if (!canPlaceAt(bx, bz, clearR)) continue;

      placed++;
      placedBuildings.push({ x: bx, z: bz, r: clearR });
      const h = 16 + Math.pow(rand(), 1.28) * (gov.maxHeight * 0.88 - 16);
      const v = gov.paletteIndices[Math.floor(rand() * gov.paletteIndices.length)];
      const archShape = rand();
      const rotY = rand() * Math.PI * 2; // Organic urban rotation breaks rigid grid!
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);
      const lp = (ox: number, oy: number, oz: number, rx = 0, ry = 0, rz = 0) =>
        mat4(bx + ox * cosR + oz * sinR, oy, bz - ox * sinR + oz * cosR, rx, rotY + ry, rz);

      const useCyan = placed % 2 === 0;
      const ledBucket = useCyan ? sectorCyanLed[secIdx] : sectorGoldLed[secIdx];

      // Sculpted rounded sidewalk plaza plinth under every building
      sectorPads[secIdx].push([makeRoundedSlabGeo(w + 5.8, 0.24, d + 5.8, 3.2), lp(0, 0.12, 0)]);

      if (placed % 9 === 4) {
        // NEIGHBOURHOOD MOSQUE: prayer hall, green-trimmed dome, two minarets
        const hall = 9;
        sectorBuildings[secIdx][3].push([new THREE.BoxGeometry(w, hall, d), lp(0, 0.24 + hall * 0.5, 0)]);
        sectorTrim[secIdx].push([makeHollowRectGeo(w + 0.5, d + 0.5, 0.4, 0.7, 0.4), lp(0, 0.24 + hall + 0.35, 0)]);
        const domeR = Math.min(w, d) * 0.32;
        sectorBalcony[secIdx].push([new THREE.CylinderGeometry(domeR, domeR, 2, 16), lp(0, 0.24 + hall + 1, 0)]);
        sectorCopper[secIdx].push([new THREE.SphereGeometry(domeR, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), lp(0, 0.24 + hall + 2, 0)]);
        sectorGoldLed[secIdx].push([new THREE.ConeGeometry(0.22, 1.8, 6), lp(0, 0.24 + hall + 2.6 + domeR, 0)]);
        for (const mx of [-w * 0.44, w * 0.44]) {
          sectorBalcony[secIdx].push([new THREE.CylinderGeometry(0.75, 0.95, 24, 8), lp(mx, 12.24, d * 0.42)]);
          sectorTrim[secIdx].push([new THREE.CylinderGeometry(1.5, 1.0, 0.7, 8), lp(mx, 18.2, d * 0.42)]);
          sectorBalcony[secIdx].push([new THREE.CylinderGeometry(0.5, 0.6, 5, 8), lp(mx, 26.74, d * 0.42)]);
          sectorCopper[secIdx].push([new THREE.ConeGeometry(0.8, 3, 8), lp(mx, 30.74, d * 0.42)]);
          sectorCyanLed[secIdx].push([new THREE.TorusGeometry(1.45, 0.1, 6, 16).rotateX(Math.PI / 2), lp(mx, 18.65, d * 0.42)]);
        }
      } else if (placed % 3 === 1) {
        // EGYPTIAN APARTMENT BLOCK (عمارة سكنية): balconies, roof rooms and water tanks
        const floors = 5 + Math.floor(rand() * 7);
        const bh = floors * 3.2;
        const facade = [0, 1, 3, 6][Math.floor(rand() * 4)];
        sectorBuildings[secIdx][facade].push([new THREE.BoxGeometry(w, bh, d), lp(0, 0.24 + bh * 0.5, 0)]);
        for (let f = 1; f < floors; f++) {
          const bx0 = f % 2 === 0 ? -w * 0.24 : w * 0.24;
          for (const side of [-1, 1]) {
            sectorBalcony[secIdx].push([new THREE.BoxGeometry(w * 0.42, 0.18, 1.3), lp(bx0, 0.24 + f * 3.2, side * (d * 0.5 + 0.6))]);
            sectorTrim[secIdx].push([new THREE.BoxGeometry(w * 0.42, 0.9, 0.08), lp(bx0, 0.24 + f * 3.2 + 0.54, side * (d * 0.5 + 1.2))]);
          }
        }
        sectorBalcony[secIdx].push([makeHollowRectGeo(w + 0.3, d + 0.3, 0.3, 0.9, 0.1), lp(0, 0.24 + bh + 0.45, 0)]);
        sectorBalcony[secIdx].push([new THREE.BoxGeometry(w * 0.4, 2.6, d * 0.35), lp(-w * 0.2, 0.24 + bh + 1.3, -d * 0.2)]);
        for (let k = 0; k < 2; k++) {
          sectorTrim[secIdx].push([new THREE.CylinderGeometry(0.75, 0.75, 1.5, 10), lp(w * 0.18 + k * 1.7, 0.24 + bh + 0.75, d * 0.22)]);
        }
      } else if (h > 44 && archShape < 0.19) {
        // 1. PARAMETRIC TWISTED RIBBON SKYSCRAPER (Twisted superellipse + helical floor rings + crown halo)
        const rx = w * 0.48;
        const rz = d * 0.42;
        const twist = (placed % 2 === 0 ? 1 : -1) * (0.95 + rand() * 0.45);
        const glassIdx = v % 2 === 0 ? 2 : 5;
        sectorBuildings[secIdx][glassIdx].push([makeTwistedTowerGeo(rx, rz, h, twist, 0.72, 0.12, 18, 12), lp(0, 0.24 + h * 0.5, 0)]);
        // Stepped rounded podium + hollow terrace glass balustrade
        sectorBalcony[secIdx].push([makeRoundedSlabGeo(w * 1.08, 4.6, d * 1.08, 3.4), lp(0, 0.24 + 2.3, 0)]);
        sectorHollowRail[secIdx].push([makeHollowRectGeo(w * 1.1, d * 1.1, 0.14, 0.9, 3.4), lp(0, 0.24 + 5.05, 0)]);
        sectorTrim[secIdx].push([makeHollowRectGeo(w * 1.11, d * 1.11, 0.18, 0.08, 3.4), lp(0, 0.24 + 5.52, 0)]);
        // Sculpted projecting helical rings rising up the twisted facade
        for (let f = 0.22; f <= 0.94; f += 0.18) {
          const rSc = (1.0 - 0.28 * f) * (1.0 - 0.12 * Math.sin(f * Math.PI));
          sectorBalcony[secIdx].push([
            makeRoundedSlabGeo(rx * 2.18 * rSc, 0.46, rz * 2.18 * rSc, 2.4 * rSc),
            lp(0, 0.24 + h * f, 0, 0, f * twist, 0),
          ]);
        }
        // Glowing sky-crown LED ring + tapered spire
        ledBucket.push([
          zeroUv(new THREE.TorusGeometry(Math.min(rx, rz) * 0.78, 0.32, 8, 22).rotateX(Math.PI / 2)),
          lp(0, 0.24 + h + 0.6, 0),
        ]);
        sectorTrim[secIdx].push([zeroUv(new THREE.CylinderGeometry(0.18, rx * 0.35, 11.5, 10)), lp(0, 0.24 + h + 5.8, 0)]);
      } else if (h > 36 && archShape < 0.36) {
        // 2. CURVED SAIL / YACHT AERODYNAMIC GLASS TOWER (Burj Al Arab / Alamein silhouette)
        const glassIdx = v % 2 === 0 ? 5 : 2;
        sectorBuildings[secIdx][glassIdx].push([makeSailTowerGeo(w * 1.02, d * 0.68, h, 0.56), lp(0, 0.24 + h * 0.5, 0)]);
        // Sweeping exterior white limestone structural sail fin & spine
        for (const frac of [0.25, 0.48, 0.70, 0.88]) {
          sectorBalcony[secIdx].push([
            zeroUv(new THREE.CylinderGeometry(w * 0.46 * (1 - frac * 0.32), w * 0.48 * (1 - frac * 0.32), 0.55, 16).scale(1.18, 1, 0.68)),
            lp(frac * w * 0.12, 0.24 + h * frac, 0),
          ]);
        }
        // Dramatic diagonal external steel spine arch rising above roof
        sectorBalcony[secIdx].push([
          zeroUv(new THREE.CylinderGeometry(0.32, 0.92, h * 1.12, 10)),
          lp(-w * 0.36, 0.24 + h * 0.56, 0, 0, 0, -0.14),
        ]);
        ledBucket.push([
          zeroUv(new THREE.CylinderGeometry(0.14, 0.22, h * 1.05, 8)),
          lp(-w * 0.40, 0.24 + h * 0.54, 0, 0, 0, -0.14),
        ]);
        // Cantilevered rooftop circular sky-deck pod
        sectorGlassRail[secIdx].push([zeroUv(new THREE.CylinderGeometry(3.8, 2.2, 2.4, 16)), lp(w * 0.18, 0.24 + h * 0.92, 0)]);
        ledBucket.push([zeroUv(new THREE.TorusGeometry(3.85, 0.22, 6, 20).rotateX(Math.PI / 2)), lp(w * 0.18, 0.24 + h * 0.95, 0)]);
      } else if (h > 42 && archShape < 0.52) {
        // 3. TWIN-TOWER SKY-PLAZA WITH REAL 3D ENCLOSED GLASS SKYBRIDGE
        const tW = w * 0.42;
        const tD = d * 0.66;
        const glassIdx = v % 2 === 0 ? 4 : 2;
        const sep = w * 0.34;
        for (const sgn of [-1, 1]) {
          const th = sgn < 0 ? h : h * 0.88;
          sectorBuildings[secIdx][glassIdx].push([makeDiamondTowerGeo(tW * 0.72, th, sgn * 0.22, 10), lp(sgn * sep, 0.24 + th * 0.5, 0)]);
          // Glowing roof halo on each tower crown
          ledBucket.push([zeroUv(new THREE.TorusGeometry(tW * 0.58, 0.24, 6, 16).rotateX(Math.PI / 2)), lp(sgn * sep, 0.24 + th + 0.3, 0)]);
          sectorTrim[secIdx].push([zeroUv(new THREE.CylinderGeometry(0.10, 0.28, 9.0, 8)), lp(sgn * sep, 0.24 + th + 4.6, 0)]);
        }
        // Real 3D enclosed glass skybridge linking the twin towers high above the street!
        const brY = 0.24 + h * 0.62;
        sectorGlassRail[secIdx].push([makeRoundedSlabGeo(sep * 2.1, 3.2, tD * 0.62, 1.1), lp(0, brY, 0)]);
        sectorBalcony[secIdx].push([makeRoundedSlabGeo(sep * 2.15, 0.42, tD * 0.68, 1.1), lp(0, brY - 1.75, 0)]);
        sectorBalcony[secIdx].push([makeRoundedSlabGeo(sep * 2.15, 0.42, tD * 0.68, 1.1), lp(0, brY + 1.75, 0)]);
        ledBucket.push([zeroUv(new THREE.BoxGeometry(sep * 1.9, 0.22, tD * 0.66)), lp(0, brY - 1.98, 0)]);
        // Stepped shared podium plaza connecting bases
        sectorBalcony[secIdx].push([makeRoundedSlabGeo(w * 1.06, 4.2, d * 0.92, 2.8), lp(0, 0.24 + 2.1, 0)]);
      } else if (archShape < 0.70) {
        // 4. ORGANIC WAVY TERRACED BALCONY HIGH-RISE (Real 3D cantilevered balcony slabs + transparent hollow glass railings!)
        const tiers = Math.min(7, Math.max(3, Math.floor(h / 4.8)));
        const tierH = h / tiers;
        const coreMatIdx = v === 6 ? 2 : v;
        for (let ti = 0; ti < tiers; ti++) {
          const frac = ti / tiers;
          const wave = Math.sin(ti * 1.35) * 1.25;
          const tw = Math.max(8, w * (1.0 - frac * 0.16) + wave * 0.55);
          const td = Math.max(8, d * (1.0 - frac * 0.16) - wave * 0.4);
          const yBot = 0.24 + ti * tierH;
          // Recessed building core
          sectorBuildings[secIdx][coreMatIdx].push([bGeo(tw * 0.84, tierH, td * 0.84), lp(wave * 0.35, yBot + tierH * 0.5, 0)]);
          // REAL 3D cantilevered concrete balcony floor slab jutting outside the facade
          sectorBalcony[secIdx].push([makeRoundedSlabGeo(tw + 2.1, 0.38, td + 2.1, 2.8), lp(wave * 0.35, yBot + 0.19, 0)]);
          // GENUINE HOLLOW see-through glass balustrade + slim metallic handrail!
          sectorHollowRail[secIdx].push([makeHollowRectGeo(tw + 2.0, td + 2.0, 0.12, 0.88, 2.75), lp(wave * 0.35, yBot + 0.82, 0)]);
          sectorTrim[secIdx].push([makeHollowRectGeo(tw + 2.02, td + 2.02, 0.16, 0.08, 2.75), lp(wave * 0.35, yBot + 1.28, 0)]);
        }
        // Sculpted overhanging roof canopy terrace + hollow rooftop parapet + mechanical penthouse
        sectorBalcony[secIdx].push([makeRoundedSlabGeo(w * 0.92 + 2.4, 0.52, d * 0.92 + 2.4, 3.2), lp(0, 0.24 + h + 0.26, 0)]);
        sectorBalcony[secIdx].push([makeHollowRectGeo(w * 0.92 + 2.3, d * 0.92 + 2.3, 0.36, 0.85, 3.1), lp(0, 0.24 + h + 0.94, 0)]);
        sectorTrim[secIdx].push([makeRoundedSlabGeo(w * 0.42, 2.4, d * 0.42, 1.4), lp(0, 0.24 + h + 1.65, 0)]);
        ledBucket.push([zeroUv(new THREE.BoxGeometry(w * 0.62, 0.18, d * 0.62)), lp(0, 0.24 + h + 0.58, 0)]);
      } else if (archShape < 0.86) {
        // 5. KHEDIVIAL / CLASSIC CAIRO CORNER PALACE (Octagonal stone facade, hollow balustrades, pilasters, copper dome!)
        const stoneIdx = v === 2 || v === 4 || v === 5 ? 0 : v;
        const rBase = Math.min(w, d) * 0.58;
        sectorBuildings[secIdx][stoneIdx].push([cylTowerGeo(rBase, h, 8), lp(0, 0.24 + h * 0.5, 0, 0, Math.PI / 8, 0)]);
        // Projecting classical stone cornices + genuinely open octagonal balcony balustrades!
        for (const frac of [0.28, 0.52, 0.76, 1.0]) {
          const rDeck = Math.min(w, d) * 0.63;
          sectorBalcony[secIdx].push([
            zeroUv(new THREE.CylinderGeometry(rDeck, rDeck * 0.98, frac === 1.0 ? 0.85 : 0.42, 8)),
            lp(0, 0.24 + h * frac, 0, 0, Math.PI / 8, 0),
          ]);
          if (frac < 1.0) {
            sectorHollowRail[secIdx].push([
              makeHollowOctagonRingGeo(rDeck * 0.98, 0.14, 0.82),
              lp(0, 0.24 + h * frac + 0.62, 0, 0, Math.PI / 8, 0),
            ]);
            sectorTrim[secIdx].push([
              makeHollowOctagonRingGeo(rDeck * 0.99, 0.18, 0.08),
              lp(0, 0.24 + h * frac + 1.05, 0, 0, Math.PI / 8, 0),
            ]);
          } else {
            // Classical stone roof parapet ring
            sectorBalcony[secIdx].push([
              makeHollowOctagonRingGeo(rDeck * 0.98, 0.34, 0.9),
              lp(0, 0.24 + h + 0.85, 0, 0, Math.PI / 8, 0),
            ]);
          }
        }
        // Sculpted ribbed copper-green Cairo Khedivial dome crown + drum & golden finial!
        const domeR = Math.min(w, d) * 0.34;
        sectorBalcony[secIdx].push([zeroUv(new THREE.CylinderGeometry(domeR * 1.06, domeR * 1.12, 2.2, 12)), lp(0, 0.24 + h + 1.4, 0)]);
        sectorCopper[secIdx].push([
          zeroUv(new THREE.SphereGeometry(domeR, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55)),
          lp(0, 0.24 + h + 2.3, 0),
        ]);
        sectorGoldLed[secIdx].push([zeroUv(new THREE.ConeGeometry(0.32, 3.2, 8)), lp(0, 0.24 + h + 2.3 + domeR + 1.4, 0)]);
        // 8 classical corner pilasters + capitals
        for (let pi = 0; pi < 8; pi++) {
          const pa = (pi / 8) * Math.PI * 2 + Math.PI / 8;
          const rp = rBase;
          sectorBalcony[secIdx].push([
            zeroUv(new THREE.CylinderGeometry(0.32, 0.38, h, 8)),
            lp(Math.cos(pa) * rp, 0.24 + h * 0.5, Math.sin(pa) * rp),
          ]);
        }
      } else {
        // 6. STEPPED MODERN CORPORATE / RESIDENTIAL TOWER (3D Brise-Soleil Fins, Setback Crown, Parapet & Rooftop HVAC/Helipad!)
        const bodyMatIdx = v === 6 ? 0 : v;
        const mainH = h > 28 ? h * 0.72 : h;
        const topH = h > 28 ? h * 0.28 : 0;
        sectorBuildings[secIdx][bodyMatIdx].push([bGeo(w, mainH, d), lp(0, 0.24 + mainH * 0.5, 0)]);
        // 3D Vertical Architectural Brise-Soleil Sun-Breaker Fins along main facades!
        const finCountX = Math.max(2, Math.floor(w / 4.2));
        for (let fi = 0; fi < finCountX; fi++) {
          const fx = -w * 0.42 + (fi / Math.max(1, finCountX - 1)) * (w * 0.84);
          sectorTrim[secIdx].push([
            zeroUv(new THREE.BoxGeometry(0.24, mainH * 0.94, 0.58)),
            lp(fx, 0.24 + mainH * 0.5, d * 0.5 + 0.22),
          ]);
          sectorTrim[secIdx].push([
            zeroUv(new THREE.BoxGeometry(0.24, mainH * 0.94, 0.58)),
            lp(fx, 0.24 + mainH * 0.5, -d * 0.5 - 0.22),
          ]);
        }
        // Side corner architectural stone pilasters
        for (const sx of [-w * 0.48, w * 0.48]) {
          for (const sz of [-d * 0.48, d * 0.48]) {
            sectorBalcony[secIdx].push([
              zeroUv(new THREE.BoxGeometry(0.85, mainH + 0.4, 0.85)),
              lp(sx, 0.24 + mainH * 0.5, sz),
            ]);
          }
        }
        if (topH > 0) {
          // Setback upper terrace slab + hollow glass balustrade + upper penthouse volume
          sectorBalcony[secIdx].push([makeRoundedSlabGeo(w + 1.0, 0.44, d + 1.0, 2.4), lp(0, 0.24 + mainH + 0.2, 0)]);
          sectorHollowRail[secIdx].push([makeHollowRectGeo(w + 0.85, d + 0.85, 0.12, 0.88, 2.3), lp(0, 0.24 + mainH + 0.85, 0)]);
          sectorBuildings[secIdx][bodyMatIdx].push([bGeo(w * 0.74, topH, d * 0.74), lp(0, 0.24 + mainH + topH * 0.5, 0)]);
        }
        const roofW = topH > 0 ? w * 0.74 : w;
        const roofD = topH > 0 ? d * 0.74 : d;
        const roofY = 0.24 + h;
        // Hollow rooftop parapet wall + mechanical penthouse + chiller boxes + rooftop helipad on tall towers
        sectorBalcony[secIdx].push([makeHollowRectGeo(roofW + 0.4, roofD + 0.4, 0.34, 0.95, 2.0), lp(0, roofY + 0.47, 0)]);
        sectorTrim[secIdx].push([makeRoundedSlabGeo(roofW * 0.38, 2.1, roofD * 0.32, 0.8), lp(-roofW * 0.16, roofY + 1.05, -roofD * 0.16)]);
        sectorTrim[secIdx].push([zeroUv(new THREE.BoxGeometry(1.6, 1.1, 1.2)), lp(roofW * 0.22, roofY + 0.55, -roofD * 0.2)]);
        if (h > 38) {
          const padR = Math.min(roofW, roofD) * 0.26;
          sectorTrim[secIdx].push([zeroUv(new THREE.CylinderGeometry(padR, padR, 0.18, 16)), lp(roofW * 0.14, roofY + 0.09, roofD * 0.14)]);
          ledBucket.push([zeroUv(new THREE.TorusGeometry(padR * 0.88, 0.14, 6, 20).rotateX(Math.PI / 2)), lp(roofW * 0.14, roofY + 0.22, roofD * 0.14)]);
        }
      }

      // Ground-floor storefront arcade + architectural limestone pillars + overhanging entrance canopy
      sectorShops[secIdx].push([shopGeo(w * 0.96, d * 0.96), lp(0, 0.24 + 1.92, 0)]);
      for (const cx of [-w * 0.48, w * 0.48]) {
        for (const cz of [-d * 0.48, d * 0.48]) {
          sectorBalcony[secIdx].push([zeroUv(new THREE.CylinderGeometry(0.28, 0.34, 4.05, 8)), lp(cx, 0.24 + 2.02, cz)]);
        }
      }
      sectorGlassRail[secIdx].push([makeRoundedSlabGeo(w + 2.1, 0.16, d + 2.1, 2.8), lp(0, 0.24 + 4.05, 0)]);
      sectorTrim[secIdx].push([makeHollowRectGeo(w + 2.18, d + 2.18, 0.12, 0.22, 2.8), lp(0, 0.24 + 4.05, 0)]);
      if (h > 44 && placed % 3 !== 1 && placed % 9 !== 4) {
        beacons.push(bx, 0.24 + h + 11.5, bz);
      }

      registerBuildingCollider(bx, bz, w * 0.52, d * 0.52, h);
    }

    const treeGoal = lightweightMode
      ? (gov.hubKind === 'oasis' ? 14 : 8)
      : (gov.hubKind === 'oasis' ? 32 : 18);
    for (let t = 0; t < treeGoal; t++) {
      const ta = rand() * Math.PI * 2;
      const tr = 34 + rand() * (gov.radius * 0.96);
      const tx = gov.x + Math.cos(ta) * tr;
      const tz = gov.z + Math.sin(ta) * tr;
      if (isWaterAt(tx, tz)) continue;
      if (getMinRoadDistance(tx, tz).dist < 10) continue;
      if (placedBuildings.some((b) => Math.hypot(tx - b.x, tz - b.z) < b.r + 5)) continue;
      if (gov.hubKind === 'nile' && rand() < 0.45) {
        oaks.push([tx, tz]);
      } else {
        palms.push([tx, tz]);
      }
    }
  }

  for (let s = 0; s < TOTAL_SECTORS; s++) {
    const sg = sectorGroups[s];
    sectorBuildings[s].forEach((arr, idx) => {
      if (!arr.length) return;
      const m = new THREE.Mesh(track(mergeGeos(arr)), buildingMaterials[idx]);
      m.castShadow = m.receiveShadow = true;
      sg.add(freezeStatic(m));
    });
    if (sectorShops[s].length) {
      const sm = new THREE.Mesh(track(mergeGeos(sectorShops[s])), shopMat);
      sm.receiveShadow = true;
      sg.add(freezeStatic(sm));
    }
    if (sectorTrim[s].length) {
      const tm = new THREE.Mesh(track(mergeGeos(sectorTrim[s])), trimSteelMat);
      tm.receiveShadow = true;
      sg.add(freezeStatic(tm));
    }
    if (sectorBalcony[s].length) {
      const bm = new THREE.Mesh(track(mergeGeos(sectorBalcony[s])), balconySlabMat);
      bm.receiveShadow = true;
      sg.add(freezeStatic(bm));
    }
    if (sectorGlassRail[s].length) {
      const gm = new THREE.Mesh(track(mergeGeos(sectorGlassRail[s])), archGlassMat);
      gm.receiveShadow = true;
      sg.add(freezeStatic(gm));
    }
    if (sectorHollowRail[s].length) {
      const hrm = new THREE.Mesh(track(mergeGeos(sectorHollowRail[s])), archRailGlassMat);
      sg.add(freezeStatic(hrm));
    }
    if (sectorCopper[s].length) {
      const cm = new THREE.Mesh(track(mergeGeos(sectorCopper[s])), copperDomeMat);
      cm.receiveShadow = true;
      sg.add(freezeStatic(cm));
    }
    if (sectorGoldLed[s].length) {
      const gl = new THREE.Mesh(track(mergeGeos(sectorGoldLed[s])), archGoldLedMat);
      sg.add(freezeStatic(gl));
    }
    if (sectorCyanLed[s].length) {
      const cl = new THREE.Mesh(track(mergeGeos(sectorCyanLed[s])), archCyanLedMat);
      sg.add(freezeStatic(cl));
    }
    if (sectorPads[s].length) {
      const pm = new THREE.Mesh(track(mergeGeos(sectorPads[s])), swMat);
      pm.receiveShadow = true;
      sg.add(freezeStatic(pm));
    }
  }

  // 5B. Authentic Egyptian Rural Villages & Old Heritage Architecture (بيوت ريفية بالطوب الأحمر وبيوت قديمة بالطوب اللبن والقباب)
  {
    const ruralBrickMat = track(createRuralBrickMaterial(anisotropy));
    const oldVillageMat = track(createOldVillageMaterial(anisotropy));
    const mudPlasterMat = track(createMudPlasterMaterial('#c4aa82', anisotropy));
    const oldAdobeMat = track(createMudPlasterMaterial('#9c7d56', anisotropy));
    const dirtYardMat = track(createMudPlasterMaterial('#7a6549', anisotropy));
    const oldTimberMat = track(new THREE.MeshStandardMaterial({ color: 0x473322, roughness: 0.90 }));
    const concreteMat = track(new THREE.MeshStandardMaterial({ color: 0x8d8b84, roughness: 0.88 }));
    const clayPotMat = track(new THREE.MeshStandardMaterial({ color: 0x9b5438, roughness: 0.86 }));
    const tankBlueMat = track(new THREE.MeshStandardMaterial({ color: 0x1d4d73, roughness: 0.55 }));
    const thatchRoofMat = track(createThatchRoofMaterial(anisotropy));

    const brickHouseGeo = (w: number, h: number, d: number) => {
      const g = new THREE.BoxGeometry(w, h, d);
      const u = g.attributes.uv;
      const tw = Math.max(1, Math.round(w / 6.5));
      const td = Math.max(1, Math.round(d / 6.5));
      const th = Math.max(1, Math.round(h / 5.2));
      for (let i = 0; i < 24; i++) {
        const f = i >> 2;
        const su = f < 2 ? td : f > 3 ? tw : 0;
        const sv = f > 1 && f < 4 ? 0 : th;
        u.setXY(i, u.getX(i) * su, u.getY(i) * sv);
      }
      return g;
    };

    const ruralBrickGeos: GeoList = [];
    const oldVillageGeos: GeoList = [];
    const mudDomeGeos: GeoList = [];
    const adobeWallGeos: GeoList = [];
    const timberGeos: GeoList = [];
    const concreteGeos: GeoList = [];
    const yardGeos: GeoList = [];
    const clayGeos: GeoList = [];
    const tankGeos: GeoList = [];
    const thatchGeos: GeoList = [];

    const ruralVillages: { name: string; x: number; z: number; radius: number; houses: number; oldRatio: number; qatati?: boolean }[] = [
      { name: 'كرداسة والريف الغربي', x: -720, z: -1160, radius: 135, houses: 18, oldRatio: 0.52 },
      { name: 'قرية سقارة التراثية', x: 75, z: -480, radius: 130, houses: 16, oldRatio: 0.65 },
      { name: 'قرى أشمون بالمنوفية', x: -45, z: -1830, radius: 145, houses: 20, oldRatio: 0.45 },
      { name: 'ميت غمر والدلتا', x: 460, z: -2220, radius: 145, houses: 20, oldRatio: 0.48 },
      { name: 'كفر الزيات وقرى النيل', x: -380, z: -2680, radius: 140, houses: 18, oldRatio: 0.45 },
      { name: 'قرية تونس بالفيوم', x: -910, z: -200, radius: 130, houses: 16, oldRatio: 0.72 },
      { name: 'قرى بني سويف الريفية', x: 120, z: 140, radius: 135, houses: 16, oldRatio: 0.55 },
      { name: 'ملوي وقرى الصعيد', x: 300, z: 790, radius: 145, houses: 18, oldRatio: 0.62 },
      { name: 'دشنا وقنا الريفية', x: 380, z: 2180, radius: 140, houses: 16, oldRatio: 0.68 },
      { name: 'المحلة الكبرى والقرى', x: 560, z: -2450, radius: 140, houses: 20, oldRatio: 0.45 },
      { name: 'قرى المنيا على النيل', x: 250, z: 300, radius: 140, houses: 18, oldRatio: 0.6 },
      { name: 'قرى سوهاج الغربية', x: -20, z: 1700, radius: 140, houses: 18, oldRatio: 0.65 },
      { name: 'قرى إسنا وإدفو', x: 170, z: 3500, radius: 140, houses: 18, oldRatio: 0.65 },
      { name: 'القصر القديمة بالداخلة', x: -3720, z: 2760, radius: 140, houses: 18, oldRatio: 0.9 },
      { name: 'شالي سيوة القديمة', x: -3800, z: -1930, radius: 130, houses: 16, oldRatio: 0.95 },
    ];

    for (const rv of ruralVillages) {
      let placed = 0;
      let attempts = 0;
      const villageHouseTarget = lightweightMode ? Math.ceil(rv.houses * 0.55) : rv.houses;
      while (placed < villageHouseTarget && attempts < rv.houses * 18) {
        attempts++;
        const ang = rand() * Math.PI * 2;
        const dist = 26 + rand() * (rv.radius - 26);
        const bx = rv.x + Math.cos(ang) * dist;
        const bz = rv.z + Math.sin(ang) * dist;
        const isOld = rand() < rv.oldRatio;
        const w = isOld ? 8.5 + rand() * 5.2 : 9.0 + rand() * 5.5;
        const d = isOld ? 7.8 + rand() * 4.8 : 8.5 + rand() * 5.0;
        const clearR = Math.hypot(w, d) * 0.68;
        if (!canPlaceAt(bx, bz, clearR)) continue;

        placed++;
        placedBuildings.push({ x: bx, z: bz, r: clearR });
        const gy = getEgyptTerrainHeight(bx, bz);
        const embed = 1.4;
        const rotY = Math.floor(rand() * 4) * (Math.PI / 2) + (rand() - 0.5) * 0.25;

        // Packed-earth countryside courtyard pad under & around the house
        yardGeos.push([new THREE.BoxGeometry(w + 5.2, 0.36, d + 5.6), mat4(bx, gy - 0.04, bz, 0, rotY, 0)]);

        const zeerProfile = [
          new THREE.Vector2(0.01, 0),
          new THREE.Vector2(0.14, 0.04),
          new THREE.Vector2(0.28, 0.30),
          new THREE.Vector2(0.30, 0.52),
          new THREE.Vector2(0.22, 0.68),
          new THREE.Vector2(0.25, 0.78),
          new THREE.Vector2(0.20, 0.80),
        ];
        if (isOld && rv.qatati && rand() < 0.65) {
          // Circular Mud Qutiya Hut with stepped Conical Thatched Roof & apex finial
          const hutR = 3.2 + rand() * 1.4;
          const wallH = 2.8 + rand() * 0.7;
          const totWallH = wallH + embed;
          mudDomeGeos.push([new THREE.CylinderGeometry(hutR, hutR * 1.04, totWallH, 16), mat4(bx, gy - embed + totWallH * 0.5, bz)]);
          thatchGeos.push([new THREE.ConeGeometry(hutR + 1.0, 2.75, 18), mat4(bx, gy + wallH + 1.15, bz)]);
          thatchGeos.push([new THREE.ConeGeometry(hutR * 0.62, 1.45, 16), mat4(bx, gy + wallH + 2.05, bz)]);
          timberGeos.push([new THREE.CylinderGeometry(0.07, 0.11, 0.85, 8), mat4(bx, gy + wallH + 2.85, bz)]);
          timberGeos.push([
            new THREE.BoxGeometry(1.15, 2.1, 0.35),
            mat4(bx + Math.sin(rotY) * (hutR - 0.1), gy + 1.05, bz + Math.cos(rotY) * (hutR - 0.1), 0, rotY, 0),
          ]);
          // Traditional woven zriba courtyard fence & sculpted lathed clay zeer water pot
          adobeWallGeos.push([
            new THREE.CylinderGeometry(hutR + 2.4, hutR + 2.4, 1.15, 16, 1, true, 0.6, Math.PI * 1.55),
            mat4(bx, gy + 0.55, bz, 0, rotY, 0),
          ]);
          clayGeos.push([
            new THREE.LatheGeometry(zeerProfile, 14),
            mat4(bx + Math.cos(rotY) * (hutR + 1.1), gy + 0.02, bz - Math.sin(rotY) * (hutR + 1.1)),
          ]);
          registerBuildingCollider(bx, bz, hutR + 0.4, hutR + 0.4, wallH + 2.6);
        } else if (isOld) {
          // Old Historic Egyptian Mud-Brick & Limestone Courtyard Home (بيت ريفي قديم)
          const floors = rand() < 0.35 ? 2 : 1;
          const h = floors === 2 ? 6.8 + rand() * 1.2 : 3.9 + rand() * 0.9;
          const totH = h + embed;
          oldVillageGeos.push([brickHouseGeo(w, totH, d), mat4(bx, gy - embed + totH * 0.5, bz, 0, rotY, 0)]);

          const cosR = Math.cos(rotY);
          const sinR = Math.sin(rotY);
          const rp = (ox: number, oy: number, oz: number, rx = 0, ry = 0, rz = 0) =>
            mat4(bx + ox * cosR + oz * sinR, oy, bz - ox * sinR + oz * cosR, rx, rotY + ry, rz);

          // Hollow adobe parapet wall (دروة السطح) + optional hemispherical mud dome (قبة ريفية)
          mudDomeGeos.push([makeHollowRectGeo(w + 0.35, d + 0.35, 0.36, 0.64, 0.14), rp(0, gy + h + 0.32, 0)]);
          if (rand() < 0.78) {
            const domeR = Math.min(w, d) * 0.32;
            mudDomeGeos.push([
              new THREE.SphereGeometry(domeR, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
              mat4(bx, gy + h + 0.22, bz),
            ]);
          }

          // Low weathered adobe courtyard wall + mastaba bench + 3D wooden window shutters + pergola (عريشة خشب)
          const yardZ = bz + cosR * (d * 0.5 + 2.1);
          const yardX = bx + sinR * (d * 0.5 + 2.1);
          adobeWallGeos.push([new THREE.BoxGeometry(w + 3.6, 1.55, 0.42), mat4(yardX, gy + 0.75, yardZ, 0, rotY, 0)]);
          adobeWallGeos.push([new THREE.BoxGeometry(2.1, 0.55, 0.85), rp(-w * 0.25, gy + 0.28, d * 0.5 + 0.42)]);
          timberGeos.push([
            new THREE.BoxGeometry(1.75, 2.55, 0.38),
            rp(0, gy + 1.28, d * 0.49),
          ]);
          for (const wx of [-w * 0.3, w * 0.3]) {
            timberGeos.push([new THREE.BoxGeometry(1.3, 0.18, 0.26), rp(wx, gy + 2.65, d * 0.5 + 0.08)]);
            timberGeos.push([new THREE.BoxGeometry(0.32, 1.25, 0.18), rp(wx - 0.6, gy + 1.95, d * 0.5 + 0.06)]);
            timberGeos.push([new THREE.BoxGeometry(0.32, 1.25, 0.18), rp(wx + 0.6, gy + 1.95, d * 0.5 + 0.06)]);
          }
          for (const px of [-w * 0.32, w * 0.32]) {
            timberGeos.push([new THREE.CylinderGeometry(0.11, 0.14, 3.1, 7), rp(px, gy + 1.55, d * 0.5 + 1.4)]);
          }
          for (let slat = -2; slat <= 2; slat++) {
            timberGeos.push([
              new THREE.BoxGeometry(w * 0.72, 0.10, 0.14),
              rp(0, gy + 3.05, d * 0.5 + 0.75 + slat * 0.34),
            ]);
          }
          // Traditional sculpted lathed clay Zeer water jar beside courtyard door
          clayGeos.push([
            new THREE.LatheGeometry(zeerProfile, 14),
            mat4(yardX - cosR * 1.4, gy + 0.02, yardZ + sinR * 1.4),
          ]);
          registerBuildingCollider(bx, bz, w * 0.52, d * 0.52, h + 1.5);
        } else {
          // Contemporary Rural Red-Brick Village House (بيت ريفي بالطوب الأحمر + بلكونة خرسانية + دروة وأعمدة وتسليح)
          const floors = 2 + (rand() < 0.42 ? 1 : 0);
          const h = floors * 3.25;
          const totH = h + embed;
          const cosR = Math.cos(rotY);
          const sinR = Math.sin(rotY);
          const rp = (ox: number, oy: number, oz: number, rx = 0, ry = 0, rz = 0) =>
            mat4(bx + ox * cosR + oz * sinR, oy, bz - ox * sinR + oz * cosR, rx, rotY + ry, rz);

          ruralBrickGeos.push([brickHouseGeo(w, totH, d), rp(0, gy - embed + totH * 0.5, 0)]);
          // Overhanging concrete roof slab + hollow parapet wall + rooftop stairwell & columns with rebar
          concreteGeos.push([new THREE.BoxGeometry(w + 0.6, 0.32, d + 0.6), rp(0, gy + h + 0.16, 0)]);
          ruralBrickGeos.push([makeHollowRectGeo(w + 0.45, d + 0.45, 0.26, 0.72, 0.08), rp(0, gy + h + 0.68, 0)]);
          concreteGeos.push([new THREE.BoxGeometry(w * 0.36, 2.2, d * 0.32), rp(0, gy + h + 1.2, 0)]);

          // 2nd-floor cantilevered concrete balcony + metal railing + 3D concrete window lintels & wooden door
          const balW = w * 0.62;
          const balY = gy + 3.25;
          concreteGeos.push([new THREE.BoxGeometry(balW, 0.24, 1.25), rp(0, balY, d * 0.5 + 0.56)]);
          timberGeos.push([makeHollowRectGeo(balW - 0.08, 1.18, 0.08, 0.78, 0.05), rp(0, balY + 0.51, d * 0.5 + 0.56)]);
          timberGeos.push([new THREE.BoxGeometry(1.5, 2.4, 0.24), rp(0, gy + 1.2, d * 0.5 + 0.06)]);
          concreteGeos.push([new THREE.BoxGeometry(1.9, 0.22, 0.45), rp(0, gy + 2.52, d * 0.5 + 0.18)]);
          for (const wx of [-w * 0.32, w * 0.32]) {
            concreteGeos.push([new THREE.BoxGeometry(1.25, 0.16, 0.26), rp(wx, gy + 1.1, d * 0.5 + 0.08)]);
            concreteGeos.push([new THREE.BoxGeometry(1.25, 0.16, 0.26), rp(wx, gy + 2.35, d * 0.5 + 0.08)]);
          }

          for (const cx of [-w * 0.42, w * 0.42]) {
            for (const cz of [-d * 0.42, d * 0.42]) {
              concreteGeos.push([new THREE.BoxGeometry(0.32, 1.35, 0.32), rp(cx, gy + h + 0.85, cz)]);
              timberGeos.push([new THREE.CylinderGeometry(0.03, 0.03, 0.85, 5), rp(cx, gy + h + 1.85, cz)]);
            }
          }
          // Rooftop blue polyethylene water tank + satellite dish
          if (rand() < 0.55) {
            tankGeos.push([new THREE.CylinderGeometry(0.62, 0.62, 1.35, 10), rp(1.4, gy + h + 0.95, -1.0)]);
          }
          if (rand() < 0.68) {
            timberGeos.push([new THREE.CylinderGeometry(0.04, 0.05, 0.9, 6), rp(-w * 0.28, gy + h + 0.65, d * 0.28)]);
            concreteGeos.push([new THREE.ConeGeometry(0.42, 0.18, 10, 1, false), rp(-w * 0.28, gy + h + 1.1, d * 0.28, 0.8, 0.4, 0)]);
          }
          // Traditional Egyptian Mud/Brick Pigeon Tower (برج حمام ريفي!) beside select houses
          if (placed % 4 === 0 && canPlaceAt(bx + w * 0.72, bz, 3.2)) {
            const tx = bx + w * 0.72;
            const tgy = getEgyptTerrainHeight(tx, bz);
            mudDomeGeos.push([new THREE.CylinderGeometry(1.7, 2.35, 6.6, 12), mat4(tx, tgy + 3.0, bz)]);
            mudDomeGeos.push([new THREE.SphereGeometry(1.75, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), mat4(tx, tgy + 6.2, bz)]);
            for (let pi = 0; pi < 6; pi++) {
              const py = tgy + 3.8 + (pi % 3) * 0.9;
              const pa = (pi * Math.PI) / 3;
              timberGeos.push([new THREE.CylinderGeometry(0.04, 0.04, 4.4, 5), mat4(tx, py, bz, Math.PI / 2, pa, 0)]);
            }
            registerBuildingCollider(tx, bz, 2.4, 2.4, 8.2);
          }
          registerBuildingCollider(bx, bz, w * 0.52, d * 0.52, h + 1.5);
        }
      }

      // Surround village with natural Date Palms & Nile Acacias
      for (let t = 0; t < 18; t++) {
        const ta = rand() * Math.PI * 2;
        const tr = 24 + rand() * (rv.radius * 1.15);
        const tx = rv.x + Math.cos(ta) * tr;
        const tz = rv.z + Math.sin(ta) * tr;
        if (isWaterAt(tx, tz) || getMinRoadDistance(tx, tz).dist < 9) continue;
        if (placedBuildings.some((b) => Math.hypot(tx - b.x, tz - b.z) < b.r + 3.5)) continue;
        if (rand() < 0.42) oaks.push([tx, tz]);
        else palms.push([tx, tz]);
      }
    }

    const pushRuralBatch = (list: GeoList, mat: THREE.Material, cast = true) => {
      if (!list.length) return;
      const m = new THREE.Mesh(track(mergeGeos(list)), mat);
      m.castShadow = cast;
      m.receiveShadow = true;
      scene.add(freezeStatic(m));
    };
    pushRuralBatch(ruralBrickGeos, ruralBrickMat, true);
    pushRuralBatch(oldVillageGeos, oldVillageMat, true);
    pushRuralBatch(mudDomeGeos, mudPlasterMat, true);
    pushRuralBatch(adobeWallGeos, oldAdobeMat, true);
    pushRuralBatch(timberGeos, oldTimberMat, true);
    pushRuralBatch(concreteGeos, concreteMat, true);
    pushRuralBatch(yardGeos, dirtYardMat, false);
    pushRuralBatch(clayGeos, clayPotMat, true);
    pushRuralBatch(tankGeos, tankBlueMat, true);
    pushRuralBatch(thatchGeos, thatchRoofMat, true);
  }

  // Aviation Beacons
  const beaconGeo = track(new THREE.BufferGeometry());
  beaconGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(beacons), 3));
  const beaconMat = track(
    new THREE.PointsMaterial({
      map: softGlowTex,
      color: 0xff2a20,
      size: 6.5,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  scene.add(freezeStatic(new THREE.Points(beaconGeo, beaconMat)));

  // 6. Street Lamps across Egyptian Highways & Governorates (Destructible + Sparks + Pools + Volumetric Cones)
  const ON_COLOR = new THREE.Color(1, 0.92, 0.76);
  const OFF_COLOR = new THREE.Color(0.05, 0.05, 0.05);
  const zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
  const LF: FallingLamp[] = [];

  const lampArmCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 7.6, 0),
    new THREE.Vector3(0.45, 8.38, 0),
    new THREE.Vector3(1.25, 8.66, 0),
    new THREE.Vector3(2.05, 8.54, 0),
  ]);
  const rearArmCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 6.7, 0),
    new THREE.Vector3(-0.35, 7.25, 0),
    new THREE.Vector3(-0.95, 7.35, 0),
  ]);
  const part = (g: THREE.BufferGeometry, x: number, y: number, rz = 0): [THREE.BufferGeometry, THREE.Matrix4] => [g, mat4(x, y, 0, 0, 0, rz)];
  const poleGeo = track(
    mergeGeos([
      // stepped octagonal plinth and fluted base
      part(new THREE.CylinderGeometry(0.34, 0.42, 0.3, 8), 0, 0.15),
      part(new THREE.CylinderGeometry(0.2, 0.3, 1.0, 8), 0, 0.8),
      part(new THREE.TorusGeometry(0.21, 0.05, 6, 10).rotateX(Math.PI / 2), 0, 1.32),
      // tapered shaft with collar rings and finial
      part(new THREE.CylinderGeometry(0.075, 0.14, 7.2, 10), 0, 4.9),
      part(new THREE.TorusGeometry(0.12, 0.035, 6, 10).rotateX(Math.PI / 2), 0, 3.6),
      part(new THREE.TorusGeometry(0.1, 0.035, 6, 10).rotateX(Math.PI / 2), 0, 7.5),
      part(new THREE.ConeGeometry(0.1, 0.55, 8), 0, 8.72),
      // main swan-neck arm with scroll brace
      part(new THREE.TubeGeometry(lampArmCurve, 12, 0.055, 6, false), 0, 0),
      part(new THREE.TorusGeometry(0.42, 0.028, 5, 14, Math.PI * 1.6), 0.55, 7.92, 2.2),
      // lantern hood over the light
      part(new THREE.ConeGeometry(0.46, 0.34, 8), 2.12, 8.63),
      part(new THREE.SphereGeometry(0.08, 8, 6), 2.12, 8.86),
      // small rear arm with hanging globe
      part(new THREE.TubeGeometry(rearArmCurve, 8, 0.035, 5, false), 0, 0),
      part(new THREE.SphereGeometry(0.17, 10, 8), -0.95, 7.15),
    ])
  );
  const headGeo = track(new THREE.BoxGeometry(0.82, 0.05, 0.30).translate(2.12, 8.42, 0));
  const poolGeo = track(new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2));
  const coneGeo = track(new THREE.CylinderGeometry(0.35, 3.8, 8.2, 10, 1, true).translate(2.05, 4.2, 0));
  const beamTex = track(createVolumetricBeamTexture());

  const poleMat = track(new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.4, metalness: 0.72 }));
  const headMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const poolMat = track(
    new THREE.MeshBasicMaterial({
      map: softGlowTex,
      color: 0xffb060,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const coneMat = track(
    new THREE.MeshBasicMaterial({
      map: beamTex,
      color: 0xffc680,
      transparent: true,
      opacity: 0.075,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    })
  );
  const lgPMat = track(
    new THREE.PointsMaterial({
      map: softGlowTex,
      color: 0xffa850,
      size: 3.1,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );

  const poleSecs: (THREE.InstancedMesh | null)[] = [];
  const headSecs: (THREE.InstancedMesh | null)[] = [];
  const poolSecs: (THREE.InstancedMesh | null)[] = [];
  const coneSecs: (THREE.InstancedMesh | null)[] = [];
  const lgPSecs: (THREE.Points | null)[] = [];
  const lgASecs: (THREE.BufferAttribute | null)[] = [];

  const LQ = new THREE.Quaternion();
  const LQ2 = new THREE.Quaternion();
  const LM = new THREE.Matrix4();
  const LS = new THREE.Vector3(1, 1, 1);
  const LU = new THREE.Vector3(0, 1, 0);
  const LV = new THREE.Vector3();

  for (let s = 0; s < TOTAL_SECTORS; s++) {
    const idxs = sectorLampIndices[s];
    if (!idxs.length) {
      poleSecs.push(null);
      headSecs.push(null);
      poolSecs.push(null);
      coneSecs.push(null);
      lgPSecs.push(null);
      lgASecs.push(null);
      continue;
    }

    const pI = new THREE.InstancedMesh(poleGeo, poleMat, idxs.length);
    const hI = new THREE.InstancedMesh(headGeo, headMat, idxs.length);
    const plI = new THREE.InstancedMesh(poolGeo, poolMat, idxs.length);
    const cnI = new THREE.InstancedMesh(coneGeo, coneMat, idxs.length);
    const lgp = new Float32Array(idxs.length * 3);
    const lgA = new THREE.BufferAttribute(lgp, 3);

    idxs.forEach((gi, loc) => {
      const l = LP[gi];
      LQ.setFromAxisAngle(LU, l.rot);
      LM.compose(LV.set(l.x, 0.1, l.z), LQ, LS);
      pI.setMatrixAt(loc, LM);
      hI.setMatrixAt(loc, LM);
      cnI.setMatrixAt(loc, LM);
      plI.setMatrixAt(loc, mat4(l.hx, 0.14, l.hz));
      hI.setColorAt(loc, ON_COLOR);
      lgp.set([l.hx, 8.32, l.hz], loc * 3);
    });

    [pI, hI, plI, cnI].forEach((inst) => {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      if (inst.boundingSphere) inst.boundingSphere.radius += 14;
      inst.frustumCulled = true;
      sectorGroups[s].add(freezeStatic(inst));
    });

    const lgG = track(new THREE.BufferGeometry());
    lgG.setAttribute('position', lgA);
    lgG.computeBoundingSphere();
    if (lgG.boundingSphere) lgG.boundingSphere.radius += 14;
    const lgP = new THREE.Points(lgG, lgPMat);
    lgP.frustumCulled = true;
    sectorGroups[s].add(freezeStatic(lgP));

    poleSecs.push(pI);
    headSecs.push(hI);
    poolSecs.push(plI);
    coneSecs.push(cnI);
    lgPSecs.push(lgP);
    lgASecs.push(lgA);
  }

  const setLamp = (i: number, ang: number, fx: number, fz: number) => {
    const l = LP[i];
    const pI = poleSecs[l.sec];
    const hI = headSecs[l.sec];
    const cnI = coneSecs[l.sec];
    if (!pI || !hI || !cnI) return;
    LQ.setFromAxisAngle(LU, l.rot);
    if (ang) {
      LQ2.setFromAxisAngle(LV.set(fz, 0, -fx), ang);
      LQ.premultiply(LQ2);
    }
    LM.compose(LV.set(l.x, 0.1, l.z), LQ, LS);
    pI.setMatrixAt(l.loc, LM);
    hI.setMatrixAt(l.loc, LM);
    if (!ang) cnI.setMatrixAt(l.loc, LM);
  };

  const sparks = Array.from({ length: 64 }, () => {
    const s = new THREE.Sprite(
      track(
        new THREE.SpriteMaterial({
          map: softGlowTex,
          color: 0xffc060,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      )
    );
    s.visible = false;
    s.userData = { life: 0, vel: new THREE.Vector3() };
    scene.add(s);
    return s;
  });
  let spk = 0;
  const emitSparks = (x: number, y: number, z: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const s = sparks[spk++ % sparks.length];
      s.position.set(x, y, z);
      s.userData.vel.set((Math.random() - 0.5) * 9, 2 + Math.random() * 7, (Math.random() - 0.5) * 9);
      s.userData.life = 1;
      s.visible = true;
      s.scale.setScalar(0.55);
    }
  };

  const setLampLightState = (i: number, on: boolean) => {
    const l = LP[i];
    const hI = headSecs[l.sec];
    const plI = poolSecs[l.sec];
    const cnI = coneSecs[l.sec];
    const lgA = lgASecs[l.sec];
    if (!hI || !plI || !cnI || !lgA) return;
    hI.setColorAt(l.loc, on ? ON_COLOR : OFF_COLOR);
    if (hI.instanceColor) hI.instanceColor.needsUpdate = true;
    lgA.setY(l.loc, on ? 8.32 : -100);
    lgA.needsUpdate = true;
    plI.setMatrixAt(l.loc, on ? mat4(l.hx, 0.14, l.hz) : zeroM);
    plI.instanceMatrix.needsUpdate = true;
    if (on) {
      LQ.setFromAxisAngle(LU, l.rot);
      LM.compose(LV.set(l.x, 0.1, l.z), LQ, LS);
      cnI.setMatrixAt(l.loc, LM);
    } else {
      cnI.setMatrixAt(l.loc, zeroM);
    }
    cnI.instanceMatrix.needsUpdate = true;
  };

  // 7. Egyptian Date Palms, Nile Acacias & Red Sea Coastal Groves
  for (let z = -3720; z <= 4700; z += lightweightMode ? 245 : 145) {
    const nx = z < -1420 ? getDeltaRosettaX(z) : getNileCenterX(z);
    if (!isWaterAt(nx - 62, z) && getMinRoadDistance(nx - 62, z).dist > 10) palms.push([nx - 62, z]);
    if (!isWaterAt(nx + 62, z) && getMinRoadDistance(nx + 62, z).dist > 10) palms.push([nx + 62, z]);
  }
  for (let x = -4600; x <= 3950; x += lightweightMode ? 260 : 155) {
    const gz = getMedCoastZ(x) + 85;
    if (!isWaterAt(x, gz) && getMinRoadDistance(x, gz).dist > 10) palms.push([x, gz]);
  }

  {
    const applyWindSway = (m: THREE.Material, amp: number, backlitLeaf = false) => {
      m.onBeforeCompile = (shader) => {
        shader.uniforms.uT = uTime;
        shader.uniforms.uA = { value: amp };
        shader.vertexShader =
          'uniform float uT;\nuniform float uA;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
             float ph=0.0;
             #ifdef USE_INSTANCING
             ph=instanceMatrix[3].x*0.13+instanceMatrix[3].z*0.09;
             #endif
             float hh=max(position.y,0.0)/7.0;
             float w=hh*hh*uA;
             transformed.x+=sin(uT*1.5+ph)*w+sin(uT*3.1+ph*2.0+position.z)*w*0.25*hh;
             transformed.z+=cos(uT*1.2+ph)*w*0.7;
             transformed.y+=sin(uT*4.0+position.x*2.0+ph)*0.04*hh*hh*hh;`
          );
        if (backlitLeaf) {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <dithering_fragment>',
            `#include <dithering_fragment>
             gl_FragColor.rgb += diffuseColor.rgb * vec3(0.08, 0.11, 0.02);`
          );
        }
      };
    };

    const barkT = track(
      makeCanvasTex(
        256,
        512,
        (g, w, h) => {
          g.fillStyle = '#3d3126';
          g.fillRect(0, 0, w, h);
          for (let i = 0; i < 650; i++) {
            g.fillStyle = Math.random() < 0.65 ? 'rgba(18,14,10,0.34)' : 'rgba(116,99,80,0.18)';
            g.fillRect(Math.random() * w, Math.random() * h, 2, 20 + Math.random() * 52);
          }
        },
        { srgb: true, repeatX: 2, repeatY: 3, anisotropy }
      )
    );
    const palmBarkT = track(
      makeCanvasTex(
        256,
        512,
        (g, w, h) => {
          g.fillStyle = '#534334';
          g.fillRect(0, 0, w, h);
          // Diamond-pattern overlapping palm leaf-base scars
          for (let y = 0; y < h; y += 22) {
            for (let x = (y % 44 === 0 ? 0 : 18); x < w; x += 36) {
              g.fillStyle = 'rgba(22,16,10,0.48)';
              g.beginPath();
              g.moveTo(x, y);
              g.lineTo(x + 18, y + 10);
              g.lineTo(x, y + 20);
              g.lineTo(x - 18, y + 10);
              g.closePath();
              g.fill();
              g.fillStyle = 'rgba(155,134,108,0.28)';
              g.fillRect(x - 10, y + 7, 20, 3);
            }
          }
        },
        { srgb: true, repeatX: 2, repeatY: 6, anisotropy }
      )
    );
    const leafT = track(
      makeCanvasTex(
        1024,
        1024,
        (g) => {
          for (let i = 0; i < 1600; i++) {
            const ang = Math.random() * Math.PI * 2;
            const rad = Math.sqrt(Math.random()) * 440;
            const x = 512 + Math.cos(ang) * rad;
            const y = 512 + Math.sin(ang) * rad;
            const hue = 96 + Math.random() * 28;
            const sat = 42 + Math.random() * 24;
            const light = 15 + Math.random() * 19;
            g.fillStyle = `hsl(${hue},${sat}%,${light}%)`;
            g.save();
            g.translate(x, y);
            g.rotate(Math.random() * Math.PI * 2);
            const lw = 24 + Math.random() * 20;
            const lh = 9 + Math.random() * 7;
            g.beginPath();
            g.moveTo(-lw, 0);
            g.quadraticCurveTo(-lw * 0.3, -lh, lw * 0.4, -lh * 0.55);
            g.quadraticCurveTo(lw, 0, lw * 0.4, lh * 0.55);
            g.quadraticCurveTo(-lw * 0.3, lh, -lw, 0);
            g.fill();
            g.restore();
          }
        },
        { srgb: true, anisotropy, clamp: true }
      )
    );
    const frondT = track(
      makeCanvasTex(
        1024,
        256,
        (g, w) => {
          g.strokeStyle = '#476d22';
          g.lineWidth = 8;
          g.beginPath();
          g.moveTo(0, 128);
          g.lineTo(w, 128);
          g.stroke();
          for (let x = 22; x < w - 16; x += 11) {
            const frac = x / w;
            const len = 114 * Math.sin(Math.pow(frac, 0.72) * Math.PI * 0.92 + 0.14);
            for (const s of [-1, 1]) {
              g.fillStyle = `hsl(${88 + Math.random() * 24},52%,${18 + frac * 16}%)`;
              g.beginPath();
              g.moveTo(x - 2.5, 128);
              g.quadraticCurveTo(x + 22, 128 + s * len * 0.55, x + 50, 128 + s * len);
              g.quadraticCurveTo(x + 18, 128 + s * len * 0.42, x + 4.5, 128);
              g.fill();
            }
          }
        },
        { srgb: true, anisotropy, clamp: true }
      )
    );

    const bend = (g: THREE.BufferGeometry, a: number, H: number) => {
      const p = g.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const t = Math.max(0, p.getY(k)) / H;
        p.setX(k, p.getX(k) + t * t * a);
      }
      return g;
    };
    const makeFrond = (archDrop: number) => {
      const g = new THREE.PlaneGeometry(5.2, 1.7, 5, 1);
      g.rotateX(-Math.PI / 2);
      const p = g.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const x = p.getX(k) + 2.6;
        const z = p.getZ(k);
        p.setX(k, x);
        p.setZ(k, z * (1 - (x / 5.7) * 0.68));
        p.setY(k, x * 0.54 - x * x * archDrop - Math.abs(z) * 0.22);
      }
      g.computeVertexNormals();
      return g;
    };

    const barkMat = track(new THREE.MeshStandardMaterial({ map: palmBarkT, roughness: 0.92 }));
    const barkMat2 = track(new THREE.MeshStandardMaterial({ map: barkT, roughness: 0.92 }));
    const frMat = track(
      new THREE.MeshStandardMaterial({ map: frondT, alphaTest: 0.34, side: THREE.DoubleSide, roughness: 0.70, envMapIntensity: 0.42 })
    );
    const lfMat = track(
      new THREE.MeshStandardMaterial({ map: leafT, alphaTest: 0.36, side: THREE.DoubleSide, roughness: 0.78, envMapIntensity: 0.32 })
    );
    applyWindSway(barkMat, 0.32, false);
    applyWindSway(frMat, 0.32, true);
    applyWindSway(barkMat2, 0.14, false);
    applyWindSway(lfMat, 0.16, true);

    const dObj = new THREE.Object3D();
    const instantiate = (
      parts: [THREE.BufferGeometry, THREE.Material, boolean, (() => THREE.Color)?][],
      list: [number, number][]
    ) => {
      const sectorLists: [number, number][][] = Array.from({ length: TOTAL_SECTORS }, () => []);
      for (const p of list) {
        sectorLists[getSectorFromPos(p[0], p[1])].push(p);
      }
      const trackedParts = parts.map(([g, m, sh, tint]) => [track(g), m, sh, tint] as const);

      for (let s = 0; s < TOTAL_SECTORS; s++) {
        const sub = sectorLists[s];
        if (!sub.length) continue;
        const mats = sub.map((p) => {
          dObj.position.set(p[0], Math.max(0, getEgyptTerrainHeight(p[0], p[1])), p[1]);
          dObj.rotation.set(0, Math.random() * 6.3, 0);
          dObj.scale.setScalar(0.95 + Math.random() * 0.45);
          dObj.updateMatrix();
          return dObj.matrix.clone();
        });
        trackedParts.forEach(([g, m, sh, tint]) => {
          const inst = new THREE.InstancedMesh(g, m, sub.length);
          mats.forEach((mx, i) => {
            inst.setMatrixAt(i, mx);
            if (tint) inst.setColorAt(i, tint());
          });
          inst.instanceMatrix.needsUpdate = true;
          if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
          inst.castShadow = sh;
          inst.receiveShadow = true;
          inst.computeBoundingSphere();
          if (inst.boundingSphere) inst.boundingSphere.radius += 6;
          inst.frustumCulled = true;
          sectorGroups[s].add(freezeStatic(inst));
        });
      }
    };

    const pg = new THREE.CylinderGeometry(0.2, 0.38, 8.6, 9, 6);
    pg.translate(0, 4.3, 0);
    bend(pg, 0.65, 8.6);
    const crownShaft = new THREE.CylinderGeometry(0.26, 0.21, 0.95, 8);
    crownShaft.translate(0.65, 8.55, 0);

    const palmTrunkParts: GeoList = [
      [pg, mat4(0, 0, 0)],
      [crownShaft, mat4(0, 0, 0)],
    ];
    for (let db = 0; db < 4; db++) {
      const a = (db * Math.PI) / 2 + 0.35;
      palmTrunkParts.push([
        new THREE.SphereGeometry(0.26, 7, 6),
        mat4(0.65 + Math.cos(a) * 0.42, 8.15, Math.sin(a) * 0.42, 0, 0, 0, 0.85, 1.4, 0.85),
      ]);
    }

    const fl: GeoList = [];
    for (let i = 0; i < 18; i++) {
      const tier = i < 6 ? 0 : i < 12 ? 1 : 2;
      const countInTier = 6;
      const a = (i * Math.PI * 2) / countInTier + tier * 0.36 + Math.random() * 0.22;
      const yOff = tier === 0 ? 8.3 : tier === 1 ? 8.7 : 9.05;
      const tilt = (tier === 0 ? -0.14 : tier === 1 ? 0.14 : 0.42) + Math.random() * 0.14;
      fl.push([
        makeFrond(tier === 0 ? 0.19 : tier === 1 ? 0.14 : 0.1),
        mat4(0.65, yOff, 0, 0, -a, tilt, 0.82 + Math.random() * 0.38),
      ]);
    }
    instantiate(
      [
        [mergeGeos(palmTrunkParts), barkMat, true],
        [mergeGeos(fl), frMat, false, () => new THREE.Color().setHSL(0.24 + Math.random() * 0.04, 0.4, 0.74 + Math.random() * 0.2)],
      ],
      palms
    );

    const og: GeoList = [
      [new THREE.CylinderGeometry(1.15, 1.25, 0.45, 10).translate(0, 0.22, 0), mat4(0, 0, 0)],
      [new THREE.CylinderGeometry(0.42, 0.72, 1.0, 8).translate(0, 0.55, 0), mat4(0, 0, 0)],
      [new THREE.CylinderGeometry(0.26, 0.48, 5.4, 8, 2).translate(0, 2.75, 0), mat4(0, 0, 0)],
    ];
    for (let i = 0; i < 5; i++) {
      const ba = (i * Math.PI * 2) / 5 + 0.25;
      og.push([new THREE.CylinderGeometry(0.09, 0.2, 3.6, 6).translate(0, 1.8, 0), mat4(0, 4.1, 0, 0, ba, 0.62)]);
    }
    const oc: GeoList = [];
    for (let i = 0; i < 28; i++) {
      const r = 3.8 * Math.cbrt(Math.random());
      const a = Math.random() * Math.PI * 2;
      const b = Math.acos(2 * Math.random() - 1);
      oc.push([
        new THREE.PlaneGeometry(5.1, 5.1),
        mat4(
          r * Math.sin(b) * Math.cos(a),
          7.3 + r * Math.cos(b) * 0.8,
          r * Math.sin(b) * Math.sin(a),
          Math.random() * 3.1,
          Math.random() * 3.1,
          Math.random() * 3.1,
          0.76 + Math.random() * 0.45
        ),
      ]);
    }
    instantiate(
      [
        [mergeGeos(og), barkMat2, true],
        [mergeGeos(oc), lfMat, false, () => new THREE.Color().setHSL(0.24 + Math.random() * 0.06, 0.44, 0.72 + Math.random() * 0.26)],
      ],
      oaks
    );

    // 7B. Natural Desert Limestone Boulders, Outcrops & Dry Roadside Scrub Tufts across Egypt
    const rockGeo = track(new THREE.DodecahedronGeometry(1.45, 1));
    const rPos = rockGeo.attributes.position;
    for (let vi = 0; vi < rPos.count; vi++) {
      const vx = rPos.getX(vi);
      const vy = rPos.getY(vi);
      const vz = rPos.getZ(vi);
      const warp = 0.76 + 0.38 * Math.abs(Math.sin(vx * 3.1 + vy * 2.4 + vz * 2.7));
      rPos.setXYZ(vi, vx * warp * 1.18, vy * warp * 0.62, vz * warp);
    }
    rockGeo.computeVertexNormals();
    const rockMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xc2a882,
        map: concreteMap,
        normalMap: terrainNormal,
        normalScale: new THREE.Vector2(1.1, 1.1),
        roughness: 0.92,
        metalness: 0.03,
      })
    );

    const scrubGeo = track(
      mergeGeos([
        [new THREE.ConeGeometry(0.95, 1.05, 6).translate(0, 0.46, 0), mat4(0, 0, 0)],
        [new THREE.ConeGeometry(0.75, 0.95, 6).translate(0.32, 0.42, 0.24), mat4(0, 0, 0, 0.15, 0.4, -0.18)],
        [new THREE.ConeGeometry(0.68, 0.85, 6).translate(-0.28, 0.38, -0.20), mat4(0, 0, 0, -0.14, 1.1, 0.20)],
      ])
    );
    const scrubMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x6f7546,
        roughness: 0.94,
        metalness: 0.01,
      })
    );

    const rockSectorSpots: [number, number, number, number][][] = Array.from({ length: TOTAL_SECTORS }, () => []);
    const scrubSectorSpots: [number, number, number][][] = Array.from({ length: TOTAL_SECTORS }, () => []);

    for (let bi = 0; bi < (lightweightMode ? 520 : 1900); bi++) {
      const rx = WORLD_MIN_X + 260 + rand() * (WORLD_SPAN_X - 520);
      const rz = WORLD_MIN_Z + 260 + rand() * (WORLD_SPAN_Z - 520);
      if (isWaterAt(rx, rz)) continue;
      if (getMinRoadDistance(rx, rz).dist < 14) continue;
      if (getDuneFieldAt(rx, rz)) continue;
      const ry = getEgyptTerrainHeight(rx, rz);
      if (ry < 0.2) continue;
      const sec = getSectorFromPos(rx, rz);
      if (bi % 3 !== 0) {
        rockSectorSpots[sec].push([rx, ry - 0.15, rz, 0.55 + rand() * 1.95]);
      } else {
        scrubSectorSpots[sec].push([rx, ry - 0.06, rz]);
      }
    }

    const rMatTmp = new THREE.Object3D();
    const rTint = new THREE.Color();
    for (let s = 0; s < TOTAL_SECTORS; s++) {
      const rList = rockSectorSpots[s];
      if (rList.length) {
        const inst = new THREE.InstancedMesh(rockGeo, rockMat, rList.length);
        rList.forEach(([x, y, z, sc], i) => {
          rMatTmp.position.set(x, y, z);
          rMatTmp.rotation.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.4);
          rMatTmp.scale.set(sc * (0.85 + rand() * 0.4), sc * (0.7 + rand() * 0.5), sc * (0.85 + rand() * 0.4));
          rMatTmp.updateMatrix();
          inst.setMatrixAt(i, rMatTmp.matrix);
          rTint.setHSL(0.08 + rand() * 0.04, 0.24 + rand() * 0.12, 0.62 + rand() * 0.22);
          inst.setColorAt(i, rTint);
        });
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.castShadow = false;
        inst.receiveShadow = true;
        inst.computeBoundingSphere();
        inst.frustumCulled = true;
        sectorGroups[s].add(freezeStatic(inst));
      }
      const sList = scrubSectorSpots[s];
      if (sList.length) {
        const inst = new THREE.InstancedMesh(scrubGeo, scrubMat, sList.length);
        sList.forEach(([x, y, z], i) => {
          const sc = 0.7 + rand() * 0.85;
          rMatTmp.position.set(x, y, z);
          rMatTmp.rotation.set(0, rand() * Math.PI * 2, 0);
          rMatTmp.scale.set(sc, sc * (0.75 + rand() * 0.45), sc);
          rMatTmp.updateMatrix();
          inst.setMatrixAt(i, rMatTmp.matrix);
          rTint.setHSL(0.18 + rand() * 0.08, 0.28 + rand() * 0.16, 0.48 + rand() * 0.22);
          inst.setColorAt(i, rTint);
        });
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.receiveShadow = true;
        inst.computeBoundingSphere();
        inst.frustumCulled = true;
        sectorGroups[s].add(freezeStatic(inst));
      }
    }
  }

  // 8. Grand-Scale Authentic Egyptian Landmarks Across 10km x 10km Egypt
  interface AnimatedVessel {
    group: THREE.Group;
    baseX: number;
    baseZ: number;
    phase: number;
    range: number;
    speed: number;
  }
  const vessels: AnimatedVessel[] = [];

  let pyramidGlowMat: THREE.MeshBasicMaterial | null = null;
  {
    const { map: pyrMap, normalMap: pyrNorm } = createPyramidStoneTextures(anisotropy);
    track(pyrMap);
    track(pyrNorm);
    const { map: templeMap } = createTempleSandstoneTextures(anisotropy);
    track(templeMap);

    const pyrMat = track(
      new THREE.MeshStandardMaterial({
        map: pyrMap,
        normalMap: pyrNorm,
        normalScale: new THREE.Vector2(1.85, 1.85),
        roughness: 0.82,
        metalness: 0.04,
      })
    );
    pyramidGlowMat = track(
      new THREE.MeshBasicMaterial({
        map: softGlowTex,
        color: 0xffb347,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const pyrCapMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xf2e4c6,
        normalMap: pyrNorm,
        normalScale: new THREE.Vector2(0.28, 0.28),
        roughness: 0.44,
        metalness: 0.06,
      })
    );
    const sandstoneMat = track(
      new THREE.MeshStandardMaterial({
        map: templeMap,
        normalMap: pyrNorm,
        normalScale: new THREE.Vector2(1.1, 1.1),
        roughness: 0.82,
        metalness: 0.04,
      })
    );
    const goldAccentMat = track(new THREE.MeshStandardMaterial({ color: 0xe2b444, roughness: 0.24, metalness: 0.88 }));
    const darkPortalMat = track(new THREE.MeshStandardMaterial({ color: 0x161009, roughness: 0.95 }));

    // --- A. Giza Plateau: Colossal High-Detail Stepped Great Pyramids, Causeways, Queens' Pyramids & Great Sphinx ---
    const buildPyramid = (px: number, pz: number, baseSize: number, height: number, hasCap = false, majorMonument = true) => {
      const radius = baseSize * Math.SQRT1_2;
      // Core Pyramid Slope Mesh
      const g = track(new THREE.ConeGeometry(radius, height, 4, 1));
      g.rotateY(Math.PI / 4);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * (baseSize / 20), uv.getY(i) * (height / 18));
      }
      const mesh = new THREE.Mesh(g, pyrMat);
      mesh.position.set(px, height * 0.5, pz);
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);

      // Physical 3D Stepped Megalithic Masonry Tiers along pyramid slopes so edges & silhouette show real limestone courses!
      const tierCount = majorMonument ? 22 : 10;
      const maxTierFrac = hasCap ? 0.76 : 0.96;
      const tierGeos: GeoList = [];
      for (let ti = 0; ti < tierCount; ti++) {
        const t0 = (ti / tierCount) * maxTierFrac;
        const t1 = ((ti + 1) / tierCount) * maxTierFrac;
        const w = baseSize * (1 - t0 * 0.992) + (majorMonument ? 1.8 : 0.8);
        const hTier = height * (t1 - t0) * 1.05;
        const yMid = height * ((t0 + t1) * 0.5);
        tierGeos.push([new THREE.BoxGeometry(w, hTier, w), mat4(px, yMid, pz)]);
      }
      // Broad limestone foundation plinth & stepped surrounding pavement apron
      tierGeos.push([new THREE.BoxGeometry(baseSize + 18, 2.2, baseSize + 18), mat4(px, 1.1, pz)]);
      tierGeos.push([new THREE.BoxGeometry(baseSize + 8, 3.6, baseSize + 8), mat4(px, 1.8, pz)]);

      const tierMesh = new THREE.Mesh(track(mergeGeos(tierGeos)), pyrMat);
      tierMesh.castShadow = tierMesh.receiveShadow = true;
      scene.add(tierMesh);

      if (majorMonument) {
        // North/East Monumental Entrance Portal with Khufu-style pitched chevron limestone gables + mortuary court
        const entParts: GeoList = [
          [new THREE.BoxGeometry(baseSize * 0.16, 4.2, 16), mat4(px + baseSize * 0.44, 2.1, pz)],
          [new THREE.BoxGeometry(10, 14, 20), mat4(px + baseSize * 0.41, 10, pz)],
          [new THREE.BoxGeometry(6, 2.4, 14), mat4(px + baseSize * 0.39, 17.5, pz, 0.48, 0, 0)],
          [new THREE.BoxGeometry(6, 2.4, 14), mat4(px + baseSize * 0.39, 17.5, pz, -0.48, 0, 0)],
          // East Mortuary Temple Forecourt Slabs & Colonnade
          [new THREE.BoxGeometry(48, 1.4, 34), mat4(px + baseSize * 0.5 + 30, 0.7, pz)],
        ];
        for (const cz of [-10, 10]) {
          for (let cx = 14; cx <= 42; cx += 9) {
            entParts.push([new THREE.BoxGeometry(2.6, 8.5, 2.6), mat4(px + baseSize * 0.5 + cx, 5.2, pz + cz)]);
          }
        }
        const entMesh = new THREE.Mesh(track(mergeGeos(entParts)), sandstoneMat);
        entMesh.castShadow = entMesh.receiveShadow = true;
        scene.add(entMesh);

        const tunnel = new THREE.Mesh(track(new THREE.BoxGeometry(8, 7.5, 7.5)), darkPortalMat);
        tunnel.position.set(px + baseSize * 0.43, 8.5, pz);
        scene.add(tunnel);
      }

      if (hasCap) {
        const capH = height * 0.24;
        const capG = track(new THREE.ConeGeometry(radius * 0.244, capH, 4, 1));
        capG.rotateY(Math.PI / 4);
        const cap = new THREE.Mesh(capG, pyrCapMat);
        cap.position.set(px, height - capH * 0.5 + 0.35, pz);
        cap.castShadow = cap.receiveShadow = true;
        scene.add(cap);
      }
      registerBuildingCollider(px, pz, baseSize * 0.48, baseSize * 0.48, height);
    };

    buildPyramid(-1330, -390, 340, 222, false, true); // Khufu (Colossal Great Pyramid)
    buildPyramid(-1680, 10, 306, 208, true, true); // Khafre (with polished Tura limestone apex)
    buildPyramid(-1990, 310, 200, 136, false, true); // Menkaure
    buildPyramid(-1390, 250, 72, 50, false, false);
    buildPyramid(-1485, 250, 72, 50, false, false);
    buildPyramid(-1580, 250, 72, 50, false, false);

    // Warm Golden Sound-&-Light Monument Uplight Aprons around the Great Pyramids & Sphinx
    if (pyramidGlowMat) {
      for (const [gx, gz, gSize] of [
        [-1330, -390, 560],
        [-1680, 10, 500],
        [-1990, 310, 360],
        [-1010, -330, 180],
      ]) {
        const glowPlane = new THREE.Mesh(track(new THREE.PlaneGeometry(gSize, gSize)), pyramidGlowMat);
        glowPlane.rotation.x = -Math.PI / 2;
        glowPlane.position.set(gx, 0.35, gz);
        scene.add(glowPlane);
      }
    }

    // Great Sphinx facing East toward Giza Monumental Gate (Monumental Scale)
    {
      const sphinx = new THREE.Group();
      sphinx.position.set(-1010, 0, -330);
      sphinx.scale.setScalar(1.62);
      const parts: GeoList = [
        [new THREE.BoxGeometry(44, 2.2, 18), mat4(0, 1.1, 0)],
        [new THREE.BoxGeometry(24, 9.5, 11), mat4(-4, 6.8, 0)],
        [new THREE.BoxGeometry(11, 7.6, 12.2), mat4(-12, 5.8, 0)],
        [new THREE.BoxGeometry(9.5, 11.2, 11.8), mat4(6.5, 7.8, 0)],
        [new THREE.BoxGeometry(15, 3.0, 3.2), mat4(14.2, 3.2, -3.7)],
        [new THREE.BoxGeometry(15, 3.0, 3.2), mat4(14.2, 3.2, 3.7)],
        [new THREE.CylinderGeometry(3.2, 4.2, 4.2, 12), mat4(8.2, 14.2, 0)],
        [new THREE.BoxGeometry(6.8, 8.8, 10.6), mat4(7.6, 17.8, 0)],
        [new THREE.BoxGeometry(6.4, 7.2, 6.8), mat4(9.5, 17.4, 0)],
      ];
      for (const pz of [-11, 11]) {
        for (let px = 22; px <= 38; px += 8) {
          parts.push([new THREE.BoxGeometry(2.4, 6.5, 2.4), mat4(px, 3.25, pz)]);
        }
      }
      const sMesh = new THREE.Mesh(track(mergeGeos(parts)), sandstoneMat);
      sMesh.castShadow = sMesh.receiveShadow = true;
      sphinx.add(sMesh);
      const crest = new THREE.Mesh(track(new THREE.BoxGeometry(1.4, 2.6, 1.2)), goldAccentMat);
      crest.position.set(12.8, 20.6, 0);
      sphinx.add(crest);
      scene.add(sphinx);
      registerBuildingCollider(-1010, -330, 36, 15, 36);
    }

    // Giza Plateau Monumental Gateway at end of Pyramids Ave (-920, -510)
    {
      const gParts: GeoList = [
        [new THREE.BoxGeometry(7.2, 16.0, 6.4), mat4(-920, 8.0, -532)],
        [new THREE.BoxGeometry(7.2, 16.0, 6.4), mat4(-920, 8.0, -488)],
        [new THREE.BoxGeometry(6.4, 3.4, 51), mat4(-920, 16.4, -510)],
      ];
      const gMesh = new THREE.Mesh(track(mergeGeos(gParts)), sandstoneMat);
      gMesh.castShadow = gMesh.receiveShadow = true;
      scene.add(gMesh);
      const gGold = new THREE.Mesh(track(new THREE.BoxGeometry(6.6, 1.1, 18)), goldAccentMat);
      gGold.position.set(-920, 16.8, -510);
      scene.add(gGold);
      registerBuildingCollider(-920, -532, 3.6, 3.2, 16);
      registerBuildingCollider(-920, -488, 3.6, 3.2, 16);
    }

    // --- B. Cairo Tower, Tahrir Obelisk, Historic Mosques & Nile Feluccas ---
    {
      const ctX = 260;
      const ctZ = -885;
      const towerStoneMat = track(
        new THREE.MeshStandardMaterial({
          color: 0xe4d3ba,
          map: concreteMap,
          normalMap: concreteNorm,
          normalScale: new THREE.Vector2(0.95, 0.95),
          roughness: 0.46,
          metalness: 0.14,
        })
      );
      const towerGlowMat = track(
        new THREE.MeshStandardMaterial({ color: 0xffd599, emissive: 0xffaa44, emissiveIntensity: 1.05, roughness: 0.22 })
      );
      const ctParts: GeoList = [
        [new THREE.CylinderGeometry(16.5, 19.0, 4.2, 20), mat4(ctX, 2.1, ctZ)],
        [new THREE.CylinderGeometry(13.2, 16.0, 5.2, 20), mat4(ctX, 6.2, ctZ)],
        [new THREE.CylinderGeometry(5.6, 9.6, 158.0, 20), mat4(ctX, 85.0, ctZ)],
        // Flared Lotus-Petal observation deck crown
        [new THREE.CylinderGeometry(13.8, 6.0, 13.8, 20), mat4(ctX, 168.0, ctZ)],
        [new THREE.CylinderGeometry(12.2, 13.8, 5.2, 20), mat4(ctX, 177.2, ctZ)],
        [new THREE.CylinderGeometry(0.45, 2.7, 32.0, 12), mat4(ctX, 195.8, ctZ)],
      ];
      // Iconic spiraling diamond-lattice exoskeleton ribs around Cairo Tower shaft
      for (let r = 0; r < 16; r++) {
        const ang = (r / 16) * Math.PI * 2;
        for (const tilt of [-0.11, 0.11]) {
          ctParts.push([
            new THREE.BoxGeometry(0.68, 160, 0.95),
            mat4(ctX + Math.cos(ang) * 7.8, 85, ctZ + Math.sin(ang) * 7.8, tilt, -ang, 0),
          ]);
        }
      }
      // Scalloped lotus petals ringing the crown
      for (let r = 0; r < 16; r++) {
        const ang = (r / 16) * Math.PI * 2;
        ctParts.push([
          new THREE.ConeGeometry(1.5, 6.8, 4),
          mat4(ctX + Math.cos(ang) * 12.6, 177.8, ctZ + Math.sin(ang) * 12.6, 0, -ang, -0.18),
        ]);
      }
      const ctMesh = new THREE.Mesh(track(mergeGeos(ctParts)), towerStoneMat);
      ctMesh.castShadow = ctMesh.receiveShadow = true;
      scene.add(ctMesh);
      const ctWindow = new THREE.Mesh(track(new THREE.CylinderGeometry(13.65, 12.8, 4.4, 24)), towerGlowMat);
      ctWindow.position.set(ctX, 171.6, ctZ);
      scene.add(ctWindow);
      registerBuildingCollider(ctX, ctZ, 15, 15, 212);
    }

    // Tahrir Obelisk Plaza (90, -930)
    {
      const obX = 90;
      const obZ = -930;
      const graniteMat = track(
        new THREE.MeshStandardMaterial({
          color: 0xc27b68,
          map: concreteMap,
          normalMap: concreteNorm,
          normalScale: new THREE.Vector2(1.1, 1.1),
          roughness: 0.42,
          metalness: 0.16,
        })
      );
      const obMesh = new THREE.Mesh(
        track(
          mergeGeos([
            [new THREE.CylinderGeometry(10.5, 11.4, 1.1, 16), mat4(obX, 0.55, obZ)],
            [new THREE.BoxGeometry(8.4, 2.8, 8.4), mat4(obX, 2.5, obZ)],
            [new THREE.BoxGeometry(5.8, 3.0, 5.8), mat4(obX, 5.4, obZ)],
            [new THREE.CylinderGeometry(1.25, 2.35, 33.5, 4), mat4(obX, 23.4, obZ, 0, Math.PI / 4, 0)],
          ])
        ),
        graniteMat
      );
      obMesh.castShadow = obMesh.receiveShadow = true;
      scene.add(obMesh);
      const tip = new THREE.Mesh(track(new THREE.ConeGeometry(1.78, 5.2, 4).rotateY(Math.PI / 4)), goldAccentMat);
      tip.position.set(obX, 42.4, obZ);
      scene.add(tip);
      const collar = new THREE.Mesh(track(new THREE.BoxGeometry(3.8, 0.65, 3.8)), goldAccentMat);
      collar.position.set(obX, 7.05, obZ);
      scene.add(collar);
      registerBuildingCollider(obX, obZ, 4.5, 4.5, 44);
    }

    // Historic Islamic Cairo, Tanta, Minya, Alexandria & Aswan Mamluk Mosques
    {
      const { map: mMap, emissiveMap: mEmis, normalMap: mNorm } = createMosqueStoneTextures(anisotropy);
      const { map: dmMap, normalMap: dmNorm } = createMosqueDomeTextures(anisotropy);
      trackAniso(mMap);
      trackAniso(mEmis);
      trackAniso(mNorm);
      trackAniso(dmMap);
      trackAniso(dmNorm);

      const mosqueStoneMat = track(
        new THREE.MeshStandardMaterial({
          map: mMap,
          emissiveMap: mEmis,
          emissive: 0xffc870,
          emissiveIntensity: 0.65,
          normalMap: mNorm,
          normalScale: new THREE.Vector2(1.85, 1.85),
          roughness: 0.72,
          metalness: 0.05,
        })
      );
      const mosqueTrimMat = track(
        new THREE.MeshStandardMaterial({
          color: 0xd8c39b,
          normalMap: concreteNorm,
          normalScale: new THREE.Vector2(0.9, 0.9),
          roughness: 0.68,
          metalness: 0.06,
        })
      );
      const mosqueEmeraldMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x0f5c46,
          roughness: 0.34,
          metalness: 0.22,
          envMapIntensity: 1.4,
        })
      );
      const domeMat = track(
        new THREE.MeshPhysicalMaterial({
          map: dmMap,
          normalMap: dmNorm,
          normalScale: new THREE.Vector2(2.1, 2.1),
          roughness: 0.38,
          metalness: 0.08,
          clearcoat: 0.28,
          clearcoatRoughness: 0.35,
          envMapIntensity: 1.45,
        })
      );
      const mosqueWinGlowMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x223640,
          emissive: 0xffca6b,
          emissiveIntensity: 1.15,
          roughness: 0.25,
        })
      );

      const mParts: GeoList = [];
      const trimParts: GeoList = [];
      const emParts: GeoList = [];
      const dParts: GeoList = [];
      const wParts: GeoList = [];
      const cParts: GeoList = [];

      for (const [mx, mz] of [
        [445, -1120],  // Historic Cairo
        [95, -2300],   // Tanta
        [75, 400],     // Minya
        [-1180, -3560], // Alexandria Coast
        [140, 2680],   // Upper Egypt / Aswan
      ]) {
        // Stepped marble/limestone podium platform
        trimParts.push([new THREE.BoxGeometry(40, 0.9, 40), mat4(mx, 0.45, mz)]);
        trimParts.push([new THREE.BoxGeometry(36.4, 0.7, 36.4), mat4(mx, 1.25, mz)]);

        // Main sanctuary hall (ablak striped carved limestone + windows)
        mParts.push([new THREE.BoxGeometry(32, 14.5, 32), mat4(mx, 8.85, mz)]);

        // Corner buttresses & ornate entrance portal (iwan) projecting on front facade
        for (const [bx, bz] of [[-16, -16], [16, -16], [-16, 16], [16, 16]]) {
          trimParts.push([new THREE.BoxGeometry(2.6, 15.2, 2.6), mat4(mx + bx, 9.0, mz + bz)]);
        }
        mParts.push([new THREE.BoxGeometry(10.5, 16.2, 3.2), mat4(mx, 9.6, mz + 16.8)]);
        emParts.push([new THREE.BoxGeometry(11.1, 0.75, 3.6), mat4(mx, 17.8, mz + 16.8)]);
        wParts.push([new THREE.BoxGeometry(5.6, 9.6, 0.6), mat4(mx, 6.4, mz + 18.25)]);

        // Ornate roofline crenellations (shurafat / stepped battlements)
        emParts.push([new THREE.BoxGeometry(33.2, 0.65, 33.2), mat4(mx, 16.25, mz)]);
        for (let t = -14; t <= 14; t += 4) {
          trimParts.push([new THREE.BoxGeometry(1.5, 1.5, 0.8), mat4(mx + t, 17.2, mz + 15.8)]);
          trimParts.push([new THREE.BoxGeometry(1.5, 1.5, 0.8), mat4(mx + t, 17.2, mz - 15.8)]);
          trimParts.push([new THREE.BoxGeometry(0.8, 1.5, 1.5), mat4(mx + 15.8, 17.2, mz + t)]);
          trimParts.push([new THREE.BoxGeometry(0.8, 1.5, 1.5), mat4(mx - 15.8, 17.2, mz + t)]);
        }

        // Transition zone + tall octagonal drum pierced by glowing clerestory arched windows
        trimParts.push([new THREE.BoxGeometry(22.5, 2.6, 22.5), mat4(mx, 17.6, mz)]);
        mParts.push([new THREE.CylinderGeometry(10.8, 11.4, 5.8, 8), mat4(mx, 21.8, mz)]);
        emParts.push([new THREE.CylinderGeometry(11.1, 11.1, 0.65, 8), mat4(mx, 24.8, mz)]);
        for (let wi = 0; wi < 8; wi++) {
          const wa = (wi / 8) * Math.PI * 2 + Math.PI / 8;
          wParts.push([
            new THREE.BoxGeometry(2.1, 3.0, 0.45),
            mat4(mx + Math.sin(wa) * 10.1, 21.8, mz + Math.cos(wa) * 10.1, 0, wa, 0),
          ]);
        }

        // High carved ribbed Mamluk dome + 3-sphere gilded finial & crescent
        dParts.push([new THREE.SphereGeometry(10.4, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.6), mat4(mx, 23.6, mz)]);
        cParts.push([new THREE.CylinderGeometry(0.18, 0.28, 3.2, 8), mat4(mx, 34.4, mz)]);
        cParts.push([new THREE.SphereGeometry(0.68, 10, 8), mat4(mx, 33.9, mz)]);
        cParts.push([new THREE.SphereGeometry(0.46, 10, 8), mat4(mx, 34.9, mz)]);
        cParts.push([new THREE.TorusGeometry(1.18, 0.22, 8, 16, Math.PI * 1.48), mat4(mx, 36.6, mz, 0, 0, Math.PI * 0.25)]);

        // Dual 3-tier Mamluk Minarets with projecting muqarnas balconies & open lantern pavilions
        for (const [ox, oz] of [[-14.5, -14.5], [14.5, 14.5]]) {
          const bx = mx + ox;
          const bz = mz + oz;
          // Tier 1: Square stone base shaft
          mParts.push([new THREE.BoxGeometry(4.4, 19, 4.4), mat4(bx, 10.8, bz)]);
          // First projecting stone balcony + emerald parapet
          trimParts.push([new THREE.CylinderGeometry(3.4, 2.7, 1.3, 8), mat4(bx, 20.6, bz)]);
          emParts.push([new THREE.CylinderGeometry(3.45, 3.45, 0.9, 8), mat4(bx, 21.7, bz)]);
          // Tier 2: Octagonal shaft + recessed windows
          mParts.push([new THREE.CylinderGeometry(2.1, 2.4, 13.5, 8), mat4(bx, 28.4, bz)]);
          for (let ai = 0; ai < 4; ai++) {
            const aa = (ai / 4) * Math.PI * 2;
            wParts.push([new THREE.BoxGeometry(0.8, 2.2, 0.3), mat4(bx + Math.sin(aa) * 2.15, 29.0, bz + Math.cos(aa) * 2.15, 0, aa, 0)]);
          }
          // Second projecting balcony
          trimParts.push([new THREE.CylinderGeometry(2.9, 2.2, 1.0, 8), mat4(bx, 35.4, bz)]);
          emParts.push([new THREE.CylinderGeometry(2.95, 2.95, 0.75, 8), mat4(bx, 36.25, bz)]);
          // Tier 3: Open lantern pavilion with 6 slender columns + glowing core
          for (let ci = 0; ci < 6; ci++) {
            const ca = (ci / 6) * Math.PI * 2;
            trimParts.push([
              new THREE.CylinderGeometry(0.22, 0.24, 5.2, 6),
              mat4(bx + Math.sin(ca) * 1.45, 39.2, bz + Math.cos(ca) * 1.45),
            ]);
          }
          wParts.push([new THREE.CylinderGeometry(0.65, 0.65, 4.4, 8), mat4(bx, 39.1, bz)]);
          // Ribbed mabkhara helmet dome + finial & crescent
          dParts.push([new THREE.SphereGeometry(1.75, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), mat4(bx, 41.5, bz)]);
          dParts.push([new THREE.ConeGeometry(1.25, 4.4, 12), mat4(bx, 44.3, bz)]);
          cParts.push([new THREE.SphereGeometry(0.38, 8, 6), mat4(bx, 46.6, bz)]);
          cParts.push([new THREE.TorusGeometry(0.72, 0.16, 6, 12, Math.PI * 1.48), mat4(bx, 47.9, bz, 0, 0, Math.PI * 0.25)]);
        }

        // Flanking courtyard arcades / side domes
        for (const sx of [-11, 11]) {
          dParts.push([new THREE.SphereGeometry(3.4, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), mat4(mx + sx, 16.4, mz + 9.5)]);
          cParts.push([new THREE.SphereGeometry(0.28, 8, 6), mat4(mx + sx, 19.8, mz + 9.5)]);
        }

        registerBuildingCollider(mx, mz, 18.0, 18.5, 48);
      }

      const mMesh = new THREE.Mesh(track(mergeGeos(mParts)), mosqueStoneMat);
      mMesh.castShadow = mMesh.receiveShadow = true;
      const tMesh = new THREE.Mesh(track(mergeGeos(trimParts)), mosqueTrimMat);
      tMesh.castShadow = tMesh.receiveShadow = true;
      const emMesh = new THREE.Mesh(track(mergeGeos(emParts)), mosqueEmeraldMat);
      emMesh.castShadow = emMesh.receiveShadow = true;
      const dMesh = new THREE.Mesh(track(mergeGeos(dParts)), domeMat);
      dMesh.castShadow = dMesh.receiveShadow = true;
      const wMesh = new THREE.Mesh(track(mergeGeos(wParts)), mosqueWinGlowMat);
      const cMesh = new THREE.Mesh(track(mergeGeos(cParts)), goldAccentMat);
      scene.add(mMesh, tMesh, emMesh, dMesh, wMesh, cMesh);
    }

    // --- C. Alexandria Landmarks: Bibliotheca Alexandrina, Qaitbay Citadel & Stanley Sea Bridge ---
    {
      const bibGeo = track(new THREE.CylinderGeometry(40, 40, 16, 28));
      const bibMat = track(
        new THREE.MeshPhysicalMaterial({
          color: 0x1e6091,
          roughness: 0.15,
          metalness: 0.74,
          clearcoat: 1.0,
          envMapIntensity: 2.3,
        })
      );
      const bib = new THREE.Mesh(bibGeo, bibMat);
      bib.position.set(-1280, 6.0, -3720);
      bib.rotation.x = 0.24;
      bib.castShadow = bib.receiveShadow = true;
      scene.add(bib);
      registerBuildingCollider(-1280, -3720, 38, 38, 22);

      // Qaitbay Citadel Limestone Fortress
      const qParts: GeoList = [
        [new THREE.BoxGeometry(48, 11, 48), mat4(-1620, 5.5, -3765)],
        [new THREE.BoxGeometry(28, 19, 28), mat4(-1620, 20.5, -3765)],
        [new THREE.CylinderGeometry(5.6, 6.0, 24, 12), mat4(-1640, 12, -3745)],
        [new THREE.CylinderGeometry(5.6, 6.0, 24, 12), mat4(-1600, 12, -3745)],
        [new THREE.CylinderGeometry(5.6, 6.0, 24, 12), mat4(-1640, 12, -3785)],
        [new THREE.CylinderGeometry(5.6, 6.0, 24, 12), mat4(-1600, 12, -3785)],
      ];
      const qMesh = new THREE.Mesh(track(mergeGeos(qParts)), pyrCapMat);
      qMesh.castShadow = qMesh.receiveShadow = true;
      scene.add(qMesh);
      registerBuildingCollider(-1620, -3765, 25, 25, 30);

      // Stanley Bridge Twin Moorish Towers flanking wide Alex Corniche (-1460, -3640)
      const stParts: GeoList = [
        [new THREE.BoxGeometry(5.5, 24, 5.5), mat4(-1460, 12, -3660)],
        [new THREE.BoxGeometry(5.5, 24, 5.5), mat4(-1460, 12, -3620)],
        [new THREE.SphereGeometry(3.2, 12, 10), mat4(-1460, 25.8, -3660)],
        [new THREE.SphereGeometry(3.2, 12, 10), mat4(-1460, 25.8, -3620)],
      ];
      const stMesh = new THREE.Mesh(track(mergeGeos(stParts)), sandstoneMat);
      stMesh.castShadow = false;
      scene.add(stMesh);
    }

    // --- D. Port Said Lighthouse + Animated Nile Feluccas + Suez Container Ship ---
    {
      const lightGeo = track(new THREE.CylinderGeometry(3.2, 5.4, 56, 14));
      const lightMat = track(new THREE.MeshStandardMaterial({ color: 0xf1ede4, roughness: 0.5 }));
      const lh = new THREE.Mesh(lightGeo, lightMat);
      lh.position.set(1760, 28, -3620);
      lh.castShadow = false;
      scene.add(lh);
      const beaconTop = new THREE.Mesh(
        track(new THREE.SphereGeometry(3.4, 12, 10)),
        track(new THREE.MeshBasicMaterial({ color: 0xffe488 }))
      );
      beaconTop.position.set(1760, 58, -3620);
      scene.add(beaconTop);
      registerBuildingCollider(1760, -3620, 6, 6, 58);

      const hullGeo = track(new THREE.BoxGeometry(3.2, 1.0, 11.4));
      const mastGeo = track(new THREE.CylinderGeometry(0.08, 0.12, 11.6, 6));
      const sailGeo = track(new THREE.ConeGeometry(3.8, 10.0, 3));
      const woodMat = track(new THREE.MeshStandardMaterial({ color: 0x6b4123, roughness: 0.78 }));
      const sailMat = track(new THREE.MeshStandardMaterial({ color: 0xf9f6ee, roughness: 0.65, side: THREE.DoubleSide }));

      for (const cfg of [
        { x: 358, z: -660, phase: 0, range: 135, speed: 0.12 },
        { x: 452, z: 750, phase: 1.8, range: 145, speed: 0.1 },
        { x: 560, z: 3040, phase: 3.2, range: 135, speed: 0.13 },
      ]) {
        const g = new THREE.Group();
        const hull = new THREE.Mesh(hullGeo, woodMat);
        hull.position.y = 0.28;
        g.add(hull);
        const mast = new THREE.Mesh(mastGeo, woodMat);
        mast.position.set(0, 5.8, 0.6);
        g.add(mast);
        const sail = new THREE.Mesh(sailGeo, sailMat);
        sail.position.set(0.45, 6.8, -0.5);
        sail.rotation.set(0.18, Math.PI / 2, 0.12);
        sail.scale.set(0.22, 1, 1.25);
        g.add(sail);
        g.position.set(cfg.x, -0.42, cfg.z);
        scene.add(g);
        vessels.push({ group: g, baseX: cfg.x, baseZ: cfg.z, phase: cfg.phase, range: cfg.range, speed: cfg.speed });
      }

      // Container Ship sailing down the Suez Canal
      const shipG = new THREE.Group();
      const shipHull = new THREE.Mesh(
        track(new THREE.BoxGeometry(15, 6.0, 72)),
        track(new THREE.MeshStandardMaterial({ color: 0x7c1d24, roughness: 0.6 }))
      );
      shipHull.position.y = 2.4;
      shipG.add(shipHull);
      const bridge = new THREE.Mesh(
        track(new THREE.BoxGeometry(13.8, 10.5, 12)),
        track(new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.45 }))
      );
      bridge.position.set(0, 10.5, 25);
      shipG.add(bridge);
      const stack1 = new THREE.Mesh(
        track(new THREE.BoxGeometry(12, 5.2, 42)),
        track(new THREE.MeshStandardMaterial({ color: 0x14658c, roughness: 0.55 }))
      );
      stack1.position.set(0, 8.0, -6);
      shipG.add(stack1);
      shipG.position.set(1940, -0.45, -2250);
      scene.add(shipG);
      vessels.push({ group: shipG, baseX: 1940, baseZ: -2250, phase: 0.5, range: 520, speed: 0.03 });
    }

    // --- E. Luxor Karnak Temple Pylons & Aswan High Dam + Nubian Village ---
    {
      const lx = 635;
      const lz = 3160;
      const luxParts: GeoList = [
        [new THREE.BoxGeometry(15, 29, 32), mat4(lx - 18, 14.5, lz - 24)],
        [new THREE.BoxGeometry(15, 29, 32), mat4(lx - 18, 14.5, lz + 24)],
        [new THREE.BoxGeometry(12, 8, 24), mat4(lx - 18, 24, lz)],
        ...[0, 1, 2, 3].flatMap((row): GeoList => [
          [new THREE.CylinderGeometry(2.1, 2.6, 21, 10), mat4(lx + 6 + row * 14, 10.5, lz - 15)],
          [new THREE.CylinderGeometry(2.1, 2.6, 21, 10), mat4(lx + 6 + row * 14, 10.5, lz + 15)],
        ]),
        [new THREE.CylinderGeometry(1.25, 2.1, 34, 4), mat4(lx - 34, 17, lz - 16, 0, Math.PI / 4, 0)],
      ];
      const luxMesh = new THREE.Mesh(track(mergeGeos(luxParts)), sandstoneMat);
      luxMesh.castShadow = luxMesh.receiveShadow = true;
      scene.add(luxMesh);
      registerBuildingCollider(lx, lz, 36, 34, 32);

      // Aswan High Dam Monumental Wall spanning the Nile at z = 4320 (clear of x=240 highway)
      const damWall = new THREE.Mesh(
        track(new THREE.BoxGeometry(170, 22, 34)),
        track(new THREE.MeshStandardMaterial({ color: 0xa5947c, roughness: 0.85 }))
      );
      damWall.position.set(398, 6.0, 4320);
      damWall.castShadow = damWall.receiveShadow = true;
      scene.add(damWall);
      registerBuildingCollider(398, 4320, 85, 17, 22);

      // Traditional Nubian Heritage Village Homes beside Aswan Nile (authentic earthy mineral pigments)
      const nubianColors = [0x3b6992, 0xc28a3d, 0x994a44, 0x3b735f];
      nubianColors.forEach((hex, idx) => {
        const nx = 92;
        const nz = 4150 + idx * 42;
        const nMat = track(createMudPlasterMaterial(`#${hex.toString(16).padStart(6, '0')}`, anisotropy));
        const house = new THREE.Mesh(track(new THREE.BoxGeometry(16, 7.5, 16)), nMat);
        house.position.set(nx, 3.75, nz);
        house.castShadow = house.receiveShadow = true;
        scene.add(house);
        const dome = new THREE.Mesh(track(new THREE.SphereGeometry(5.6, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.5)), pyrCapMat);
        dome.position.set(nx, 7.5, nz);
        scene.add(dome);
        registerBuildingCollider(nx, nz, 8, 8, 12);
      });
    }

  }

  // --- Egyptian Highway Green Distance Signs, Urban Speed Bumps & Neon Challenge Gates ---
  const speedBumps: SpeedBumpZone[] = [];
  const challengeGates: ChallengeGateZone[] = [];
  const signPoleMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.42 });
  disposables.push(signPoleMat);

  const makeHighwaySignTex = (titleAr: string, distText: string, subAr: string) => {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 192;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#065f46';
    g.fillRect(0, 0, cv.width, cv.height);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 10;
    g.strokeRect(12, 12, cv.width - 24, cv.height - 24);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.font = 'bold 50px "Cairo", "Segoe UI", sans-serif';
    g.fillText(titleAr, 256, 78);
    g.fillStyle = '#fde047';
    g.font = 'bold 34px "Cairo", "Segoe UI", sans-serif';
    g.fillText(`${distText}  ·  ${subAr}`, 256, 140);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    disposables.push(tex);
    return tex;
  };

  const signSpecs = [
    { x: 184, z: -1580, rotY: 0, title: '↑ الإسكندرية · طنطا', dist: '180 كم', sub: 'محور الدلتا السريع' },
    { x: 136, z: -480, rotY: Math.PI, title: '↑ وسط البلد · القاهرة', dist: '12 كم', sub: 'كورنيش النيل' },
    { x: 184, z: 320, rotY: 0, title: '↑ أسيوط · الأقصر', dist: '340 كم', sub: 'طريق الصعيد السريع' },
    { x: -586, z: -920, rotY: Math.PI / 2, title: '↑ الجيزة · الأهرامات', dist: '8 كم', sub: 'طريق الرماية' },
    { x: 668, z: -1000, rotY: -Math.PI / 2, title: '↑ مطار القاهرة · التجمع', dist: '16 كم', sub: 'الطريق الدائري' },
    { x: 266, z: 3000, rotY: 0, title: '↑ أسوان · السد العالي', dist: '210 كم', sub: 'جنوب مصر' },
  ];
  const signBoardGeo = new THREE.BoxGeometry(10.5, 4.0, 0.24);
  const signPoleGeo = new THREE.CylinderGeometry(0.18, 0.22, 8.6, 6);
  disposables.push(signBoardGeo, signPoleGeo);
  for (const ss of signSpecs) {
    const tex = makeHighwaySignTex(ss.title, ss.dist, ss.sub);
    const faceMat = new THREE.MeshBasicMaterial({ map: tex });
    disposables.push(faceMat);
    const grp = new THREE.Group();
    grp.position.set(ss.x, 0, ss.z);
    grp.rotation.y = ss.rotY;
    const poleL = new THREE.Mesh(signPoleGeo, signPoleMat);
    poleL.position.set(-4.0, 4.3, 0);
    const poleR = new THREE.Mesh(signPoleGeo, signPoleMat);
    poleR.position.set(4.0, 4.3, 0);
    const board = new THREE.Mesh(signBoardGeo, [
      signPoleMat, signPoleMat, signPoleMat, signPoleMat, faceMat, faceMat,
    ]);
    board.position.set(0, 7.6, 0);
    grp.add(poleL, poleR, board);
    scene.add(freezeStatic(grp));
  }

  // Yellow & Black Striped Urban Speed Bumps (physical heave jolt when crossed fast)
  const bumpCv = document.createElement('canvas');
  bumpCv.width = 256;
  bumpCv.height = 64;
  const bg = bumpCv.getContext('2d')!;
  for (let i = 0; i < 8; i++) {
    bg.fillStyle = i % 2 === 0 ? '#facc15' : '#18181b';
    bg.fillRect(i * 32, 0, 32, 64);
  }
  const bumpTex = new THREE.CanvasTexture(bumpCv);
  bumpTex.colorSpace = THREE.SRGBColorSpace;
  bumpTex.wrapS = THREE.RepeatWrapping;
  bumpTex.repeat.set(2, 1);
  const bumpMat = new THREE.MeshStandardMaterial({ map: bumpTex, roughness: 0.72, metalness: 0.05 });
  const bumpGeo = new THREE.BoxGeometry(16, 0.24, 1.85);
  disposables.push(bumpTex, bumpMat, bumpGeo);

  const bumpSpecs = [
    { x: -40, z: -850, rotY: 0 },
    { x: -40, z: -1120, rotY: 0 },
    { x: 520, z: -960, rotY: 0 },
    { x: 520, z: -1140, rotY: 0 },
    { x: 120, z: -750, rotY: Math.PI / 2 },
    { x: -240, z: -750, rotY: Math.PI / 2 },
    { x: 120, z: -1250, rotY: Math.PI / 2 },
    { x: -220, z: -1250, rotY: Math.PI / 2 },
  ];
  for (const bs of bumpSpecs) {
    const bm = new THREE.Mesh(bumpGeo, bumpMat);
    bm.position.set(bs.x, 0.1, bs.z);
    bm.rotation.y = bs.rotY;
    bm.receiveShadow = true;
    scene.add(freezeStatic(bm));
    speedBumps.push({ x: bs.x, z: bs.z, radius: 7.8 });
  }

  // Neon Speed Trap & Drift Challenge Gates (lightweight additive glow, zero lights)
  const gateDefs: (ChallengeGateZone & { rotY: number })[] = [
    { id: 'speed_ring_n', x: 160, z: -1380, rotY: Math.PI / 2, kind: 'speed', labelAr: 'بوابة سرعة الدائري', targetVal: 200 },
    { id: 'speed_delta', x: 160, z: -2150, rotY: 0, kind: 'speed', labelAr: 'كمين سرعة محور الدلتا', targetVal: 230 },
    { id: 'speed_south', x: 160, z: 750, rotY: 0, kind: 'speed', labelAr: 'بوابة سرعة طريق الصعيد', targetVal: 220 },
    { id: 'drift_giza', x: -560, z: -760, rotY: 0, kind: 'drift', labelAr: 'بوابة دريفت الجيزة', targetVal: 1 },
    { id: 'drift_east', x: 640, z: -1160, rotY: 0, kind: 'drift', labelAr: 'بوابة دريفت التجمع', targetVal: 1 },
    { id: 'drift_corniche', x: 10, z: -750, rotY: Math.PI / 2, kind: 'drift', labelAr: 'بوابة دريفت الكورنيش', targetVal: 1 },
  ];
  const gatePillarGeo = new THREE.CylinderGeometry(0.28, 0.42, 7.2, 8);
  const gateBeamGeo = new THREE.BoxGeometry(20.5, 0.65, 0.65);
  const gateStripGeo = new THREE.PlaneGeometry(19.5, 2.2);
  const speedGlowMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const driftGlowMat = new THREE.MeshBasicMaterial({
    color: 0xf472b6,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  disposables.push(gatePillarGeo, gateBeamGeo, gateStripGeo, speedGlowMat, driftGlowMat);
  for (const gd of gateDefs) {
    const mat = gd.kind === 'speed' ? speedGlowMat : driftGlowMat;
    const grp = new THREE.Group();
    grp.position.set(gd.x, 0, gd.z);
    grp.rotation.y = gd.rotY;
    const pL = new THREE.Mesh(gatePillarGeo, mat);
    pL.position.set(-9.8, 3.6, 0);
    const pR = new THREE.Mesh(gatePillarGeo, mat);
    pR.position.set(9.8, 3.6, 0);
    const topBar = new THREE.Mesh(gateBeamGeo, mat);
    topBar.position.set(0, 7.0, 0);
    const strip = new THREE.Mesh(gateStripGeo, mat);
    strip.rotation.x = -Math.PI / 2;
    strip.position.y = 0.08;
    grp.add(pL, pR, topBar, strip);
    scene.add(freezeStatic(grp));
    challengeGates.push({
      id: gd.id,
      x: gd.x,
      z: gd.z,
      kind: gd.kind,
      labelAr: gd.labelAr,
      targetVal: gd.targetVal,
    });
  }

  optimizeStaticScene(scene, sectorGroups, distanceGroups, track);

  return {
    solids,
    fuelStations,
    checkpoints,
    speedBumps,
    challengeGates,
    update: (dt: number, now: number, reflectionStrength: number, camX: number, camZ: number) => {
      uTime.value = now;
      uReflectionBoost.value = reflectionStrength;
      // اللمعان للطريق المبلول فقط
      const wet = reflectionStrength > 1.05;
      const targetEnvBoost = reflectionStrength <= 0.05 ? 0.0 : wet ? 2.4 : 0.6;
      if (Math.abs(roadMat.envMapIntensity - targetEnvBoost) > 0.05) {
        roadMat.envMapIntensity = targetEnvBoost;
        roadMat.clearcoat = wet ? 0.8 : 0.0;
        roadMat.clearcoatRoughness = wet ? 0.08 : 0.3;
        roadMat.roughness = wet ? 0.45 : 0.82;
        juncMat.envMapIntensity = targetEnvBoost * 0.92;
        juncMat.clearcoat = roadMat.clearcoat;
        juncMat.clearcoatRoughness = roadMat.clearcoatRoughness;
        const waterBoost =
          reflectionStrength <= 0.05
            ? 0.45
            : reflectionStrength > 1.05
              ? 3.1
              : 1.7 + reflectionStrength * 0.7;
        seaMat.envMapIntensity = waterBoost;
        nileMat.envMapIntensity = waterBoost;
      }
      const secDist = drawDistMode === 'short' ? 1400 : drawDistMode === 'medium' ? 2100 : 3000;
      const secMaxSq = secDist * secDist;
      for (let si = 0; si < TOTAL_SECTORS; si++) {
        const sc = sectorCenters[si];
        const sdx = sc.x - camX;
        const sdz = sc.z - camZ;
        sectorGroups[si].visible = sdx * sdx + sdz * sdz <= secMaxSq;
      }
      const dgDist = drawDistMode === 'short' ? 540 : drawDistMode === 'medium' ? 780 : 1100;
      const dgMaxSq = dgDist * dgDist;
      for (let di = 0; di < distanceGroups.length; di++) {
        const dg = distanceGroups[di];
        const ddx = dg.x - camX;
        const ddz = dg.z - camZ;
        const vis = ddx * ddx + ddz * ddz <= dgMaxSq;
        if (dg.obj.visible !== vis) {
          dg.obj.visible = vis;
          dg.obj.matrixWorldAutoUpdate = vis;
        }
      }
      waterNormal.offset.x = now * 0.015;
      waterNormal.offset.y = now * 0.01;
      surfStrip.position.z = Math.sin(now * 1.35) * 2.2;
      surfMat.opacity = 0.24 + 0.14 * Math.sin(now * 1.35);
      beaconMat.opacity = 0.3 + 0.7 * Math.abs(Math.sin(now * 2.2));
      const policePhase = Math.sin(now * 10.5) > 0;
      policeBeaconRedMat.emissiveIntensity = policePhase ? 6.5 : 0.35;
      policeBeaconBlueMat.emissiveIntensity = policePhase ? 0.35 : 6.5;

      // Urban Traffic Signals 16s Cycle (Green 6.5s -> Amber 1.5s -> Red 8.0s, opposite on B)
      const tlCycle = now % 16.0;
      tlGreenMatA.emissiveIntensity = tlCycle < 6.5 ? 3.5 : 0.08;
      tlAmberMatA.emissiveIntensity = tlCycle >= 6.5 && tlCycle < 8.0 ? 3.5 : 0.08;
      tlRedMatA.emissiveIntensity = tlCycle >= 8.0 ? 3.5 : 0.08;
      tlRedMatB.emissiveIntensity = tlCycle < 8.0 ? 3.5 : 0.08;
      tlGreenMatB.emissiveIntensity = tlCycle >= 8.0 && tlCycle < 14.5 ? 3.5 : 0.08;
      tlAmberMatB.emissiveIntensity = tlCycle >= 14.5 ? 3.5 : 0.08;

      for (const vs of vessels) {
        const s = now * vs.speed + vs.phase;
        vs.group.position.z = vs.baseZ + Math.sin(s) * vs.range;
        vs.group.position.y = -0.44 + Math.sin(now * 1.8 + vs.phase) * 0.08;
        vs.group.rotation.z = Math.sin(now * 1.4 + vs.phase) * 0.03;
        vs.group.rotation.y = Math.cos(s) >= 0 ? 0 : Math.PI;
      }

      if (monorailTrain) {
        const monoPhase = ((now * 0.038 + 0.42) % 1.0) * 2.0 - 1.0;
        monorailTrain.position.x = monoPhase * 340;
      }

      for (let k = LF.length - 1; k >= 0; k--) {
        const f = LF[k];
        const l = LP[f.i];
        const t = (f.t += dt);
        const ang =
          t < 0.8
            ? 1.5 * Math.pow(t / 0.8, 2)
            : 1.5 - 0.14 * Math.exp(-(t - 0.8) * 7) * Math.abs(Math.sin((t - 0.8) * 16));
        setLamp(f.i, ang, f.fx, f.fz);
        const pI = poleSecs[l.sec];
        const hI = headSecs[l.sec];
        if (pI) pI.instanceMatrix.needsUpdate = true;
        if (hI) hI.instanceMatrix.needsUpdate = true;
        if (!f.landed && t >= 0.8) {
          f.landed = 1;
          emitSparks(l.x + f.fx * 7.5, 0.6, l.z + f.fz * 7.5, 24);
        }
        const on = t < 0.25 ? true : t < 1.2 ? Math.sin(t * 45) > 0.3 : false;
        if (on !== f.on) {
          f.on = on;
          setLampLightState(f.i, on);
        }
        if (t > 2.5) {
          setLamp(f.i, 1.5, f.fx, f.fz);
          LF.splice(k, 1);
        }
      }

      for (const s of sparks) {
        if (s.userData.life > 0) {
          s.userData.life -= dt * 1.5;
          s.userData.vel.y -= 18 * dt;
          s.position.addScaledVector(s.userData.vel, dt);
          if (s.position.y < 0.1) {
            s.position.y = 0.1;
            s.userData.vel.y *= -0.3;
          }
          (s.material as THREE.SpriteMaterial).opacity = Math.max(0, s.userData.life);
          if (s.userData.life <= 0) s.visible = false;
        }
      }
    },
    checkLampHit: (px, pz, sv, vx, vz, onImpact) => {
      if (sv < 3) return { vx, vz, hit: false };
      let hit = false;
      const kx = Math.floor(px / 30);
      const kz = Math.floor(pz / 30);
      for (let a = -1; a <= 1; a++) {
        for (let b = -1; b <= 1; b++) {
          const cell = LG[`${kx + a},${kz + b}`];
          if (!cell) continue;
          for (const i of cell) {
            const l = LP[i];
            if (l.st) continue;
            const dx = px - l.x;
            const dz = pz - l.z;
            if (dx * dx + dz * dz < 6.2) {
              const vv = Math.hypot(vx, vz) || 1;
              l.st = 1;
              LF.push({ i, t: 0, fx: vx / vv, fz: vz / vv, landed: 0, on: true });
              emitSparks(l.x, 1.3, l.z, 22);
              vx *= 0.82;
              vz *= 0.82;
              onImpact(0.75);
              hit = true;
            }
          }
        }
      }
      return { vx, vz, hit };
    },
    setDayNightState: (nightBlend, goldenBlend) => {
      const nb = THREE.MathUtils.clamp(nightBlend, 0, 1);
      const gb = THREE.MathUtils.clamp(goldenBlend, 0, 1);
      const nightGlow = THREE.MathUtils.clamp(nb * 1.0 + gb * 0.42, 0, 1);
      const showLamps = nightGlow > 0.025;

      poolMat.opacity = nb * 0.42 + gb * 0.14;
      coneMat.opacity = nb * 0.12 + gb * 0.05;
      lgPMat.opacity = nb * 0.7 + gb * 0.25;
      if (pyramidGlowMat) pyramidGlowMat.opacity = nb * 0.44 + gb * 0.22;

      coneSecs.forEach((c) => {
        if (c) c.visible = showLamps;
      });
      poolSecs.forEach((p) => {
        if (p) p.visible = showLamps;
      });
      lgPSecs.forEach((p) => {
        if (p) p.visible = showLamps;
      });

      const bldgEm = 0.05 + nb * 1.6 + gb * 0.45;
      buildingMaterials.forEach((m) => {
        m.emissiveIntensity = bldgEm;
      });
      shopMat.emissiveIntensity = 0.06 + nb * 1.44 + gb * 0.5;
      quarterNightMats.forEach((m) => {
        m.emissiveIntensity = 0.12 + nb * 1.3 + gb * 0.4;
      });
      studCenterMat.opacity = 0.14 + nb * 0.84 + gb * 0.42;
      studEdgeMat.opacity = 0.12 + nb * 0.82 + gb * 0.44;
    },
    setDrawDistance: (mode) => {
      drawDistMode = mode;
    },
    setTextureAnisotropy: (aniso) => {
      const clamped = Math.max(1, Math.round(aniso));
      for (let i = 0; i < anisoTextures.length; i++) {
        if (anisoTextures[i].anisotropy !== clamped) {
          anisoTextures[i].anisotropy = clamped;
          anisoTextures[i].needsUpdate = true;
        }
      }
    },
    setPlanarReflection: (tex, matrix, mix) => {
      uReflectMap.value = tex || dummyReflectTex;
      uReflectMatrix.value.copy(matrix);
      uPlanarReflMix.value = mix;
    },
    setGroundRoadsVisible: (visible) => {
      for (let i = 0; i < groundRoadMeshes.length; i++) {
        groundRoadMeshes[i].visible = visible;
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

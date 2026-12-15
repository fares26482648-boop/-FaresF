import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addRoadGrain } from './detail';

// Expanded city-scale arena bounds (6.4 km x 6.4 km playable area)
export const WORLD_MIN_X = -3200;
export const WORLD_MAX_X = 3200;
export const WORLD_MIN_Z = -3200;
export const WORLD_MAX_Z = 3200;

export const PLAY_MIN_X = -3160;
export const PLAY_MAX_X = 3160;
export const PLAY_MIN_Z = -3160;
export const PLAY_MAX_Z = 3160;

export type CityRoadTier = 'highway' | 'beltway' | 'avenue' | 'connector';

export interface CityRoadSegment {
  orientation: 'ns' | 'ew';
  coord: number; // x for 'ns', z for 'ew'
  min: number; // start z for 'ns', start x for 'ew'
  max: number; // end z for 'ns', end x for 'ew'
  width: number; // asphalt width in meters
  sidewalk: number; // sidewalk width per side in meters
  grass: number; // grass shoulder width per side in meters
  tier: CityRoadTier;
  labelAr: string;
}

// Complete straight city road layout built from the exact textures/materials of the user's GitHub road asset.
// All coordinates are in meters, centered at (0, 0) so spawn lands right on the grand central highway.
export const CITY_ROADS: CityRoadSegment[] = [
  // Grand central straight highways crossing the entire 6.4 km world
  {
    orientation: 'ns',
    coord: 0,
    min: -3180,
    max: 3180,
    width: 30,
    sidewalk: 6.5,
    grass: 15,
    tier: 'highway',
    labelAr: 'الطريق السريع المركزي (شمال - جنوب)',
  },
  {
    orientation: 'ew',
    coord: 0,
    min: -3180,
    max: 3180,
    width: 30,
    sidewalk: 6.5,
    grass: 15,
    tier: 'highway',
    labelAr: 'الطريق السريع المركزي (شرق - غرب)',
  },

  // Outer straight ring beltway (4.8 km x 4.8 km loop)
  {
    orientation: 'ns',
    coord: -2400,
    min: -2400,
    max: 2400,
    width: 26,
    sidewalk: 6,
    grass: 13,
    tier: 'beltway',
    labelAr: 'الطريق الدائري الغربي',
  },
  {
    orientation: 'ns',
    coord: 2400,
    min: -2400,
    max: 2400,
    width: 26,
    sidewalk: 6,
    grass: 13,
    tier: 'beltway',
    labelAr: 'الطريق الدائري الشرقي',
  },
  {
    orientation: 'ew',
    coord: -2400,
    min: -2830,
    max: 2830,
    width: 26,
    sidewalk: 6,
    grass: 13,
    tier: 'beltway',
    labelAr: 'الطريق الدائري الشمالي',
  },
  {
    orientation: 'ew',
    coord: 2400,
    min: -2830,
    max: 2830,
    width: 26,
    sidewalk: 6,
    grass: 13,
    tier: 'beltway',
    labelAr: 'الطريق الدائري الجنوبي',
  },

  // North-South City Avenues (creates clean buildable blocks across the city)
  ...[-1600, -800, 800, 1600].map(
    (x): CityRoadSegment => ({
      orientation: 'ns',
      coord: x,
      min: -2400,
      max: 2400,
      width: 22,
      sidewalk: 5,
      grass: 11,
      tier: 'avenue',
      labelAr: 'شارع المدينة الرئيسي',
    })
  ),

  // East-West City Avenues
  ...[-1600, -800, 800, 1600].map(
    (z): CityRoadSegment => ({
      orientation: 'ew',
      coord: z,
      min: -2400,
      max: 2400,
      width: 22,
      sidewalk: 5,
      grass: 11,
      tier: 'avenue',
      labelAr: 'شارع المدينة الرئيسي',
    })
  ),

  // Outer connectors linking the ring beltway to the East & West curved scenic parkways
  ...[-1200, 1200].flatMap((z): CityRoadSegment[] => [
    {
      orientation: 'ew',
      coord: z,
      min: -2830,
      max: -2400,
      width: 20,
      sidewalk: 4.5,
      grass: 10,
      tier: 'connector',
      labelAr: 'وصلة الطريق المنحني الغربي',
    },
    {
      orientation: 'ew',
      coord: z,
      min: 2400,
      max: 2830,
      width: 20,
      sidewalk: 4.5,
      grass: 10,
      tier: 'connector',
      labelAr: 'وصلة الطريق المنحني الشرقي',
    },
  ]),
];

// East & West scenic parkways rendered with the original curved GitHub american_road.glb model
export const CURVED_PARKWAY_XS = [-2800, 2800];
export const CURVED_PARKWAY_HALF_LEN = 2400;

// The supplied road asset from the user's GitHub repository.
const arenaRoadLoader = new GLTFLoader();
let arenaRoadLoad: Promise<GLTF> | null = null;

function loadArenaRoad(): Promise<GLTF> {
  if (!arenaRoadLoad) {
    arenaRoadLoad = arenaRoadLoader.loadAsync(
      'https://raw.githubusercontent.com/fares26482648-boop/-FaresF/main/assets/american_road.glb'
    );
    arenaRoadLoad.catch(() => {
      arenaRoadLoad = null;
    });
  }
  return arenaRoadLoad;
}

// Scale multipliers applied on top of the GLB's native scale for the curved scenic parkways:
// - WIDTH_SCALE = 0.075 => ~21.3 m asphalt, ~31 m with sidewalks, ~54 m with grass shoulders
// - LENGTH_SCALE = 0.04 => ~400 m per section; 12 chained sections => ~4.8 km per parkway
const CURVED_WIDTH_SCALE = 0.075;
const CURVED_LENGTH_SCALE = 0.04;
const CURVED_CHAIN_COUNT = 12;

// Layered Y heights (strictly separated to prevent Z-fighting at any distance)
const Y_CURVED_GRASS = 0.048;
const Y_GRASS_NS = 0.052;
const Y_GRASS_EW = 0.056;
const Y_CURVED_SIDEWALK = 0.068;
const Y_SIDEWALK_NS = 0.072;
const Y_SIDEWALK_EW = 0.076;
const Y_CURVED_ROAD = 0.090;
const Y_ROAD_NS = 0.094;
const Y_ROAD_EW = 0.098;
const Y_INTERSECTION = 0.105;

interface RoadMaterialsBundle {
  roadNS: THREE.MeshStandardMaterial;
  roadEW: THREE.MeshStandardMaterial;
  sidewalkNS: THREE.MeshStandardMaterial;
  sidewalkEW: THREE.MeshStandardMaterial;
  grassNS: THREE.MeshStandardMaterial;
  grassEW: THREE.MeshStandardMaterial;
  intersection: THREE.MeshStandardMaterial;
}

function getCurvedLayerY(matName: string): number {
  const n = matName.toLowerCase();
  if (n.includes('road')) return Y_CURVED_ROAD;
  if (n.includes('sidewalk')) return Y_CURVED_SIDEWALK;
  return Y_CURVED_GRASS;
}

function configureRoadMaterial(
  sourceMat: THREE.MeshStandardMaterial,
  anisotropy: number,
  polygonOffsetFactor: number,
  polygonOffsetUnits: number,
  doubleSide: boolean
): THREE.MeshStandardMaterial {
  const mat = sourceMat.clone();
  mat.side = doubleSide ? THREE.DoubleSide : THREE.FrontSide;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = polygonOffsetFactor;
  mat.polygonOffsetUnits = polygonOffsetUnits;

  const maxAniso = Math.max(1, Math.min(16, Math.round(anisotropy)));
  for (const map of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap]) {
    if (map) {
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.anisotropy = maxAniso;
      map.needsUpdate = true;
    }
  }
  if (mat.map) {
    mat.map.colorSpace = THREE.SRGBColorSpace;
  }
  return mat;
}

/**
 * Extracts a clean, line-free asphalt patch directly from the loaded GLB RoadLines albedo image
 * so intersection squares match the exact color, tone, and grain of the user's road texture.
 */
function createCleanAsphaltMaterialFromRoad(
  roadMat: THREE.MeshStandardMaterial,
  anisotropy: number
): THREE.MeshStandardMaterial {
  const maxAniso = Math.max(1, Math.min(16, Math.round(anisotropy)));
  const fallback = new THREE.MeshStandardMaterial({
    color: 0x2b2f36,
    roughness: roadMat.roughness ?? 0.9,
    metalness: 0.03,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -5,
  });

  try {
    const img = roadMat.map?.image as CanvasImageSource | undefined;
    if (!img) return fallback;

    const sampleW = 128;
    const sampleH = 128;
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = sampleW;
    sampleCanvas.height = sampleH;
    const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!sCtx) return fallback;
    sCtx.drawImage(img, 0, 0, sampleW, sampleH);
    const data = sCtx.getImageData(0, 0, sampleW, sampleH).data;

    // Score each column inside [0.12..0.88] by darkness + low saturation + low vertical variance
    // so we pick pure asphalt and automatically avoid yellow/white painted lane markings.
    let bestCol = Math.floor(sampleW * 0.3);
    let bestScore = Infinity;
    const minCol = Math.floor(sampleW * 0.14);
    const maxCol = Math.floor(sampleW * 0.86);

    for (let x = minCol; x < maxCol - 10; x++) {
      let lumSum = 0;
      let lumSq = 0;
      let satSum = 0;
      let n = 0;
      for (let y = 0; y < sampleH; y += 2) {
        for (let dx = 0; dx < 10; dx += 2) {
          const idx = (y * sampleW + (x + dx)) * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          const sat = maxC - minC;
          lumSum += lum;
          lumSq += lum * lum;
          satSum += sat;
          n++;
        }
      }
      const mean = lumSum / n;
      const variance = Math.max(0, lumSq / n - mean * mean);
      const meanSat = satSum / n;
      // Strongly penalize bright markings, color saturation, and painted dashes
      const score = mean * 0.7 + meanSat * 4.0 + Math.sqrt(variance) * 3.5;
      if (score < bestScore) {
        bestScore = score;
        bestCol = x;
      }
    }

    // Tile the chosen clean asphalt strip cleanly onto a 256x256 texture
    const outCanvas = document.createElement('canvas');
    outCanvas.width = 256;
    outCanvas.height = 256;
    const oCtx = outCanvas.getContext('2d');
    if (!oCtx) return fallback;

    const stripW = 12;
    const tileW = 32;
    for (let tx = 0; tx < 256; tx += tileW) {
      oCtx.save();
      if (((tx / tileW) | 0) % 2 === 1) {
        oCtx.translate(tx + tileW, 0);
        oCtx.scale(-1, 1);
        oCtx.drawImage(sampleCanvas, bestCol, 0, stripW, sampleH, 0, 0, tileW, 256);
      } else {
        oCtx.drawImage(sampleCanvas, bestCol, 0, stripW, sampleH, tx, 0, tileW, 256);
      }
      oCtx.restore();
    }

    const asphaltTex = new THREE.CanvasTexture(outCanvas);
    asphaltTex.colorSpace = THREE.SRGBColorSpace;
    asphaltTex.wrapS = THREE.RepeatWrapping;
    asphaltTex.wrapT = THREE.RepeatWrapping;
    asphaltTex.anisotropy = maxAniso;
    asphaltTex.needsUpdate = true;

    fallback.dispose();
    const mat = new THREE.MeshStandardMaterial({
      map: asphaltTex,
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.03,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -5,
    });
    addRoadGrain(mat);
    return mat;
  } catch {
    return fallback;
  }
}

/**
 * Builds an upward-facing (+Y normal, CCW winding) flat rectangular strip with exact UV tiling.
 * For 'ns': runs along Z from [min..max], centered at x = coord spanning [offsetMin..offsetMax].
 * For 'ew': runs along X from [min..max], centered at z = coord spanning [offsetMin..offsetMax].
 */
function createFlatStripGeometry(
  orientation: 'ns' | 'ew',
  coord: number,
  min: number,
  max: number,
  offsetMin: number,
  offsetMax: number,
  y: number,
  u0: number,
  u1: number,
  vTileMeters: number
): THREE.BufferGeometry {
  const len = max - min;
  const vMax = len / Math.max(1, vTileMeters);
  const geo = new THREE.BufferGeometry();

  let positions: Float32Array;
  let uvs: Float32Array;

  if (orientation === 'ns') {
    const x0 = coord + offsetMin;
    const x1 = coord + offsetMax;
    const z0 = min;
    const z1 = max;
    // CCW when viewed from +Y: (x0,z0) -> (x0,z1) -> (x1,z1) -> (x1,z0)
    positions = new Float32Array([
      x0, y, z0,
      x0, y, z1,
      x1, y, z1,
      x1, y, z0,
    ]);
    uvs = new Float32Array([
      u0, 0,
      u0, vMax,
      u1, vMax,
      u1, 0,
    ]);
  } else {
    const x0 = min;
    const x1 = max;
    const z0 = coord + offsetMin;
    const z1 = coord + offsetMax;
    // CCW when viewed from +Y: (x0,z0) -> (x0,z1) -> (x1,z1) -> (x1,z0)
    positions = new Float32Array([
      x0, y, z0,
      x0, y, z1,
      x1, y, z1,
      x1, y, z0,
    ]);
    // Rotate UVs 90° so lane markings run smoothly along the X axis
    uvs = new Float32Array([
      u0, 0,
      u1, 0,
      u1, vMax,
      u0, vMax,
    ]);
  }

  const normals = new Float32Array([
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
  ]);
  const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

function createCapQuad(
  cx: number,
  cz: number,
  halfX: number,
  halfZ: number,
  y: number,
  tileMeters = 18
): THREE.BufferGeometry {
  const x0 = cx - halfX;
  const x1 = cx + halfX;
  const z0 = cz - halfZ;
  const z1 = cz + halfZ;
  const uMax = (halfX * 2) / tileMeters;
  const vMax = (halfZ * 2) / tileMeters;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array([
        x0, y, z0,
        x0, y, z1,
        x1, y, z1,
        x1, y, z0,
      ]),
      3
    )
  );
  geo.setAttribute(
    'normal',
    new THREE.BufferAttribute(
      new Float32Array([
        0, 1, 0,
        0, 1, 0,
        0, 1, 0,
        0, 1, 0,
      ]),
      3
    )
  );
  geo.setAttribute(
    'uv',
    new THREE.BufferAttribute(
      new Float32Array([
        0, 0,
        0, vMax,
        uMax, vMax,
        uMax, 0,
      ]),
      2
    )
  );
  geo.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1));
  return geo;
}

function buildMergedMesh(
  parts: THREE.BufferGeometry[],
  material: THREE.Material,
  name: string,
  outGeometries: THREE.BufferGeometry[]
): THREE.Mesh | null {
  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) return null;
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  outGeometries.push(merged);
  const mesh = new THREE.Mesh(merged, material);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

function buildStraightCityNetwork(
  target: THREE.Group,
  mats: RoadMaterialsBundle,
  geometries: THREE.BufferGeometry[]
): void {
  const roadNSGeos: THREE.BufferGeometry[] = [];
  const roadEWGeos: THREE.BufferGeometry[] = [];
  const sidewalkNSGeos: THREE.BufferGeometry[] = [];
  const sidewalkEWGeos: THREE.BufferGeometry[] = [];
  const grassNSGeos: THREE.BufferGeometry[] = [];
  const grassEWGeos: THREE.BufferGeometry[] = [];
  const intersectionGeos: THREE.BufferGeometry[] = [];

  for (const r of CITY_ROADS) {
    const hw = r.width * 0.5;
    const sw = r.sidewalk;
    const gw = r.grass;

    // Native GLB UV aspect ratios:
    // - RoadLines: 1 V cycle per ~0.93 * asphaltWidth
    // - Sidewalk01: 1 V cycle per ~1.42 * sidewalkWidth
    // - Grass02: 1 V cycle per ~0.61 * grassWidth
    const roadVTile = r.width * 0.93;
    const swVTile = sw * 1.42;
    const gwVTile = gw * 0.61;

    if (r.orientation === 'ns') {
      roadNSGeos.push(
        createFlatStripGeometry('ns', r.coord, r.min, r.max, -hw, hw, Y_ROAD_NS, 0, 1, roadVTile)
      );
      sidewalkNSGeos.push(
        createFlatStripGeometry(
          'ns',
          r.coord,
          r.min,
          r.max,
          -(hw + sw),
          -(hw - 0.8),
          Y_SIDEWALK_NS,
          0,
          1,
          swVTile
        ),
        createFlatStripGeometry(
          'ns',
          r.coord,
          r.min,
          r.max,
          hw - 0.8,
          hw + sw,
          Y_SIDEWALK_NS,
          0,
          1,
          swVTile
        )
      );
      grassNSGeos.push(
        createFlatStripGeometry(
          'ns',
          r.coord,
          r.min,
          r.max,
          -(hw + sw + gw),
          -(hw - 1.5),
          Y_GRASS_NS,
          0,
          1,
          gwVTile
        ),
        createFlatStripGeometry(
          'ns',
          r.coord,
          r.min,
          r.max,
          hw - 1.5,
          hw + sw + gw,
          Y_GRASS_NS,
          0,
          1,
          gwVTile
        )
      );
    } else {
      roadEWGeos.push(
        createFlatStripGeometry('ew', r.coord, r.min, r.max, -hw, hw, Y_ROAD_EW, 0, 1, roadVTile)
      );
      sidewalkEWGeos.push(
        createFlatStripGeometry(
          'ew',
          r.coord,
          r.min,
          r.max,
          -(hw + sw),
          -(hw - 0.8),
          Y_SIDEWALK_EW,
          0,
          1,
          swVTile
        ),
        createFlatStripGeometry(
          'ew',
          r.coord,
          r.min,
          r.max,
          hw - 0.8,
          hw + sw,
          Y_SIDEWALK_EW,
          0,
          1,
          swVTile
        )
      );
      grassEWGeos.push(
        createFlatStripGeometry(
          'ew',
          r.coord,
          r.min,
          r.max,
          -(hw + sw + gw),
          -(hw - 1.5),
          Y_GRASS_EW,
          0,
          1,
          gwVTile
        ),
        createFlatStripGeometry(
          'ew',
          r.coord,
          r.min,
          r.max,
          hw - 1.5,
          hw + sw + gw,
          Y_GRASS_EW,
          0,
          1,
          gwVTile
        )
      );
    }
  }

  // Seamless asphalt caps at every straight NS x EW intersection
  const nsRoads = CITY_ROADS.filter((r) => r.orientation === 'ns');
  const ewRoads = CITY_ROADS.filter((r) => r.orientation === 'ew');
  for (const ns of nsRoads) {
    for (const ew of ewRoads) {
      if (ew.min <= ns.coord && ns.coord <= ew.max && ns.min <= ew.coord && ew.coord <= ns.max) {
        intersectionGeos.push(
          createCapQuad(
            ns.coord,
            ew.coord,
            ns.width * 0.5 + 1.0,
            ew.width * 0.5 + 1.0,
            Y_INTERSECTION,
            18
          )
        );
      }
    }
  }

  // Clean junction pads where E-W highways/beltway/connectors meet the East & West curved parkways
  for (const px of CURVED_PARKWAY_XS) {
    for (const ew of ewRoads) {
      if (ew.min <= px && px <= ew.max) {
        intersectionGeos.push(
          createCapQuad(px, ew.coord, 14, ew.width * 0.5 + 1.5, Y_INTERSECTION, 18)
        );
      }
    }
  }

  const meshes = [
    buildMergedMesh(grassNSGeos, mats.grassNS, 'CityGrassNS', geometries),
    buildMergedMesh(grassEWGeos, mats.grassEW, 'CityGrassEW', geometries),
    buildMergedMesh(sidewalkNSGeos, mats.sidewalkNS, 'CitySidewalkNS', geometries),
    buildMergedMesh(sidewalkEWGeos, mats.sidewalkEW, 'CitySidewalkEW', geometries),
    buildMergedMesh(roadNSGeos, mats.roadNS, 'CityRoadsNS', geometries),
    buildMergedMesh(roadEWGeos, mats.roadEW, 'CityRoadsEW', geometries),
    buildMergedMesh(intersectionGeos, mats.intersection, 'CityIntersections', geometries),
  ];
  for (const m of meshes) {
    if (m) target.add(m);
  }
}

interface CurvedRoadSpec {
  prototype: THREE.Group;
  stepZ: number;
  sourceMaterials: {
    road: THREE.MeshStandardMaterial;
    sidewalk: THREE.MeshStandardMaterial;
    grass: THREE.MeshStandardMaterial;
  };
}

/**
 * Builds the chord-aligned curved scenic prototype from the user's real GitHub american_road.glb
 * and extracts its exact 3 PBR materials so the straight highways & city grid match seamlessly.
 */
function buildCurvedRoadPrototype(
  gltf: GLTF,
  anisotropy: number,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[]
): CurvedRoadSpec {
  const source = gltf.scene.clone(true);
  source.updateMatrixWorld(true);

  const baked: Array<{
    geometry: THREE.BufferGeometry;
    material: THREE.MeshStandardMaterial;
    matName: string;
  }> = [];

  let roadMinZ = Infinity;
  let roadMaxZ = -Infinity;
  let roadMat: THREE.MeshStandardMaterial | null = null;
  let sidewalkMat: THREE.MeshStandardMaterial | null = null;
  let grassMat: THREE.MeshStandardMaterial | null = null;

  source.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geometry = mesh.geometry.clone();
    geometry.applyMatrix4(mesh.matrixWorld);
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    if (!mat) return;
    const matName = mat.name || '';
    const lower = matName.toLowerCase();
    baked.push({ geometry, material: mat, matName });

    if (lower.includes('road')) {
      if (!roadMat) roadMat = mat;
      const pos = geometry.getAttribute('position');
      if (pos) {
        for (let i = 0; i < pos.count; i++) {
          const z = pos.getZ(i);
          if (z < roadMinZ) roadMinZ = z;
          if (z > roadMaxZ) roadMaxZ = z;
        }
      }
    } else if (lower.includes('sidewalk')) {
      if (!sidewalkMat) sidewalkMat = mat;
    } else if (lower.includes('grass')) {
      if (!grassMat) grassMat = mat;
    }
  });

  if (baked.length === 0 || !Number.isFinite(roadMinZ) || !roadMat) {
    throw new Error('American road GLB contains no renderable road meshes');
  }

  // Compute road endpoints & midpoint so we can align the overall chord strictly North-South
  // while keeping its graceful natural S-curve intact!
  const midZ = (roadMinZ + roadMaxZ) * 0.5;
  const band = (roadMaxZ - roadMinZ) * 0.025;
  let startSumX = 0;
  let startSumZ = 0;
  let startCount = 0;
  let endSumX = 0;
  let endSumZ = 0;
  let endCount = 0;
  let midSumX = 0;
  let midCount = 0;

  for (const item of baked) {
    if (!item.matName.toLowerCase().includes('road')) continue;
    const pos = item.geometry.getAttribute('position');
    if (!pos) continue;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      if (Math.abs(z - midZ) <= band) {
        midSumX += x;
        midCount++;
      }
      if (z <= roadMinZ + band) {
        startSumX += x;
        startSumZ += z;
        startCount++;
      }
      if (z >= roadMaxZ - band) {
        endSumX += x;
        endSumZ += z;
        endCount++;
      }
    }
  }

  const startX = startCount > 0 ? startSumX / startCount : 0;
  const startZ = startCount > 0 ? startSumZ / startCount : roadMinZ;
  const endX = endCount > 0 ? endSumX / endCount : 0;
  const endZ = endCount > 0 ? endSumZ / endCount : roadMaxZ;
  const centerX = midCount > 0 ? midSumX / midCount : (startX + endX) * 0.5;
  const centerZ = midZ;

  // Rotation angle in XZ after applying width/length scale to make endpoints align on X = 0
  const scaledDx = (endX - startX) * CURVED_WIDTH_SCALE;
  const scaledDz = (endZ - startZ) * CURVED_LENGTH_SCALE;
  const yawAlign = -Math.atan2(scaledDx, scaledDz);
  const cosA = Math.cos(yawAlign);
  const sinA = Math.sin(yawAlign);
  const stepZ = Math.hypot(scaledDx, scaledDz);

  const prototype = new THREE.Group();
  for (const item of baked) {
    const geometry = item.geometry;
    const position = geometry.getAttribute('position');
    const layerY = getCurvedLayerY(item.matName);
    if (position) {
      for (let i = 0; i < position.count; i++) {
        const sx = (position.getX(i) - centerX) * CURVED_WIDTH_SCALE;
        const sz = (position.getZ(i) - centerZ) * CURVED_LENGTH_SCALE;
        const rx = sx * cosA - sz * sinA;
        const rz = sx * sinA + sz * cosA;
        position.setXYZ(i, rx, layerY, rz);
      }
      position.needsUpdate = true;
    }

    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometries.push(geometry);

    const lower = item.matName.toLowerCase();
    const factor = lower.includes('road') ? -2 : lower.includes('sidewalk') ? -1 : 0;
    const units = lower.includes('road') ? -2 : lower.includes('sidewalk') ? -1 : 0;
    const mat = configureRoadMaterial(item.material, anisotropy, factor, units, true);
    materials.push(mat);

    const mesh = new THREE.Mesh(geometry, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = true;
    prototype.add(mesh);
  }

  return {
    prototype,
    stepZ,
    sourceMaterials: {
      road: roadMat,
      sidewalk: sidewalkMat ?? roadMat,
      grass: grassMat ?? roadMat,
    },
  };
}

function addCurvedParkways(target: THREE.Group, spec: CurvedRoadSpec): void {
  const half = Math.floor(CURVED_CHAIN_COUNT / 2);
  const dz = spec.stepZ * 0.995; // subtle overlap to seal every joint cleanly
  for (const parkwayX of CURVED_PARKWAY_XS) {
    const group = new THREE.Group();
    group.name = parkwayX < 0 ? 'WestCurvedParkway' : 'EastCurvedParkway';
    for (let i = -half; i < half; i++) {
      const seg = spec.prototype.clone(true);
      seg.position.set(parkwayX, 0, (i + 0.5) * dz);
      group.add(seg);
    }
    target.add(group);
  }
}

export interface SolidBox {
  x: number;
  z: number;
  hw: number;
  hd: number;
  h: number;
  obb?: { hw: number; hl: number; heading: number };
}

export interface FuelStationZone {
  x: number;
  z: number;
  radius: number;
  nameAr: string;
}

export interface CheckpointZone {
  id: string;
  x: number;
  z: number;
  speedLimit: number;
  nameAr: string;
}

export interface SpeedBumpZone {
  x: number;
  z: number;
  radius: number;
  ux: number;
  uz: number;
  halfW: number;
  halfL: number;
}

export interface ChallengeGateZone {
  id: string;
  x: number;
  z: number;
  kind: 'speed' | 'drift';
  targetVal: number;
  labelAr: string;
}

export interface CityWorld {
  fuelStations: FuelStationZone[];
  checkpoints: CheckpointZone[];
  solids: Record<string, SolidBox[]>;
  speedBumps: SpeedBumpZone[];
  challengeGates: ChallengeGateZone[];
  checkLampHit: (
    px: number,
    pz: number,
    speedMs: number,
    vx: number,
    vz: number,
    onCrash?: (strength: number) => void
  ) => { hit: boolean; vx: number; vz: number };
  setDrawDistance: (dist: string | number) => void;
  setDayNightState: (nightBlend: number, goldenBlend: number) => void;
  setTextureAnisotropy: (anisotropy: number) => void;
  update: (
    dt: number,
    now: number,
    reflectionStrength: number,
    px: number,
    pz: number,
    roadWetness?: number
  ) => void;
  dispose: () => void;
}

export function getLocationLabelAr(x: number, z: number, _y = 0): string {
  for (const r of CITY_ROADS) {
    const hw = r.width * 0.5 + r.sidewalk;
    if (r.orientation === 'ns') {
      if (Math.abs(x - r.coord) <= hw && z >= r.min && z <= r.max) return r.labelAr;
    } else {
      if (Math.abs(z - r.coord) <= hw && x >= r.min && x <= r.max) return r.labelAr;
    }
  }
  if (Math.abs(z) <= CURVED_PARKWAY_HALF_LEN) {
    if (Math.abs(x - 2800) <= 55) return 'الطريق المنحني الشرقي';
    if (Math.abs(x + 2800) <= 55) return 'الطريق المنحني الغربي';
  }
  return 'أراضي المدينة المفتوحة';
}

export function getRoadElevationAt(_x: number, _z: number, _curY = 0): number {
  return 0;
}

export function getRoadSurfaceY(_x: number, _z: number): number {
  return Y_INTERSECTION;
}

export function getMinRoadDistance(x: number, z: number): { dist: number } {
  let minD = Infinity;
  for (const r of CITY_ROADS) {
    const hw = r.width * 0.5;
    if (r.orientation === 'ns') {
      const dz = z < r.min ? r.min - z : z > r.max ? z - r.max : 0;
      const dx = Math.max(0, Math.abs(x - r.coord) - hw);
      const d = Math.hypot(dx, dz);
      if (d < minD) minD = d;
    } else {
      const dx = x < r.min ? r.min - x : x > r.max ? x - r.max : 0;
      const dz = Math.max(0, Math.abs(z - r.coord) - hw);
      const d = Math.hypot(dx, dz);
      if (d < minD) minD = d;
    }
  }
  for (const px of CURVED_PARKWAY_XS) {
    const dz =
      z < -CURVED_PARKWAY_HALF_LEN
        ? -CURVED_PARKWAY_HALF_LEN - z
        : z > CURVED_PARKWAY_HALF_LEN
        ? z - CURVED_PARKWAY_HALF_LEN
        : 0;
    const dx = Math.max(0, Math.abs(x - px) - 24);
    const d = Math.hypot(dx, dz);
    if (d < minD) minD = d;
  }
  return { dist: Number.isFinite(minD) ? minD : 0 };
}

function createArenaGridTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#242933';
    g.fillRect(0, 0, 512, 512);

    // Subtle aggregate variation
    for (let i = 0; i < 1800; i++) {
      const rx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      const ry = (Math.sin(i * 78.233) * 43758.5453) % 1;
      const x = Math.abs(rx) * 512;
      const y = Math.abs(ry) * 512;
      g.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.04)';
      g.fillRect(x, y, 2, 2);
    }

    // Subtle ground grid lines matching city blocks
    g.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    g.lineWidth = 2;
    g.strokeRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(148, 163, 184, 0.035)';
    g.lineWidth = 1;
    for (let p = 128; p < 512; p += 128) {
      g.beginPath();
      g.moveTo(p, 0);
      g.lineTo(p, 512);
      g.stroke();
      g.beginPath();
      g.moveTo(0, p);
      g.lineTo(512, p);
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(224, 224);
  tex.anisotropy = Math.max(1, Math.min(16, Math.round(anisotropy)));
  return tex;
}

export function buildOpenArenaWorld(scene: THREE.Scene, anisotropy = 4): CityWorld {
  const root = new THREE.Group();
  scene.add(root);
  let disposed = false;
  const roadGeometries: THREE.BufferGeometry[] = [];
  const roadMaterials: THREE.Material[] = [];
  const ownedRoadTextures: THREE.Texture[] = [];
  const roadRoot = new THREE.Group();
  roadRoot.name = 'AmericanCityRoadNetwork';
  root.add(roadRoot);

  loadArenaRoad()
    .then((gltf) => {
      if (disposed) return;

      const curvedSpec = buildCurvedRoadPrototype(gltf, anisotropy, roadGeometries, roadMaterials);
      addCurvedParkways(roadRoot, curvedSpec);

      const { road, sidewalk, grass } = curvedSpec.sourceMaterials;
      const intersectionMat = createCleanAsphaltMaterialFromRoad(road, anisotropy);
      if (intersectionMat.map) {
        ownedRoadTextures.push(intersectionMat.map);
      }
      const mats: RoadMaterialsBundle = {
        grassNS: configureRoadMaterial(grass, anisotropy, -1, -1, false),
        grassEW: configureRoadMaterial(grass, anisotropy, -1, -2, false),
        sidewalkNS: configureRoadMaterial(sidewalk, anisotropy, -2, -2, false),
        sidewalkEW: configureRoadMaterial(sidewalk, anisotropy, -2, -3, false),
        roadNS: configureRoadMaterial(road, anisotropy, -3, -3, false),
        roadEW: configureRoadMaterial(road, anisotropy, -3, -4, false),
        intersection: intersectionMat,
      };
      roadMaterials.push(
        mats.grassNS,
        mats.grassEW,
        mats.sidewalkNS,
        mats.sidewalkEW,
        mats.roadNS,
        mats.roadEW,
        mats.intersection
      );

      buildStraightCityNetwork(roadRoot, mats, roadGeometries);
    })
    .catch((error) => console.warn('American road asset failed to load', error));

  const tex = createArenaGridTexture(anisotropy);
  const groundGeo = new THREE.PlaneGeometry(12800, 12800);
  const groundMat = new THREE.MeshStandardMaterial({
    map: tex,
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.03,
  });
  addRoadGrain(groundMat);

  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  ground.receiveShadow = false;
  root.add(ground);

  // Low outer perimeter curb marking the expanded 6.4 km x 6.4 km city bounds
  const worldSpan = WORLD_MAX_X - WORLD_MIN_X;
  const curbMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.75,
    metalness: 0.1,
  });
  const wallN = new THREE.BoxGeometry(worldSpan, 0.9, 2.0);
  const wallE = new THREE.BoxGeometry(2.0, 0.9, worldSpan);

  const nMesh = new THREE.Mesh(wallN, curbMat);
  nMesh.position.set(0, 0.45, WORLD_MIN_Z);
  const sMesh = new THREE.Mesh(wallN, curbMat);
  sMesh.position.set(0, 0.45, WORLD_MAX_Z);
  const wMesh = new THREE.Mesh(wallE, curbMat);
  wMesh.position.set(WORLD_MIN_X, 0.45, 0);
  const eMesh = new THREE.Mesh(wallE, curbMat);
  eMesh.position.set(WORLD_MAX_X, 0.45, 0);
  root.add(nMesh, sMesh, wMesh, eMesh);

  return {
    fuelStations: [],
    checkpoints: [],
    solids: {},
    speedBumps: [],
    challengeGates: [],
    checkLampHit: (_px: number, _pz: number, _speedMs: number, vx: number, vz: number) => ({
      hit: false,
      vx,
      vz,
    }),
    setDrawDistance: () => {},
    setDayNightState: () => {},
    setTextureAnisotropy: (a: number) => {
      const clamped = Math.max(1, Math.min(16, Math.round(a)));
      tex.anisotropy = clamped;
      tex.needsUpdate = true;
      for (const m of roadMaterials) {
        const sm = m as THREE.MeshStandardMaterial;
        for (const map of [sm.map, sm.normalMap, sm.roughnessMap, sm.metalnessMap, sm.aoMap]) {
          if (map) {
            map.anisotropy = clamped;
            map.needsUpdate = true;
          }
        }
      }
    },
    update: () => {},
    dispose: () => {
      disposed = true;
      scene.remove(root);
      roadGeometries.forEach((g) => g.dispose());
      roadGeometries.length = 0;
      roadMaterials.forEach((m) => m.dispose());
      roadMaterials.length = 0;
      ownedRoadTextures.forEach((t) => t.dispose());
      ownedRoadTextures.length = 0;
      groundGeo.dispose();
      groundMat.dispose();
      tex.dispose();
      curbMat.dispose();
      wallN.dispose();
      wallE.dispose();
    },
  };
}

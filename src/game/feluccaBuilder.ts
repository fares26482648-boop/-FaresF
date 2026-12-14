import * as THREE from 'three';
import { createFeluccaTextures, FeluccaTextureSet } from './textures';

export interface SharedFeluccaAssets {
  textures: FeluccaTextureSet;
  hullOuterGeo: THREE.BufferGeometry;
  hullInnerGeo: THREE.BufferGeometry;
  deckGeo: THREE.BufferGeometry;
  gunwaleGeo: THREE.BufferGeometry;
  prowGeo: THREE.BufferGeometry;
  mastGeo: THREE.BufferGeometry;
  yardGeo: THREE.BufferGeometry;
  boomGeo: THREE.BufferGeometry;
  sailGeo: THREE.BufferGeometry;
  flagGeo: THREE.BufferGeometry;
  canopyRoofGeo: THREE.BufferGeometry;
  canopyTrimGeo: THREE.BufferGeometry;
  postGeo: THREE.BufferGeometry;
  railPostGeo: THREE.BufferGeometry;
  railBarGeo: THREE.BufferGeometry;
  tireFenderGeo: THREE.BufferGeometry;
  ropeCoilGeo: THREE.BufferGeometry;
  ropeRingGeo: THREE.BufferGeometry;
  stayGeo: THREE.BufferGeometry;
  benchBaseGeo: THREE.BufferGeometry;
  cushionLongGeo: THREE.BufferGeometry;
  cushionBackLongGeo: THREE.BufferGeometry;
  cushionSternGeo: THREE.BufferGeometry;
  hullMat: THREE.MeshStandardMaterial;
  innerWoodMat: THREE.MeshStandardMaterial;
  blueTrimMat: THREE.MeshStandardMaterial;
  timberMat: THREE.MeshStandardMaterial;
  ropeMat: THREE.MeshStandardMaterial;
  rubberTireMat: THREE.MeshStandardMaterial;
  sailMat: THREE.MeshStandardMaterial;
  canopyMat: THREE.MeshStandardMaterial;
  canopyTrimMat: THREE.MeshStandardMaterial;
  cushionMat: THREE.MeshStandardMaterial;
  flagMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export interface BuiltFelucca {
  group: THREE.Group;
  sailPivot: THREE.Group;
  flagPivot: THREE.Group;
}

/** Parametric hull half-beam & sheer/keel profile along u in [0..1] (0 = stern, 1 = bow) */
function hullSection(u: number): {
  z: number;
  halfBeam: number;
  keelY: number;
  sheerY: number;
} {
  // Stern at z = -6.8, bow tip at z = +7.2 (14.0m total length)
  const z = -6.8 + u * 14.0;

  // Wide beam amidships tapering smoothly to pointed prow and tucked stern
  let halfBeam: number;
  if (u < 0.14) {
    const t = u / 0.14;
    halfBeam = 0.72 + Math.sin(t * Math.PI * 0.5) * 0.88;
  } else if (u < 0.62) {
    const t = (u - 0.14) / 0.48;
    halfBeam = 1.60 + Math.sin(t * Math.PI) * 0.32;
  } else {
    const t = (u - 0.62) / 0.38;
    halfBeam = 1.60 * Math.pow(1 - t, 0.84);
  }
  halfBeam = Math.max(0.035, halfBeam);

  // Keel rises gently aft and curves sharply upward into stempost forward
  const keelY =
    u < 0.66
      ? -0.44 + Math.pow((0.36 - u) * 1.1, 2) * 0.95
      : -0.42 + Math.pow((u - 0.66) / 0.34, 2.05) * 1.98;

  // Classic Nile sheer sweep: gentle stern lift, low waist, upturned bow prow
  const sheerY =
    1.04 +
    Math.pow(Math.max(0, 0.42 - u) / 0.42, 1.8) * 0.34 +
    Math.pow(Math.max(0, u - 0.45) / 0.55, 2.15) * 0.86;

  return { z, halfBeam, keelY, sheerY };
}

function buildLoftedHullGeo(inset: number, inwardNormals: boolean): THREE.BufferGeometry {
  const Nz = 36;
  const Nv = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (const side of [-1, 1] as const) {
    const baseVertex = positions.length / 3;
    for (let i = 0; i <= Nz; i++) {
      const u = i / Nz;
      const { z, halfBeam, keelY, sheerY } = hullSection(u);
      const hb = Math.max(0.02, halfBeam - inset);
      const ky = keelY + inset * 0.6;
      const sy = sheerY - inset * 0.12;

      for (let j = 0; j <= Nv; j++) {
        const v = j / Nv;
        // Full rounded bilge curve from keel (v=0) up to flared gunwale (v=1)
        const flare = Math.pow(Math.sin(v * Math.PI * 0.5), 0.72);
        const x = side * hb * flare;
        const y = ky + (sy - ky) * Math.pow(v, 0.88);
        positions.push(x, y, z);
        uvs.push(u, v);
      }
    }

    const rowStride = Nv + 1;
    // Flip winding depending on port/starboard and outer/inner surface
    const flip = (side === 1) !== inwardNormals;
    for (let i = 0; i < Nz; i++) {
      for (let j = 0; j < Nv; j++) {
        const a = baseVertex + i * rowStride + j;
        const b = baseVertex + (i + 1) * rowStride + j;
        const c = baseVertex + (i + 1) * rowStride + (j + 1);
        const d = baseVertex + i * rowStride + (j + 1);
        if (flip) {
          indices.push(a, d, b, b, d, c);
        } else {
          indices.push(a, b, d, b, c, d);
        }
      }
    }
  }

  // Flat planked stern transom closure (u = 0)
  {
    const { z, halfBeam, keelY, sheerY } = hullSection(0);
    const hb = Math.max(0.02, halfBeam - inset);
    const ky = keelY + inset * 0.6;
    const sy = sheerY - inset * 0.12;
    const base = positions.length / 3;
    positions.push(-hb * 0.55, ky, z, hb * 0.55, ky, z, hb, sy, z, -hb, sy, z);
    uvs.push(0.02, 0.05, 0.08, 0.05, 0.08, 0.96, 0.02, 0.96);
    if (!inwardNormals) {
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    } else {
      indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildDeckGeo(): THREE.BufferGeometry {
  const Nz = 26;
  const Nx = 6;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= Nz; i++) {
    const u = 0.03 + (i / Nz) * 0.92;
    const { z, halfBeam, sheerY } = hullSection(u);
    const deckW = Math.max(0.08, halfBeam * 0.85);
    const deckY = 0.36 + (sheerY - 1.04) * 0.42;

    for (let j = 0; j <= Nx; j++) {
      const fx = (j / Nx) * 2 - 1;
      const camber = (1 - fx * fx) * 0.05;
      positions.push(fx * deckW, deckY + camber, z);
      uvs.push(u * 2.0, j / Nx);
    }
  }

  const stride = Nx + 1;
  for (let i = 0; i < Nz; i++) {
    for (let j = 0; j < Nx; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, d, b, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildGunwaleRailGeo(): THREE.BufferGeometry {
  const geoms: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1] as const) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 26; i++) {
      const u = i / 26;
      const { z, halfBeam, sheerY } = hullSection(u);
      pts.push(new THREE.Vector3(side * halfBeam, sheerY + 0.02, z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    geoms.push(new THREE.TubeGeometry(curve, 28, 0.075, 6, false));
  }
  return mergeSimpleGeos(geoms);
}

function buildBowStemGeo(): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const u = 0.72 + t * 0.30;
    const z = -6.8 + u * 14.0;
    const y = 0.04 + Math.pow(t, 1.55) * 2.15;
    pts.push(new THREE.Vector3(0, y, z));
  }
  // Curved forward beak tip just like traditional Nile feluccas
  pts.push(new THREE.Vector3(0, 2.34, 7.56));
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, 18, 0.095, 7, false);
}

/**
 * Curved lateen sail triangle mapped so:
 * - UV (0, 0) = tack (mast lower front)
 * - UV (0, 1) = peak (mast top)
 * - UV (1, 0) = clew (aft boom end)
 * Aligns perfectly with the diagonal red/blue stripes and upright Golden Eagle in sailTex.
 */
function buildCamperedLateenSailGeo(): THREE.BufferGeometry {
  const Nu = 18;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Triangle vertices in sailPivot local space (mast stands at z=0, x=0):
  // Tack: (0, 0.45, 0.0)
  // Peak: (0, 10.15, 0.0)
  // Clew: (0, 1.45, -7.85)
  const vertexGrid: number[][] = [];
  for (let i = 0; i <= Nu; i++) {
    const s = i / Nu; // toward clew (u)
    const maxV = 1 - s;
    const jCount = Math.max(1, Nu - i);
    const row: number[] = [];
    for (let j = 0; j <= jCount; j++) {
      const t = i === Nu ? 0 : (j / jCount) * maxV; // up toward peak (v)
      const wTack = Math.max(0, 1 - s - t);
      const y = wTack * 0.45 + t * 10.15 + s * 1.45;
      const z = s * -7.85;
      // Gentle natural wind belly peaking at the center of the triangular cloth
      const edgeDist = Math.min(s, t, wTack);
      const belly = Math.sin(Math.min(1, edgeDist * 3.1) * Math.PI * 0.5) * 0.56;
      positions.push(belly, y, z);
      uvs.push(s, t);
      row.push(positions.length / 3 - 1);
    }
    vertexGrid.push(row);
  }

  for (let i = 0; i < Nu; i++) {
    const r0 = vertexGrid[i];
    const r1 = vertexGrid[i + 1];
    const m = r1.length - 1;
    for (let j = 0; j < m; j++) {
      indices.push(r0[j], r1[j], r0[j + 1]);
      indices.push(r0[j + 1], r1[j], r1[j + 1]);
    }
    // Tip triangle closing row
    indices.push(r0[m], r1[m], r0[m + 1]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildSubdividedFlagGeo(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(1.55, 0.96, 8, 3);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    // Shift so x = 0 is anchored at the masthead, extending toward -Z after rotation
    const lx = x + 0.775;
    pos.setX(i, lx);
    pos.setZ(i, Math.sin((lx / 1.55) * Math.PI * 2.2) * 0.09 * (lx / 1.55));
  }
  geo.computeVertexNormals();
  return geo;
}

function buildArchedCanopyGeo(width: number, len: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, len, 10, 6);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const nx = x / (width * 0.5);
    pos.setY(i, (1 - nx * nx) * 0.24);
  }
  geo.computeVertexNormals();
  return geo;
}

function orientSegmentCylinder(
  radiusTop: number,
  radiusBot: number,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  radialSegs = 8
): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(p2, p1);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radiusTop, radiusBot, len, radialSegs);
  const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize()
  );
  const mat = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(mat);
  return geo;
}

function mergeSimpleGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : g.attributes.position.count;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of geos) {
    const pos = g.attributes.position;
    if (!g.attributes.normal) g.computeVertexNormals();
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    positions.set(pos.array as Float32Array, vOffset * 3);
    normals.set(norm.array as Float32Array, vOffset * 3);
    if (uv) {
      uvs.set(uv.array as Float32Array, vOffset * 2);
    }
    if (g.index) {
      const idx = g.index.array;
      for (let k = 0; k < idx.length; k++) {
        indices[iOffset + k] = idx[k] + vOffset;
      }
      iOffset += idx.length;
    } else {
      for (let k = 0; k < pos.count; k++) {
        indices[iOffset + k] = vOffset + k;
      }
      iOffset += pos.count;
    }
    vOffset += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

export function createSharedFeluccaAssets(anisotropy: number): SharedFeluccaAssets {
  const textures = createFeluccaTextures(anisotropy);
  const disposables: { dispose: () => void }[] = [
    textures.hullTex,
    textures.hullNormal,
    textures.sailTex,
    textures.canopyTex,
    textures.cushionTex,
    textures.flagTex,
  ];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const hullOuterGeo = track(buildLoftedHullGeo(0, false));
  const hullInnerGeo = track(buildLoftedHullGeo(0.09, true));
  const deckGeo = track(buildDeckGeo());
  const gunwaleGeo = track(buildGunwaleRailGeo());
  const prowGeo = track(buildBowStemGeo());
  const mastGeo = track(new THREE.CylinderGeometry(0.1, 0.16, 12.1, 10));
  const yardGeo = track(
    orientSegmentCylinder(
      0.06,
      0.105,
      new THREE.Vector3(0, 10.65, 0.52),
      new THREE.Vector3(0, 1.05, -8.35),
      8
    )
  );
  const boomGeo = track(
    orientSegmentCylinder(
      0.055,
      0.075,
      new THREE.Vector3(0, 0.45, 0.05),
      new THREE.Vector3(0, 1.48, -7.95),
      7
    )
  );
  const sailGeo = track(buildCamperedLateenSailGeo());
  const flagGeo = track(buildSubdividedFlagGeo());
  const canopyRoofGeo = track(buildArchedCanopyGeo(2.86, 4.75));
  const canopyTrimGeo = track(new THREE.BoxGeometry(2.9, 0.12, 4.78));
  const postGeo = track(new THREE.CylinderGeometry(0.055, 0.065, 1.85, 7));
  const railPostGeo = track(new THREE.CylinderGeometry(0.036, 0.042, 0.44, 6));
  const railBarGeo = track(new THREE.CylinderGeometry(0.032, 0.032, 9.2, 6));
  railBarGeo.rotateX(Math.PI / 2);

  const tireFenderGeo = track(new THREE.TorusGeometry(0.36, 0.125, 10, 18));
  tireFenderGeo.rotateY(Math.PI / 2);
  const ropeCoilGeo = track(new THREE.TorusGeometry(0.14, 0.038, 7, 14));
  const ropeRingGeo = track(new THREE.TorusGeometry(0.165, 0.032, 7, 14));
  ropeRingGeo.rotateX(Math.PI / 2);
  const stayGeo = track(new THREE.CylinderGeometry(0.018, 0.018, 1.0, 5));

  const benchBaseGeo = track(new THREE.BoxGeometry(0.68, 0.34, 4.45));
  const cushionLongGeo = track(new THREE.BoxGeometry(0.62, 0.22, 4.35));
  const cushionBackLongGeo = track(new THREE.BoxGeometry(0.18, 0.44, 4.35));
  const cushionSternGeo = track(new THREE.BoxGeometry(2.35, 0.22, 0.62));

  const hullMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.hullTex,
      normalMap: textures.hullNormal,
      normalScale: new THREE.Vector2(1.3, 1.3),
      roughness: 0.78,
      metalness: 0.02,
      side: THREE.FrontSide,
    })
  );
  const innerWoodMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x7c5534,
      normalMap: textures.hullNormal,
      roughness: 0.84,
      metalness: 0.02,
      side: THREE.FrontSide,
    })
  );
  const blueTrimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      roughness: 0.62,
      metalness: 0.06,
    })
  );
  const timberMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x9b6d3f,
      roughness: 0.82,
      metalness: 0.02,
    })
  );
  const ropeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xc2a472,
      roughness: 0.9,
    })
  );
  const rubberTireMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x16181c,
      roughness: 0.88,
      metalness: 0.04,
    })
  );
  const sailMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.sailTex,
      roughness: 0.76,
      metalness: 0.01,
      side: THREE.DoubleSide,
    })
  );
  const canopyMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.canopyTex,
      roughness: 0.88,
      side: THREE.DoubleSide,
    })
  );
  const canopyTrimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x6f4824,
      roughness: 0.86,
    })
  );
  const cushionMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.cushionTex,
      roughness: 0.86,
    })
  );
  const flagMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.flagTex,
      roughness: 0.72,
      side: THREE.DoubleSide,
    })
  );

  return {
    textures,
    hullOuterGeo,
    hullInnerGeo,
    deckGeo,
    gunwaleGeo,
    prowGeo,
    mastGeo,
    yardGeo,
    boomGeo,
    sailGeo,
    flagGeo,
    canopyRoofGeo,
    canopyTrimGeo,
    postGeo,
    railPostGeo,
    railBarGeo,
    tireFenderGeo,
    ropeCoilGeo,
    ropeRingGeo,
    stayGeo,
    benchBaseGeo,
    cushionLongGeo,
    cushionBackLongGeo,
    cushionSternGeo,
    hullMat,
    innerWoodMat,
    blueTrimMat,
    timberMat,
    ropeMat,
    rubberTireMat,
    sailMat,
    canopyMat,
    canopyTrimMat,
    cushionMat,
    flagMat,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

/**
 * High-detail 3D Egyptian Nile Felucca matching authentic Nile craft:
 * planked hull with terracotta lower hull + red stripes + blue gunwale & bow prow + Eye of Horus,
 * 4 black tire fenders per side, woven reed sunshade canopy over kilim seating,
 * tall rope-lashed timber mast, lateen sail with red/blue bands & Eagle of Saladin, and Egyptian flag.
 */
export function buildEgyptianFelucca(assets: SharedFeluccaAssets): BuiltFelucca {
  const group = new THREE.Group();

  // 1. Weathered wooden planked hull (outer + inner liner + cambered plank deck + gunwale + prow)
  const outerHull = new THREE.Mesh(assets.hullOuterGeo, assets.hullMat);
  outerHull.castShadow = false;
  outerHull.receiveShadow = false;
  group.add(outerHull);

  const innerHull = new THREE.Mesh(assets.hullInnerGeo, assets.innerWoodMat);
  group.add(innerHull);

  const deck = new THREE.Mesh(assets.deckGeo, assets.innerWoodMat);
  group.add(deck);

  const gunwale = new THREE.Mesh(assets.gunwaleGeo, assets.blueTrimMat);
  group.add(gunwale);

  const prow = new THREE.Mesh(assets.prowGeo, assets.blueTrimMat);
  group.add(prow);

  // Coiled hemp mooring rope wrapped around the upturned bow prow
  for (let i = 0; i < 3; i++) {
    const coil = new THREE.Mesh(assets.ropeCoilGeo, assets.ropeMat);
    coil.position.set(0, 1.98 + i * 0.08, 6.92 + i * 0.12);
    coil.rotation.x = 0.55;
    group.add(coil);
  }

  // 2. Deck railings & 4 hanging black rubber tire fenders per side
  for (const side of [-1, 1] as const) {
    for (let u = 0.08; u <= 0.84; u += 0.095) {
      const { z, halfBeam, sheerY } = hullSection(u);
      const rp = new THREE.Mesh(assets.railPostGeo, assets.blueTrimMat);
      rp.position.set(side * (halfBeam - 0.06), sheerY + 0.18, z);
      group.add(rp);
    }
    const topRail = new THREE.Mesh(assets.railBarGeo, assets.timberMat);
    topRail.position.set(side * 1.62, 1.46, -1.2);
    group.add(topRail);

    for (const uTire of [0.16, 0.34, 0.52, 0.68]) {
      const { z, halfBeam, sheerY } = hullSection(uTire);
      const fender = new THREE.Mesh(assets.tireFenderGeo, assets.rubberTireMat);
      fender.position.set(side * (halfBeam + 0.04), sheerY - 0.32, z);
      group.add(fender);

      const cord = new THREE.Mesh(assets.stayGeo, assets.ropeMat);
      cord.scale.set(1.2, 0.34, 1.2);
      cord.position.set(side * (halfBeam + 0.02), sheerY - 0.08, z);
      group.add(cord);
    }
  }

  // 3. Aft Woven-Reed Sunshade Canopy & Traditional Egyptian Kilim Lounge Seating
  const canopyZ = -3.45;
  const canopyY = 2.48;
  for (const side of [-1, 1] as const) {
    for (const pz of [-5.55, -3.45, -1.35]) {
      const post = new THREE.Mesh(assets.postGeo, assets.timberMat);
      post.position.set(side * 1.24, 1.54, pz);
      group.add(post);

      const collar = new THREE.Mesh(assets.ropeRingGeo, assets.blueTrimMat);
      collar.scale.set(0.6, 1.4, 0.6);
      collar.position.set(side * 1.24, 1.38, pz);
      group.add(collar);
    }

    // Wooden side benches + crimson/gold Egyptian kilim seat cushions & backrests
    const bench = new THREE.Mesh(assets.benchBaseGeo, assets.timberMat);
    bench.position.set(side * 1.04, 0.62, canopyZ);
    group.add(bench);

    const seat = new THREE.Mesh(assets.cushionLongGeo, assets.cushionMat);
    seat.position.set(side * 1.02, 0.88, canopyZ);
    group.add(seat);

    const back = new THREE.Mesh(assets.cushionBackLongGeo, assets.cushionMat);
    back.position.set(side * 1.28, 1.18, canopyZ);
    back.rotation.z = side * 0.14;
    group.add(back);
  }

  const sternSeat = new THREE.Mesh(assets.cushionSternGeo, assets.cushionMat);
  sternSeat.position.set(0, 0.90, -5.52);
  group.add(sternSeat);

  const canopyRoof = new THREE.Mesh(assets.canopyRoofGeo, assets.canopyMat);
  canopyRoof.position.set(0, canopyY, canopyZ);
  group.add(canopyRoof);

  const canopyEdge = new THREE.Mesh(assets.canopyTrimGeo, assets.canopyTrimMat);
  canopyEdge.position.set(0, canopyY - 0.04, canopyZ);
  group.add(canopyEdge);

  // 4. Tall Segmented Wooden Mast with Coiled Rope Lashings & Rigging Stays
  const mastZ = 1.78;
  const mast = new THREE.Mesh(assets.mastGeo, assets.timberMat);
  mast.position.set(0, 6.45, mastZ);
  group.add(mast);

  for (let k = 0; k < 7; k++) {
    const ring = new THREE.Mesh(assets.ropeRingGeo, assets.ropeMat);
    const sc = 1.0 - k * 0.045;
    ring.scale.set(sc, 1.35, sc);
    ring.position.set(0, 2.2 + k * 1.48, mastZ);
    group.add(ring);
  }

  // Helper to stretch shared 1m stay cylinder between two hull/mast points
  const addStay = (p1: THREE.Vector3, p2: THREE.Vector3) => {
    const stay = new THREE.Mesh(assets.stayGeo, assets.ropeMat);
    const dir = new THREE.Vector3().subVectors(p2, p1);
    const len = dir.length();
    stay.position.copy(p1).add(p2).multiplyScalar(0.5);
    stay.scale.set(1, len, 1);
    stay.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    group.add(stay);
  };

  const mastHeadPt = new THREE.Vector3(0, 11.75, mastZ);
  const mastMidPt = new THREE.Vector3(0, 9.6, mastZ);
  addStay(mastHeadPt, new THREE.Vector3(0, 1.98, 6.65)); // forestay to bow
  addStay(mastHeadPt, new THREE.Vector3(-1.66, 1.28, 1.2)); // port main shroud
  addStay(mastHeadPt, new THREE.Vector3(1.66, 1.28, 1.2)); // starboard main shroud
  addStay(mastMidPt, new THREE.Vector3(-1.72, 1.18, -0.35)); // port aft shroud
  addStay(mastMidPt, new THREE.Vector3(1.72, 1.18, -0.35)); // starboard aft shroud

  // 5. Pivoting Lateen Yard, Lower Boom & Stitched Cream Sail with Eagle of Saladin
  const sailPivot = new THREE.Group();
  sailPivot.position.set(0, 1.48, mastZ);

  const yard = new THREE.Mesh(assets.yardGeo, assets.timberMat);
  sailPivot.add(yard);

  const boom = new THREE.Mesh(assets.boomGeo, assets.timberMat);
  sailPivot.add(boom);

  const sail = new THREE.Mesh(assets.sailGeo, assets.sailMat);
  sailPivot.add(sail);
  group.add(sailPivot);

  // 6. Masthead Egyptian Flag streaming aft
  const flagPivot = new THREE.Group();
  flagPivot.position.set(0, 11.95, mastZ);
  const flag = new THREE.Mesh(assets.flagGeo, assets.flagMat);
  flag.rotation.y = Math.PI / 2;
  flagPivot.add(flag);
  group.add(flagPivot);

  return { group, sailPivot, flagPivot };
}

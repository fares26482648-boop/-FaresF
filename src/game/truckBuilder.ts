import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BuiltCar, SharedCarAssets, WheelAssembly } from './carBuilder';
import { createEuroCurtainTrailerTextures, createTruckTrailerTexture } from './textures';

export interface TruckLiverySpec {
  cabColor: string;
  tarpColor: string;
  companyAr: string;
  subEn: string;
  stripeHex: string;
  badgeText: string;
}

export const TRUCK_LIVERIES: TruckLiverySpec[] = [
  {
    cabColor: '#8f9eb2',
    tarpColor: '#161a21',
    companyAr: 'أكتروس أوروبا للشحن',
    subEn: 'EURO-TRANS ACTROS · CARGO',
    stripeHex: '#cbd5e1',
    badgeText: 'ACTROS',
  },
  {
    cabColor: '#1d4ed8',
    tarpColor: '#162544',
    companyAr: 'شركة النيل للنقل الثقيل',
    subEn: 'NILE HEAVY LOGISTICS · EGYPT',
    stripeHex: '#38bdf8',
    badgeText: 'NILE',
  },
  {
    cabColor: '#b91c1c',
    tarpColor: '#1e2128',
    companyAr: 'القاهرة للشحن الدولي',
    subEn: 'CAIRO EXPRESS FREIGHT',
    stripeHex: '#f97316',
    badgeText: 'CAIRO',
  },
  {
    cabColor: '#047857',
    tarpColor: '#10261f',
    companyAr: 'ناقلات السويس اللوجستية',
    subEn: 'SUEZ CANAL CARGO LINE',
    stripeHex: '#10b981',
    badgeText: 'SUEZ',
  },
  {
    cabColor: '#d97706',
    tarpColor: '#1c1917',
    companyAr: 'الأهرام لنقل البضائع',
    subEn: 'GIZA OVERLAND TRANSPORT',
    stripeHex: '#facc15',
    badgeText: 'GIZA',
  },
  {
    cabColor: '#e2e8f0',
    tarpColor: '#0f3f4c',
    companyAr: 'الإسكندرية للحاويات',
    subEn: 'ALEXANDRIA PORT CARGO',
    stripeHex: '#22d3ee',
    badgeText: 'ALEX',
  },
];

function mergeTruckGeos(items: [THREE.BufferGeometry, THREE.Matrix4][]): THREE.BufferGeometry {
  const transformed: THREE.BufferGeometry[] = [];
  for (let i = 0; i < items.length; i++) {
    const [src, mat] = items[i];
    const g = src.index ? src.toNonIndexed() : src.clone();
    g.applyMatrix4(mat);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    transformed.push(g);
    src.dispose();
  }
  const merged = mergeGeometries(transformed, false);
  for (let i = 0; i < transformed.length; i++) transformed[i].dispose();
  return merged || new THREE.BoxGeometry(0.1, 0.1, 0.1);
}

function composeMat(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
  return m;
}

export function buildHeavyTruck(
  assets: SharedCarAssets,
  liveryIdx: number,
  anisotropy: number
): BuiltCar {
  const spec = TRUCK_LIVERIES[liveryIdx % TRUCK_LIVERIES.length];
  const disposables: { dispose: () => void }[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    disposables.push(t);
    return t;
  };

  const root = new THREE.Group();
  root.rotation.order = 'YXZ';

  const bodyTiltGroup = new THREE.Group();
  root.add(bodyTiltGroup);

  const sm = assets.sharedMats;
  const darkTrimMat = sm.darkTrimMat;
  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xdce4ee, metalness: 0.94, roughness: 0.14 })
  );
  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({ color: 0x101822, metalness: 0.25, roughness: 0.08, clearcoat: 0.9 })
  );
  const headLedMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6dd, emissiveIntensity: 2.8, roughness: 0.12 })
  );
  const drlMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xeef8ff, emissive: 0xdff2ff, emissiveIntensity: 2.0, roughness: 0.14 })
  );
  const amberMarkerMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xff9f1a, emissive: 0xff8800, emissiveIntensity: 1.8, roughness: 0.2 })
  );
  const plateMat = trackMat(
    new THREE.MeshStandardMaterial({ map: assets.plateTex, roughness: 0.35, metalness: 0.15 })
  );
  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: assets.tireTex,
      normalMap: assets.tireNormal,
      roughnessMap: assets.tireRoughness,
      color: 0x1b1d22,
      roughness: 0.88,
      metalness: 0.04,
    })
  );

  const paintMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: spec.cabColor,
      metalness: 0.56,
      roughness: 0.22,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.45,
    })
  );

  const aluminumMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc8d2de,
      metalness: 0.82,
      roughness: 0.26,
      envMapIntensity: 1.4,
    })
  );

  const trailerTexSet = createEuroCurtainTrailerTextures(
    {
      tarpColor: spec.tarpColor,
      accentColor: spec.stripeHex,
      companyAr: spec.companyAr,
      subEn: spec.subEn,
      badgeText: spec.badgeText,
    },
    anisotropy
  );
  trackTex(trailerTexSet.sideTex);
  trackTex(trailerTexSet.rearTex);
  trackTex(trailerTexSet.normalMap);

  const trailerSideMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: trailerTexSet.sideTex,
      normalMap: trailerTexSet.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.62,
      metalness: 0.08,
      envMapIntensity: 1.05,
    })
  );
  const trailerRearMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: trailerTexSet.rearTex,
      roughness: 0.5,
      metalness: 0.14,
      envMapIntensity: 1.1,
    })
  );
  const trailerRoofMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdbe2ea,
      roughness: 0.42,
      metalness: 0.22,
    })
  );
  const trailerFrontMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.tarpColor,
      roughness: 0.48,
      metalness: 0.24,
    })
  );
  const tailMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x420000,
      emissive: 0xff181c,
      emissiveIntensity: 2.0,
      roughness: 0.14,
    })
  );

  // Batch static parts per material for crisp visuals with minimal draw calls
  const cabPaintItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];
  const darkItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];
  const chromeItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];
  const aluminumItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];
  const amberItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];
  const headItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];
  const drlItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];

  // 1. Heavy 6x4 Tractor Chassis Frame & Fifth Wheel (-7.30 .. +7.55)
  darkItems.push([new THREE.BoxGeometry(0.96, 0.22, 14.4), composeMat(0, 0.64, 0.15)]);
  darkItems.push([new THREE.CylinderGeometry(0.46, 0.50, 0.14, 14), composeMat(0, 1.06, -3.65)]);

  // Sculpted Cab-Over Euro Tractor Cab (GigaSpace flat-front profile matching reference!)
  const cabShape = new THREE.Shape();
  cabShape.moveTo(-7.30, 0.86);
  cabShape.lineTo(-7.32, 1.98);
  cabShape.quadraticCurveTo(-7.26, 2.65, -7.00, 3.24);
  cabShape.quadraticCurveTo(-6.86, 3.68, -6.28, 3.74);
  cabShape.lineTo(-4.02, 3.74);
  cabShape.lineTo(-3.94, 0.86);
  cabShape.closePath();
  const euroCabGeo = new THREE.ExtrudeGeometry(cabShape, {
    depth: 2.34,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.07,
    bevelSegments: 3,
  });
  euroCabGeo.translate(0, 0, -1.17);
  euroCabGeo.rotateY(-Math.PI / 2);
  cabPaintItems.push([euroCabGeo, composeMat(0, 0, 0)]);

  // Cab Interior Backing (seats + dash silhouette visible through panoramic glass)
  darkItems.push([new THREE.BoxGeometry(2.14, 1.05, 1.65), composeMat(0, 2.34, -5.60)]);

  // Cab Rear Side Aero Fairing Wings & Upper Wind Deflector Collar
  for (const sx of [-1, 1] as const) {
    cabPaintItems.push([new THREE.BoxGeometry(0.14, 2.45, 0.56), composeMat(sx * 1.22, 2.38, -3.72)]);
    cabPaintItems.push([new THREE.BoxGeometry(0.46, 0.68, 1.72), composeMat(sx * 0.96, 0.82, -6.15)]);
    // Front wheel arch flare & lower fender step recess
    darkItems.push([
      new THREE.TorusGeometry(0.62, 0.055, 8, 18, Math.PI),
      composeMat(sx * 1.24, 0.54, -6.15, 0, Math.PI / 2, 0),
    ]);
    // 3 recessed boarding steps beneath cab door
    for (let st = 0; st < 3; st++) {
      aluminumItems.push([
        new THREE.BoxGeometry(0.14, 0.045, 0.52),
        composeMat(sx * 1.21, 0.44 + st * 0.24, -5.42),
      ]);
    }
    // Door seams, chrome door handle & vertical grab rails
    darkItems.push([new THREE.BoxGeometry(0.02, 1.92, 0.03), composeMat(sx * 1.25, 1.92, -6.48)]);
    darkItems.push([new THREE.BoxGeometry(0.02, 1.92, 0.03), composeMat(sx * 1.25, 1.92, -4.72)]);
    chromeItems.push([new THREE.BoxGeometry(0.05, 0.045, 0.22), composeMat(sx * 1.27, 1.72, -4.92)]);
    // Tall Euro Dual-Arm Mirrors + Kerb Mirror
    darkItems.push([new THREE.BoxGeometry(0.04, 0.04, 0.28), composeMat(sx * 1.32, 2.86, -6.58, 0, sx * 0.35, 0)]);
    darkItems.push([new THREE.BoxGeometry(0.04, 0.04, 0.28), composeMat(sx * 1.32, 2.24, -6.58, 0, sx * 0.35, 0)]);
    darkItems.push([new THREE.BoxGeometry(0.12, 0.56, 0.22), composeMat(sx * 1.40, 2.55, -6.68)]);
    cabPaintItems.push([new THREE.BoxGeometry(0.09, 0.50, 0.16), composeMat(sx * 1.42, 2.55, -6.66)]);

    // Ribbed Aluminum Saddle Fuel & AdBlue Fairing Tank between front steer & rear drive axles
    aluminumItems.push([new THREE.BoxGeometry(0.46, 0.58, 1.18), composeMat(sx * 0.98, 0.62, -5.12)]);
    darkItems.push([new THREE.BoxGeometry(0.48, 0.05, 1.20), composeMat(sx * 0.98, 0.46, -5.12)]);
    darkItems.push([new THREE.BoxGeometry(0.48, 0.05, 1.20), composeMat(sx * 0.98, 0.78, -5.12)]);

    // Tractor & Trailer Mudflaps + Tandem Fender Tops
    darkItems.push([new THREE.BoxGeometry(0.58, 0.52, 0.05), composeMat(sx * 0.88, 0.40, -2.35)]);
    darkItems.push([new THREE.BoxGeometry(0.58, 0.54, 0.05), composeMat(sx * 0.88, 0.40, 7.56)]);
    darkItems.push([new THREE.BoxGeometry(0.58, 0.07, 2.25), composeMat(sx * 0.94, 1.08, -3.65)]);
  }
  // Passenger kerb blind-spot mirror
  darkItems.push([new THREE.BoxGeometry(0.14, 0.16, 0.20), composeMat(1.28, 3.12, -6.82)]);

  // Front Sculpted Lower Bumper, Grille Insert, Horizontal Louvers & Circular Emblem
  cabPaintItems.push([new THREE.BoxGeometry(2.44, 0.42, 0.24), composeMat(0, 0.58, -7.36)]);
  darkItems.push([new THREE.BoxGeometry(1.42, 0.34, 0.26), composeMat(0, 0.52, -7.37)]);
  darkItems.push([new THREE.BoxGeometry(2.48, 0.11, 0.28), composeMat(0, 0.32, -7.35)]);

  // Upper & Mid Trapezoidal Black Slatted Euro Grille + Chrome Accent Ribs
  darkItems.push([new THREE.BoxGeometry(1.78, 1.18, 0.12), composeMat(0, 1.48, -7.35)]);
  for (let bar = -2; bar <= 2; bar++) {
    const bw = 1.66 - Math.abs(bar) * 0.06;
    darkItems.push([new THREE.BoxGeometry(bw, 0.075, 0.15), composeMat(0, 1.44 + bar * 0.19, -7.37)]);
    if (bar === 1 || bar === 2) {
      chromeItems.push([new THREE.BoxGeometry(bw * 0.34, 0.032, 0.16), composeMat(-0.48, 1.44 + bar * 0.19, -7.375)]);
      chromeItems.push([new THREE.BoxGeometry(bw * 0.34, 0.032, 0.16), composeMat(0.48, 1.44 + bar * 0.19, -7.375)]);
    }
  }
  // Prominent Central Chrome Circular Star-Ring Emblem Medallion
  chromeItems.push([new THREE.TorusGeometry(0.19, 0.028, 8, 22), composeMat(0, 1.72, -7.42)]);
  for (const ang of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
    chromeItems.push([
      new THREE.BoxGeometry(0.036, 0.18, 0.032),
      composeMat(Math.sin(ang) * 0.08, 1.72 + Math.cos(ang) * 0.08, -7.42, 0, 0, -ang),
    ]);
  }

  // Modern Angular Headlights + C-Shaped DRL Eyebrows + Lower Bumper Fog Lamps
  for (const sx of [-0.94, 0.94] as const) {
    darkItems.push([new THREE.BoxGeometry(0.44, 0.24, 0.10), composeMat(sx, 0.78, -7.38)]);
    headItems.push([new THREE.BoxGeometry(0.32, 0.14, 0.09), composeMat(sx, 0.77, -7.40)]);
    drlItems.push([new THREE.BoxGeometry(0.40, 0.04, 0.09), composeMat(sx, 0.87, -7.40)]);
    amberItems.push([new THREE.BoxGeometry(0.10, 0.16, 0.09), composeMat(sx * 1.18, 0.78, -7.39)]);
    headItems.push([new THREE.CylinderGeometry(0.065, 0.065, 0.05, 12), composeMat(sx * 0.72, 0.45, -7.44, Math.PI / 2)]);
  }

  // Wrap-Around Panoramic Windshield, Gloss Sun Visor & Wipers
  const windshield = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.26, 0.88, 0.10)), glassMat);
  windshield.position.set(0, 2.58, -7.06);
  windshield.rotation.x = 0.21;
  bodyTiltGroup.add(windshield);

  darkItems.push([new THREE.BoxGeometry(2.32, 0.20, 0.22), composeMat(0, 3.16, -7.06, 0.22)]);
  chromeItems.push([new THREE.BoxGeometry(2.24, 0.03, 0.06), composeMat(0, 3.08, -7.14)]);
  for (const sx of [-0.46, 0.46]) {
    darkItems.push([new THREE.BoxGeometry(0.76, 0.03, 0.03), composeMat(sx, 2.16, -7.16, 0, 0, sx * 0.35)]);
  }
  for (const sx of [-1.25, 1.25]) {
    const sideWin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.76, 1.38)), glassMat);
    sideWin.position.set(sx, 2.56, -5.66);
    bodyTiltGroup.add(sideWin);
  }

  // Cab Roof Chrome Light Bar with 4 Round LED Spotlights + Twin Amber Warning Beacons + Air Horns (exact match to photo!)
  chromeItems.push([new THREE.CylinderGeometry(0.038, 0.038, 2.10, 10), composeMat(0, 3.84, -6.38, 0, 0, Math.PI / 2)]);
  for (const lx of [-0.52, -0.18, 0.18, 0.52]) {
    chromeItems.push([new THREE.CylinderGeometry(0.11, 0.09, 0.12, 14), composeMat(lx, 3.92, -6.42, Math.PI / 2)]);
    headItems.push([new THREE.CylinderGeometry(0.09, 0.09, 0.04, 14), composeMat(lx, 3.92, -6.48, Math.PI / 2)]);
  }
  for (const bx of [-0.94, 0.94]) {
    amberItems.push([new THREE.CylinderGeometry(0.075, 0.095, 0.16, 12), composeMat(bx, 3.92, -6.36)]);
    chromeItems.push([new THREE.CylinderGeometry(0.04, 0.10, 0.62, 10), composeMat(bx * 0.65, 3.82, -5.75, -Math.PI / 2)]);
  }

  // 2. Heavy Tri-Axle Curtain-Sider Semi-Trailer (-3.55 .. +7.72)
  const trailerBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.54, 2.84, 11.27)), [
    trailerSideMat,  // +x
    trailerSideMat,  // -x
    trailerRoofMat,  // +y
    darkTrimMat,     // -y
    trailerRearMat,  // +z rear doors
    trailerFrontMat, // -z front bulkhead
  ]);
  trailerBox.position.set(0, 2.52, 2.08);
  trailerBox.castShadow = trailerBox.receiveShadow = false;
  bodyTiltGroup.add(trailerBox);

  // Trailer Corner Extrusions, Roof Cap Edge, Tension Clasp Hardware, Landing Gear & Side Pallet Underrun Guards
  for (const sx of [-1, 1] as const) {
    aluminumItems.push([new THREE.BoxGeometry(0.09, 2.86, 0.09), composeMat(sx * 1.26, 2.52, -3.54)]);
    aluminumItems.push([new THREE.BoxGeometry(0.09, 2.86, 0.09), composeMat(sx * 1.26, 2.52, 7.71)]);
    aluminumItems.push([new THREE.BoxGeometry(0.06, 0.08, 11.28), composeMat(sx * 1.27, 3.94, 2.08)]);
    // Aluminum side pallet / underrun guard rails (between landing gear and tri-axle)
    for (const py of [0.56, 0.80]) {
      aluminumItems.push([new THREE.BoxGeometry(0.05, 0.09, 3.95), composeMat(sx * 1.21, py, 1.85)]);
    }
    for (const pz of [-0.02, 1.22, 2.46, 3.70]) {
      aluminumItems.push([new THREE.BoxGeometry(0.05, 0.42, 0.08), composeMat(sx * 1.19, 0.68, pz)]);
    }
    // Landing Gear Telescopic Legs & Foot Pads
    darkItems.push([new THREE.BoxGeometry(0.14, 0.86, 0.16), composeMat(sx * 0.82, 0.66, -0.78)]);
    darkItems.push([new THREE.BoxGeometry(0.24, 0.06, 0.30), composeMat(sx * 0.82, 0.22, -0.78)]);

    // Side Amber Marker LEDs along lower trailer rail
    for (let tz = -2.8; tz <= 7.2; tz += 1.65) {
      amberItems.push([new THREE.BoxGeometry(0.04, 0.06, 0.14), composeMat(sx * 1.28, 1.14, tz)]);
    }
  }
  // Spare tire & tool locker slung beneath trailer
  darkItems.push([new THREE.TorusGeometry(0.36, 0.14, 8, 18), composeMat(0, 0.44, 2.05, Math.PI / 2)]);
  aluminumItems.push([new THREE.BoxGeometry(1.65, 0.42, 0.85), composeMat(0, 0.72, 0.65)]);

  // Trailer Rear Container Door Locking Rods, Underride Bumper, Plate & Multi-Segment Tail Lights
  for (const rx of [-0.62, -0.24, 0.24, 0.62]) {
    chromeItems.push([new THREE.CylinderGeometry(0.024, 0.024, 2.72, 8), composeMat(rx, 2.52, 7.75)]);
  }
  darkItems.push([new THREE.BoxGeometry(2.50, 0.22, 0.16), composeMat(0, 0.68, 7.74)]);
  const rearPlate = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.46, 0.12)), plateMat);
  rearPlate.position.set(0, 0.68, 7.83);
  bodyTiltGroup.add(rearPlate);
  const frontPlate = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.44, 0.11)), plateMat);
  frontPlate.position.set(0, 0.56, -7.49);
  frontPlate.rotation.y = Math.PI;
  bodyTiltGroup.add(frontPlate);

  for (const tx of [-0.88, 0.88]) {
    const tailLamp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.14, 0.07)), tailMat);
    tailLamp.position.set(tx, 0.90, 7.76);
    bodyTiltGroup.add(tailLamp);
    amberItems.push([new THREE.BoxGeometry(0.14, 0.14, 0.08), composeMat(tx * 1.26, 0.90, 7.76)]);
  }

  // Merge batched static truck meshes (ultra-low draw calls!)
  const pushBatch = (items: [THREE.BufferGeometry, THREE.Matrix4][], mat: THREE.Material) => {
    if (!items.length) return;
    const m = new THREE.Mesh(trackGeo(mergeTruckGeos(items)), mat);
    m.castShadow = false;
    m.receiveShadow = false;
    bodyTiltGroup.add(m);
  };
  pushBatch(cabPaintItems, paintMat);
  pushBatch(darkItems, darkTrimMat);
  pushBatch(chromeItems, chromeMat);
  pushBatch(aluminumItems, aluminumMat);
  pushBatch(amberItems, amberMarkerMat);
  pushBatch(headItems, headLedMat);
  pushBatch(drlItems, drlMat);

  // 3. Heavy-Duty Spinning Semi Wheels across 6 Axles (Front Steer + Tandem Tractor Drive + Tri-Axle Trailer!)
  const wr = 0.50;
  const tireW = 0.34;
  const wheels: WheelAssembly[] = [];
  const axleConfigs: { z: number; isFront: boolean }[] = [
    { z: -6.15, isFront: true },
    { z: -4.25, isFront: false },
    { z: -3.05, isFront: false },
    { z: 4.65, isFront: false },
    { z: 5.75, isFront: false },
    { z: 6.85, isFront: false },
  ];

  const tireGeoShared = trackGeo(new THREE.CylinderGeometry(wr, wr, tireW, 28));
  tireGeoShared.rotateZ(Math.PI / 2);
  const hubGeoShared = trackGeo(new THREE.CylinderGeometry(wr * 0.58, wr * 0.58, tireW + 0.02, 20));
  hubGeoShared.rotateZ(Math.PI / 2);
  const centerCapGeo = trackGeo(new THREE.CylinderGeometry(wr * 0.22, wr * 0.25, tireW + 0.08, 12));
  centerCapGeo.rotateZ(Math.PI / 2);

  for (const ax of axleConfigs) {
    for (const sx of [-1, 1] as const) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(sx * 1.07, wr, ax.z);
      const suspPivot = new THREE.Group();
      steerPivot.add(suspPivot);
      const spinGroup = new THREE.Group();
      suspPivot.add(spinGroup);

      const tire = new THREE.Mesh(tireGeoShared, tireMat);
      spinGroup.add(tire);
      if (!ax.isFront) {
        const innerTire = new THREE.Mesh(tireGeoShared, tireMat);
        innerTire.position.x = -sx * (tireW * 1.04);
        spinGroup.add(innerTire);
      }

      const hub = new THREE.Mesh(hubGeoShared, chromeMat);
      spinGroup.add(hub);
      const cap = new THREE.Mesh(centerCapGeo, aluminumMat);
      spinGroup.add(cap);
      const lugRing = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(wr * 0.36, 0.022, 6, 14)),
        darkTrimMat
      );
      lugRing.rotation.y = Math.PI / 2;
      lugRing.position.x = sx * (tireW * 0.52);
      spinGroup.add(lugRing);

      const blurMat = trackMat(
        new THREE.MeshBasicMaterial({
          map: assets.wheelBlurTex,
          color: 0xdbe3ed,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const blurDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(wr * 0.62, 18)), blurMat);
      blurDisc.rotation.y = sx * (Math.PI / 2);
      blurDisc.position.x = sx * (tireW * 0.54);
      blurDisc.visible = false;
      spinGroup.add(blurDisc);

      root.add(steerPivot);
      wheels.push({
        steerPivot,
        suspPivot,
        spinGroup,
        blurDisc,
        blurMat,
        baseY: wr,
        xLocal: sx * 1.07,
        zLocal: ax.z,
        isFront: ax.isFront,
        side: sx,
      });
    }
  }

  const shadowPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(3.0, 15.8)),
    sm.shadowPlaneMat
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, 0.036, 0.15);
  root.add(shadowPlane);

  const underglow = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.1, 0.1)),
    trackMat(new THREE.MeshBasicMaterial({ visible: false }))
  );
  const steeringWheel = new THREE.Group();
  const cockpitAnchor = new THREE.Object3D();

  return {
    group: root,
    bodyTiltGroup,
    paintMaterial: paintMat,
    tailMaterial: tailMat,
    rotorMaterial: sm.rotorMat,
    activeWing: null,
    steeringWheel,
    wheels,
    flames: [],
    backfireFlashes: [],
    headBeams: [],
    headGroundPools: [],
    headSpots: [],
    tailPointLight: null,
    tailGroundGlow: null,
    exhaustPointLight: null,
    underglow,
    cockpitAnchor,
    setPaintColor: (hex: string) => paintMat.color.set(hex),
    setEnvMap: () => {},
    setNightBeamIntensity: () => {},
    setInteriorView: () => {},
    setRainWetness: (w: number) => {
      paintMat.roughness = 0.22 - Math.min(1, Math.max(0, w)) * 0.08;
    },
    setDust: () => {},
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

export const EGYPT_MEDIUM_TRUCK_LIVERIES: TruckLiverySpec[] = [
  {
    cabColor: '#ffffff',
    tarpColor: '#f1f5f9',
    companyAr: 'شركة الدلتا لتوزيع البضائع',
    subEn: 'DELTA EGYPT CARGO · JUMBO',
    stripeHex: '#0284c7',
    badgeText: 'DELTA',
  },
  {
    cabColor: '#dc2626',
    tarpColor: '#f8fafc',
    companyAr: 'نقل الصعيد والوادي السريع',
    subEn: 'UPPER EGYPT LOGISTICS',
    stripeHex: '#fbbf24',
    badgeText: 'UPPER',
  },
  {
    cabColor: '#1d4ed8',
    tarpColor: '#eff6ff',
    companyAr: 'القاهرة الكبرى للتموين والشحن',
    subEn: 'GREATER CAIRO DISTRIBUTION',
    stripeHex: '#10b981',
    badgeText: 'CAIRO',
  },
  {
    cabColor: '#059669',
    tarpColor: '#ecfdf5',
    companyAr: 'تعاونية الخضر والفاكهة - مصر',
    subEn: 'EGYPT FARM FRESH TRANSPORT',
    stripeHex: '#facc15',
    badgeText: 'FRESH',
  },
];

/**
 * Iconic Egyptian Forward-Control Medium Cargo Truck (نقل جامبو / دبابه مصرية)
 */
export function buildMediumCargoTruck(
  assets: SharedCarAssets,
  liveryIdx: number,
  anisotropy: number
): BuiltCar {
  const spec = EGYPT_MEDIUM_TRUCK_LIVERIES[liveryIdx % EGYPT_MEDIUM_TRUCK_LIVERIES.length];
  const disposables: { dispose: () => void }[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    disposables.push(t);
    return t;
  };

  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  const bodyTiltGroup = new THREE.Group();
  root.add(bodyTiltGroup);

  const sm = assets.sharedMats;
  const darkTrimMat = sm.darkTrimMat;
  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xdce4ee, metalness: 0.94, roughness: 0.14 })
  );
  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({ color: 0x101822, metalness: 0.25, roughness: 0.08, clearcoat: 0.9 })
  );
  const headLedMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6dd, emissiveIntensity: 2.8, roughness: 0.12 })
  );
  const amberMarkerMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xff9f1a, emissive: 0xff8800, emissiveIntensity: 1.8, roughness: 0.2 })
  );
  const plateMat = trackMat(
    new THREE.MeshStandardMaterial({ map: assets.plateTex, roughness: 0.35, metalness: 0.15 })
  );
  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: assets.tireTex,
      normalMap: assets.tireNormal,
      roughnessMap: assets.tireRoughness,
      color: 0x1b1d22,
      roughness: 0.88,
      metalness: 0.04,
    })
  );
  const rimSilverMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xcbd4df, metalness: 0.88, roughness: 0.24 })
  );

  const cabPaintMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.cabColor,
      metalness: 0.34,
      roughness: 0.24,
    })
  );
  const cargoTex = trackTex(
    createTruckTrailerTexture(spec.companyAr, spec.subEn, spec.stripeHex, anisotropy)
  );
  const cargoSideMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: cargoTex,
      roughness: 0.48,
      metalness: 0.18,
    })
  );
  const bedFrameMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.stripeHex,
      roughness: 0.42,
      metalness: 0.35,
    })
  );
  const tailMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x420000,
      emissive: 0xff181c,
      emissiveIntensity: 1.85,
      roughness: 0.14,
    })
  );

  const cabItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];
  const bedItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];
  const darkItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];
  const chromeItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];
  const headItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];
  const amberItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];

  // Steel chassis rails (-3.45 .. +3.45)
  darkItems.push([new THREE.BoxGeometry(0.98, 0.20, 6.85), composeMat(0, 0.50, 0)]);
  darkItems.push([new THREE.BoxGeometry(2.12, 0.28, 0.20), composeMat(0, 0.50, -3.48)]);
  darkItems.push([new THREE.BoxGeometry(2.12, 0.20, 0.14), composeMat(0, 0.48, 3.46)]);

  // Sculpted Forward-Control Cab (-3.40 .. -1.42) + Interior Silhouette Backing
  const medCabShape = new THREE.Shape();
  medCabShape.moveTo(-3.40, 0.62);
  medCabShape.lineTo(-3.36, 1.48);
  medCabShape.quadraticCurveTo(-3.26, 2.16, -2.92, 2.22);
  medCabShape.lineTo(-1.42, 2.22);
  medCabShape.lineTo(-1.42, 0.62);
  medCabShape.closePath();
  const medCabGeo = new THREE.ExtrudeGeometry(medCabShape, {
    depth: 1.98,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  medCabGeo.translate(0, 0, -0.99);
  medCabGeo.rotateY(-Math.PI / 2);
  cabItems.push([medCabGeo, composeMat(0, 0, 0)]);
  darkItems.push([new THREE.BoxGeometry(1.88, 0.78, 1.35), composeMat(0, 1.46, -2.48)]);
  cabItems.push([new THREE.BoxGeometry(1.94, 0.24, 1.12), composeMat(0, 2.34, -2.28, 0.22, 0, 0)]);
  chromeItems.push([new THREE.BoxGeometry(1.36, 0.36, 0.09), composeMat(0, 0.94, -3.42)]);
  const medFrontPlate = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.42, 0.105)), plateMat);
  medFrontPlate.position.set(0, 0.54, -3.60);
  medFrontPlate.rotation.y = Math.PI;
  bodyTiltGroup.add(medFrontPlate);
  for (const sx of [-0.82, 0.82]) {
    headItems.push([new THREE.BoxGeometry(0.28, 0.18, 0.07), composeMat(sx, 0.84, -3.41)]);
    amberItems.push([new THREE.BoxGeometry(0.12, 0.16, 0.07), composeMat(sx * 1.15, 0.84, -3.41)]);
    // Tall Egyptian cab side mirrors
    darkItems.push([new THREE.BoxGeometry(0.09, 0.40, 0.14), composeMat(sx * 1.36, 1.76, -3.12)]);
    chromeItems.push([new THREE.BoxGeometry(0.20, 0.034, 0.034), composeMat(sx * 1.26, 1.92, -3.12)]);
  }

  // Windshield & Door Windows
  const windshield = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.96, 0.72, 0.08)), glassMat);
  windshield.position.set(0, 1.72, -3.38);
  windshield.rotation.x = 0.14;
  bodyTiltGroup.add(windshield);
  for (const sx of [-1.07, 1.07]) {
    const sw = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.05, 0.60, 0.98)), glassMat);
    sw.position.set(sx, 1.72, -2.42);
    bodyTiltGroup.add(sw);
  }

  // Rear Cargo Box / Stake Tarpaulin Body (-1.25 .. +3.40)
  const cargoBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.18, 1.98, 4.65)), [
    cargoSideMat,
    cargoSideMat,
    bedFrameMat,
    darkTrimMat,
    cargoSideMat,
    cargoSideMat,
  ]);
  cargoBox.position.set(0, 1.84, 1.08);
  cargoBox.castShadow = cargoBox.receiveShadow = false;
  bodyTiltGroup.add(cargoBox);

  // Lower Bed Steel Apron & Stake Side Rubrails
  bedItems.push([new THREE.BoxGeometry(2.22, 0.32, 4.72), composeMat(0, 0.80, 1.08)]);
  for (const sx of [-1.11, 1.11]) {
    for (const tz of [-0.9, 0.4, 1.7, 3.0]) {
      bedItems.push([new THREE.BoxGeometry(0.07, 0.85, 0.09), composeMat(sx, 1.25, tz)]);
      amberItems.push([new THREE.BoxGeometry(0.05, 0.07, 0.12), composeMat(sx, 0.80, tz)]);
    }
  }

  const tailBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.02, 0.16, 0.08)), tailMat);
  tailBar.position.set(0, 0.76, 3.45);
  bodyTiltGroup.add(tailBar);
  const medRearPlate = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.42, 0.105)), plateMat);
  medRearPlate.position.set(0, 0.50, 3.54);
  bodyTiltGroup.add(medRearPlate);

  const pushBatch = (items: [THREE.BufferGeometry, THREE.Matrix4][], mat: THREE.Material, _cast: boolean) => {
    if (!items.length) return;
    const m = new THREE.Mesh(trackGeo(mergeTruckGeos(items)), mat);
    m.castShadow = false;
    m.receiveShadow = false;
    bodyTiltGroup.add(m);
  };
  // Jumbo details: painted roof visor, load-side ribs, chrome bull bar and mirrors
  const box3 = new THREE.Box3();
  const cabBounds = new THREE.Box3();
  for (const [g, m] of cabItems) {
    g.computeBoundingBox();
    cabBounds.union(box3.copy(g.boundingBox!).applyMatrix4(m));
  }
  const { min, max } = cabBounds;
  cabItems.push([new THREE.BoxGeometry(max.x - min.x, 0.07, 0.34), composeMat(0, max.y - 0.04, min.z - 0.1, 0.16)]);
  for (const y of [min.y + 0.08, min.y + 0.36]) {
    chromeItems.push([new THREE.BoxGeometry((max.x - min.x) * 0.92, 0.07, 0.08), composeMat(0, y, min.z - 0.12)]);
  }
  for (const sx of [-1, 1]) {
    chromeItems.push([new THREE.CylinderGeometry(0.04, 0.04, 0.55, 8), composeMat(sx * max.x * 0.55, min.y + 0.22, min.z - 0.12)]);
    chromeItems.push([new THREE.BoxGeometry(0.3, 0.03, 0.03), composeMat(sx * (max.x + 0.13), max.y - 0.55, min.z + 0.3)]);
    darkItems.push([new THREE.BoxGeometry(0.09, 0.44, 0.18), composeMat(sx * (max.x + 0.28), max.y - 0.7, min.z + 0.3)]);
    amberItems.push([new THREE.BoxGeometry(0.1, 0.06, 0.1), composeMat(sx * max.x * 0.7, max.y + 0.05, min.z + 0.2)]);
  }

  pushBatch(cabItems, cabPaintMat, true);
  pushBatch(bedItems, bedFrameMat, true);
  pushBatch(darkItems, darkTrimMat, true);
  pushBatch(chromeItems, chromeMat, false);
  pushBatch(headItems, headLedMat, false);
  pushBatch(amberItems, amberMarkerMat, false);

  // 4. Dual-Rear-Tire Axles (Front Steer + Heavy Rear Drive Axle)
  const wr = 0.41;
  const tireW = 0.27;
  const wheels: WheelAssembly[] = [];
  const tireGeoShared = trackGeo(new THREE.CylinderGeometry(wr, wr, tireW, 24));
  tireGeoShared.rotateZ(Math.PI / 2);
  const hubGeoShared = trackGeo(new THREE.CylinderGeometry(wr * 0.54, wr * 0.54, tireW + 0.02, 16));
  hubGeoShared.rotateZ(Math.PI / 2);

  for (const ax of [
    { z: -2.40, isFront: true },
    { z: 2.05, isFront: false },
  ]) {
    for (const sx of [-1, 1] as const) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(sx * 0.92, wr, ax.z);
      const suspPivot = new THREE.Group();
      steerPivot.add(suspPivot);
      const spinGroup = new THREE.Group();
      suspPivot.add(spinGroup);

      const tire = new THREE.Mesh(tireGeoShared, tireMat);
      spinGroup.add(tire);
      if (!ax.isFront) {
        // Inner dual rear tire
        const innerTire = new THREE.Mesh(tireGeoShared, tireMat);
        innerTire.position.x = -sx * (tireW * 1.04);
        spinGroup.add(innerTire);
      }

      const hub = new THREE.Mesh(hubGeoShared, rimSilverMat);
      spinGroup.add(hub);

      const blurMat = trackMat(
        new THREE.MeshBasicMaterial({
          map: assets.wheelBlurTex,
          color: 0xdbe3ed,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const blurDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(wr * 0.62, 16)), blurMat);
      blurDisc.rotation.y = sx * (Math.PI / 2);
      blurDisc.position.x = sx * (tireW * 0.52);
      blurDisc.visible = false;
      spinGroup.add(blurDisc);

      root.add(steerPivot);
      wheels.push({
        steerPivot,
        suspPivot,
        spinGroup,
        blurDisc,
        blurMat,
        baseY: wr,
        xLocal: sx * 0.92,
        zLocal: ax.z,
        isFront: ax.isFront,
        side: sx,
      });
    }
  }

  const shadowPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.6, 7.5)), sm.shadowPlaneMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, 0.036, 0);
  root.add(shadowPlane);

  const underglow = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.1, 0.1)),
    trackMat(new THREE.MeshBasicMaterial({ visible: false }))
  );
  const steeringWheel = new THREE.Group();
  const cockpitAnchor = new THREE.Object3D();

  return {
    group: root,
    bodyTiltGroup,
    paintMaterial: cabPaintMat,
    tailMaterial: tailMat,
    rotorMaterial: sm.rotorMat,
    activeWing: null,
    steeringWheel,
    wheels,
    flames: [],
    backfireFlashes: [],
    headBeams: [],
    headGroundPools: [],
    headSpots: [],
    tailPointLight: null,
    tailGroundGlow: null,
    exhaustPointLight: null,
    underglow,
    cockpitAnchor,
    setPaintColor: (hex: string) => cabPaintMat.color.set(hex),
    setEnvMap: () => {},
    setNightBeamIntensity: () => {},
    setInteriorView: () => {},
    setRainWetness: (w: number) => {
      cabPaintMat.roughness = 0.24 - Math.min(1, Math.max(0, w)) * 0.08;
    },
    setDust: () => {},
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

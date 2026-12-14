import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BuiltCar, SharedCarAssets, WheelAssembly } from './carBuilder';
import { createTruckTrailerTexture } from './textures';

export interface TruckLiverySpec {
  cabColor: string;
  companyAr: string;
  subEn: string;
  stripeHex: string;
}

export const TRUCK_LIVERIES: TruckLiverySpec[] = [
  {
    cabColor: '#0284c7',
    companyAr: 'شركة النيل للنقل الثقيل',
    subEn: 'NILE HEAVY LOGISTICS · EGYPT',
    stripeHex: '#0ea5e9',
  },
  {
    cabColor: '#dc2626',
    companyAr: 'القاهرة للشحن الدولي',
    subEn: 'CAIRO EXPRESS FREIGHT',
    stripeHex: '#f97316',
  },
  {
    cabColor: '#059669',
    companyAr: 'ناقلات السويس اللوجستية',
    subEn: 'SUEZ CANAL CARGO LINE',
    stripeHex: '#10b981',
  },
  {
    cabColor: '#f59e0b',
    companyAr: 'الأهرام لنقل البضائع',
    subEn: 'GIZA OVERLAND TRANSPORT',
    stripeHex: '#eab308',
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
  const chromeMat = sm.chromeMat;
  const glassMat = sm.glassOpaqueMat;
  const headLedMat = sm.headLedMat;
  const amberMarkerMat = sm.amberMarkerMat;

  const paintMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.cabColor,
      metalness: 0.34,
      roughness: 0.24,
    })
  );

  const trailerTex = trackTex(
    createTruckTrailerTexture(spec.companyAr, spec.subEn, spec.stripeHex, anisotropy)
  );
  const trailerSideMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: trailerTex,
      roughness: 0.54,
      metalness: 0.14,
      envMapIntensity: 1.15,
    })
  );
  const trailerRoofMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.45,
      metalness: 0.22,
    })
  );
  const tailMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x420000,
      emissive: 0xff181c,
      emissiveIntensity: 1.8,
      roughness: 0.14,
    })
  );

  // Batch static parts per material
  const cabPaintItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];
  const darkItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];
  const chromeItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];
  const amberItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];
  const headItems: [THREE.BufferGeometry, THREE.Matrix4][] = [];

  // 1. Heavy Tractor Chassis Frame (-7.4 .. +7.6) + Sleeper Cab (-6.8 .. -3.9)
  darkItems.push([new THREE.BoxGeometry(1.12, 0.24, 14.6), composeMat(0, 0.66, 0.15)]);
  // Front heavy steel bumper & air dam
  chromeItems.push([new THREE.BoxGeometry(2.46, 0.36, 0.22), composeMat(0, 0.56, -7.42)]);
  darkItems.push([new THREE.BoxGeometry(2.48, 0.16, 0.24), composeMat(0, 0.32, -7.40)]);

  // Sculpted Engine Hood & Front Fender Arches (curved beveled profile!)
  const hoodShape = new THREE.Shape();
  hoodShape.moveTo(-7.38, 0.72);
  hoodShape.lineTo(-7.36, 1.72);
  hoodShape.quadraticCurveTo(-7.20, 1.98, -5.76, 2.08);
  hoodShape.lineTo(-5.76, 0.72);
  hoodShape.closePath();
  const sculptedHood = new THREE.ExtrudeGeometry(hoodShape, {
    depth: 2.18,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  sculptedHood.translate(0, 0, -1.09);
  sculptedHood.rotateY(-Math.PI / 2);
  cabPaintItems.push([sculptedHood, composeMat(0, 0, 0)]);
  cabPaintItems.push([new THREE.BoxGeometry(2.44, 0.56, 1.62), composeMat(0, 0.92, -6.48)]);

  // Sculpted Sleeper Cab Body + Interior Silhouette Backing
  const cabShell = new THREE.ExtrudeGeometry(
    (() => {
      const s = new THREE.Shape();
      s.moveTo(-5.78, 0.92);
      s.lineTo(-5.74, 2.98);
      s.quadraticCurveTo(-5.60, 3.36, -4.05, 3.42);
      s.lineTo(-3.92, 0.92);
      s.closePath();
      return s;
    })(),
    { depth: 2.34, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.06, bevelSegments: 2 }
  );
  cabShell.translate(0, 0, -1.17);
  cabShell.rotateY(-Math.PI / 2);
  cabPaintItems.push([cabShell, composeMat(0, 0, 0)]);
  darkItems.push([new THREE.BoxGeometry(2.14, 0.95, 1.45), composeMat(0, 2.25, -4.92)]);
  // Aerodynamic Sleeper Cab Roof Wind Deflector + Boarding Step Ladder
  cabPaintItems.push([new THREE.BoxGeometry(2.28, 0.58, 1.48), composeMat(0, 3.55, -4.68, 0.34, 0, 0)]);
  for (const sx of [-1.22, 1.22]) {
    chromeItems.push([new THREE.BoxGeometry(0.14, 0.04, 0.62), composeMat(sx, 0.64, -5.24)]);
    chromeItems.push([new THREE.BoxGeometry(0.14, 0.04, 0.62), composeMat(sx, 0.92, -5.24)]);
  }

  // Wrap-around Tinted Windshield & Side Cab Windows
  const windshield = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.28, 0.80, 0.10)), glassMat);
  windshield.position.set(0, 2.48, -5.78);
  windshield.rotation.x = 0.18;
  bodyTiltGroup.add(windshield);

  for (const sx of [-1.25, 1.25]) {
    const sideWin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.68, 1.18)), glassMat);
    sideWin.position.set(sx, 2.44, -5.08);
    bodyTiltGroup.add(sideWin);

    // Tall Wing Mirrors on Chrome Brackets
    chromeItems.push([new THREE.BoxGeometry(0.24, 0.036, 0.036), composeMat(sx * 1.10, 2.48, -5.52)]);
    chromeItems.push([new THREE.BoxGeometry(0.24, 0.036, 0.036), composeMat(sx * 1.10, 2.02, -5.52)]);
    darkItems.push([new THREE.BoxGeometry(0.11, 0.54, 0.19), composeMat(sx * 1.20, 2.25, -5.52)]);

    // Twin Vertical Chrome Exhaust Stacks Behind Cab
    chromeItems.push([new THREE.CylinderGeometry(0.075, 0.085, 2.75, 12), composeMat(sx * 0.88, 2.34, -3.82)]);
    // Chrome Saddle Diesel Fuel Tanks
    chromeItems.push([
      new THREE.CylinderGeometry(0.29, 0.29, 1.52, 14),
      composeMat(sx * 0.86, 0.60, -4.25, Math.PI / 2, 0, 0),
    ]);
    // Rear Mudflaps
    darkItems.push([new THREE.BoxGeometry(0.54, 0.56, 0.05), composeMat(sx * 0.78, 0.42, -2.25)]);
    darkItems.push([new THREE.BoxGeometry(0.54, 0.56, 0.05), composeMat(sx * 0.78, 0.42, 7.45)]);
  }

  // Wide Chrome Slatted Front Radiator Grille & Quad Headlights
  chromeItems.push([new THREE.BoxGeometry(1.44, 0.96, 0.12), composeMat(0, 1.36, -7.42)]);
  for (let bar = -2; bar <= 2; bar++) {
    darkItems.push([new THREE.BoxGeometry(1.30, 0.06, 0.14), composeMat(0, 1.36 + bar * 0.16, -7.43)]);
  }
  for (const sx of [-0.92, 0.92]) {
    headItems.push([new THREE.BoxGeometry(0.34, 0.20, 0.08), composeMat(sx, 0.96, -7.42)]);
    amberItems.push([new THREE.BoxGeometry(0.14, 0.16, 0.08), composeMat(sx * 1.16, 0.96, -7.42)]);
  }
  // Cab Roof Amber Clearance Lights
  for (const ax of [-0.78, -0.39, 0, 0.39, 0.78]) {
    amberItems.push([new THREE.BoxGeometry(0.12, 0.07, 0.10), composeMat(ax, 3.12, -5.58)]);
  }

  // 2. Heavy 40ft Corrugated Cargo Container Trailer (-3.00 .. +7.60)
  const trailerBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.54, 2.75, 10.6)), [
    trailerSideMat, // +x
    trailerSideMat, // -x
    trailerRoofMat, // +y
    darkTrimMat,    // -y
    trailerRoofMat, // +z rear doors
    trailerRoofMat, // -z front bulkhead
  ]);
  trailerBox.position.set(0, 2.42, 2.30);
  trailerBox.castShadow = trailerBox.receiveShadow = false;
  bodyTiltGroup.add(trailerBox);

  // Trailer Rear Doors Latch Bars + Underride Guard + License Plate + Tail Light Bars
  for (const sx of [-0.42, 0.42]) {
    chromeItems.push([new THREE.CylinderGeometry(0.028, 0.028, 2.60, 8), composeMat(sx, 2.42, 7.63)]);
  }
  darkItems.push([new THREE.BoxGeometry(2.50, 0.20, 0.16), composeMat(0, 0.66, 7.62)]);
  const rearPlate = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.46, 0.12)), sm.plateMat);
  rearPlate.position.set(0, 0.66, 7.71);
  bodyTiltGroup.add(rearPlate);
  const frontPlate = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.44, 0.11)), sm.plateMat);
  frontPlate.position.set(0, 0.56, -7.54);
  frontPlate.rotation.y = Math.PI;
  bodyTiltGroup.add(frontPlate);
  const tailBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.38, 0.16, 0.08)), tailMat);
  tailBar.position.set(0, 0.94, 7.63);
  bodyTiltGroup.add(tailBar);

  // Trailer Roof & Side Amber Marker Lights
  for (const sx of [-1.26, 1.26]) {
    for (const tz of [-1.8, 0.9, 3.6, 6.2]) {
      amberItems.push([new THREE.BoxGeometry(0.05, 0.07, 0.14), composeMat(sx, 1.06, tz)]);
    }
  }

  // Grab handles, door seams, sun visor, air horns and fog lamps
  cabPaintItems.push([new THREE.BoxGeometry(2.34, 0.07, 0.42), composeMat(0, 3.02, -5.88, 0.18)]);
  for (const sx of [-1, 1]) {
    darkItems.push([new THREE.BoxGeometry(0.02, 1.9, 0.035), composeMat(sx * 1.25, 1.95, -5.62)]);
    darkItems.push([new THREE.BoxGeometry(0.02, 1.9, 0.035), composeMat(sx * 1.25, 1.95, -4.42)]);
    chromeItems.push([new THREE.BoxGeometry(0.06, 0.05, 0.3), composeMat(sx * 1.27, 1.78, -4.62)]);
    chromeItems.push([new THREE.CylinderGeometry(0.03, 0.03, 1.3, 8), composeMat(sx * 1.24, 2.0, -4.2)]);
    chromeItems.push([new THREE.CylinderGeometry(0.05, 0.13, 0.75, 10), composeMat(sx * 0.42, 3.56, -5.2, -Math.PI / 2)]);
    headItems.push([new THREE.CylinderGeometry(0.09, 0.09, 0.05, 12), composeMat(sx * 0.62, 0.45, -7.53, Math.PI / 2)]);
    // Chromed front wheel arch, air tank, side under-run rails and rear bumper lamps
    chromeItems.push([new THREE.TorusGeometry(0.66, 0.05, 6, 16, Math.PI), composeMat(sx * 1.24, 0.52, -6.25, 0, Math.PI / 2)]);
    darkItems.push([new THREE.CylinderGeometry(0.2, 0.2, 1.1, 12), composeMat(sx * 0.74, 0.62, -0.9, Math.PI / 2)]);
    for (const y of [0.55, 0.82]) chromeItems.push([new THREE.BoxGeometry(0.05, 0.08, 6.4), composeMat(sx * 1.2, y, 1.4)]);
    for (let z = -1.6; z <= 4.4; z += 1.5) chromeItems.push([new THREE.BoxGeometry(0.05, 0.36, 0.08), composeMat(sx * 1.19, 0.68, z)]);
    // Container corner posts, top rail and red/amber reflective strip
    chromeItems.push([new THREE.BoxGeometry(0.1, 2.8, 0.1), composeMat(sx * 1.27, 2.42, -2.98)]);
    chromeItems.push([new THREE.BoxGeometry(0.1, 2.8, 0.1), composeMat(sx * 1.27, 2.42, 7.6)]);
    darkItems.push([new THREE.BoxGeometry(0.08, 0.12, 10.6), composeMat(sx * 1.28, 3.8, 2.3)]);
    for (let z = -2.6; z < 7.4; z += 1.1) amberItems.push([new THREE.BoxGeometry(0.02, 0.09, 0.5), composeMat(sx * 1.285, 1.16, z)]);
    // Windscreen wipers
    darkItems.push([new THREE.BoxGeometry(0.72, 0.03, 0.03), composeMat(sx * 0.52, 2.2, -5.9, 0, 0, sx * 0.5)]);
  }
  // Spare wheel slung under the trailer
  darkItems.push([new THREE.TorusGeometry(0.36, 0.14, 8, 18), composeMat(0, 0.4, 3.3, Math.PI / 2)]);

  // Merge batched static truck meshes (ultra-low draw calls!)
  const pushBatch = (items: [THREE.BufferGeometry, THREE.Matrix4][], mat: THREE.Material, _cast: boolean) => {
    if (!items.length) return;
    const m = new THREE.Mesh(trackGeo(mergeTruckGeos(items)), mat);
    m.castShadow = false;
    m.receiveShadow = false;
    bodyTiltGroup.add(m);
  };
  pushBatch(cabPaintItems, paintMat, true);
  pushBatch(darkItems, darkTrimMat, true);
  pushBatch(chromeItems, chromeMat, false);
  pushBatch(amberItems, amberMarkerMat, false);
  pushBatch(headItems, headLedMat, false);

  // 3. Heavy-Duty Spinning Semi Wheels across 5 Axles (Dual tires on rear 4 drive/trailer axles!)
  const wr = 0.52;
  const tireW = 0.34;
  const wheels: WheelAssembly[] = [];
  const axleConfigs: { z: number; isFront: boolean }[] = [
    { z: -6.25, isFront: true },
    { z: -4.05, isFront: false },
    { z: -2.85, isFront: false },
    { z: 5.25, isFront: false },
    { z: 6.45, isFront: false },
  ];

  const tireGeoShared = trackGeo(new THREE.CylinderGeometry(wr, wr, tireW, 28));
  tireGeoShared.rotateZ(Math.PI / 2);
  const hubGeoShared = trackGeo(new THREE.CylinderGeometry(wr * 0.56, wr * 0.56, tireW + 0.02, 18));
  hubGeoShared.rotateZ(Math.PI / 2);

  for (const ax of axleConfigs) {
    for (const sx of [-1, 1] as const) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(sx * 1.06, wr, ax.z);
      const suspPivot = new THREE.Group();
      steerPivot.add(suspPivot);
      const spinGroup = new THREE.Group();
      suspPivot.add(spinGroup);

      const tire = new THREE.Mesh(tireGeoShared, sm.tireMat);
      spinGroup.add(tire);
      if (!ax.isFront) {
        const innerTire = new THREE.Mesh(tireGeoShared, sm.tireMat);
        innerTire.position.x = -sx * (tireW * 1.04);
        spinGroup.add(innerTire);
      }

      const hub = new THREE.Mesh(hubGeoShared, sm.rimMats.silver);
      spinGroup.add(hub);
      const lugRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(wr * 0.34, 0.022, 6, 14)), sm.chromeMat);
      lugRing.rotation.y = Math.PI / 2;
      lugRing.position.x = sx * (tireW * 0.50);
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
        xLocal: sx * 1.06,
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
  shadowPlane.position.set(0, 0.036, 0.1);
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
      paintMat.roughness = 0.24 - Math.min(1, Math.max(0, w)) * 0.08;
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
    companyAr: 'شركة الدلتا لتوزيع البضائع',
    subEn: 'DELTA EGYPT CARGO · JUMBO',
    stripeHex: '#0284c7',
  },
  {
    cabColor: '#dc2626',
    companyAr: 'نقل الصعيد والوادي السريع',
    subEn: 'UPPER EGYPT LOGISTICS',
    stripeHex: '#fbbf24',
  },
  {
    cabColor: '#1d4ed8',
    companyAr: 'القاهرة الكبرى للتموين والشحن',
    subEn: 'GREATER CAIRO DISTRIBUTION',
    stripeHex: '#10b981',
  },
  {
    cabColor: '#059669',
    companyAr: 'تعاونية الخضر والفاكهة - مصر',
    subEn: 'EGYPT FARM FRESH TRANSPORT',
    stripeHex: '#facc15',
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
  const chromeMat = sm.chromeMat;
  const glassMat = sm.glassOpaqueMat;
  const headLedMat = sm.headLedMat;
  const amberMarkerMat = sm.amberMarkerMat;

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
  const medFrontPlate = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.42, 0.105)), sm.plateMat);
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
  const medRearPlate = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.42, 0.105)), sm.plateMat);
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

      const tire = new THREE.Mesh(tireGeoShared, sm.tireMat);
      spinGroup.add(tire);
      if (!ax.isFront) {
        // Inner dual rear tire
        const innerTire = new THREE.Mesh(tireGeoShared, sm.tireMat);
        innerTire.position.x = -sx * (tireW * 1.04);
        spinGroup.add(innerTire);
      }

      const hub = new THREE.Mesh(hubGeoShared, sm.rimMats.silver);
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

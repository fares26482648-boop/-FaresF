import * as THREE from 'three';
import { getEgyptTerrainHeight, getMinRoadDistance, isWaterAt } from './egyptData';
import type { BuildingCollider } from './cityBuilder';

interface PedestrianActor {
  group: THREE.Group;
  bodyPivot: THREE.Object3D;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  leftForearm: THREE.Object3D;
  rightForearm: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  leftShin: THREE.Object3D;
  rightShin: THREE.Object3D;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  progress: number;
  dir: 1 | -1;
  speed: number;
  phase: number;
}

interface CamelActor {
  group: THREE.Group;
  neckGroup: THREE.Group;
  flLeg: THREE.Object3D;
  frLeg: THREE.Object3D;
  rlLeg: THREE.Object3D;
  rrLeg: THREE.Object3D;
  tail: THREE.Object3D;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  progress: number;
  dir: 1 | -1;
  speed: number;
  phase: number;
}

interface FoxActor {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  headGroup: THREE.Group;
  leftEar: THREE.Object3D;
  rightEar: THREE.Object3D;
  flLeg: THREE.Object3D;
  frLeg: THREE.Object3D;
  rlLeg: THREE.Object3D;
  rrLeg: THREE.Object3D;
  tailPivot: THREE.Object3D;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  progress: number;
  dir: 1 | -1;
  speed: number;
  phase: number;
}

interface BirdActor {
  group: THREE.Group;
  leftWing: THREE.Object3D;
  rightWing: THREE.Object3D;
  cx: number;
  cz: number;
  alt: number;
  radius: number;
  speed: number;
  angle: number;
  flapPhase: number;
}

interface FeluccaActor {
  group: THREE.Group;
  sailPivot: THREE.Object3D;
  baseX: number;
  zMin: number;
  zMax: number;
  z: number;
  dir: 1 | -1;
  speed: number;
  phase: number;
}

export interface WorldLifeSystem {
  update: (dt: number, now: number, camX: number, camZ: number) => void;
  dispose: () => void;
}

function isPointClearOfColliders(x: number, z: number, colliders: BuildingCollider[], pad = 3.2): boolean {
  if (isWaterAt(x, z)) return false;
  if (getMinRoadDistance(x, z).dist < 4.5) return false;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (Math.abs(x - b.x) < b.hw + pad && Math.abs(z - b.z) < b.hd + pad) {
      return false;
    }
  }
  return true;
}

export function createWorldLifeSystem(
  scene: THREE.Scene,
  colliders: BuildingCollider[]
): WorldLifeSystem {
  const disposables: { dispose: () => void }[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // Articulated Anatomical Human Shared Geometries & Palettes
  const headGeo = trackGeo(new THREE.SphereGeometry(0.118, 12, 10));
  headGeo.scale(0.9, 1.08, 0.96);
  const neckGeo = trackGeo(new THREE.CylinderGeometry(0.052, 0.058, 0.09, 8));
  const hairCrownGeo = trackGeo(new THREE.SphereGeometry(0.123, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58));
  const hijabWrapGeo = trackGeo(new THREE.SphereGeometry(0.128, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.72));
  const hijabDrapeGeo = trackGeo(new THREE.CylinderGeometry(0.115, 0.165, 0.24, 10));
  const taqiyahGeo = trackGeo(new THREE.CylinderGeometry(0.112, 0.122, 0.065, 10));
  const sunglassesGeo = trackGeo(new THREE.BoxGeometry(0.145, 0.032, 0.04));

  const upperTorsoGeo = trackGeo(new THREE.CylinderGeometry(0.185, 0.148, 0.36, 10));
  upperTorsoGeo.scale(1.18, 1.0, 0.72);
  const pelvisGeo = trackGeo(new THREE.CylinderGeometry(0.145, 0.15, 0.18, 10));
  pelvisGeo.scale(1.14, 1.0, 0.74);
  const shoulderGeo = trackGeo(new THREE.SphereGeometry(0.062, 8, 6));
  const sleeveGeo = trackGeo(new THREE.CylinderGeometry(0.052, 0.045, 0.16, 8));
  sleeveGeo.translate(0, -0.07, 0);
  const upperArmGeo = trackGeo(new THREE.CylinderGeometry(0.044, 0.038, 0.27, 8));
  upperArmGeo.translate(0, -0.135, 0);
  const forearmGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.028, 0.25, 8));
  forearmGeo.translate(0, -0.125, 0);
  const handGeo = trackGeo(new THREE.SphereGeometry(0.033, 6, 6));
  handGeo.scale(0.85, 1.25, 0.65);

  const thighGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.056, 0.37, 8));
  thighGeo.translate(0, -0.185, 0);
  const shinGeo = trackGeo(new THREE.CylinderGeometry(0.052, 0.038, 0.36, 8));
  shinGeo.translate(0, -0.18, 0);
  const shoeGeo = trackGeo(new THREE.BoxGeometry(0.088, 0.055, 0.195));
  shoeGeo.translate(0, -0.37, 0.035);

  const galabeyaUpperGeo = trackGeo(new THREE.CylinderGeometry(0.185, 0.205, 0.44, 10));
  galabeyaUpperGeo.scale(1.12, 1.0, 0.76);
  const galabeyaSkirtGeo = trackGeo(new THREE.CylinderGeometry(0.19, 0.275, 0.68, 12));
  galabeyaSkirtGeo.scale(1.06, 1.0, 0.82);
  const bagGeo = trackGeo(new THREE.BoxGeometry(0.09, 0.24, 0.22));

  const contactShadowCanvas = document.createElement('canvas');
  contactShadowCanvas.width = 64;
  contactShadowCanvas.height = 64;
  const csCtx = contactShadowCanvas.getContext('2d');
  if (csCtx) {
    const grad = csCtx.createRadialGradient(32, 32, 3, 32, 32, 30);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    csCtx.fillStyle = grad;
    csCtx.fillRect(0, 0, 64, 64);
  }
  const contactShadowTex = new THREE.CanvasTexture(contactShadowCanvas);
  disposables.push(contactShadowTex);

  const contactShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  const pedShadowGeo = trackGeo(new THREE.PlaneGeometry(0.92, 0.92));
  const camelShadowGeo = trackGeo(new THREE.PlaneGeometry(1.95, 2.7));

  const skinMats = [0xd6a37c, 0xb8815b, 0x8f5d3e, 0xe2b793, 0xc9926b].map((hex) =>
    trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.58 }))
  );
  const shirtMats = [
    0x27456d,
    0x8b2f2f,
    0xe7e5df,
    0x265c57,
    0x9e7d3b,
    0x3b4450,
    0x4b425c,
    0x8c4a2e,
    0x242c37,
    0xc8bba4,
    0x3e4f46,
  ].map((hex) => trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.84 })));
  const hijabMats = [0xebe9e4, 0x222933, 0x693420, 0x22544f, 0x73273a, 0xb8bec7].map((hex) =>
    trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.82 }))
  );
  const pantsMats = [0x222b38, 0x181e28, 0x3a414c, 0x5c4f41, 0x243852].map((hex) =>
    trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.88 }))
  );
  const hairMats = [0x171412, 0x3b2a1e, 0x261d17, 0xc7c7cc].map((hex) =>
    trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.78 }))
  );
  const shoeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1c1c20, roughness: 0.52, metalness: 0.12 }));
  const sunglassesMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0b0f16, roughness: 0.12, metalness: 0.72 })
  );
  const bagMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6b3a18, roughness: 0.68 }));

  // Procedural Organic Camel Fur, Bedouin Sadu Woven Saddle Rug & Desert Fox Fur Textures
  const createFurTexture = (baseHex: string, darkHex: string, lightHex: string) => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 650; i++) {
        const x = (i * 53) % 128;
        const y = (i * 97) % 128;
        ctx.fillStyle = i % 3 === 0 ? lightHex : darkHex;
        ctx.globalAlpha = 0.16 + (i % 4) * 0.05;
        ctx.fillRect(x, y, 2, 5);
      }
      ctx.globalAlpha = 1;
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    disposables.push(tex);
    return tex;
  };

  const createSaduRugTexture = (primaryHex: string, accentHex: string) => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = primaryHex;
      ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = '#18181b';
      ctx.fillRect(0, 14, 128, 14);
      ctx.fillRect(0, 100, 128, 14);
      ctx.fillStyle = '#f5f0e1';
      ctx.fillRect(0, 28, 128, 7);
      ctx.fillRect(0, 93, 128, 7);
      ctx.fillStyle = accentHex;
      ctx.fillRect(0, 52, 128, 24);
      // Traditional Sadu geometric diamond motifs
      ctx.fillStyle = '#18181b';
      for (let x = 8; x < 128; x += 24) {
        ctx.beginPath();
        ctx.moveTo(x, 54);
        ctx.lineTo(x + 9, 64);
        ctx.lineTo(x, 74);
        ctx.lineTo(x - 9, 64);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#f5f0e1';
        ctx.fillRect(x - 2, 62, 4, 4);
        ctx.fillStyle = '#18181b';
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    disposables.push(tex);
    return tex;
  };

  const camelFurTex = createFurTexture('#c29864', '#8f6639', '#dfba89');
  const camelFurMats = [0xcfa571, 0xdfb987, 0xbc8e58, 0xa87c4b].map((hex) =>
    trackMat(new THREE.MeshStandardMaterial({ map: camelFurTex, color: hex, roughness: 0.90 }))
  );
  const saduSpecs: [string, string][] = [
    ['#8c2224', '#d4a038'],
    ['#1e4d6b', '#d97706'],
    ['#7c4a1d', '#eab308'],
    ['#1c523d', '#c2410c'],
  ];
  const saddleBlanketMats = saduSpecs.map(([pHex, aHex]) =>
    trackMat(new THREE.MeshStandardMaterial({ map: createSaduRugTexture(pHex, aHex), roughness: 0.78 }))
  );
  const saddleTrimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd4a942, roughness: 0.36, metalness: 0.4 })
  );
  const bridleLeatherMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b2214, roughness: 0.72 }));
  const tasselRedMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.76 }));
  const darkHoofMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x241c15, roughness: 0.88 }));

  const camelBodyPts = [
    new THREE.Vector2(0.01, -0.96),
    new THREE.Vector2(0.28, -0.84),
    new THREE.Vector2(0.41, -0.45),
    new THREE.Vector2(0.45, 0.05),
    new THREE.Vector2(0.42, 0.55),
    new THREE.Vector2(0.32, 0.88),
    new THREE.Vector2(0.01, 0.98),
  ];
  const camelBodyGeo = trackGeo(new THREE.LatheGeometry(camelBodyPts, 14));
  camelBodyGeo.rotateX(Math.PI / 2);
  camelBodyGeo.scale(0.88, 1.04, 1.0);
  camelBodyGeo.computeVertexNormals();

  const camelHumpGeo = trackGeo(new THREE.SphereGeometry(0.44, 14, 10));
  const camelBlanketGeo = trackGeo(new THREE.CylinderGeometry(0.45, 0.49, 1.02, 14, 1, false, -Math.PI * 0.42, Math.PI * 0.84));
  camelBlanketGeo.rotateZ(Math.PI / 2);
  camelBlanketGeo.rotateY(Math.PI / 2);
  const camelBlanketTrimGeo = trackGeo(new THREE.CylinderGeometry(0.475, 0.51, 1.06, 14, 1, true, -Math.PI * 0.44, Math.PI * 0.88));
  camelBlanketTrimGeo.rotateZ(Math.PI / 2);
  camelBlanketTrimGeo.rotateY(Math.PI / 2);

  const camelNeckGeo = trackGeo(new THREE.CylinderGeometry(0.135, 0.23, 0.72, 12));
  const camelUpperNeckGeo = trackGeo(new THREE.CylinderGeometry(0.115, 0.145, 0.56, 10));
  const camelHeadShape = new THREE.Shape();
  camelHeadShape.moveTo(-0.22, -0.09);
  camelHeadShape.lineTo(0.24, -0.06);
  camelHeadShape.quadraticCurveTo(0.35, -0.02, 0.34, 0.06);
  camelHeadShape.quadraticCurveTo(0.24, 0.12, 0.06, 0.13);
  camelHeadShape.quadraticCurveTo(-0.14, 0.16, -0.24, 0.06);
  camelHeadShape.closePath();
  const camelHeadGeo = trackGeo(
    new THREE.ExtrudeGeometry(camelHeadShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.035,
      bevelSegments: 2,
    })
  );
  camelHeadGeo.translate(0, 0, -0.11);
  camelHeadGeo.rotateY(-Math.PI / 2);
  camelHeadGeo.computeVertexNormals();

  const camelEarGeo = trackGeo(new THREE.ConeGeometry(0.042, 0.12, 6));
  const camelHalterBandGeo = trackGeo(new THREE.TorusGeometry(0.135, 0.015, 6, 14));
  const camelReinGeo = trackGeo(new THREE.CylinderGeometry(0.01, 0.01, 0.56, 6));
  const camelTasselGeo = trackGeo(new THREE.ConeGeometry(0.032, 0.12, 6));
  const camelEyeGeo = trackGeo(new THREE.SphereGeometry(0.022, 6, 6));
  const camelLegGeo = trackGeo(new THREE.CylinderGeometry(0.088, 0.058, 1.22, 10));
  camelLegGeo.translate(0, -0.61, 0);
  const camelKneeGeo = trackGeo(new THREE.SphereGeometry(0.072, 8, 6));
  const camelHoofGeo = trackGeo(new THREE.CylinderGeometry(0.062, 0.086, 0.08, 10));
  const camelTailGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.016, 0.65, 6));
  camelTailGeo.translate(0, -0.32, 0);

  // Shared Anatomical Geometries & Fur Materials for Giza Desert / Fennec Foxes (ثعالب الصحراء والفنك)
  const foxFurTex = createFurTexture('#d9a76a', '#a9743f', '#f0cf9e');
  const foxFurMats = [0xdfb072, 0xd49c5a, 0xe4bc82, 0xc7894a].map((hex) =>
    trackMat(new THREE.MeshStandardMaterial({ map: foxFurTex, color: hex, roughness: 0.86 }))
  );
  const foxCreamMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf4ead8, roughness: 0.88 }));
  const foxEarPinkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe3a898, roughness: 0.82 }));
  const foxDarkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x161412, roughness: 0.35 }));
  const foxShadowGeo = trackGeo(new THREE.PlaneGeometry(0.56, 0.92));

  const foxBodyPts = [
    new THREE.Vector2(0.005, -0.32),
    new THREE.Vector2(0.11, -0.25),
    new THREE.Vector2(0.14, -0.05),
    new THREE.Vector2(0.145, 0.14),
    new THREE.Vector2(0.125, 0.28),
    new THREE.Vector2(0.005, 0.34),
  ];
  const foxBodyGeo = trackGeo(new THREE.LatheGeometry(foxBodyPts, 12));
  foxBodyGeo.rotateX(Math.PI / 2);
  foxBodyGeo.scale(0.86, 0.95, 1.0);
  foxBodyGeo.computeVertexNormals();

  const foxChestGeo = trackGeo(new THREE.SphereGeometry(0.12, 10, 8));
  foxChestGeo.scale(0.88, 1.05, 0.9);
  const foxHeadGeo = trackGeo(new THREE.SphereGeometry(0.105, 12, 10));
  foxHeadGeo.scale(1.06, 0.92, 1.08);
  const foxSnoutGeo = trackGeo(new THREE.ConeGeometry(0.058, 0.16, 10));
  foxSnoutGeo.rotateX(Math.PI / 2);
  const foxNoseGeo = trackGeo(new THREE.SphereGeometry(0.017, 6, 6));
  const foxEyeGeo = trackGeo(new THREE.SphereGeometry(0.016, 6, 6));
  const foxEarOuterGeo = trackGeo(new THREE.ConeGeometry(0.062, 0.21, 8));
  foxEarOuterGeo.scale(1.0, 1.0, 0.45);
  const foxEarInnerGeo = trackGeo(new THREE.ConeGeometry(0.044, 0.16, 6));
  foxEarInnerGeo.scale(1.0, 1.0, 0.35);
  const foxLegGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.02, 0.28, 8));
  foxLegGeo.translate(0, -0.14, 0);
  const foxPawGeo = trackGeo(new THREE.SphereGeometry(0.026, 6, 6));
  foxPawGeo.scale(0.95, 0.72, 1.25);
  const foxTailGeo = trackGeo(new THREE.ConeGeometry(0.072, 0.46, 10));
  foxTailGeo.rotateX(-Math.PI / 2);
  foxTailGeo.translate(0, 0, -0.23);
  const foxTailTipGeo = trackGeo(new THREE.ConeGeometry(0.056, 0.14, 8));
  foxTailTipGeo.rotateX(Math.PI / 2);
  foxTailTipGeo.translate(0, 0, -0.45);

  const pedestrians: PedestrianActor[] = [];
  const camels: CamelActor[] = [];
  const foxes: FoxActor[] = [];

  const spawnPedestrian = (cx: number, cz: number, idx: number, forceGalabeya = false) => {
    let x1 = cx;
    let z1 = cz;
    let found = false;
    for (let attempt = 0; attempt < 18; attempt++) {
      const ang = (idx * 1.7 + attempt * 0.95) % (Math.PI * 2);
      const rad = 4 + (attempt % 5) * 3.5;
      const tx = cx + Math.cos(ang) * rad;
      const tz = cz + Math.sin(ang) * rad;
      if (isPointClearOfColliders(tx, tz, colliders, 2.2)) {
        x1 = tx;
        z1 = tz;
        found = true;
        break;
      }
    }
    if (!found) return;

    let x2 = x1;
    let z2 = z1;
    for (let attempt = 0; attempt < 12; attempt++) {
      const ang = (idx * 2.3 + attempt * 0.65) % (Math.PI * 2);
      const dist = 10 + (attempt % 4) * 5.5;
      const tx = x1 + Math.cos(ang) * dist;
      const tz = z1 + Math.sin(ang) * dist;
      if (isPointClearOfColliders(tx, tz, colliders, 2.2)) {
        x2 = tx;
        z2 = tz;
        break;
      }
    }

    const grp = new THREE.Group();
    const scale = 0.99 + (idx % 5) * 0.025;
    grp.scale.setScalar(scale);

    const pedShadow = new THREE.Mesh(pedShadowGeo, contactShadowMat);
    pedShadow.rotation.x = -Math.PI / 2;
    pedShadow.position.y = 0.035;
    grp.add(pedShadow);

    const bodyPivot = new THREE.Group();
    grp.add(bodyPivot);

    const skinMat = skinMats[idx % skinMats.length];
    const shirtMat = shirtMats[(idx * 3) % shirtMats.length];
    const pantMat = pantsMats[(idx * 2) % pantsMats.length];
    const hairMat = hairMats[idx % hairMats.length];
    const isHijab = !forceGalabeya && idx % 5 === 2;
    const isGalabeya = !isHijab && (forceGalabeya || idx % 4 === 0);

    // Sculpted Head & Neck
    const neck = new THREE.Mesh(neckGeo, skinMat);
    neck.position.set(0, 1.43, 0);
    bodyPivot.add(neck);

    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.set(0, 1.56, 0.01);
    bodyPivot.add(head);

    if (isHijab) {
      const hMat = hijabMats[idx % hijabMats.length];
      const wrap = new THREE.Mesh(hijabWrapGeo, hMat);
      wrap.position.set(0, 1.56, -0.01);
      bodyPivot.add(wrap);
      const drape = new THREE.Mesh(hijabDrapeGeo, hMat);
      drape.position.set(0, 1.41, -0.01);
      bodyPivot.add(drape);
    } else if (isGalabeya && idx % 3 === 0) {
      const cap = new THREE.Mesh(taqiyahGeo, hairMats[3]);
      cap.position.set(0, 1.65, 0);
      bodyPivot.add(cap);
    } else {
      const hair = new THREE.Mesh(hairCrownGeo, hairMat);
      hair.position.set(0, 1.58, -0.015);
      hair.rotation.x = -0.2;
      bodyPivot.add(hair);
    }

    if (idx % 4 === 1) {
      const glasses = new THREE.Mesh(sunglassesGeo, sunglassesMat);
      glasses.position.set(0, 1.57, 0.102);
      bodyPivot.add(glasses);
    }

    // Torso / Egyptian Galabeya
    if (isGalabeya || isHijab) {
      const robeMat = isHijab ? hijabMats[(idx + 2) % hijabMats.length] : shirtMat;
      const robeTop = new THREE.Mesh(galabeyaUpperGeo, robeMat);
      robeTop.position.set(0, 1.18, 0);
      robeTop.castShadow = true;
      bodyPivot.add(robeTop);

      const robeSkirt = new THREE.Mesh(galabeyaSkirtGeo, robeMat);
      robeSkirt.position.set(0, 0.64, 0);
      robeSkirt.castShadow = true;
      bodyPivot.add(robeSkirt);
    } else {
      const torso = new THREE.Mesh(upperTorsoGeo, shirtMat);
      torso.position.set(0, 1.21, 0);
      torso.castShadow = true;
      bodyPivot.add(torso);

      const pelvis = new THREE.Mesh(pelvisGeo, pantMat);
      pelvis.position.set(0, 0.94, 0);
      bodyPivot.add(pelvis);
    }

    // Two-Segment Articulated Arms (Shoulder -> Upper Arm -> Elbow -> Forearm -> Hand)
    const buildArm = (sx: -1 | 1, hasBag: boolean) => {
      const armColorMat = isGalabeya ? shirtMat : isHijab ? hijabMats[(idx + 2) % hijabMats.length] : skinMat;
      const shoulderPivot = new THREE.Group();
      shoulderPivot.position.set(sx * 0.245, 1.37, 0);

      const shoulderCap = new THREE.Mesh(shoulderGeo, shirtMat);
      shoulderPivot.add(shoulderCap);

      const sleeve = new THREE.Mesh(sleeveGeo, isHijab ? hijabMats[(idx + 2) % hijabMats.length] : shirtMat);
      shoulderPivot.add(sleeve);

      const upperArm = new THREE.Mesh(upperArmGeo, isGalabeya || isHijab ? armColorMat : skinMat);
      shoulderPivot.add(upperArm);

      const forearmPivot = new THREE.Group();
      forearmPivot.position.set(0, -0.26, 0);
      const forearm = new THREE.Mesh(forearmGeo, isGalabeya ? shirtMat : skinMat);
      forearmPivot.add(forearm);

      const hand = new THREE.Mesh(handGeo, skinMat);
      hand.position.set(0, -0.255, 0);
      forearmPivot.add(hand);

      if (hasBag) {
        const bag = new THREE.Mesh(bagGeo, bagMat);
        bag.position.set(sx * 0.04, -0.34, 0.03);
        forearmPivot.add(bag);
      }

      shoulderPivot.add(forearmPivot);
      bodyPivot.add(shoulderPivot);
      return { arm: shoulderPivot, forearm: forearmPivot };
    };

    const leftA = buildArm(-1, false);
    const rightA = buildArm(1, idx % 6 === 0);

    // Two-Segment Articulated Legs (Hip -> Thigh -> Knee -> Shin -> Shoe)
    const buildLeg = (sx: -1 | 1) => {
      const hipPivot = new THREE.Group();
      hipPivot.position.set(sx * 0.1, 0.82, 0);

      const thigh = new THREE.Mesh(thighGeo, pantMat);
      hipPivot.add(thigh);

      const shinPivot = new THREE.Group();
      shinPivot.position.set(0, -0.36, 0);
      const shin = new THREE.Mesh(shinGeo, pantMat);
      shinPivot.add(shin);

      const shoe = new THREE.Mesh(shoeGeo, shoeMat);
      shinPivot.add(shoe);

      hipPivot.add(shinPivot);
      bodyPivot.add(hipPivot);
      return { leg: hipPivot, shin: shinPivot };
    };

    const leftL = buildLeg(-1);
    const rightL = buildLeg(1);

    const p0 = (idx * 0.17) % 1;
    const px = THREE.MathUtils.lerp(x1, x2, p0);
    const pz = THREE.MathUtils.lerp(z1, z2, p0);
    const py = getEgyptTerrainHeight(px, pz);
    grp.position.set(px, py, pz);
    grp.rotation.y = Math.atan2(x2 - x1, z2 - z1);
    scene.add(grp);

    pedestrians.push({
      group: grp,
      bodyPivot,
      leftArm: leftA.arm,
      rightArm: rightA.arm,
      leftForearm: leftA.forearm,
      rightForearm: rightA.forearm,
      leftLeg: leftL.leg,
      rightLeg: rightL.leg,
      leftShin: leftL.shin,
      rightShin: rightL.shin,
      x1,
      z1,
      x2,
      z2,
      progress: p0,
      dir: idx % 2 === 0 ? 1 : -1,
      speed: 1.32 + (idx % 4) * 0.24,
      phase: idx * 1.1,
    });
  };

  // Busy sidewalk, neighborhood & Egyptian rural village pedestrian clusters
  const pedClusters: { cx: number; cz: number; count: number; spread: number; robe?: boolean }[] = [
    // Cairo Downtown & Tahrir Obelisk Plaza (starting zone!)
    { cx: 112, cz: -895, count: 22, spread: 48 },
    { cx: 215, cz: -865, count: 18, spread: 44 },
    { cx: 88, cz: -995, count: 14, spread: 42 },
    { cx: 235, cz: -1080, count: 12, spread: 42 },
    { cx: 40, cz: -790, count: 12, spread: 40 },
    // Giza Sphinx Esplanade & Pyramids Promenade
    { cx: -955, cz: -435, count: 14, spread: 48, robe: true },
    { cx: -1095, cz: -290, count: 12, spread: 45, robe: true },
    // Alexandria Corniche & Bibliotheca / Qaitbay
    { cx: -1350, cz: -3660, count: 14, spread: 50 },
    // Luxor Karnak Esplanade
    { cx: 560, cz: 3140, count: 10, spread: 38, robe: true },
    // Egyptian Rural Countryside Villagers (أهالي قرى الريف المصري)
    { cx: -720, cz: -1160, count: 8, spread: 45, robe: true }, // Kirdasa
    { cx: 75, cz: -480, count: 8, spread: 45, robe: true }, // Saqqara
    { cx: -45, cz: -1830, count: 8, spread: 45, robe: true }, // Ashmoun Delta
    { cx: 460, cz: -2220, count: 8, spread: 45, robe: true }, // Mit Ghamr Delta
    { cx: -910, cz: -200, count: 7, spread: 42, robe: true }, // Tunis Fayoum
    { cx: 300, cz: 790, count: 7, spread: 42, robe: true }, // Mallawi Upper Egypt
    // Sudan Open Border, Cities & Sudanese Rural Villages (أهالي السودان والقرى السودانية)
    { cx: 240, cz: 5160, count: 8, spread: 46, robe: true }, // Wadi Halfa
    { cx: -140, cz: 6040, count: 8, spread: 46, robe: true }, // Dongola
    { cx: 525, cz: 6865, count: 10, spread: 48, robe: true }, // Meroe Royal Pyramids
    { cx: 410, cz: 8160, count: 18, spread: 54 }, // Khartoum Downtown & Al-Mogran
    { cx: 95, cz: 8040, count: 14, spread: 48, robe: true }, // Omdurman Souq
    { cx: 3150, cz: 7240, count: 12, spread: 48 }, // Port Sudan Corniche
    { cx: 780, cz: 8920, count: 9, spread: 45, robe: true }, // Wad Madani
    { cx: -1120, cz: 9420, count: 9, spread: 45, robe: true }, // El Obeid
    { cx: -2820, cz: 8740, count: 8, spread: 45, robe: true }, // El Fasher
    // Libya Cities & Oases (أهالي المدن والواحات الليبية)
    { cx: -9980, cz: -3540, count: 18, spread: 54 }, // Tripoli Downtown & Martyrs Square
    { cx: -9390, cz: -3320, count: 10, spread: 45, robe: true }, // Leptis Magna
    { cx: -9020, cz: -3260, count: 12, spread: 48 }, // Misrata
    { cx: -6950, cz: -3280, count: 16, spread: 50 }, // Benghazi Corniche
    { cx: -5050, cz: -3420, count: 9, spread: 44 }, // Tubruq
    { cx: -8450, cz: 920, count: 11, spread: 46, robe: true }, // Sebha Fezzan
    { cx: -9520, cz: 1740, count: 8, spread: 42, robe: true }, // Ubari Oasis
    { cx: -6250, cz: 2950, count: 8, spread: 42, robe: true }, // Kufra
  ];

  let pedIdx = 0;
  for (const cl of pedClusters) {
    for (let i = 0; i < cl.count; i++) {
      const a = (i / cl.count) * Math.PI * 2 + pedIdx * 0.37;
      const r = 8 + ((i * 19) % Math.max(10, cl.spread));
      spawnPedestrian(cl.cx + Math.cos(a) * r, cl.cz + Math.sin(a) * r, pedIdx++, Boolean(cl.robe));
    }
  }

  // Spawn 24 Dromedary Camels around the Giza Pyramids & Sphinx!
  const spawnCamel = (cx: number, cz: number, idx: number) => {
    let x1 = cx;
    let z1 = cz;
    let found = false;
    for (let attempt = 0; attempt < 24; attempt++) {
      const ang = idx * 1.3 + attempt * 0.72;
      const rad = 10 + (attempt % 5) * 14;
      const tx = cx + Math.cos(ang) * rad;
      const tz = cz + Math.sin(ang) * rad;
      if (isPointClearOfColliders(tx, tz, colliders, 9.5)) {
        x1 = tx;
        z1 = tz;
        found = true;
        break;
      }
    }
    if (!found) return;

    let x2 = x1;
    let z2 = z1;
    for (let attempt = 0; attempt < 18; attempt++) {
      const ang = idx * 0.8 + attempt * 0.55;
      const dist = 24 + (attempt % 4) * 12;
      const tx = x1 + Math.cos(ang) * dist;
      const tz = z1 + Math.sin(ang) * dist;
      if (isPointClearOfColliders(tx, tz, colliders, 9.5)) {
        x2 = tx;
        z2 = tz;
        break;
      }
    }

    const grp = new THREE.Group();
    const scale = 0.86 + (idx % 4) * 0.035;
    grp.scale.setScalar(scale);

    const camelShadow = new THREE.Mesh(camelShadowGeo, contactShadowMat);
    camelShadow.rotation.x = -Math.PI / 2;
    camelShadow.position.y = 0.035;
    grp.add(camelShadow);

    const furMat = camelFurMats[idx % camelFurMats.length];
    const blanketMat = saddleBlanketMats[idx % saddleBlanketMats.length];

    // Organic Sculpted Torso + Central Dromedary Hump + Curved Woven Saddle Blanket
    const body = new THREE.Mesh(camelBodyGeo, furMat);
    body.position.set(0, 1.44, 0);
    body.castShadow = body.receiveShadow = true;
    grp.add(body);

    const hump = new THREE.Mesh(camelHumpGeo, furMat);
    hump.scale.set(0.88, 1.12, 1.16);
    hump.position.set(0, 1.94, 0.04);
    grp.add(hump);

    const blanket = new THREE.Mesh(camelBlanketGeo, blanketMat);
    blanket.position.set(0, 1.54, 0.04);
    grp.add(blanket);

    const blanketTrim = new THREE.Mesh(camelBlanketTrimGeo, saddleTrimMat);
    blanketTrim.position.set(0, 1.44, 0.04);
    grp.add(blanketTrim);

    // S-Curved Two-Segment Neck Pivot + Sculpted Camel Skull, Muzzle & Ears (+Z forward!)
    const neckGroup = new THREE.Group();
    neckGroup.position.set(0, 1.46, 0.78);
    const lowerNeck = new THREE.Mesh(camelNeckGeo, furMat);
    lowerNeck.position.set(0, 0.14, 0.26);
    lowerNeck.rotation.x = 0.85;
    neckGroup.add(lowerNeck);

    const upperNeck = new THREE.Mesh(camelUpperNeckGeo, furMat);
    upperNeck.position.set(0, 0.60, 0.44);
    upperNeck.rotation.x = -0.14;
    neckGroup.add(upperNeck);

    const head = new THREE.Mesh(camelHeadGeo, furMat);
    head.position.set(0, 0.90, 0.56);
    head.rotation.x = 0.08;
    neckGroup.add(head);

    // Traditional Bedouin Leather Bridle/Halter, Tassel & Eyes
    const halter = new THREE.Mesh(camelHalterBandGeo, bridleLeatherMat);
    halter.position.set(0, 0.89, 0.62);
    halter.rotation.x = 0.18;
    neckGroup.add(halter);

    const chinTassel = new THREE.Mesh(camelTasselGeo, tasselRedMat);
    chinTassel.position.set(0, 0.72, 0.58);
    neckGroup.add(chinTassel);

    for (const ex of [-0.11, 0.11]) {
      const ear = new THREE.Mesh(camelEarGeo, furMat);
      ear.position.set(ex, 1.07, 0.36);
      ear.rotation.z = -ex * 1.4;
      neckGroup.add(ear);

      const eye = new THREE.Mesh(camelEyeGeo, darkHoofMat);
      eye.position.set(ex * 1.06, 0.94, 0.52);
      neckGroup.add(eye);

      const rein = new THREE.Mesh(camelReinGeo, bridleLeatherMat);
      rein.position.set(ex * 1.15, 0.62, 0.36);
      rein.rotation.x = -0.78;
      neckGroup.add(rein);
    }
    grp.add(neckGroup);

    // Tail
    const tail = new THREE.Mesh(camelTailGeo, darkHoofMat);
    tail.position.set(0, 1.56, -0.92);
    tail.rotation.x = -0.22;
    grp.add(tail);

    // 4 Articulated Legs with Kneecaps & Flared Hooves
    const makeLeg = (lx: number, lz: number) => {
      const legPivot = new THREE.Group();
      legPivot.position.set(lx, 1.24, lz);
      const leg = new THREE.Mesh(camelLegGeo, furMat);
      legPivot.add(leg);
      const knee = new THREE.Mesh(camelKneeGeo, furMat);
      knee.position.set(0, -0.58, 0.02);
      legPivot.add(knee);
      const hoof = new THREE.Mesh(camelHoofGeo, darkHoofMat);
      hoof.position.set(0, -1.20, 0.02);
      legPivot.add(hoof);
      grp.add(legPivot);
      return legPivot;
    };
    const flLeg = makeLeg(-0.27, 0.66);
    const frLeg = makeLeg(0.27, 0.66);
    const rlLeg = makeLeg(-0.27, -0.66);
    const rrLeg = makeLeg(0.27, -0.66);

    const p0 = (idx * 0.21) % 1;
    const px = THREE.MathUtils.lerp(x1, x2, p0);
    const pz = THREE.MathUtils.lerp(z1, z2, p0);
    const py = getEgyptTerrainHeight(px, pz);
    grp.position.set(px, py, pz);
    grp.rotation.y = Math.atan2(x2 - x1, z2 - z1);
    scene.add(grp);

    camels.push({
      group: grp,
      neckGroup,
      flLeg,
      frLeg,
      rlLeg,
      rrLeg,
      tail,
      x1,
      z1,
      x2,
      z2,
      progress: p0,
      dir: idx % 2 === 0 ? 1 : -1,
      speed: 1.45 + (idx % 3) * 0.28,
      phase: idx * 0.85,
    });
  };

  // Giza Plateau & Sudan Meroe Royal Pyramids Camel Caravans
  const camelAnchorZones: [number, number][] = [
    [-940, -320],
    [-1005, -455],
    [-1055, -415],
    [-1090, -255],
    [-1120, -180],
    [-1180, -490],
    [-1135, -365],
    [-1240, -175],
    [-1350, -560],
    [-1475, -185],
    [-1520, -240],
    [-1750, -220],
    [-1840, 120],
    [-1760, 290],
    [-1440, 345],
    // Meroe Pyramids Caravans (أهرامات مروي البجراوية - السودان)
    [515, 6840],
    [545, 6950],
    [655, 6860],
    [635, 6975],
  ];
  for (let i = 0; i < 36; i++) {
    const [ax, az] = camelAnchorZones[i % camelAnchorZones.length];
    const jitterX = Math.sin(i * 2.4) * 24;
    const jitterZ = Math.cos(i * 1.9) * 24;
    spawnCamel(ax + jitterX, az + jitterZ, i);
  }

  // Spawn 24 Realistic Desert / Fennec Foxes (ثعالب الصحراء والفنك) around the Giza Pyramids
  const spawnFox = (cx: number, cz: number, idx: number) => {
    let x1 = cx;
    let z1 = cz;
    let found = false;
    for (let attempt = 0; attempt < 20; attempt++) {
      const ang = idx * 1.5 + attempt * 0.78;
      const rad = 6 + (attempt % 5) * 9;
      const tx = cx + Math.cos(ang) * rad;
      const tz = cz + Math.sin(ang) * rad;
      if (isPointClearOfColliders(tx, tz, colliders, 3.5)) {
        x1 = tx;
        z1 = tz;
        found = true;
        break;
      }
    }
    if (!found) return;

    let x2 = x1;
    let z2 = z1;
    for (let attempt = 0; attempt < 16; attempt++) {
      const ang = idx * 1.1 + attempt * 0.62;
      const dist = 16 + (attempt % 4) * 8;
      const tx = x1 + Math.cos(ang) * dist;
      const tz = z1 + Math.sin(ang) * dist;
      if (isPointClearOfColliders(tx, tz, colliders, 3.5)) {
        x2 = tx;
        z2 = tz;
        break;
      }
    }

    const grp = new THREE.Group();
    const scale = 0.88 + (idx % 4) * 0.07;
    grp.scale.setScalar(scale);

    const foxShadow = new THREE.Mesh(foxShadowGeo, contactShadowMat);
    foxShadow.rotation.x = -Math.PI / 2;
    foxShadow.position.y = 0.03;
    grp.add(foxShadow);

    const bodyPivot = new THREE.Group();
    grp.add(bodyPivot);

    const furMat = foxFurMats[idx % foxFurMats.length];

    const body = new THREE.Mesh(foxBodyGeo, furMat);
    body.position.set(0, 0.32, 0);
    body.castShadow = true;
    bodyPivot.add(body);

    const chest = new THREE.Mesh(foxChestGeo, foxCreamMat);
    chest.position.set(0, 0.30, 0.21);
    bodyPivot.add(chest);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.42, 0.34);

    const skull = new THREE.Mesh(foxHeadGeo, furMat);
    headGroup.add(skull);

    const snout = new THREE.Mesh(foxSnoutGeo, foxCreamMat);
    snout.position.set(0, -0.015, 0.14);
    headGroup.add(snout);

    const nose = new THREE.Mesh(foxNoseGeo, foxDarkMat);
    nose.position.set(0, -0.01, 0.22);
    headGroup.add(nose);

    for (const ex of [-0.048, 0.048]) {
      const eye = new THREE.Mesh(foxEyeGeo, foxDarkMat);
      eye.position.set(ex, 0.028, 0.088);
      headGroup.add(eye);
    }

    const makeEar = (sx: -1 | 1) => {
      const earPivot = new THREE.Group();
      earPivot.position.set(sx * 0.068, 0.075, -0.01);
      earPivot.rotation.set(-0.08, sx * 0.18, -sx * 0.32);

      const outer = new THREE.Mesh(foxEarOuterGeo, furMat);
      outer.position.y = 0.09;
      earPivot.add(outer);

      const inner = new THREE.Mesh(foxEarInnerGeo, foxEarPinkMat);
      inner.position.set(0, 0.08, 0.016);
      earPivot.add(inner);

      headGroup.add(earPivot);
      return earPivot;
    };
    const leftEar = makeEar(-1);
    const rightEar = makeEar(1);
    bodyPivot.add(headGroup);

    const tailPivot = new THREE.Group();
    tailPivot.position.set(0, 0.34, -0.30);
    tailPivot.rotation.x = 0.24;
    const tail = new THREE.Mesh(foxTailGeo, furMat);
    tailPivot.add(tail);
    const tailTip = new THREE.Mesh(foxTailTipGeo, foxCreamMat);
    tailPivot.add(tailTip);
    bodyPivot.add(tailPivot);

    const makeFoxLeg = (lx: number, lz: number) => {
      const legPivot = new THREE.Group();
      legPivot.position.set(lx, 0.28, lz);
      const leg = new THREE.Mesh(foxLegGeo, furMat);
      legPivot.add(leg);
      const paw = new THREE.Mesh(foxPawGeo, foxCreamMat);
      paw.position.set(0, -0.275, 0.015);
      legPivot.add(paw);
      bodyPivot.add(legPivot);
      return legPivot;
    };
    const flLeg = makeFoxLeg(-0.072, 0.21);
    const frLeg = makeFoxLeg(0.072, 0.21);
    const rlLeg = makeFoxLeg(-0.072, -0.21);
    const rrLeg = makeFoxLeg(0.072, -0.21);

    const p0 = (idx * 0.19) % 1;
    const px = THREE.MathUtils.lerp(x1, x2, p0);
    const pz = THREE.MathUtils.lerp(z1, z2, p0);
    const py = getEgyptTerrainHeight(px, pz);
    grp.position.set(px, py, pz);
    grp.rotation.y = Math.atan2(x2 - x1, z2 - z1);
    scene.add(grp);

    foxes.push({
      group: grp,
      bodyPivot,
      headGroup,
      leftEar,
      rightEar,
      flLeg,
      frLeg,
      rlLeg,
      rrLeg,
      tailPivot,
      x1,
      z1,
      x2,
      z2,
      progress: p0,
      dir: idx % 2 === 0 ? 1 : -1,
      speed: 2.35 + (idx % 4) * 0.25,
      phase: idx * 1.15,
    });
  };

  const foxAnchorZones: [number, number][] = [
    [-1020, -290],
    [-1140, -440],
    [-1270, -520],
    [-1360, -210],
    [-1380, 190],
    [-1510, -320],
    [-1600, 120],
    [-1720, -80],
    [-1810, 320],
    [-1880, 140],
    [-1960, 220],
    [580, 6810],
  ];
  for (let i = 0; i < 24; i++) {
    const [fx, fz] = foxAnchorZones[i % foxAnchorZones.length];
    const jitterX = Math.cos(i * 2.1) * 18;
    const jitterZ = Math.sin(i * 1.7) * 18;
    spawnFox(fx + jitterX, fz + jitterZ, i);
  }

  // Soaring Desert Falcons & Nile Birds (طيور وصقور محّلقة فوق الأهرامات والنيل)
  const birds: BirdActor[] = [];
  const birdBodyGeo = trackGeo(new THREE.ConeGeometry(0.16, 0.72, 6));
  birdBodyGeo.rotateX(Math.PI / 2);
  const birdWingGeo = trackGeo(new THREE.BoxGeometry(1.15, 0.04, 0.36));
  birdWingGeo.translate(0.58, 0, -0.04);
  const birdWingTipGeo = trackGeo(new THREE.BoxGeometry(0.55, 0.03, 0.22));
  birdWingTipGeo.translate(1.22, 0.02, -0.1);
  const birdMatDark = trackMat(new THREE.MeshStandardMaterial({ color: 0x2c241d, roughness: 0.78 }));
  const birdMatWhite = trackMat(new THREE.MeshStandardMaterial({ color: 0xf4f2ec, roughness: 0.7 }));

  const birdCenters: [number, number, number, number][] = [
    [-1120, -340, 48, 85], // Giza Great Pyramid
    [-1360, -180, 56, 105], // Khafre
    [-980, -450, 34, 65], // Sphinx
    [152, -880, 44, 90], // Cairo Downtown / Tahrir
    [-130, -960, 42, 75], // Nile Corniche Cairo
    [-1350, -3660, 38, 95], // Alexandria Coast
    [560, 3140, 42, 75], // Luxor
    [410, 8160, 46, 95], // Khartoum Nile
  ];
  for (let i = 0; i < 32; i++) {
    const [cx, cz, baseAlt, baseRad] = birdCenters[i % birdCenters.length];
    const mat = i % 3 === 0 ? birdMatWhite : birdMatDark;
    const grp = new THREE.Group();
    const scale = 0.9 + (i % 4) * 0.16;
    grp.scale.setScalar(scale);

    const body = new THREE.Mesh(birdBodyGeo, mat);
    grp.add(body);

    const leftWing = new THREE.Group();
    const lwMain = new THREE.Mesh(birdWingGeo, mat);
    lwMain.scale.x = -1;
    const lwTip = new THREE.Mesh(birdWingTipGeo, mat);
    lwTip.scale.x = -1;
    leftWing.add(lwMain, lwTip);
    grp.add(leftWing);

    const rightWing = new THREE.Group();
    rightWing.add(new THREE.Mesh(birdWingGeo, mat), new THREE.Mesh(birdWingTipGeo, mat));
    grp.add(rightWing);

    const radius = baseRad * (0.55 + (i % 5) * 0.22);
    const alt = baseAlt + (i % 4) * 14;
    const angle = (i * 2.15) % (Math.PI * 2);
    grp.position.set(cx + Math.cos(angle) * radius, alt, cz + Math.sin(angle) * radius);
    scene.add(grp);
    birds.push({
      group: grp,
      leftWing,
      rightWing,
      cx,
      cz,
      alt,
      radius,
      speed: 0.18 + (i % 4) * 0.055,
      angle,
      flapPhase: i * 1.37,
    });
  }

  // Animated Nile Felucca Sailboats (فلوكات ومراكب شراعية تبحر في النيل)
  const feluccas: FeluccaActor[] = [];
  const hullGeo = trackGeo(new THREE.BoxGeometry(2.6, 0.9, 8.8));
  const bowGeo = trackGeo(new THREE.ConeGeometry(1.5, 3.0, 4));
  bowGeo.rotateX(Math.PI / 2);
  bowGeo.rotateY(Math.PI / 4);
  const mastGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 11.5, 8));
  const boomGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.08, 10.6, 6));
  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0);
  sailShape.lineTo(0, 9.8);
  sailShape.quadraticCurveTo(3.4, 5.2, 7.6, 0.4);
  sailShape.closePath();
  const sailGeo = trackGeo(new THREE.ShapeGeometry(sailShape, 8));
  const hullMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x5c361c, roughness: 0.78 }));
  const deckTrimMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe6dcc8, roughness: 0.65 }));
  const sailMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfaf7ef,
      roughness: 0.68,
      side: THREE.DoubleSide,
    })
  );

  const feluccaLanes: { x: number; zMin: number; zMax: number }[] = [
    { x: -165, zMin: -1350, zMax: -650 },
    { x: -195, zMin: -1150, zMax: -320 },
    { x: -155, zMin: -2050, zMax: -1350 },
    { x: -180, zMin: 180, zMax: 980 },
    { x: -160, zMin: 2650, zMax: 3450 },
    { x: 245, zMin: 7650, zMax: 8450 },
  ];
  for (let i = 0; i < 12; i++) {
    const lane = feluccaLanes[i % feluccaLanes.length];
    const grp = new THREE.Group();
    const hull = new THREE.Mesh(hullGeo, hullMat);
    hull.position.y = 0.25;
    grp.add(hull);
    const trim = new THREE.Mesh(hullGeo, deckTrimMat);
    trim.scale.set(0.92, 0.22, 0.96);
    trim.position.y = 0.72;
    grp.add(trim);
    const bow = new THREE.Mesh(bowGeo, hullMat);
    bow.position.set(0, 0.35, 5.5);
    grp.add(bow);

    const mast = new THREE.Mesh(mastGeo, hullMat);
    mast.position.set(0, 5.8, 0.8);
    grp.add(mast);

    const sailPivot = new THREE.Group();
    sailPivot.position.set(0, 1.4, 0.8);
    const boom = new THREE.Mesh(boomGeo, hullMat);
    boom.position.set(0, 4.9, -0.4);
    boom.rotation.z = 0.52;
    boom.rotation.y = Math.PI / 2;
    sailPivot.add(boom);

    const sail = new THREE.Mesh(sailGeo, sailMat);
    sail.rotation.y = -Math.PI / 2 + 0.14;
    sail.position.set(0, 0.6, 0.2);
    sailPivot.add(sail);
    grp.add(sailPivot);

    const frac = ((i * 0.37) % 1);
    const z0 = THREE.MathUtils.lerp(lane.zMin, lane.zMax, frac);
    const x0 = lane.x + Math.sin(i * 1.9) * 14;
    grp.position.set(x0, 0.08, z0);
    scene.add(grp);
    feluccas.push({
      group: grp,
      sailPivot,
      baseX: x0,
      zMin: lane.zMin,
      zMax: lane.zMax,
      z: z0,
      dir: i % 2 === 0 ? 1 : -1,
      speed: 3.4 + (i % 3) * 1.1,
      phase: i * 1.4,
    });
  }

  return {
    update: (dt: number, now: number, camX: number, camZ: number) => {
      const activeSq = 250 * 250;
      const limbDetailSq = 140 * 140;
      for (let i = 0; i < pedestrians.length; i++) {
        const p = pedestrians[i];
        const dxC = p.group.position.x - camX;
        const dzC = p.group.position.z - camZ;
        const dSq = dxC * dxC + dzC * dzC;
        const inRange = dSq <= activeSq;
        p.group.visible = inRange;
        p.group.matrixWorldAutoUpdate = inRange;
        if (!inRange) continue;

        const segLen = Math.max(1, Math.hypot(p.x2 - p.x1, p.z2 - p.z1));
        p.progress += (p.speed * dt * p.dir) / segLen;
        if (p.progress >= 1) {
          p.progress = 1;
          p.dir = -1;
        } else if (p.progress <= 0) {
          p.progress = 0;
          p.dir = 1;
        }
        const nx = p.x1 + (p.x2 - p.x1) * p.progress;
        const nz = p.z1 + (p.z2 - p.z1) * p.progress;
        p.group.position.x = nx;
        p.group.position.z = nz;
        p.group.position.y = getEgyptTerrainHeight(nx, nz);

        const lookX = p.dir === 1 ? p.x2 - p.x1 : p.x1 - p.x2;
        const lookZ = p.dir === 1 ? p.z2 - p.z1 : p.z1 - p.z2;
        p.group.rotation.y = Math.atan2(lookX, lookZ);

        if (dSq > limbDetailSq) continue;

        const walkT = now * (4.4 * p.speed) + p.phase;
        const swing = Math.sin(walkT) * 0.52;
        p.leftLeg.rotation.x = swing;
        p.rightLeg.rotation.x = -swing;
        // Realistic knee bend on back-kick / forward pass
        p.leftShin.rotation.x = Math.max(0, -Math.cos(walkT)) * 0.62;
        p.rightShin.rotation.x = Math.max(0, Math.cos(walkT)) * 0.62;

        p.leftArm.rotation.x = -swing * 0.68;
        p.rightArm.rotation.x = swing * 0.68;
        // Subtle natural elbow flexion
        p.leftForearm.rotation.x = -0.22 - Math.max(0, -swing) * 0.45;
        p.rightForearm.rotation.x = -0.22 - Math.max(0, swing) * 0.45;

        // Subtle torso stride bounce & counter-sway
        p.bodyPivot.position.y = Math.abs(Math.sin(walkT)) * 0.036;
        p.bodyPivot.rotation.y = Math.sin(walkT) * 0.06;
      }

      const camelActiveSq = 560 * 560;
      for (let i = 0; i < camels.length; i++) {
        const c = camels[i];
        const dxC = c.group.position.x - camX;
        const dzC = c.group.position.z - camZ;
        const inRange = dxC * dxC + dzC * dzC <= camelActiveSq;
        c.group.visible = inRange;
        c.group.matrixWorldAutoUpdate = inRange;
        if (!inRange) continue;

        const segLen = Math.max(1, Math.hypot(c.x2 - c.x1, c.z2 - c.z1));
        c.progress += (c.speed * dt * c.dir) / segLen;
        if (c.progress >= 1) {
          c.progress = 1;
          c.dir = -1;
        } else if (c.progress <= 0) {
          c.progress = 0;
          c.dir = 1;
        }
        const nx = c.x1 + (c.x2 - c.x1) * c.progress;
        const nz = c.z1 + (c.z2 - c.z1) * c.progress;
        c.group.position.x = nx;
        c.group.position.z = nz;
        c.group.position.y = getEgyptTerrainHeight(nx, nz);

        const lookX = c.dir === 1 ? c.x2 - c.x1 : c.x1 - c.x2;
        const lookZ = c.dir === 1 ? c.z2 - c.z1 : c.z1 - c.z2;
        c.group.rotation.y = Math.atan2(lookX, lookZ);

        const gPhase = now * 3.6 + c.phase;
        // Authentic camel pace gait (left legs together, right legs opposite)
        const leftSwing = Math.sin(gPhase) * 0.36;
        const rightSwing = Math.sin(gPhase + Math.PI) * 0.36;
        c.flLeg.rotation.x = leftSwing;
        c.rlLeg.rotation.x = leftSwing * 0.85;
        c.frLeg.rotation.x = rightSwing;
        c.rrLeg.rotation.x = rightSwing * 0.85;
        c.neckGroup.rotation.x = Math.sin(gPhase * 2) * 0.06;
        c.tail.rotation.z = Math.sin(gPhase * 1.3) * 0.14;
      }

      const foxActiveSq = 460 * 460;
      for (let i = 0; i < foxes.length; i++) {
        const f = foxes[i];
        const dxC = f.group.position.x - camX;
        const dzC = f.group.position.z - camZ;
        const inRange = dxC * dxC + dzC * dzC <= foxActiveSq;
        f.group.visible = inRange;
        f.group.matrixWorldAutoUpdate = inRange;
        if (!inRange) continue;

        const pauseCycle = (now * 0.45 + f.phase) % 6.2;
        const isAlertPause = pauseCycle > 4.6;

        if (!isAlertPause) {
          const segLen = Math.max(1, Math.hypot(f.x2 - f.x1, f.z2 - f.z1));
          f.progress += (f.speed * dt * f.dir) / segLen;
          if (f.progress >= 1) {
            f.progress = 1;
            f.dir = -1;
          } else if (f.progress <= 0) {
            f.progress = 0;
            f.dir = 1;
          }
          const nx = f.x1 + (f.x2 - f.x1) * f.progress;
          const nz = f.z1 + (f.z2 - f.z1) * f.progress;
          f.group.position.x = nx;
          f.group.position.z = nz;
          f.group.position.y = getEgyptTerrainHeight(nx, nz);

          const lookX = f.dir === 1 ? f.x2 - f.x1 : f.x1 - f.x2;
          const lookZ = f.dir === 1 ? f.z2 - f.z1 : f.z1 - f.z2;
          f.group.rotation.y = Math.atan2(lookX, lookZ);

          const trotT = now * 11.5 + f.phase;
          const diagA = Math.sin(trotT) * 0.56;
          const diagB = Math.sin(trotT + Math.PI) * 0.56;
          f.flLeg.rotation.x = diagA;
          f.rrLeg.rotation.x = diagA * 0.92;
          f.frLeg.rotation.x = diagB;
          f.rlLeg.rotation.x = diagB * 0.92;
          f.bodyPivot.position.y = Math.abs(Math.sin(trotT)) * 0.025;
          f.headGroup.rotation.y = Math.sin(trotT * 0.25) * 0.08;
          f.headGroup.rotation.x = 0.05;
        } else {
          f.flLeg.rotation.x = 0;
          f.frLeg.rotation.x = 0;
          f.rlLeg.rotation.x = 0;
          f.rrLeg.rotation.x = 0;
          f.bodyPivot.position.y = 0;
          const scanT = now * 3.8 + f.phase;
          f.headGroup.rotation.y = Math.sin(scanT) * 0.36;
          f.headGroup.rotation.x = -0.1 + Math.sin(scanT * 1.7) * 0.08;
          f.leftEar.rotation.x = -0.08 + Math.sin(scanT * 3.2) * 0.14;
          f.rightEar.rotation.x = -0.08 + Math.cos(scanT * 3.2) * 0.14;
        }

        f.tailPivot.rotation.y = Math.sin(now * 5.2 + f.phase) * 0.22;
        f.tailPivot.rotation.x = isAlertPause ? 0.42 : 0.18 + Math.sin(now * 8 + f.phase) * 0.08;
      }

      // Soaring Desert Falcons & Nile Birds
      const birdActiveSq = 760 * 760;
      for (let i = 0; i < birds.length; i++) {
        const b = birds[i];
        const dxB = b.cx - camX;
        const dzB = b.cz - camZ;
        const vis = dxB * dxB + dzB * dzB <= birdActiveSq;
        b.group.visible = vis;
        b.group.matrixWorldAutoUpdate = vis;
        if (!vis) continue;
        b.angle += b.speed * dt;
        const bx = b.cx + Math.cos(b.angle) * b.radius;
        const bz = b.cz + Math.sin(b.angle) * b.radius;
        b.group.position.set(bx, b.alt + Math.sin(now * 0.8 + b.flapPhase) * 3.5, bz);
        b.group.rotation.y = -b.angle;
        b.group.rotation.z = 0.22;
        const glideCycle = (now * 0.55 + b.flapPhase) % 4.5;
        const flap = glideCycle < 1.8 ? Math.sin(now * 7.5 + b.flapPhase) * 0.42 : Math.sin(now * 1.4 + b.flapPhase) * 0.08;
        b.leftWing.rotation.z = -flap;
        b.rightWing.rotation.z = flap;
      }

      // Animated Nile Felucca Sailboats
      const boatActiveSq = 860 * 860;
      for (let i = 0; i < feluccas.length; i++) {
        const fc = feluccas[i];
        const dxF = fc.baseX - camX;
        const dzF = fc.z - camZ;
        const vis = dxF * dxF + dzF * dzF <= boatActiveSq;
        fc.group.visible = vis;
        fc.group.matrixWorldAutoUpdate = vis;
        if (!vis) continue;
        fc.z += fc.speed * fc.dir * dt;
        if (fc.z > fc.zMax) {
          fc.z = fc.zMax;
          fc.dir = -1;
        } else if (fc.z < fc.zMin) {
          fc.z = fc.zMin;
          fc.dir = 1;
        }
        fc.group.position.set(fc.baseX + Math.sin(now * 0.18 + fc.phase) * 4.5, 0.08 + Math.sin(now * 1.8 + fc.phase) * 0.12, fc.z);
        fc.group.rotation.y = fc.dir === 1 ? 0 : Math.PI;
        fc.group.rotation.z = Math.sin(now * 1.2 + fc.phase) * 0.045;
        fc.sailPivot.rotation.y = Math.sin(now * 0.7 + fc.phase) * 0.22;
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

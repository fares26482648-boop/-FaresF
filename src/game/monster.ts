import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { configureSafeGltfTextures } from './safeGltfLoader';

/**
 * Giant SCP-1471 (MalO) bipedal monster loaded from assets/scp_1471_mal0.glb.
 * Drives the full 143-bone humanoid skeleton procedurally with:
 * - Grounded biomechanical sprint gait (hip/chest counter-twist, knee drive, foot push-off, tail whip, ear pin)
 * - Smooth exponential cross-fading between idle, chase, grab/deadlift, overhead wind-up, whip throw & roar recovery
 * - True two-handed socket gripping directly between the live Hand_Left & Hand_Right world bones
 * - Velocity-accurate parabolic release with natural angular tumble momentum
 */

/** Native model height is ~2.25 m; 3.25 scale gives a towering ~7.3 m predator next to cars. */
const MONSTER_SCALE = 3.25;
/** Native model faces +Z (Tail extends to -Z, Hand_Left is +X, Hand_Right is -X). */
const MONSTER_YAW_OFFSET = 0;

const MONSTER_GLB_FILE = 'scp_1471_mal0.glb';

export interface MonsterHooks {
  roar: (power: number, kind?: 'approach' | 'grab') => void;
  stomp: (vol: number) => void;
  proximity: (level: number) => void;
  crunch: (strength: number) => void;
  whoosh: () => void;
}

export interface CarPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export interface MonsterFrame {
  /** Car is held by the monster: engine must place the car at this pose. */
  carry: CarPose | null;
  /** Fired once at the moment of release, with the velocities the car really has. */
  throwEvent: {
    vx: number;
    vz: number;
    vy: number;
    height: number;
    spinYaw: number;
    spinPitch: number;
    spinRoll: number;
    yaw: number;
    pitch: number;
    roll: number;
  } | null;
  /** Monster just hit the car. */
  grabbed: boolean;
}

type State = 'wait' | 'chase' | 'grab' | 'wind' | 'swing' | 'recover';

interface BoneRef {
  node: THREE.Object3D;
  restLocal: THREE.Quaternion;
  restWorld: THREE.Quaternion;
  restWorldInv: THREE.Quaternion;
  restPos: THREE.Vector3;
}

interface FingerRef {
  bone: BoneRef;
  side: 1 | -1; // +1 left (+X), -1 right (-X)
  segment: number; // 0 bottom, 1 middle, 2 tip
  isThumb: boolean;
}

interface Rig {
  hips: BoneRef | null;
  spine: BoneRef | null;
  chest: BoneRef | null;
  neck: BoneRef | null;
  head: BoneRef | null;
  earL: BoneRef | null;
  earR: BoneRef | null;
  tail: BoneRef[];
  shoulderL: BoneRef | null;
  shoulderR: BoneRef | null;
  armL: BoneRef | null;
  armR: BoneRef | null;
  elbowL: BoneRef | null;
  elbowR: BoneRef | null;
  handL: BoneRef | null;
  handR: BoneRef | null;
  legL: BoneRef | null;
  legR: BoneRef | null;
  kneeL: BoneRef | null;
  kneeR: BoneRef | null;
  footL: BoneRef | null;
  footR: BoneRef | null;
  fingers: FingerRef[];
}

interface PoseTarget {
  hipDrop: number;
  hipFwd: number;
  hipPitch: number;
  hipYaw: number;
  hipRoll: number;
  spinePitch: number;
  spineYaw: number;
  spineRoll: number;
  chestPitch: number;
  chestYaw: number;
  chestRoll: number;
  neckPitch: number;
  neckYaw: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  earPin: number;
  shoulderLShrug: number;
  shoulderRShrug: number;
  shoulderLFwd: number;
  shoulderRFwd: number;
  // Arm orientation in character space: roll drops arm from T-pose (positive drops Right, negative drops Left);
  // pitch negative swings forward (+Z); yaw pulls hand inward/outward.
  armLDrop: number;
  armLPitch: number;
  armLYaw: number;
  armRDrop: number;
  armRPitch: number;
  armRYaw: number;
  elbowLFlex: number;
  elbowRFlex: number;
  handLPitch: number;
  handRPitch: number;
  handLCurl: number;
  handRCurl: number;
  legLPitch: number;
  legLRoll: number;
  kneeLFlex: number;
  footLPitch: number;
  legRPitch: number;
  legRRoll: number;
  kneeRFlex: number;
  footRPitch: number;
  tailPitch: number;
  tailSwayAmp: number;
}

const wrapAngle = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

function createZeroPose(): PoseTarget {
  return {
    hipDrop: 0,
    hipFwd: 0,
    hipPitch: 0,
    hipYaw: 0,
    hipRoll: 0,
    spinePitch: 0,
    spineYaw: 0,
    spineRoll: 0,
    chestPitch: 0,
    chestYaw: 0,
    chestRoll: 0,
    neckPitch: 0,
    neckYaw: 0,
    headPitch: 0,
    headYaw: 0,
    headRoll: 0,
    earPin: 0,
    shoulderLShrug: 0,
    shoulderRShrug: 0,
    shoulderLFwd: 0,
    shoulderRFwd: 0,
    armLDrop: 1.24,
    armLPitch: 0.08,
    armLYaw: 0.0,
    armRDrop: 1.24,
    armRPitch: 0.08,
    armRYaw: 0.0,
    elbowLFlex: 0.25,
    elbowRFlex: 0.25,
    handLPitch: 0,
    handRPitch: 0,
    handLCurl: 0.22,
    handRCurl: 0.22,
    legLPitch: 0,
    legLRoll: 0,
    kneeLFlex: 0.08,
    footLPitch: 0,
    legRPitch: 0,
    legRRoll: 0,
    kneeRFlex: 0.08,
    footRPitch: 0,
    tailPitch: 0.12,
    tailSwayAmp: 0.16,
  };
}

// Reusable scratch math objects (zero GC in update loop).
const _axisX = new THREE.Vector3(1, 0, 0);
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);
const _qDelta = new THREE.Quaternion();
const _qPart = new THREE.Quaternion();
const _qTemp = new THREE.Quaternion();
const _handLPos = new THREE.Vector3();
const _handRPos = new THREE.Vector3();
const _gripMid = new THREE.Vector3();
const _prevGripMid = new THREE.Vector3();
const _handVel = new THREE.Vector3();
const _armDir = new THREE.Vector3();

function resolveMonsterAssetUrls(): string[] {
  const baseHref =
    typeof document !== 'undefined' && document.baseURI
      ? document.baseURI
      : typeof window !== 'undefined'
        ? window.location.href
        : 'http://localhost/';
  const basePrefix = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  const normalizedPrefix = basePrefix.endsWith('/') ? basePrefix : `${basePrefix}/`;
  return [
    new URL(`${normalizedPrefix}assets/${MONSTER_GLB_FILE}`, baseHref).href,
    new URL(`${normalizedPrefix}models/${MONSTER_GLB_FILE}`, baseHref).href,
  ];
}

function makeBoneRef(node: THREE.Object3D | undefined): BoneRef | null {
  if (!node) return null;
  const restWorld = new THREE.Quaternion();
  node.getWorldQuaternion(restWorld);
  return {
    node,
    restLocal: node.quaternion.clone(),
    restWorld,
    restWorldInv: restWorld.clone().invert(),
    restPos: node.position.clone(),
  };
}

/**
 * Applies a delta rotation expressed in the character's rest root space (+X left, +Y up, +Z forward)
 * directly on top of the bone's rest orientation:
 *   qLocal = restLocal * (restWorld^-1 * qDelta * restWorld)
 */
function applyBoneDelta(ref: BoneRef | null, qDelta: THREE.Quaternion) {
  if (!ref) return;
  _qTemp.copy(ref.restWorldInv).multiply(qDelta).multiply(ref.restWorld);
  ref.node.quaternion.copy(ref.restLocal).multiply(_qTemp);
}

function setBoneXYZ(ref: BoneRef | null, rx: number, ry: number, rz: number) {
  if (!ref) return;
  _qDelta.setFromAxisAngle(_axisY, ry);
  _qPart.setFromAxisAngle(_axisX, rx);
  _qDelta.multiply(_qPart);
  _qPart.setFromAxisAngle(_axisZ, rz);
  _qDelta.multiply(_qPart);
  applyBoneDelta(ref, _qDelta);
}

function setArmPose(
  ref: BoneRef | null,
  side: 1 | -1, // +1 left (+X), -1 right (-X)
  dropFromT: number,
  swingPitch: number,
  inwardYaw: number
) {
  if (!ref) return;
  // 1) Roll arm down from horizontal T-pose (+X -> -Z roll, -X -> +Z roll)
  // 2) Swing forward (-X pitch swings downward arm toward +Z)
  // 3) Pull hand inward toward centerline (+Y yaw negative for left, positive for right)
  _qDelta.setFromAxisAngle(_axisY, -side * inwardYaw);
  _qPart.setFromAxisAngle(_axisX, swingPitch);
  _qDelta.multiply(_qPart);
  _qPart.setFromAxisAngle(_axisZ, -side * dropFromT);
  _qDelta.multiply(_qPart);
  applyBoneDelta(ref, _qDelta);
}

function dampPose(cur: PoseTarget, dst: PoseTarget, lambda: number, dt: number) {
  const keys = Object.keys(cur) as (keyof PoseTarget)[];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    cur[k] = THREE.MathUtils.damp(cur[k], dst[k], lambda, dt);
  }
}

function tuneScpMaterials(root: THREE.Object3D) {
  const targetAniso =
    typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches ? 8 : 16;

  root.traverse((obj) => {
    // Hide the stray unskinned tiny calibration cube attached inside the head rig.
    if (obj.name === 'Cubo_228' || obj.name === 'Object_34') {
      obj.visible = false;
      return;
    }

    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // SkinnedMesh vertices deform far beyond bind-pose sphere.

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const rawMat of mats) {
      const m = rawMat as THREE.MeshStandardMaterial;
      if (!m) continue;

      if (m.map) {
        m.map.colorSpace = THREE.SRGBColorSpace;
        m.map.anisotropy = Math.max(m.map.anisotropy || 1, targetAniso);
        m.map.needsUpdate = true;
      }

      // The GLB ships with roughnessFactor: 0 on all materials (mirror plastic look).
      // Restore physically believable roughness based on material name / metalness / color luminance.
      const lum = m.color ? 0.2126 * m.color.r + 0.7152 * m.color.g + 0.0722 * m.color.b : 0.3;
      const isMetal = (m.metalness ?? 0) > 0.2;
      const hasTexture = Boolean(m.map);

      if (isMetal) {
        m.roughness = 0.34;
        m.metalness = 0.72;
        m.envMapIntensity = 1.15;
      } else if (m.name === 'material_1' || m.name === 'material_2' || m.name === 'material_5' || m.name === 'material_12') {
        // Skull / ivory / eyes accent materials
        m.roughness = lum > 0.45 ? 0.56 : 0.78;
        m.metalness = 0.04;
        m.envMapIntensity = 0.65;
      } else if (hasTexture) {
        // Fur / hair / skin diffuse maps read velvety matte with subtle rim catch.
        m.roughness = 0.84;
        m.metalness = 0.02;
        m.envMapIntensity = 0.48;
      } else {
        m.roughness = lum > 0.5 ? 0.58 : 0.86;
        m.metalness = 0.03;
        m.envMapIntensity = 0.52;
      }
      m.needsUpdate = true;
    }
  });
}

let glbBufferPromise: Promise<ArrayBuffer> | null = null;

async function fetchMonsterGlbBuffer(): Promise<ArrayBuffer> {
  if (!glbBufferPromise) {
    glbBufferPromise = (async () => {
      const urls = resolveMonsterAssetUrls();
      for (const url of urls) {
        try {
          const res = await fetch(url);
          if (!res.ok) continue;
          const buf = await res.arrayBuffer();
          const u8 = new Uint8Array(buf);
          if (u8.length > 12 && u8[0] === 0x67 && u8[1] === 0x6c && u8[2] === 0x54 && u8[3] === 0x46) {
            return buf;
          }
        } catch (err) {
          console.warn('Monster GLB candidate failed:', url, err);
        }
      }
      glbBufferPromise = null;
      throw new Error(`ملف الوحش ${MONSTER_GLB_FILE} غير متوفر`);
    })();
  }
  return glbBufferPromise;
}

export class MonsterSystem {
  readonly group = new THREE.Group();
  private modelPivot = new THREE.Group();
  private model: THREE.Object3D | null = null;
  private rig: Rig | null = null;
  private modelBaseY = 0;

  private loaded = false;
  private disposed = false;
  private state: State = 'wait';
  private stateT = 0;

  private x = 0;
  private z = 0;
  private yaw = 0;
  private speed = 0;
  private prevSpeed = 0;
  private turnRate = 0;
  private waitT = 0;
  private stridePhase = 0;
  private prevFootIdx = -1;
  private graceT = 0;
  private tauntCooldown = 0;
  private idleT = 0;

  // Smoothed full-body dynamic leaning (chase banks, accel lunge, breathing bob)
  private leanPitch = 0;
  private leanRoll = 0;
  private bobY = 0;

  // Smoothed skeletal pose blender
  private curPose: PoseTarget = createZeroPose();
  private dstPose: PoseTarget = createZeroPose();

  // Held-car physics (attached to live two-hand bone midpoint + damped pendulum)
  private car: CarPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  private carV: CarPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  private carBaseYaw = 0;
  private heldYaw = 0;
  private windFrom = 0;
  private windTo = 0;
  private swingStart = 0;
  private hasPrevGrip = false;

  // Ground contact shadow beneath the giant creature
  private shadowMesh: THREE.Mesh | null = null;
  private shadowGeo: THREE.PlaneGeometry | null = null;
  private shadowMat: THREE.MeshBasicMaterial | null = null;

  constructor(private scene: THREE.Scene, private hooks: MonsterHooks) {
    this.group.name = 'ScpMonsterSystem';
    this.group.visible = false;
    this.group.rotation.order = 'YXZ';
    this.group.add(this.modelPivot);
    this.buildContactShadow();
    this.scene.add(this.group);
  }

  private buildContactShadow() {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.5);
      grad.addColorStop(0, 'rgba(0,0,0,0.62)');
      grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.shadowGeo = new THREE.PlaneGeometry(7.2, 7.2);
    this.shadowGeo.rotateX(-Math.PI / 2);
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      opacity: 0.75,
    });
    this.shadowMesh = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    this.shadowMesh.position.y = 0.04;
    this.shadowMesh.renderOrder = 2;
    this.scene.add(this.shadowMesh);
    this.shadowMesh.visible = false;
  }

  async load(): Promise<void> {
    if (this.disposed) return;

    const buffer = await fetchMonsterGlbBuffer();
    if (this.disposed) return;

    const loader = configureSafeGltfTextures(new GLTFLoader());
    const gltf: GLTF = await loader.parseAsync(buffer, '');
    if (this.disposed) return;

    const model = gltf.scene;
    model.name = 'SCP_1471_MalO';
    tuneScpMaterials(model);

    // Mount cleanly facing +Z at scale 1 first so we capture exact rest quaternions in character space.
    this.group.position.set(0, 0, 0);
    this.group.rotation.set(0, 0, 0);
    this.modelPivot.position.set(0, 0, 0);
    this.modelPivot.rotation.set(0, MONSTER_YAW_OFFSET, 0);
    this.modelPivot.scale.setScalar(1);
    this.modelPivot.add(model);
    this.group.updateMatrixWorld(true);

    // Index all skeleton bones by name once.
    const byName = new Map<string, THREE.Object3D>();
    model.traverse((o) => {
      if (o.name) byName.set(o.name, o);
    });

    const pick = (exact: string, fallbackPrefix?: string): BoneRef | null => {
      let node = byName.get(exact);
      if (!node && fallbackPrefix) {
        for (const [k, v] of byName) {
          if (k.startsWith(fallbackPrefix)) {
            node = v;
            break;
          }
        }
      }
      return makeBoneRef(node);
    };

    const fingers: FingerRef[] = [];
    for (const [name, node] of byName) {
      const m = /^(Thumb|Index|Middle|Ring|Pinkie)(Bottom|Middle|Tip)_(Left|Right)/.exec(name);
      if (!m) continue;
      const bone = makeBoneRef(node);
      if (!bone) continue;
      fingers.push({
        bone,
        side: m[3] === 'Left' ? 1 : -1,
        segment: m[2] === 'Bottom' ? 0 : m[2] === 'Middle' ? 1 : 2,
        isThumb: m[1] === 'Thumb',
      });
    }

    this.rig = {
      hips: pick('Hips_00_6_161', 'Hips_00_6_161'),
      spine: pick('Spine_01_7_178', 'Spine_01_7_178'),
      chest: pick('Chest_02_8_181', 'Chest_02_8_181'),
      neck: pick('Neck_03_9_220', 'Neck_03_9_'),
      head: pick('head_221', 'head_'),
      earL: pick('Ear_L_007_017_39_261', 'Ear_L_'),
      earR: pick('Ear_R_007_018_41_259', 'Ear_R_'),
      tail: [
        pick('Tail_079_123_163', 'Tail_079'),
        pick('Tail_001_080_124_164', 'Tail_001'),
        pick('Tail_002_081_125_165', 'Tail_002'),
        pick('Tail_003_082_126_166', 'Tail_003'),
        pick('Tail_004_083_127_167', 'Tail_004'),
      ].filter((b): b is BoneRef => Boolean(b)),
      shoulderL: pick('Shoulder_Left_038_44_201', 'Shoulder_Left_'),
      shoulderR: pick('Shoulder_Right_057_63_182', 'Shoulder_Right_'),
      armL: pick('Arm_Left_039_45_202', 'Arm_Left_'),
      armR: pick('Arm_Right_058_64_183', 'Arm_Right_'),
      elbowL: pick('Elbow_Left_040_46_203', 'Elbow_Left_'),
      elbowR: pick('Elbow_Right_059_65_184', 'Elbow_Right_'),
      handL: pick('Hand_Left_041_47_204', 'Hand_Left_'),
      handR: pick('Hand_Right_060_66_185', 'Hand_Right_'),
      legL: pick('Leg_left_088_94_291', 'Leg_left_'),
      legR: pick('Leg_right_091_97_288', 'Leg_right_'),
      kneeL: pick('Knee_Left_089_95_292', 'Knee_Left_'),
      kneeR: pick('Knee_Right_092_98_289', 'Knee_Right_'),
      footL: pick('Foot_Left_090_96_293', 'Foot_Left_'),
      footR: pick('Foot_Right_093_99_290', 'Foot_Right_'),
      fingers,
    };

    // Scale to towering giant size and flush feet directly to y = 0.
    this.modelPivot.scale.setScalar(MONSTER_SCALE);
    this.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    this.modelBaseY = Number.isFinite(box.min.y) ? -box.min.y : 0;
    this.modelPivot.position.y = this.modelBaseY;

    this.model = model;
    this.loaded = true;
    this.applyPoseToRig(this.curPose, 0, 0);
  }

  /** Put the monster behind the player and wait before starting the hunt. */
  reset(px: number, pz: number, playerHeading: number) {
    const fx = -Math.sin(playerHeading);
    const fz = -Math.cos(playerHeading);
    this.x = px - fx * 220;
    this.z = pz - fz * 220;
    this.yaw = Math.atan2(fx, fz);
    this.speed = 0;
    this.prevSpeed = 0;
    this.turnRate = 0;
    this.state = 'wait';
    this.stateT = 0;
    this.waitT = 6.5;
    this.graceT = 0;
    this.tauntCooldown = 0;
    this.stridePhase = 0;
    this.prevFootIdx = -1;
    this.hasPrevGrip = false;
    this.leanPitch = 0;
    this.leanRoll = 0;
    this.bobY = 0;
    this.group.visible = this.loaded;
    if (this.shadowMesh) this.shadowMesh.visible = this.loaded;
    this.applyTransform();
  }

  private applyTransform() {
    this.group.position.set(this.x, this.bobY, this.z);
    this.group.rotation.set(this.leanPitch, this.yaw, this.leanRoll);
    if (this.shadowMesh) {
      this.shadowMesh.visible = this.group.visible;
      this.shadowMesh.position.set(this.x, 0.04, this.z);
      const scale = this.state === 'grab' || this.state === 'wind' ? 1.18 : 1.0;
      this.shadowMesh.scale.set(scale, 1, scale);
    }
  }

  private sampleLiveGripMidpoint(forwardOffset: number, upOffset: number): THREE.Vector3 {
    this.group.updateMatrixWorld(true);
    const rig = this.rig;
    if (rig?.handL && rig?.handR) {
      rig.handL.node.getWorldPosition(_handLPos);
      rig.handR.node.getWorldPosition(_handRPos);
      _gripMid.copy(_handLPos).add(_handRPos).multiplyScalar(0.5);
    } else {
      _gripMid.set(this.x + Math.sin(this.yaw) * 3.8, 4.6, this.z + Math.cos(this.yaw) * 3.8);
    }
    _armDir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    _gripMid.addScaledVector(_armDir, forwardOffset);
    _gripMid.y += upOffset;
    return _gripMid;
  }

  /** Spring-damper pull of the held car toward its live two-hand grip pose. */
  private stepCar(t: CarPose, dt: number, stiffPos: number, dampPos: number, stiffRot: number, dampRot: number) {
    const posKeys: ('x' | 'y' | 'z')[] = ['x', 'y', 'z'];
    for (const k of posKeys) {
      const err = t[k] - this.car[k];
      this.carV[k] += (err * stiffPos - this.carV[k] * dampPos) * dt;
      this.car[k] += this.carV[k] * dt;
    }
    const rotKeys: ('yaw' | 'pitch' | 'roll')[] = ['yaw', 'pitch', 'roll'];
    for (const k of rotKeys) {
      const err = wrapAngle(t[k] - this.car[k]);
      this.carV[k] += (err * stiffRot - this.carV[k] * dampRot) * dt;
      this.car[k] += this.carV[k] * dt;
    }
  }

  private fillIdlePose(p: PoseTarget, t: number, lookYaw: number) {
    const breath = Math.sin(t * 1.9);
    const shift = Math.sin(t * 0.72);
    p.hipDrop = 0.06 + (breath * 0.5 + 0.5) * 0.025;
    p.hipFwd = 0.015;
    p.hipPitch = 0.08 + breath * 0.015;
    p.hipYaw = shift * 0.07;
    p.hipRoll = shift * 0.035;

    p.spinePitch = 0.14 + breath * 0.025;
    p.spineYaw = -shift * 0.04 + lookYaw * 0.25;
    p.spineRoll = -shift * 0.025;

    p.chestPitch = 0.1 + breath * 0.035;
    p.chestYaw = lookYaw * 0.3;
    p.chestRoll = 0;

    p.neckPitch = -0.14 - breath * 0.02;
    p.neckYaw = lookYaw * 0.25;
    p.headPitch = -0.06 + Math.sin(t * 1.2) * 0.04;
    p.headYaw = lookYaw * 0.45 + Math.sin(t * 0.9) * 0.09;
    // Signature eerie SCP-1471 predator head tilt
    p.headRoll = 0.18 + Math.sin(t * 0.55) * 0.06;
    p.earPin = Math.max(0, Math.sin(t * 2.6) * 0.14);

    p.shoulderLShrug = breath * 0.04;
    p.shoulderRShrug = breath * 0.04;
    p.shoulderLFwd = 0.06;
    p.shoulderRFwd = 0.06;

    p.armLDrop = 1.26;
    p.armLPitch = -0.16 + breath * 0.04;
    p.armLYaw = 0.06;
    p.armRDrop = 1.26;
    p.armRPitch = -0.16 - breath * 0.04;
    p.armRYaw = 0.06;

    p.elbowLFlex = 0.42 + breath * 0.04;
    p.elbowRFlex = 0.42 + breath * 0.04;
    p.handLPitch = -0.12;
    p.handRPitch = -0.12;
    p.handLCurl = 0.32 + Math.sin(t * 1.4) * 0.06;
    p.handRCurl = 0.32 + Math.cos(t * 1.3) * 0.06;

    p.legLPitch = -0.12;
    p.legLRoll = -0.04;
    p.kneeLFlex = 0.22;
    p.footLPitch = -0.1;

    p.legRPitch = -0.08;
    p.legRRoll = 0.04;
    p.kneeRFlex = 0.18;
    p.footRPitch = -0.1;

    p.tailPitch = 0.08 + breath * 0.04;
    p.tailSwayAmp = 0.2;
  }

  private fillRunPose(p: PoseTarget, phase: number, run01: number, turnAmt: number) {
    const s = Math.sin(phase);
    const c = Math.cos(phase);
    const s2 = Math.sin(phase * 2);

    // Biomechanical bipedal sprint: alternating leg drive, pelvis vs chest counter-twist, crouched lean.
    const stride = 0.35 + run01 * 0.56;
    const legSwingL = -s * stride; // negative = forward
    const legSwingR = s * stride;

    // Bend knee deeply during forward swing recovery, brace slightly on stance contact.
    const liftL = Math.max(0, c);
    const liftR = Math.max(0, -c);
    const kneeL = 0.22 + liftL * (0.72 + run01 * 0.42) + Math.max(0, -s) * 0.12;
    const kneeR = 0.22 + liftR * (0.72 + run01 * 0.42) + Math.max(0, s) * 0.12;

    // Push off forcefully with rear foot, pull toes up during swing clearance.
    const footL = s < -0.2 ? -0.35 * Math.abs(s) : liftL * 0.34;
    const footR = s > 0.2 ? -0.35 * Math.abs(s) : liftR * 0.34;

    p.hipDrop = 0.12 + run01 * 0.07 + Math.max(0, s2) * 0.04;
    p.hipFwd = 0.05 + run01 * 0.06;
    p.hipPitch = 0.18 + run01 * 0.24;
    p.hipYaw = s * (0.14 + run01 * 0.09);
    p.hipRoll = -s * (0.045 + run01 * 0.035) - turnAmt * 0.12;

    // Counter-twist torso opposite the hips (classic predator/sprinter mechanics).
    p.spinePitch = 0.18 + run01 * 0.22;
    p.spineYaw = -s * (0.12 + run01 * 0.1) + turnAmt * 0.14;
    p.spineRoll = s * 0.035 + turnAmt * 0.08;

    p.chestPitch = 0.1 + run01 * 0.12;
    p.chestYaw = -s * (0.14 + run01 * 0.09) + turnAmt * 0.18;
    p.chestRoll = 0;

    // Keep skull locked forward on the fleeing car despite hunched spine.
    p.neckPitch = -(0.22 + run01 * 0.26);
    p.neckYaw = turnAmt * 0.22;
    p.headPitch = -(0.16 + run01 * 0.18) + Math.sin(phase * 2) * 0.035;
    p.headYaw = turnAmt * 0.28 + s * 0.05;
    p.headRoll = -turnAmt * 0.14 + s * 0.03;
    p.earPin = 0.26 + run01 * 0.34;

    p.shoulderLShrug = Math.max(0, s) * 0.08;
    p.shoulderRShrug = Math.max(0, -s) * 0.08;
    p.shoulderLFwd = s * 0.16 + 0.08;
    p.shoulderRFwd = -s * 0.16 + 0.08;

    // Opposite pumping arms reaching menacingly forward when closing in.
    const armPump = 0.5 + run01 * 0.45;
    p.armLDrop = 1.18 - run01 * 0.12;
    p.armLPitch = -0.34 - s * armPump; // opposite right leg
    p.armLYaw = 0.12;
    p.armRDrop = 1.18 - run01 * 0.12;
    p.armRPitch = -0.34 + s * armPump; // opposite left leg
    p.armRYaw = 0.12;

    p.elbowLFlex = 0.95 + Math.max(0, s) * 0.42;
    p.elbowRFlex = 0.95 + Math.max(0, -s) * 0.42;
    p.handLPitch = -0.18;
    p.handRPitch = -0.18;
    p.handLCurl = 0.52 + Math.max(0, s) * 0.2;
    p.handRCurl = 0.52 + Math.max(0, -s) * 0.2;

    p.legLPitch = legSwingL - 0.14 * run01;
    p.legLRoll = -0.05;
    p.kneeLFlex = kneeL;
    p.footLPitch = footL;

    p.legRPitch = legSwingR - 0.14 * run01;
    p.legRRoll = 0.05;
    p.kneeRFlex = kneeR;
    p.footRPitch = footR;

    p.tailPitch = 0.04 + run01 * 0.16;
    p.tailSwayAmp = 0.28 + run01 * 0.16;
  }

  private fillGrabPose(p: PoseTarget, t: number) {
    // 0.00-0.30s: deep athletic crouch wrapping both palms around the car
    // 0.30-1.08s: strained deadlift from ground to chest height
    // 1.08-1.72s: explosive hoist straight overhead above skull
    const clampLift = THREE.MathUtils.smoothstep(t, 0.0, 0.28);
    const deadLift = THREE.MathUtils.smoothstep(t, 0.26, 1.05);
    const hoist = THREE.MathUtils.smoothstep(t, 1.02, 1.65);
    const strainVib = Math.sin(t * 28) * 0.025 * (deadLift * (1 - hoist) + 0.35 * hoist);

    // Low squat during clamp, drives upward as knees straighten under the weight.
    const squat = THREE.MathUtils.lerp(0.32 * clampLift, 0.16, deadLift) * (1 - hoist * 0.72);
    p.hipDrop = squat;
    p.hipFwd = THREE.MathUtils.lerp(0.14, 0.02, deadLift);
    p.hipPitch = THREE.MathUtils.lerp(0.35, -0.06, hoist);
    p.hipYaw = strainVib * 0.8;
    p.hipRoll = strainVib * 0.5;

    // Back leans deep forward to grab car, then arches backward to counterbalance overhead!
    p.spinePitch = THREE.MathUtils.lerp(0.55 * clampLift, -0.14, hoist) + strainVib;
    p.spineYaw = 0;
    p.spineRoll = 0;
    p.chestPitch = THREE.MathUtils.lerp(0.28, -0.18, hoist) + strainVib;
    p.chestYaw = 0;
    p.chestRoll = 0;

    p.neckPitch = THREE.MathUtils.lerp(-0.35, -0.22, hoist);
    p.neckYaw = 0;
    p.headPitch = THREE.MathUtils.lerp(0.18, -0.34, hoist);
    p.headYaw = Math.sin(t * 9) * 0.05;
    p.headRoll = 0.06;
    p.earPin = 0.52;

    p.shoulderLShrug = deadLift * 0.22 + hoist * 0.18;
    p.shoulderRShrug = deadLift * 0.22 + hoist * 0.18;
    p.shoulderLFwd = THREE.MathUtils.lerp(0.24, 0.05, hoist);
    p.shoulderRFwd = THREE.MathUtils.lerp(0.24, 0.05, hoist);

    // Both arms sweep forward and down onto the doors, then haul straight overhead!
    const armPitch = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(-1.12, -1.78, deadLift),
      -2.68,
      hoist
    );
    const armDrop = THREE.MathUtils.lerp(1.12, 0.94, hoist);
    const inward = THREE.MathUtils.lerp(0.08, 0.24, clampLift * (1 - hoist * 0.35));
    const elbow = THREE.MathUtils.lerp(0.42, 0.88, deadLift * (1 - hoist * 0.72));

    p.armLDrop = armDrop;
    p.armLPitch = armPitch + strainVib;
    p.armLYaw = inward;
    p.armRDrop = armDrop;
    p.armRPitch = armPitch - strainVib;
    p.armRYaw = inward;
    p.elbowLFlex = elbow;
    p.elbowRFlex = elbow;

    p.handLPitch = -0.25;
    p.handRPitch = -0.25;
    // Fingers clench hard onto the metal frame!
    p.handLCurl = 0.92 + 0.15 * clampLift;
    p.handRCurl = 0.92 + 0.15 * clampLift;

    // Wide planted power stance
    p.legLPitch = -squat * 1.45 - 0.14;
    p.legLRoll = -0.18;
    p.kneeLFlex = 0.18 + squat * 2.4;
    p.footLPitch = -squat * 0.95;

    p.legRPitch = -squat * 1.25 - 0.06;
    p.legRRoll = 0.18;
    p.kneeRFlex = 0.18 + squat * 2.25;
    p.footRPitch = -squat * 0.85;

    p.tailPitch = -0.1 + hoist * 0.25;
    p.tailSwayAmp = 0.12;
  }

  private fillWindPose(p: PoseTarget, t: number) {
    const k = THREE.MathUtils.smoothstep(t, 0, 0.82);
    // Coiled overhead wind-up: torso twists back loading massive torque into the throw!
    p.hipDrop = 0.16 + k * 0.09;
    p.hipFwd = -k * 0.05;
    p.hipPitch = -0.12 - k * 0.12;
    p.hipYaw = -k * 0.34;
    p.hipRoll = k * 0.08;

    p.spinePitch = -0.22 - k * 0.26;
    p.spineYaw = -k * 0.38;
    p.spineRoll = k * 0.1;

    p.chestPitch = -0.22 - k * 0.24;
    p.chestYaw = -k * 0.32;
    p.chestRoll = k * 0.08;

    p.neckPitch = 0.16 + k * 0.1;
    p.neckYaw = k * 0.55;
    p.headPitch = 0.08;
    p.headYaw = k * 0.42;
    p.headRoll = -0.06;
    p.earPin = 0.65;

    p.shoulderLShrug = 0.24;
    p.shoulderRShrug = 0.26;
    p.shoulderLFwd = 0.18;
    p.shoulderRFwd = -0.16;

    // Car held high overhead pulled slightly backward ready to catapult forward.
    p.armLDrop = 0.92 - k * 0.12;
    p.armLPitch = -2.72 - k * 0.36;
    p.armLYaw = 0.22;
    p.armRDrop = 0.92 - k * 0.12;
    p.armRPitch = -2.72 - k * 0.36;
    p.armRYaw = 0.22;
    p.elbowLFlex = 0.36 + k * 0.28;
    p.elbowRFlex = 0.36 + k * 0.28;
    p.handLPitch = -0.35;
    p.handRPitch = -0.35;
    p.handLCurl = 1.05;
    p.handRCurl = 1.05;

    // Planted athletic stagger stance
    p.legLPitch = -0.38;
    p.legLRoll = -0.2;
    p.kneeLFlex = 0.56;
    p.footLPitch = -0.2;

    p.legRPitch = 0.18;
    p.legRRoll = 0.18;
    p.kneeRFlex = 0.46;
    p.footRPitch = -0.18;

    p.tailPitch = 0.32;
    p.tailSwayAmp = 0.22;
  }

  private fillSwingPose(p: PoseTarget, t: number, dur: number) {
    const k = Math.min(1, t / dur);
    const whip = k * k * (3 - 2 * k); // snappy S-curve accelerating through release
    // Explosive kinetic chain: hips -> spine -> chest -> shoulders -> arms whip forward & down!
    p.hipDrop = THREE.MathUtils.lerp(0.24, 0.18, whip);
    p.hipFwd = THREE.MathUtils.lerp(-0.04, 0.16, whip);
    p.hipPitch = THREE.MathUtils.lerp(-0.24, 0.32, whip);
    p.hipYaw = THREE.MathUtils.lerp(-0.34, 0.38, whip);
    p.hipRoll = THREE.MathUtils.lerp(0.08, -0.06, whip);

    p.spinePitch = THREE.MathUtils.lerp(-0.48, 0.58, whip);
    p.spineYaw = THREE.MathUtils.lerp(-0.38, 0.42, whip);
    p.spineRoll = -0.06;

    p.chestPitch = THREE.MathUtils.lerp(-0.44, 0.42, whip);
    p.chestYaw = THREE.MathUtils.lerp(-0.32, 0.36, whip);
    p.chestRoll = 0;

    p.neckPitch = THREE.MathUtils.lerp(0.22, -0.32, whip);
    p.neckYaw = -0.2;
    p.headPitch = THREE.MathUtils.lerp(0.1, -0.25, whip);
    p.headYaw = 0;
    p.headRoll = 0;
    p.earPin = 0.72;

    p.shoulderLShrug = 0.18;
    p.shoulderRShrug = 0.18;
    p.shoulderLFwd = whip * 0.34;
    p.shoulderRFwd = whip * 0.34;

    // Massive overhead whip arc: -3.08 rad (behind skull) -> -1.48 rad (straight out forward)!
    p.armLDrop = THREE.MathUtils.lerp(0.8, 1.05, whip);
    p.armLPitch = THREE.MathUtils.lerp(-3.08, -1.48, whip);
    p.armLYaw = THREE.MathUtils.lerp(0.22, 0.08, whip);
    p.armRDrop = THREE.MathUtils.lerp(0.8, 1.05, whip);
    p.armRPitch = THREE.MathUtils.lerp(-3.08, -1.48, whip);
    p.armRYaw = THREE.MathUtils.lerp(0.22, 0.08, whip);

    // Elbows snap straight at release point!
    p.elbowLFlex = THREE.MathUtils.lerp(0.62, 0.14, whip);
    p.elbowRFlex = THREE.MathUtils.lerp(0.62, 0.14, whip);
    p.handLPitch = THREE.MathUtils.lerp(-0.35, 0.12, whip);
    p.handRPitch = THREE.MathUtils.lerp(-0.35, 0.12, whip);
    // Claws pop open at the moment of release!
    p.handLCurl = THREE.MathUtils.lerp(1.05, 0.1, THREE.MathUtils.smoothstep(k, 0.72, 1.0));
    p.handRCurl = THREE.MathUtils.lerp(1.05, 0.1, THREE.MathUtils.smoothstep(k, 0.72, 1.0));

    p.legLPitch = THREE.MathUtils.lerp(-0.38, -0.52, whip);
    p.legLRoll = -0.18;
    p.kneeLFlex = THREE.MathUtils.lerp(0.56, 0.72, whip);
    p.footLPitch = -0.18;

    p.legRPitch = THREE.MathUtils.lerp(0.18, 0.42, whip);
    p.legRRoll = 0.16;
    p.kneeRFlex = THREE.MathUtils.lerp(0.46, 0.24, whip);
    p.footRPitch = -0.25;

    p.tailPitch = -0.1;
    p.tailSwayAmp = 0.36;
  }

  private fillRecoverPose(p: PoseTarget, t: number, lookYaw: number) {
    // 0.0-0.65s: follow-through recoil catching balance
    // 0.65-2.6s: triumphant roar arching head skyward & flinging claws wide
    // 2.6-4.5s: settle back into stalking crouch
    const roarIn = THREE.MathUtils.smoothstep(t, 0.5, 1.15);
    const roarOut = 1 - THREE.MathUtils.smoothstep(t, 2.5, 3.6);
    const roar = roarIn * roarOut;
    const shake = Math.sin(t * 22) * 0.04 * roar;

    p.hipDrop = THREE.MathUtils.lerp(0.2, 0.08, roarIn) + (1 - roarOut) * 0.04;
    p.hipFwd = THREE.MathUtils.lerp(0.12, 0.0, roarIn);
    p.hipPitch = THREE.MathUtils.lerp(0.28, -0.14 * roar + 0.08, roarIn);
    p.hipYaw = THREE.MathUtils.lerp(0.26, 0, roarIn);
    p.hipRoll = 0;

    p.spinePitch = THREE.MathUtils.lerp(0.46, -0.26 * roar + 0.14, roarIn) + shake;
    p.spineYaw = lookYaw * (1 - roar) * 0.25;
    p.spineRoll = 0;

    p.chestPitch = THREE.MathUtils.lerp(0.32, -0.2 * roar + 0.1, roarIn);
    p.chestYaw = lookYaw * (1 - roar) * 0.3;
    p.chestRoll = 0;

    p.neckPitch = THREE.MathUtils.lerp(-0.2, -0.25 * roar - 0.1, roarIn);
    p.neckYaw = lookYaw * (1 - roar) * 0.2;
    p.headPitch = -0.52 * roar + shake * 1.4;
    p.headYaw = lookYaw * (1 - roar) * 0.4 + Math.sin(t * 14) * 0.06 * roar;
    p.headRoll = 0.12 * (1 - roar);
    p.earPin = 0.58 * roar + 0.18;

    p.shoulderLShrug = 0.18 * roar;
    p.shoulderRShrug = 0.18 * roar;
    p.shoulderLFwd = THREE.MathUtils.lerp(0.28, -0.18 * roar + 0.06, roarIn);
    p.shoulderRFwd = THREE.MathUtils.lerp(0.28, -0.18 * roar + 0.06, roarIn);

    // Arms spread wide back during roar, then relax at sides.
    p.armLDrop = THREE.MathUtils.lerp(1.1, 0.85, roar);
    p.armLPitch = THREE.MathUtils.lerp(-1.25, -0.35 * roar - 0.18, roarIn);
    p.armLYaw = -0.18 * roar;
    p.armRDrop = THREE.MathUtils.lerp(1.1, 0.85, roar);
    p.armRPitch = THREE.MathUtils.lerp(-1.25, -0.35 * roar - 0.18, roarIn);
    p.armRYaw = -0.18 * roar;

    p.elbowLFlex = 0.45 + 0.35 * roar;
    p.elbowRFlex = 0.45 + 0.35 * roar;
    p.handLPitch = -0.15;
    p.handRPitch = -0.15;
    p.handLCurl = 0.25 + 0.58 * roar;
    p.handRCurl = 0.25 + 0.58 * roar;

    p.legLPitch = -0.22;
    p.legLRoll = -0.14;
    p.kneeLFlex = 0.32;
    p.footLPitch = -0.12;

    p.legRPitch = -0.06;
    p.legRRoll = 0.14;
    p.kneeRFlex = 0.22;
    p.footRPitch = -0.1;

    p.tailPitch = 0.24 * roar + 0.08;
    p.tailSwayAmp = 0.25;
  }

  private applyPoseToRig(p: PoseTarget, tailPhase: number, earTwitch: number) {
    const rig = this.rig;
    if (!rig) return;

    // Hips translation gives realistic vertical squat/bounce and weight transfer.
    if (rig.hips) {
      rig.hips.node.position.set(
        rig.hips.restPos.x,
        rig.hips.restPos.y + p.hipFwd * 0.65,
        rig.hips.restPos.z - p.hipDrop
      );
    }

    setBoneXYZ(rig.hips, p.hipPitch, p.hipYaw, p.hipRoll);
    setBoneXYZ(rig.spine, p.spinePitch, p.spineYaw, p.spineRoll);
    setBoneXYZ(rig.chest, p.chestPitch, p.chestYaw, p.chestRoll);
    setBoneXYZ(rig.neck, p.neckPitch, p.neckYaw, 0);
    setBoneXYZ(rig.head, p.headPitch, p.headYaw, p.headRoll);

    // Expressive wolf ears pinning back during high-speed sprint & roars
    setBoneXYZ(rig.earL, -p.earPin * 0.6 + earTwitch, -p.earPin * 0.35, -p.earPin * 0.45);
    setBoneXYZ(rig.earR, -p.earPin * 0.6 - earTwitch * 0.6, p.earPin * 0.35, p.earPin * 0.45);

    // Shoulders
    setBoneXYZ(rig.shoulderL, 0, -p.shoulderLFwd, p.shoulderLShrug);
    setBoneXYZ(rig.shoulderR, 0, p.shoulderRFwd, -p.shoulderRShrug);

    // Arms & anatomical forward elbow bend
    setArmPose(rig.armL, 1, p.armLDrop, p.armLPitch, p.armLYaw);
    setArmPose(rig.armR, -1, p.armRDrop, p.armRPitch, p.armRYaw);
    setBoneXYZ(rig.elbowL, 0, -p.elbowLFlex, 0);
    setBoneXYZ(rig.elbowR, 0, p.elbowRFlex, 0);

    // Wrists
    setBoneXYZ(rig.handL, 0, -p.handLPitch * 0.5, -p.handLPitch);
    setBoneXYZ(rig.handR, 0, p.handRPitch * 0.5, p.handRPitch);

    // All fingers curl organically into claws/grip around the car doors
    for (let i = 0; i < rig.fingers.length; i++) {
      const f = rig.fingers[i];
      const curl = f.side === 1 ? p.handLCurl : p.handRCurl;
      const segWeight = f.segment === 0 ? 0.68 : f.segment === 1 ? 0.95 : 0.72;
      const ang = curl * segWeight * (f.isThumb ? 0.72 : 1.0);
      setBoneXYZ(f.bone, 0, f.isThumb ? -f.side * ang * 0.4 : 0, -f.side * ang);
    }

    // Legs (negative X swings forward +Z, positive X knee bends backward -Z)
    setBoneXYZ(rig.legL, p.legLPitch, 0, p.legLRoll);
    setBoneXYZ(rig.kneeL, Math.max(0, p.kneeLFlex), 0, 0);
    setBoneXYZ(rig.footL, p.footLPitch, 0, 0);

    setBoneXYZ(rig.legR, p.legRPitch, 0, p.legRRoll);
    setBoneXYZ(rig.kneeR, Math.max(0, p.kneeRFlex), 0, 0);
    setBoneXYZ(rig.footR, p.footRPitch, 0, 0);

    // Multi-segment trailing tail whip wave
    for (let i = 0; i < rig.tail.length; i++) {
      const seg = rig.tail[i];
      const delay = i * 0.68;
      const falloff = 0.65 + i * 0.25;
      const yawWave = Math.sin(tailPhase - delay) * p.tailSwayAmp * falloff;
      const pitchWave = p.tailPitch * (i === 0 ? 1.0 : 0.35) + Math.cos(tailPhase * 0.8 - delay) * 0.06;
      setBoneXYZ(seg, pitchWave, yawWave, 0);
    }
  }

  update(
    dt: number,
    px: number,
    pz: number,
    pvx: number,
    pvz: number,
    playerY: number,
    playerYaw: number
  ): MonsterFrame {
    const frame: MonsterFrame = { carry: null, throwEvent: null, grabbed: false };
    if (!this.loaded) return frame;
    dt = Math.min(dt, 0.05);
    this.group.visible = true;
    this.stateT += dt;
    this.idleT += dt;

    const dx = px - this.x;
    const dz = pz - this.z;
    const dist = Math.hypot(dx, dz);
    const pSpeed = Math.hypot(pvx, pvz);
    const prevYaw = this.yaw;
    const lookToCar = THREE.MathUtils.clamp(wrapAngle(Math.atan2(dx, dz) - this.yaw), -0.95, 0.95);

    switch (this.state) {
      case 'wait': {
        this.waitT -= dt;
        this.speed = 0;
        const want = Math.atan2(dx, dz);
        this.yaw += wrapAngle(want - this.yaw) * Math.min(1, dt * 1.6);
        this.fillIdlePose(this.dstPose, this.idleT, lookToCar);
        if (this.waitT <= 0) {
          this.state = 'chase';
          this.stateT = 0;
          this.tauntCooldown = 6;
          this.hooks.roar(0.9, 'approach');
        }
        break;
      }

      case 'chase': {
        // Predictive intercept trajectory
        const closing = Math.max(8, this.speed + 6);
        const tArrive = Math.min(2.1, dist / closing);
        const tx = px + pvx * tArrive;
        const tz = pz + pvz * tArrive;
        const want = Math.atan2(tx - this.x, tz - this.z);
        const diff = wrapAngle(want - this.yaw);
        const maxTurnRate = 3.2 / (1 + this.speed * 0.042);
        const desiredRate = THREE.MathUtils.clamp(diff * 3.3, -maxTurnRate, maxTurnRate);
        this.turnRate += THREE.MathUtils.clamp(desiredRate - this.turnRate, -9.5 * dt, 9.5 * dt);
        this.yaw += this.turnRate * dt;

        let vMax = THREE.MathUtils.clamp(pSpeed * 1.09 + 6.5, 19, 80);
        if (dist > 155) vMax *= 1.38;
        if (this.graceT > 0) {
          this.graceT -= dt;
          vMax *= 0.54;
        }
        // Bleed speed slightly into hard cornering
        vMax *= 1 - Math.min(0.42, Math.abs(diff) * 0.34);
        if (dist < 24 && Math.abs(diff) < 0.38) vMax = Math.max(vMax, pSpeed * 1.26 + 9);

        this.tauntCooldown = Math.max(0, this.tauntCooldown - dt);
        if (dist < 95 && this.tauntCooldown <= 0) {
          this.tauntCooldown = dist < 38 ? 7.2 : 10.2;
          this.hooks.roar(dist < 38 ? 1.08 : 0.92, 'approach');
        }

        const accel = this.speed < vMax ? 14 : 27;
        this.speed += THREE.MathUtils.clamp(vMax - this.speed, -accel * dt, accel * dt);
        this.x += Math.sin(this.yaw) * this.speed * dt;
        this.z += Math.cos(this.yaw) * this.speed * dt;

        // Grounded stride cadence locked closely to actual speed (zero foot skating!)
        const strideLen = 4.6 + Math.min(3.8, this.speed * 0.065);
        const strideHz = Math.max(0.45, this.speed / (strideLen * 2));
        this.stridePhase += dt * strideHz * Math.PI * 2;
        const run01 = THREE.MathUtils.clamp(this.speed / 28, 0, 1);
        const turnAmt = THREE.MathUtils.clamp(this.turnRate * 0.45, -1, 1);
        this.fillRunPose(this.dstPose, this.stridePhase, run01, turnAmt);

        // Stomp synced to actual foot-plant zero-crossings
        const footIdx = Math.floor(this.stridePhase / Math.PI);
        if (footIdx !== this.prevFootIdx) {
          this.prevFootIdx = footIdx;
          if (this.speed > 3.5) {
            this.hooks.stomp(Math.max(0.1, 1 - dist / 240));
          }
        }

        // Grab detection
        if (dist < 7.8 && playerY < 3.2 && this.graceT <= 0) {
          this.state = 'grab';
          this.stateT = 0;
          this.tauntCooldown = 7.5;
          this.car = { x: px, y: Math.max(0.05, playerY), z: pz, yaw: playerYaw, pitch: 0, roll: 0 };
          this.carV = { x: pvx * 0.55, y: 0, z: pvz * 0.55, yaw: 0, pitch: 0, roll: 0 };
          this.carBaseYaw = playerYaw;
          this.hasPrevGrip = false;
          frame.grabbed = true;
          this.hooks.crunch(1.4);
          this.hooks.roar(1.18, 'grab');
        }
        break;
      }

      case 'grab': {
        this.speed = Math.max(0, this.speed - 48 * dt);
        this.x += Math.sin(this.yaw) * this.speed * dt;
        this.z += Math.cos(this.yaw) * this.speed * dt;

        this.fillGrabPose(this.dstPose, this.stateT);
        dampPose(this.curPose, this.dstPose, 11, dt);
        this.applyPoseToRig(this.curPose, this.idleT * 2.8, Math.sin(this.idleT * 10) * 0.04);
        this.applyTransform();

        // Attach held car directly to the real Hand_Left & Hand_Right world midpoint!
        const lift = THREE.MathUtils.smoothstep(this.stateT, 0.22, 1.55);
        const grip = this.sampleLiveGripMidpoint(0.65 * (1 - lift * 0.45), -0.42 * lift);
        const targetY = Math.max(0.08, THREE.MathUtils.lerp(0.08, grip.y, lift));
        // Car hangs across the monster's hands perpendicular to forward direction (realistic side-grip deadlift!).
        const sideHoldYaw = this.yaw + Math.PI * 0.5;
        const targetYaw = this.carBaseYaw + wrapAngle(sideHoldYaw - this.carBaseYaw) * THREE.MathUtils.smoothstep(this.stateT, 0.2, 1.25);

        const target: CarPose = {
          x: grip.x,
          y: targetY,
          z: grip.z,
          yaw: targetYaw,
          pitch: Math.sin(this.stateT * 21) * 0.055 * lift + (1 - lift) * 0.04,
          roll: 0.14 * lift + Math.sin(this.stateT * 13) * 0.085 * lift,
        };
        this.stepCar(target, dt, 90, 12, 48, 8.5);
        if (this.car.y < 0.04) {
          this.car.y = 0.04;
          if (this.carV.y < 0) this.carV.y = 0;
        }
        frame.carry = { ...this.car };

        if (this.stateT >= 1.72) {
          this.state = 'wind';
          this.stateT = 0;
          this.heldYaw = this.yaw;
          const side = (Math.random() < 0.5 ? -1 : 1) * (0.28 + Math.random() * 0.45);
          const throwAngle = this.yaw + side;
          this.swingStart = throwAngle - 0.55;
          this.windFrom = this.heldYaw;
          this.windTo = this.heldYaw + wrapAngle(this.swingStart - this.heldYaw);
          this.hasPrevGrip = false;
        }
        break;
      }

      case 'wind': {
        const k = THREE.MathUtils.smoothstep(this.stateT, 0, 0.85);
        this.yaw = THREE.MathUtils.lerp(this.windFrom, this.windTo, k);

        this.fillWindPose(this.dstPose, this.stateT);
        dampPose(this.curPose, this.dstPose, 10, dt);
        this.applyPoseToRig(this.curPose, this.idleT * 3.4, 0);
        this.applyTransform();

        const grip = this.sampleLiveGripMidpoint(0.28, -0.35);
        const target: CarPose = {
          x: grip.x,
          y: Math.max(4.8, grip.y),
          z: grip.z,
          yaw: this.yaw + Math.PI * 0.5 + k * 0.28,
          pitch: -0.18 * k + Math.sin(this.stateT * 18) * 0.04,
          roll: 0.22 + Math.sin(this.stateT * 14) * 0.07,
        };
        this.stepCar(target, dt, 105, 13, 52, 8.5);
        frame.carry = { ...this.car };

        if (this.stateT >= 0.85) {
          this.state = 'swing';
          this.stateT = 0;
          this.hasPrevGrip = false;
          this.hooks.whoosh();
        }
        break;
      }

      case 'swing': {
        const dur = 0.44;
        const k = Math.min(1, this.stateT / dur);
        const whip = k * k * (3 - 2 * k);
        this.yaw = this.swingStart + whip * 0.55;

        this.fillSwingPose(this.dstPose, this.stateT, dur);
        dampPose(this.curPose, this.dstPose, 24, dt);
        this.applyPoseToRig(this.curPose, this.idleT * 5.0, 0);
        this.applyTransform();

        const grip = this.sampleLiveGripMidpoint(0.55, -0.2);
        if (this.hasPrevGrip && dt > 1e-4) {
          _handVel.copy(grip).sub(_prevGripMid).divideScalar(dt);
        } else {
          _handVel.set(0, 0, 0);
        }
        _prevGripMid.copy(grip);
        this.hasPrevGrip = true;

        const target: CarPose = {
          x: grip.x,
          y: Math.max(3.6, grip.y),
          z: grip.z,
          yaw: this.yaw + Math.PI * 0.5 + whip * 0.45,
          pitch: -0.2 + whip * 0.52,
          roll: 0.24 - whip * 0.12,
        };
        this.stepCar(target, dt, 155, 14, 65, 9);
        frame.carry = { ...this.car };

        if (this.stateT >= dur) {
          // Derive realistic parabolic release velocity from the actual hand whip + forward impulse.
          const fwdX = Math.sin(this.yaw);
          const fwdZ = Math.cos(this.yaw);
          const releaseSpeed = THREE.MathUtils.clamp(
            Math.hypot(_handVel.x, _handVel.z) * 0.92 + Math.hypot(this.carV.x, this.carV.z) * 0.38,
            34,
            49
          );
          const rawDirX = _handVel.x * 0.65 + fwdX * 16;
          const rawDirZ = _handVel.z * 0.65 + fwdZ * 16;
          const dirLen = Math.hypot(rawDirX, rawDirZ) || 1;
          const vx = (rawDirX / dirLen) * releaseSpeed;
          const vz = (rawDirZ / dirLen) * releaseSpeed;
          const vy = THREE.MathUtils.clamp(Math.max(_handVel.y, this.carV.y) * 0.5 + 11.5, 10.5, 15.8);

          frame.throwEvent = {
            vx,
            vz,
            vy,
            height: Math.max(4.5, this.car.y),
            spinYaw: THREE.MathUtils.clamp(this.carV.yaw * 0.5, -2.6, 2.6) + (Math.random() - 0.5) * 2.4,
            spinPitch: 2.1 + Math.random() * 1.9, // dramatic nose-over-tail tumble
            spinRoll: (Math.random() < 0.5 ? -1 : 1) * (2.4 + Math.random() * 2.6), // realistic barrel roll
            yaw: this.car.yaw,
            pitch: this.car.pitch,
            roll: this.car.roll,
          };
          this.state = 'recover';
          this.stateT = 0;
          this.tauntCooldown = 7.2;
          this.hooks.roar(1.12, 'approach');
        }
        break;
      }

      case 'recover': {
        this.speed = Math.max(0, this.speed - 32 * dt);
        this.x += Math.sin(this.yaw) * this.speed * dt;
        this.z += Math.cos(this.yaw) * this.speed * dt;
        if (this.stateT > 1.2) {
          const want = Math.atan2(dx, dz);
          this.yaw += wrapAngle(want - this.yaw) * Math.min(1, dt * 1.35);
        }
        this.fillRecoverPose(this.dstPose, this.stateT, lookToCar);
        if (this.stateT >= 4.5) {
          this.state = 'chase';
          this.stateT = 0;
          this.graceT = 3.6;
          this.turnRate = 0;
        }
        break;
      }
    }

    // Update smoothed skeletal animation for states that didn't already apply immediately for hand sampling.
    const isManualCarry = this.state === 'grab' || this.state === 'wind' || this.state === 'swing';
    if (!isManualCarry) {
      const blendLambda = this.state === 'chase' ? 12 : this.state === 'recover' ? 8 : 6;
      dampPose(this.curPose, this.dstPose, blendLambda, dt);
      const tailRate = this.state === 'chase' ? this.stridePhase * 1.05 : this.idleT * 2.4;
      const earTwitch = Math.sin(this.idleT * 7.3) > 0.92 ? 0.14 : 0;
      this.applyPoseToRig(this.curPose, tailRate, earTwitch);
    }

    // Procedural whole-body weight transfer: bank into turns, pitch on accel, bounce twice per sprint stride.
    const accelNow = (this.speed - this.prevSpeed) / Math.max(dt, 1e-3);
    this.prevSpeed = this.speed;
    const yawRate = wrapAngle(this.yaw - prevYaw) / Math.max(dt, 1e-3);
    const run01 = this.state === 'chase' ? THREE.MathUtils.clamp(this.speed / 24, 0, 1) : 0;

    const wantPitch =
      this.state === 'chase'
        ? THREE.MathUtils.clamp(accelNow * 0.008, -0.06, 0.12)
        : 0;
    const wantRoll =
      this.state === 'chase'
        ? THREE.MathUtils.clamp(-yawRate * this.speed * 0.0038, -0.22, 0.22)
        : 0;
    this.leanPitch = THREE.MathUtils.damp(this.leanPitch, wantPitch, 7, dt);
    this.leanRoll = THREE.MathUtils.damp(this.leanRoll, wantRoll, 7, dt);

    // Subtle double-frequency bounce during sprint (feet firmly grounded on contact troughs).
    this.bobY = this.state === 'chase' ? Math.max(0, Math.sin(this.stridePhase * 2 - 0.35)) * 0.28 * run01 : 0;

    this.hooks.proximity(this.state === 'wait' ? 0 : Math.max(0, 1 - dist / 220));
    this.applyTransform();
    return frame;
  }

  dispose() {
    this.disposed = true;
    this.scene.remove(this.group);
    if (this.shadowMesh) this.scene.remove(this.shadowMesh);
    this.shadowGeo?.dispose();
    if (this.shadowMat) {
      this.shadowMat.map?.dispose();
      this.shadowMat.dispose();
    }
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mat) => {
          if (!mat) return;
          for (const v of Object.values(mat)) {
            if (v instanceof THREE.Texture) v.dispose();
          }
          mat.dispose();
        });
      }
    });
    this.model = null;
    this.rig = null;
  }
}

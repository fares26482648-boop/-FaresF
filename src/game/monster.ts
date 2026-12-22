import * as THREE from 'three';

/**
 * Giant spider monster that hunts the player on the straight-road map.
 * It runs after the car, grabs it, lifts it, swings and throws it.
 * All sounds go through the engine's audio hooks.
 */

/** Scale of the GLB (the model is ~2.1 m tall as exported). */
const MONSTER_SCALE = 3.4;
/** If the model looks backwards in game, change this by Math.PI. */
const MONSTER_YAW_OFFSET = 0;

export interface MonsterHooks {
  roar: (power: number) => void;
  stomp: (vol: number) => void;
  proximity: (level: number) => void;
}

export interface MonsterFrame {
  /** Car is held by the monster: engine must place the car at this pose. */
  carry: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number } | null;
  /** Fired once at the moment of release. */
  throwEvent: { vx: number; vz: number; vy: number; height: number; spinYaw: number; spinPitch: number; spinRoll: number } | null;
  /** Monster just caught the car (engine can show a message). */
  grabbed: boolean;
}

type State = 'wait' | 'chase' | 'grab' | 'wind' | 'swing' | 'recover';

export class MonsterSystem {
  readonly group = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private runAction: THREE.AnimationAction | null = null;
  private loaded = false;
  private disposed = false;
  private state: State = 'wait';
  private stateT = 0;
  private x = 0;
  private z = 0;
  private yaw = 0;
  private speed = 0;
  private waitT = 0;
  private stompT = 0;
  private graceT = 0;
  private carryStart = { x: 0, z: 0, yaw: 0, y: 0 };
  private throwDir = { x: 0, z: 1 };
  private heldYaw = 0;

  constructor(private scene: THREE.Scene, private hooks: MonsterHooks) {
    this.group.visible = false;
    this.scene.add(this.group);
  }

  async load(): Promise<void> {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const baseHref = typeof document !== 'undefined' && document.baseURI ? document.baseURI : window.location.href;
    const url = new URL('assets/monster_spider.glb', baseHref).href;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('monster asset missing');
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 1000) throw new Error('monster asset invalid');
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    if (this.disposed) return;
    const model = gltf.scene;
    model.scale.setScalar(MONSTER_SCALE);
    model.rotation.y = MONSTER_YAW_OFFSET;
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.frustumCulled = false;
        m.castShadow = true;
        m.receiveShadow = false;
      }
    });
    this.group.add(model);
    if (gltf.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(model);
      // The full-body clip (longest one) is the run/crawl cycle.
      const clip = [...gltf.animations].sort((a, b) => b.tracks.length - a.tracks.length)[0];
      this.runAction = this.mixer.clipAction(clip);
      this.runAction.play();
    }
    this.loaded = true;
  }

  /** Put the monster far behind the player and wait a few seconds before the hunt. */
  reset(px: number, pz: number, playerHeading: number) {
    const fx = -Math.sin(playerHeading);
    const fz = -Math.cos(playerHeading);
    this.x = px - fx * 220;
    this.z = pz - fz * 220;
    this.yaw = Math.atan2(fx, fz);
    this.speed = 0;
    this.state = 'wait';
    this.waitT = 7;
    this.graceT = 0;
    this.group.visible = this.loaded;
    this.applyTransform();
  }

  private applyTransform() {
    this.group.position.set(this.x, 0, this.z);
    this.group.rotation.y = this.yaw;
  }

  private wrap(a: number) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  update(dt: number, px: number, pz: number, pvx: number, pvz: number, playerY: number): MonsterFrame {
    const frame: MonsterFrame = { carry: null, throwEvent: null, grabbed: false };
    if (!this.loaded) return frame;
    this.group.visible = true;
    this.stateT += dt;
    const dx = px - this.x;
    const dz = pz - this.z;
    const dist = Math.hypot(dx, dz);
    const pSpeed = Math.hypot(pvx, pvz);

    switch (this.state) {
      case 'wait': {
        this.waitT -= dt;
        this.speed = 0;
        if (this.waitT <= 0) {
          this.state = 'chase';
          this.stateT = 0;
          this.hooks.roar(0.7);
        }
        break;
      }
      case 'chase': {
        // Aim slightly ahead of the car, turn with limited rate (no instant snapping).
        const lead = Math.min(0.9, dist / 120);
        const tx = px + pvx * lead * 0.6;
        const tz = pz + pvz * lead * 0.6;
        const want = Math.atan2(tx - this.x, tz - this.z);
        const diff = this.wrap(want - this.yaw);
        const maxTurn = (1.25 + 1.3 / (1 + this.speed * 0.08)) * dt;
        this.yaw += THREE.MathUtils.clamp(diff, -maxTurn, maxTurn);
        // Rubber-banded top speed: always faster than the car, never teleporting.
        let vMax = THREE.MathUtils.clamp(pSpeed * 0.98 + 4, 15, 65);
        if (dist > 160) vMax *= 1.2;
        if (this.graceT > 0) {
          this.graceT -= dt;
          vMax *= 0.55;
        }
        const accel = this.speed < vMax ? 16 : 30;
        this.speed += THREE.MathUtils.clamp(vMax - this.speed, -accel * dt, accel * dt);
        this.x += Math.sin(this.yaw) * this.speed * dt;
        this.z += Math.cos(this.yaw) * this.speed * dt;
        // Catch: car must be within reach and not high in the air.
        if (dist < 7.5 && playerY < 3 && this.graceT <= 0) {
          this.state = 'grab';
          this.stateT = 0;
          this.carryStart = { x: px, z: pz, yaw: Math.atan2(-pvx, -pvz), y: playerY };
          frame.grabbed = true;
          this.hooks.roar(1);
        }
        break;
      }
      case 'grab': {
        // Brake, turn to the car, lift it in front of the face.
        this.speed = Math.max(0, this.speed - 60 * dt);
        this.x += Math.sin(this.yaw) * this.speed * dt;
        this.z += Math.cos(this.yaw) * this.speed * dt;
        const k = Math.min(1, this.stateT / 1.55);
        const e = k * k * (3 - 2 * k);
        const holdX = this.x + Math.sin(this.yaw) * 4.4;
        const holdZ = this.z + Math.cos(this.yaw) * 4.4;
        frame.carry = {
          x: THREE.MathUtils.lerp(this.carryStart.x, holdX, e),
          y: THREE.MathUtils.lerp(this.carryStart.y, 5.2, e) + Math.sin(this.stateT * 5.5) * 0.12 * e,
          z: THREE.MathUtils.lerp(this.carryStart.z, holdZ, e),
          yaw: this.carryStart.yaw + e * 0.9,
          pitch: e * 0.55,
          roll: Math.sin(this.stateT * 21) * 0.12 * e,
        };
        if (this.stateT >= 1.55) {
          this.state = 'wind';
          this.stateT = 0;
          this.heldYaw = this.yaw;
          // Throw direction: roughly away from where it came from, with a random sideways kick.
          const side = (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.5);
          const a = this.yaw + side;
          this.throwDir = { x: Math.sin(a), z: Math.cos(a) };
        }
        break;
      }
      case 'wind': {
        // Pull the car back over the shoulder before the swing.
        const k = Math.min(1, this.stateT / 0.85);
        this.yaw = this.heldYaw - k * 1.1;
        const r = 4.4;
        frame.carry = {
          x: this.x + Math.sin(this.yaw) * r,
          y: 5.2 + k * 0.8 + Math.sin(this.stateT * 4) * 0.08,
          z: this.z + Math.cos(this.yaw) * r,
          yaw: this.carryStart.yaw + 0.9 + k * 1.4,
          pitch: 0.55 + k * 0.3,
          roll: Math.sin(this.stateT * 18) * 0.1,
        };
        if (this.stateT >= 0.85) {
          this.state = 'swing';
          this.stateT = 0;
        }
        break;
      }
      case 'swing': {
        const k = Math.min(1, this.stateT / 0.42);
        this.yaw = this.heldYaw - 1.1 + k * 2.2;
        const r = 4.4 + k * 1.25;
        frame.carry = {
          x: this.x + Math.sin(this.yaw) * r,
          y: 6.0 + Math.sin(k * Math.PI) * 0.45,
          z: this.z + Math.cos(this.yaw) * r,
          yaw: this.carryStart.yaw + 2.3 + k * 2.5,
          pitch: 0.85 - k * 0.3,
          roll: 0.2,
        };
        if (this.stateT >= 0.42) {
          const speed = THREE.MathUtils.clamp(27 + this.speed * 0.16, 27, 38);
          frame.throwEvent = {
            vx: this.throwDir.x * speed,
            vz: this.throwDir.z * speed,
            vy: 15,
            height: 7.2,
            spinYaw: (Math.random() < 0.5 ? -1 : 1) * (3 + Math.random() * 3),
            spinPitch: 4 + Math.random() * 3,
            spinRoll: (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 3),
          };
          this.state = 'recover';
          this.stateT = 0;
          this.hooks.roar(1.1);
        }
        break;
      }
      case 'recover': {
        this.speed = 0;
        if (this.stateT >= 4.5) {
          this.state = 'chase';
          this.stateT = 0;
          this.graceT = 3.5;
        }
        break;
      }
    }

    // Walk/run cycle speed follows the real ground speed, so the legs do not skate.
    if (this.mixer) {
      const scale = this.state === 'chase' ? THREE.MathUtils.clamp(this.speed / 13, 0.55, 2.6) : this.state === 'wait' ? 0.22 : 0.35;
      this.mixer.timeScale = scale;
      this.mixer.update(dt);
    }
    // Footsteps: one heavy stomp per stride while running near the player.
    if (this.state === 'chase' && this.speed > 4) {
      this.stompT -= dt * (this.speed / 9);
      if (this.stompT <= 0) {
        this.stompT = 0.92;
        this.hooks.stomp(Math.max(0.08, 1 - dist / 260));
      }
    }
    this.hooks.proximity(this.state === 'wait' ? 0 : Math.max(0, 1 - dist / 220));

    // Face the car while holding it.
    if (this.state === 'grab') {
      const want = Math.atan2(dx, dz);
      this.yaw += this.wrap(want - this.yaw) * Math.min(1, dt * 8);
    }
    this.applyTransform();
    return frame;
  }

  dispose() {
    this.disposed = true;
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mat) => {
          if (!mat) return;
          for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
          mat.dispose();
        });
      }
    });
    this.mixer?.stopAllAction();
  }
}

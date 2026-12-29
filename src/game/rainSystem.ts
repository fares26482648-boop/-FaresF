import * as THREE from 'three';

function makeRippleTexture(anisotropy = 4): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const cx = size / 2;
    const cy = size / 2;
    g.clearRect(0, 0, size, size);

    // Outer sharp expanding raindrop ring
    const outer = g.createRadialGradient(cx, cy, size * 0.34, cx, cy, size * 0.49);
    outer.addColorStop(0.0, 'rgba(220,240,255,0)');
    outer.addColorStop(0.45, 'rgba(235,246,255,0.88)');
    outer.addColorStop(0.75, 'rgba(190,224,255,0.42)');
    outer.addColorStop(1.0, 'rgba(180,215,255,0)');
    g.fillStyle = outer;
    g.fillRect(0, 0, size, size);

    // Inner secondary echo ring
    const inner = g.createRadialGradient(cx, cy, size * 0.16, cx, cy, size * 0.29);
    inner.addColorStop(0.0, 'rgba(220,240,255,0)');
    inner.addColorStop(0.5, 'rgba(230,245,255,0.52)');
    inner.addColorStop(1.0, 'rgba(220,240,255,0)');
    g.fillStyle = inner;
    g.fillRect(0, 0, size, size);

    // Crisp center impact glint
    const core = g.createRadialGradient(cx, cy, 0, cx, cy, size * 0.1);
    core.addColorStop(0.0, 'rgba(255,255,255,0.65)');
    core.addColorStop(1.0, 'rgba(230,245,255,0)');
    g.fillStyle = core;
    g.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, anisotropy);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function makeSplashCrownTexture(anisotropy = 4): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    g.clearRect(0, 0, size, size);
    const baseY = size * 0.90;
    const cx = size * 0.5;

    // Soft subtle micro-spray puff at raindrop impact point
    const glow = g.createRadialGradient(cx, baseY - 12, 2, cx, baseY - 14, size * 0.34);
    glow.addColorStop(0.0, 'rgba(215,232,248,0.42)');
    glow.addColorStop(0.5, 'rgba(185,212,235,0.16)');
    glow.addColorStop(1.0, 'rgba(175,205,230,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, size, size);

    // Delicate fine water droplets rebounding off wet asphalt (no thick spiky rays)
    const drops = [
      { x0: -22, dx: -16, h: 32, r: 2.0, a: 0.42 },
      { x0: -12, dx: -9, h: 48, r: 2.2, a: 0.50 },
      { x0: -4, dx: -3, h: 62, r: 1.9, a: 0.52 },
      { x0: 4, dx: 4, h: 58, r: 2.1, a: 0.48 },
      { x0: 13, dx: 10, h: 42, r: 2.0, a: 0.44 },
      { x0: 23, dx: 17, h: 28, r: 1.8, a: 0.38 },
    ];
    for (const d of drops) {
      const grad = g.createLinearGradient(cx + d.x0 * 0.5, baseY, cx + d.x0 * 0.5 + d.dx, baseY - d.h);
      grad.addColorStop(0.0, `rgba(210,228,245,${(d.a * 0.65).toFixed(2)})`);
      grad.addColorStop(0.6, `rgba(200,222,242,${(d.a * 0.38).toFixed(2)})`);
      grad.addColorStop(1.0, 'rgba(195,220,242,0)');
      g.strokeStyle = grad;
      g.lineWidth = 1.6;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(cx + d.x0 * 0.4, baseY);
      g.quadraticCurveTo(cx + d.x0 * 0.65, baseY - d.h * 0.55, cx + d.x0 * 0.5 + d.dx, baseY - d.h);
      g.stroke();

      g.fillStyle = `rgba(225,240,255,${d.a.toFixed(2)})`;
      g.beginPath();
      g.arc(cx + d.x0 * 0.5 + d.dx, baseY - d.h - 2, d.r, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, anisotropy);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function makeMistTexture(anisotropy = 4): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    g.clearRect(0, 0, size, size);
    const gr = g.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size * 0.48);
    gr.addColorStop(0.0, 'rgba(205,224,242,0.42)');
    gr.addColorStop(0.45, 'rgba(182,206,232,0.18)');
    gr.addColorStop(1.0, 'rgba(160,190,220,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

/** Builds a delicate crossed-quad splash geometry scaled to real raindrop rebound height. */
function makeCrossedSplashGeo(): THREE.BufferGeometry {
  const a = new THREE.PlaneGeometry(0.18, 0.12);
  a.translate(0, 0.06, 0);
  const b = new THREE.PlaneGeometry(0.18, 0.12);
  b.rotateY(Math.PI / 2);
  b.translate(0, 0.06, 0);

  const posA = a.attributes.position.array as Float32Array;
  const posB = b.attributes.position.array as Float32Array;
  const uvA = a.attributes.uv.array as Float32Array;
  const uvB = b.attributes.uv.array as Float32Array;
  const idxA = a.index ? (a.index.array as Uint16Array) : new Uint16Array();
  const idxB = b.index ? (b.index.array as Uint16Array) : new Uint16Array();

  const positions = new Float32Array(posA.length + posB.length);
  positions.set(posA, 0);
  positions.set(posB, posA.length);

  const uvs = new Float32Array(uvA.length + uvB.length);
  uvs.set(uvA, 0);
  uvs.set(uvB, uvA.length);

  const offset = posA.length / 3;
  const indices = new Uint16Array(idxA.length + idxB.length);
  indices.set(idxA, 0);
  for (let i = 0; i < idxB.length; i++) indices[idxA.length + i] = idxB[i] + offset;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  a.dispose();
  b.dispose();
  return geo;
}

/** Zero-GC ground raindrop impact ripples, splash crowns, and low wet-asphalt storm mist. */
export class RainGroundSystem {
  private rippleMesh: THREE.InstancedMesh;
  private rippleMat: THREE.MeshBasicMaterial;
  private rippleTex: THREE.CanvasTexture;
  private rippleCount: number;
  private rippleData: Float32Array; // [x, y, z, age, life, maxScale, rot]

  private splashMesh: THREE.InstancedMesh;
  private splashMat: THREE.MeshBasicMaterial;
  private splashTex: THREE.CanvasTexture;
  private splashCount: number;
  private splashData: Float32Array; // [x, y, z, age, life, scale, rot]

  private mistMesh: THREE.InstancedMesh;
  private mistMat: THREE.MeshBasicMaterial;
  private mistTex: THREE.CanvasTexture;
  private mistCount: number;
  private mistData: Float32Array; // [ox, oy, oz, phase, scale, drift]

  private dummy = new THREE.Object3D();
  private zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  private seeded = false;

  constructor(private scene: THREE.Scene, mobile: boolean, anisotropy = 4) {
    this.rippleCount = mobile ? 72 : 220;
    this.splashCount = mobile ? 44 : 140;
    this.mistCount = mobile ? 10 : 24;

    // 1. Ground concentric raindrop ripples
    this.rippleTex = makeRippleTexture(anisotropy);
    const ripGeo = new THREE.PlaneGeometry(1.0, 1.0);
    ripGeo.rotateX(-Math.PI / 2);
    this.rippleMat = new THREE.MeshBasicMaterial({
      map: this.rippleTex,
      color: 0xdcf0ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.rippleMesh = new THREE.InstancedMesh(ripGeo, this.rippleMat, this.rippleCount);
    this.rippleMesh.frustumCulled = false;
    this.rippleMesh.visible = false;
    this.rippleData = new Float32Array(this.rippleCount * 7);
    for (let i = 0; i < this.rippleCount; i++) {
      this.rippleData[i * 7 + 3] = Math.random() * 0.65;
      this.rippleData[i * 7 + 4] = 0.42 + Math.random() * 0.3;
      this.rippleData[i * 7 + 5] = 0.55 + Math.random() * 0.58;
      this.rippleData[i * 7 + 6] = Math.random() * Math.PI * 2;
      this.rippleMesh.setMatrixAt(i, this.zeroMat);
    }

    // 2. Ground splash crowns (crossed vertical quads)
    this.splashTex = makeSplashCrownTexture(anisotropy);
    const splGeo = makeCrossedSplashGeo();
    this.splashMat = new THREE.MeshBasicMaterial({
      map: this.splashTex,
      color: 0xe6f4ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.splashMesh = new THREE.InstancedMesh(splGeo, this.splashMat, this.splashCount);
    this.splashMesh.frustumCulled = false;
    this.splashMesh.visible = false;
    this.splashData = new Float32Array(this.splashCount * 7);
    for (let i = 0; i < this.splashCount; i++) {
      this.splashData[i * 7 + 3] = Math.random() * 0.25;
      this.splashData[i * 7 + 4] = 0.14 + Math.random() * 0.12;
      this.splashData[i * 7 + 5] = 0.72 + Math.random() * 0.68;
      this.splashData[i * 7 + 6] = Math.random() * Math.PI * 2;
      this.splashMesh.setMatrixAt(i, this.zeroMat);
    }

    // 3. Low ground rain-mist sheet hugging the wet road
    this.mistTex = makeMistTexture(anisotropy);
    const mistGeo = new THREE.PlaneGeometry(14, 4.2);
    mistGeo.rotateX(-Math.PI / 2);
    this.mistMat = new THREE.MeshBasicMaterial({
      map: this.mistTex,
      color: 0xc2d8ee,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.mistMesh = new THREE.InstancedMesh(mistGeo, this.mistMat, this.mistCount);
    this.mistMesh.frustumCulled = false;
    this.mistMesh.visible = false;
    this.mistData = new Float32Array(this.mistCount * 6);
    for (let i = 0; i < this.mistCount; i++) {
      this.mistData[i * 6 + 0] = (Math.random() - 0.5) * 58;
      this.mistData[i * 6 + 1] = 0.45 + Math.random() * 1.15;
      this.mistData[i * 6 + 2] = (Math.random() - 0.5) * 58;
      this.mistData[i * 6 + 3] = Math.random() * Math.PI * 2;
      this.mistData[i * 6 + 4] = 0.75 + Math.random() * 0.9;
      this.mistData[i * 6 + 5] = 2.2 + Math.random() * 2.8;
      this.mistMesh.setMatrixAt(i, this.zeroMat);
    }

    this.scene.add(this.rippleMesh, this.splashMesh, this.mistMesh);
  }

  update(
    dt: number,
    px: number,
    pz: number,
    baseY: number,
    vx: number,
    vz: number,
    rainIntensity: number,
    wetness: number,
    nightBlend: number,
    sampleSurfaceY: (x: number, z: number, fallbackY: number) => number,
    lowPerfMode = false
  ): void {
    const show = rainIntensity > 0.04;
    this.rippleMesh.visible = show;
    this.splashMesh.visible = show;
    this.mistMesh.visible = show && rainIntensity > 0.22;
    if (!show) {
      this.seeded = false;
      return;
    }

    const rBoost = Math.min(1, rainIntensity * 1.15);
    const wetBoost = Math.max(0.28, wetness);
    // Subtle natural cool-silver sheen under twilight/night headlights & neon (never glowing neon rings)
    const nightGlow = 1 + nightBlend * 0.35;
    this.rippleMat.opacity = Math.min(0.38, (0.14 + rBoost * 0.15) * wetBoost * nightGlow);
    this.splashMat.opacity = Math.min(0.36, (0.12 + rBoost * 0.15) * nightGlow);
    this.mistMat.opacity = Math.max(0, (rainIntensity - 0.22) * 0.22 * (1 - nightBlend * 0.20));

    // Bias spawn center ahead of the car so ripples dance vividly right inside the camera view
    const leadX = Math.max(-18, Math.min(18, vx * 0.48));
    const leadZ = Math.max(-18, Math.min(18, vz * 0.48));
    const spread = 24;

    if (!this.seeded) {
      this.seeded = true;
      for (let i = 0; i < this.rippleCount; i++) {
        const k = i * 7;
        const rx = px + leadX + (Math.random() - 0.5) * spread * 2;
        const rz = pz + leadZ + (Math.random() - 0.5) * spread * 2;
        const ry = sampleSurfaceY(rx, rz, baseY);
        const life = 0.36 + Math.random() * 0.32;
        this.rippleData[k + 0] = rx;
        this.rippleData[k + 1] = ry + 0.045;
        this.rippleData[k + 2] = rz;
        this.rippleData[k + 3] = Math.random() * life;
        this.rippleData[k + 4] = life;
        this.rippleData[k + 5] = 0.52 + Math.random() * 0.62;
        this.rippleData[k + 6] = Math.random() * Math.PI * 2;
      }
      for (let i = 0; i < this.splashCount; i++) {
        const k = i * 7;
        const sx = px + leadX + (Math.random() - 0.5) * spread * 1.6;
        const sz = pz + leadZ + (Math.random() - 0.5) * spread * 1.6;
        const sy = sampleSurfaceY(sx, sz, baseY);
        const life = 0.13 + Math.random() * 0.11;
        this.splashData[k + 0] = sx;
        this.splashData[k + 1] = sy + 0.02;
        this.splashData[k + 2] = sz;
        this.splashData[k + 3] = Math.random() * life;
        this.splashData[k + 4] = life;
        this.splashData[k + 5] = (0.72 + Math.random() * 0.65) * (0.75 + rBoost * 0.5);
        this.splashData[k + 6] = Math.random() * Math.PI * 2;
      }
    }

    const activeRip = lowPerfMode ? Math.floor(this.rippleCount * 0.55) : this.rippleCount;
    for (let i = 0; i < this.rippleCount; i++) {
      const k = i * 7;
      if (i >= activeRip) {
        this.rippleMesh.setMatrixAt(i, this.zeroMat);
        continue;
      }
      let age = this.rippleData[k + 3] + dt;
      const life = this.rippleData[k + 4];
      if (age >= life) {
        age = 0;
        const rx = px + leadX + (Math.random() - 0.5) * spread * 2;
        const rz = pz + leadZ + (Math.random() - 0.5) * spread * 2;
        const ry = sampleSurfaceY(rx, rz, baseY);
        this.rippleData[k + 0] = rx;
        this.rippleData[k + 1] = ry + 0.045;
        this.rippleData[k + 2] = rz;
        this.rippleData[k + 4] = 0.36 + Math.random() * 0.32;
        this.rippleData[k + 5] = 0.52 + Math.random() * 0.62;
        this.rippleData[k + 6] = Math.random() * Math.PI * 2;
      }
      this.rippleData[k + 3] = age;

      const t = age / this.rippleData[k + 4];
      // Ease-out expansion with subtle collapse at the tail so ripples vanish smoothly
      const expand = 0.16 + Math.sin(Math.min(1, t) * Math.PI * 0.5) * this.rippleData[k + 5];
      const fadeEnv = Math.sin(Math.min(1, t) * Math.PI);
      const scale = expand * (0.55 + fadeEnv * 0.55);

      this.dummy.position.set(this.rippleData[k + 0], this.rippleData[k + 1], this.rippleData[k + 2]);
      this.dummy.rotation.set(0, this.rippleData[k + 6], 0);
      this.dummy.scale.set(scale, 1, scale);
      this.dummy.updateMatrix();
      this.rippleMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.rippleMesh.instanceMatrix.needsUpdate = true;

    const activeSpl = lowPerfMode ? Math.floor(this.splashCount * 0.5) : this.splashCount;
    for (let i = 0; i < this.splashCount; i++) {
      const k = i * 7;
      if (i >= activeSpl) {
        this.splashMesh.setMatrixAt(i, this.zeroMat);
        continue;
      }
      let age = this.splashData[k + 3] + dt;
      const life = this.splashData[k + 4];
      if (age >= life) {
        age = 0;
        const sx = px + leadX + (Math.random() - 0.5) * spread * 1.6;
        const sz = pz + leadZ + (Math.random() - 0.5) * spread * 1.6;
        const sy = sampleSurfaceY(sx, sz, baseY);
        this.splashData[k + 0] = sx;
        this.splashData[k + 1] = sy + 0.02;
        this.splashData[k + 2] = sz;
        this.splashData[k + 4] = 0.13 + Math.random() * 0.11;
        this.splashData[k + 5] = (0.72 + Math.random() * 0.65) * (0.75 + rBoost * 0.5);
        this.splashData[k + 6] = Math.random() * Math.PI * 2;
      }
      this.splashData[k + 3] = age;

      const t = age / this.splashData[k + 4];
      const arcY = Math.sin(Math.min(1, t) * Math.PI);
      const baseS = this.splashData[k + 5];
      this.dummy.position.set(this.splashData[k + 0], this.splashData[k + 1], this.splashData[k + 2]);
      this.dummy.rotation.set(0, this.splashData[k + 6], 0);
      this.dummy.scale.set(baseS * (0.75 + t * 0.65), baseS * (0.25 + arcY * 1.05), baseS * (0.75 + t * 0.65));
      this.dummy.updateMatrix();
      this.splashMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.splashMesh.instanceMatrix.needsUpdate = true;

    if (this.mistMesh.visible) {
      for (let i = 0; i < this.mistCount; i++) {
        const k = i * 6;
        let ox = this.mistData[k + 0] + dt * this.mistData[k + 5];
        if (ox > 29) ox -= 58;
        this.mistData[k + 0] = ox;
        const oz = this.mistData[k + 2];
        const mx = px + ox;
        const mz = pz + oz;
        const my = baseY + this.mistData[k + 1];
        const ms = this.mistData[k + 4];
        this.dummy.position.set(mx, my, mz);
        this.dummy.rotation.set(0, this.mistData[k + 3], 0);
        this.dummy.scale.set(ms, 1, ms);
        this.dummy.updateMatrix();
        this.mistMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.mistMesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.scene.remove(this.rippleMesh, this.splashMesh, this.mistMesh);
    this.rippleMesh.geometry.dispose();
    this.rippleMat.dispose();
    this.rippleTex.dispose();
    this.splashMesh.geometry.dispose();
    this.splashMat.dispose();
    this.splashTex.dispose();
    this.mistMesh.geometry.dispose();
    this.mistMat.dispose();
    this.mistTex.dispose();
  }
}

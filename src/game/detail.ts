import * as THREE from 'three';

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
        vec3 sky = mix(vec3(0.008, 0.012, 0.026), vec3(0.012, 0.035, 0.105), pow(max(d.y, 0.0), 0.62));
        vec3 ground = mix(vec3(0.018, 0.021, 0.028), vec3(0.035, 0.042, 0.055), pow(max(-d.y, 0.0), 0.52));
        vec3 c = d.y > 0.0 ? sky : ground;
        float s = max(dot(d, normalize(vec3(0.5, 0.65, 0.35))), 0.0);
        c += vec3(0.32, 0.42, 0.68) * (pow(s, 420.0) * 0.32 + pow(s, 24.0) * 0.018);
        float band = smoothstep(0.58, 0.98, sin(d.x * 7.0 + d.z * 3.0) * sin(d.z * 9.0 - d.x * 2.0));
        c += vec3(0.018, 0.026, 0.045) * band * smoothstep(0.08, 0.3, d.y) * smoothstep(0.75, 0.4, d.y);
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

/** تنويع ناعم للأرض بدون تشويش بكسلي أو بريق متقطع. */
export function addGroundVariation(mat: THREE.MeshStandardMaterial, strength: number) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vGroundXZ;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 gWp = modelMatrix * vec4(transformed, 1.0);
        vGroundXZ = gWp.xz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vGroundXZ;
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
        {
          float broad = gNoise(vGroundXZ / 52.0) - 0.5;
          float patchy = gNoise(vGroundXZ / 9.5) - 0.5;
          float grain = gNoise(vGroundXZ * 0.55) - 0.5;
          float near = 1.0 - smoothstep(22.0, 80.0, gCamDist);
          diffuseColor.rgb *= 1.0 + (broad * 0.85 + patchy * 0.45 + grain * 0.35 * near) * ${strength.toFixed(3)};
          diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, 1.14);
        }`
      );
  };
  mat.customProgramCacheKey = () => `ground-var-clean-v5-${strength}`;
}

/** ملمس أسفلت نقي وواضح بإحداثيات العالم بدون تشويش. */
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

/** سلسلتا جبال بعيدتان للأفق، ولونهما يتبع لون الضباب ليلاً ونهاراً. */
export class HorizonRidge {
  private layers: { mesh: THREE.Mesh; tint: THREE.Color }[] = [];

  constructor(private scene: THREE.Scene) {
    const defs = [
      { r: 6400, base: 150, amp: 300, phase: 1.7, tint: new THREE.Color(0.86, 0.86, 0.9) },
      { r: 5700, base: 40, amp: 170, phase: 4.2, tint: new THREE.Color(0.76, 0.78, 0.84) },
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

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
        // Simulator-grade HDR daylight sky + crisp warm horizon + automotive studio contrast
        vec3 zenith = vec3(0.06, 0.25, 0.86);
        vec3 midSky = vec3(0.24, 0.54, 0.98);
        vec3 horizon = vec3(0.88, 0.91, 0.97);
        float up = max(d.y, 0.0);
        vec3 sky = mix(horizon, midSky, smoothstep(0.0, 0.22, up));
        sky = mix(sky, zenith, smoothstep(0.18, 0.84, up));

        // Ground asphalt bounce so lower doors & curves reflect rich road tone with natural depth
        vec3 gHorizon = vec3(0.52, 0.48, 0.42);
        vec3 gNadir = vec3(0.05, 0.06, 0.08);
        vec3 ground = mix(gHorizon, gNadir, pow(max(-d.y, 0.0), 0.46));
        vec3 c = d.y >= 0.0 ? sky : ground;

        // Crisp high-contrast cloud reflection ribbons gliding across hood, roof & fenders
        float band1 = smoothstep(0.36, 0.88, sin(d.x * 6.8 + d.z * 2.9) * sin(d.z * 8.4 - d.x * 2.3));
        float band2 = smoothstep(0.46, 0.92, cos(d.x * 11.4 - d.z * 5.2));
        float cloudMask = smoothstep(0.04, 0.24, d.y) * smoothstep(0.88, 0.28, d.y);
        c += vec3(0.76, 0.80, 0.88) * band1 * cloudMask;
        c += vec3(0.44, 0.48, 0.58) * band2 * smoothstep(0.10, 0.38, d.y) * smoothstep(0.84, 0.42, d.y);

        // Razor-sharp automotive horizon break line so clearcoat & chrome show sculpted bodywork creases
        float horizonBreak = exp(-abs(d.y + 0.018) * 44.0);
        c = mix(c, vec3(0.07, 0.09, 0.13), horizonBreak * 0.72);
        float chromeRim = exp(-abs(d.y - 0.012) * 58.0);
        c += vec3(1.18, 1.12, 1.02) * chromeRim * 0.64;

        // Dual HDR directional specular lobes: crisp warm sun + cool sky fill
        float sunDot = max(dot(d, normalize(vec3(0.48, 0.62, 0.36))), 0.0);
        c += vec3(7.4, 6.4, 5.1) * pow(sunDot, 640.0) + vec3(1.22, 1.00, 0.72) * pow(sunDot, 20.0);
        float fillDot = max(dot(d, normalize(vec3(-0.62, 0.42, -0.45))), 0.0);
        c += vec3(0.98, 1.22, 1.72) * pow(fillDot, 12.0);

        // Distant skyline silhouette + subtle glass window glints & coastal neon bounce for moving reflections
        float skyAng = atan(d.z, d.x);
        float skyCell = floor(skyAng * 18.0);
        float skyHash = fract(sin(skyCell * 91.7) * 43758.5453);
        float skyH = 0.026 + 0.105 * skyHash * skyHash;
        float inSkyline = step(0.0, d.y) * step(d.y, skyH);
        vec3 skylineCol = mix(vec3(0.08, 0.10, 0.15), vec3(0.26, 0.31, 0.40), fract(skyHash * 7.0));
        float winGlint = step(0.70, fract(skyAng * 92.0)) * step(0.54, fract(d.y * 150.0)) * inSkyline;
        skylineCol += vec3(1.38, 1.14, 0.78) * winGlint * 0.56;
        float cyanBounce = exp(-abs(d.z - 0.85) * 4.5) * exp(-abs(d.y - 0.03) * 18.0);
        float amberBounce = exp(-abs(d.z + 0.85) * 4.5) * exp(-abs(d.y - 0.03) * 18.0);
        c = mix(c, skylineCol, inSkyline * 0.94);
        c += vec3(0.18, 0.62, 0.88) * cyanBounce * 0.48 + vec3(0.95, 0.56, 0.24) * amberBounce * 0.42;

        // Elongated overhead softbox reflection strips for razor-sharp showroom highlight lines
        float strip1 = smoothstep(0.042, 0.012, abs(d.x - 0.18)) * smoothstep(0.40, 0.62, d.y) * smoothstep(0.99, 0.85, d.y);
        float strip2 = smoothstep(0.042, 0.012, abs(d.x + 0.36)) * smoothstep(0.40, 0.62, d.y) * smoothstep(0.99, 0.85, d.y);
        float strip3 = smoothstep(0.026, 0.007, abs(d.z - 0.46)) * smoothstep(0.20, 0.44, d.y) * smoothstep(0.78, 0.56, d.y);
        float sideRim = smoothstep(0.030, 0.009, abs(d.y - 0.21)) * (0.50 + 0.50 * abs(d.z));
        c += vec3(4.2, 4.35, 4.6) * strip1 + vec3(3.0, 3.15, 3.45) * strip2 + vec3(2.2, 2.35, 2.6) * strip3 + vec3(1.35, 1.42, 1.55) * sideRim;

        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(geo, mat));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(scene, 0.006).texture;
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

/** يحافظ على خامة الطريق الأصلية بدون طبقة حبيبات أو تشويش برمجي إضافي. */
export function addRoadGrain(mat: THREE.MeshStandardMaterial) {
  // Keep the source albedo/normal maps intact; avoid procedural grain shimmer on mobile.
  void mat;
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
        col.push(1.06, 1.05, 1.03, 0.78, 0.80, 0.88);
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

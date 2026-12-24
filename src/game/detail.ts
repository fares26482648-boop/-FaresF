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
        // Realistic linear HDR-range daylight sky + warm horizon + crisp studio reflection bands
        vec3 zenith = vec3(0.14, 0.34, 0.82);
        vec3 midSky = vec3(0.32, 0.56, 0.92);
        vec3 horizon = vec3(0.72, 0.80, 0.90);
        float up = max(d.y, 0.0);
        vec3 sky = mix(horizon, midSky, smoothstep(0.0, 0.28, up));
        sky = mix(sky, zenith, smoothstep(0.22, 0.88, up));

        // Ground asphalt/sand bounce so lower car doors & curves stay grounded with realistic contrast
        vec3 gHorizon = vec3(0.28, 0.26, 0.24);
        vec3 gNadir = vec3(0.07, 0.075, 0.085);
        vec3 ground = mix(gHorizon, gNadir, pow(max(-d.y, 0.0), 0.55));
        vec3 c = d.y >= 0.0 ? sky : ground;

        // Crisp high-contrast cloud & horizon skyline reflection ribbons gliding across bodywork
        float band1 = smoothstep(0.45, 0.92, sin(d.x * 6.5 + d.z * 2.8) * sin(d.z * 8.2 - d.x * 2.1));
        float band2 = smoothstep(0.55, 0.95, cos(d.x * 11.0 - d.z * 5.0));
        float cloudMask = smoothstep(0.06, 0.28, d.y) * smoothstep(0.82, 0.36, d.y);
        c += vec3(0.42, 0.46, 0.52) * band1 * cloudMask;
        c += vec3(0.24, 0.28, 0.34) * band2 * smoothstep(0.14, 0.42, d.y) * smoothstep(0.78, 0.48, d.y);

        // Subtle dark horizon break line so clearcoat & chrome show sharp automotive horizon contrast
        float horizonBreak = exp(-abs(d.y + 0.025) * 26.0);
        c = mix(c, vec3(0.16, 0.18, 0.22), horizonBreak * 0.45);

        // Dual directional specular lobes: primary warm sun + cool sky fill softbox
        float sunDot = max(dot(d, normalize(vec3(0.48, 0.62, 0.36))), 0.0);
        c += vec3(3.4, 3.05, 2.55) * pow(sunDot, 480.0) + vec3(0.62, 0.54, 0.42) * pow(sunDot, 22.0);
        float fillDot = max(dot(d, normalize(vec3(-0.62, 0.42, -0.45))), 0.0);
        c += vec3(0.55, 0.72, 1.05) * pow(fillDot, 16.0);

        // Distant skyline / tree line along the horizon, so bodywork and glass reflect real shapes
        float skyAng = atan(d.z, d.x);
        float skyCell = floor(skyAng * 14.0);
        float skyHash = fract(sin(skyCell * 91.7) * 43758.5453);
        float skyH = 0.03 + 0.075 * skyHash * skyHash;
        float inSkyline = step(0.0, d.y) * step(d.y, skyH);
        vec3 skylineCol = mix(vec3(0.20, 0.22, 0.26), vec3(0.36, 0.38, 0.42), fract(skyHash * 7.0));
        c = mix(c, skylineCol, inSkyline * 0.9);

        // Long overhead softbox strips: crisp, bright highlight lines along the roof, bonnet and shoulders
        float strip1 = smoothstep(0.05, 0.022, abs(d.x - 0.2)) * smoothstep(0.5, 0.66, d.y) * smoothstep(0.99, 0.9, d.y);
        float strip2 = smoothstep(0.05, 0.022, abs(d.x + 0.38)) * smoothstep(0.5, 0.66, d.y) * smoothstep(0.99, 0.9, d.y);
        c += vec3(2.4, 2.5, 2.7) * strip1 + vec3(1.7, 1.8, 2.0) * strip2;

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

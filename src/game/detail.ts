import * as THREE from 'three';

export type EnvTimeMode = 'day' | 'golden' | 'night';

function bakeOutdoorEnv(renderer: THREE.WebGLRenderer, mode: EnvTimeMode): THREE.Texture {
  const scene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(50, 64, 48);
  const modeId = mode === 'day' ? 0.0 : mode === 'golden' ? 1.0 : 2.0;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uMode: { value: modeId },
    },
    vertexShader: `varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vDir;
      uniform float uMode;
      void main() {
        vec3 d = normalize(vDir);
        float isGold = step(0.5, uMode) * step(uMode, 1.5);
        float isNight = step(1.5, uMode);
        float isDay = 1.0 - isGold - isNight;

        // Physically inspired HDR sky dome matched to Day, Golden Hour Sunset, and Night City Neon
        vec3 zenith = vec3(0.03, 0.28, 1.05) * isDay
          + vec3(0.09, 0.13, 0.48) * isGold
          + vec3(0.018, 0.042, 0.15) * isNight;
        vec3 midSky = vec3(0.16, 0.62, 1.18) * isDay
          + vec3(0.84, 0.36, 0.42) * isGold
          + vec3(0.055, 0.105, 0.29) * isNight;
        vec3 horizon = vec3(0.88, 0.96, 1.10) * isDay
          + vec3(2.15, 0.82, 0.24) * isGold
          + vec3(0.12, 0.20, 0.40) * isNight;
        float up = max(d.y, 0.0);
        vec3 sky = mix(horizon, midSky, smoothstep(0.0, 0.21, up));
        sky = mix(sky, zenith, smoothstep(0.17, 0.82, up));

        // Ground asphalt & city bounce so lower doors, bumpers & rims show grounded dark-to-warm curvature
        vec3 gHorizon = vec3(0.52, 0.49, 0.44) * isDay
          + vec3(0.64, 0.36, 0.22) * isGold
          + vec3(0.18, 0.16, 0.20) * isNight;
        vec3 gNadir = vec3(0.04, 0.05, 0.07) * isDay
          + vec3(0.06, 0.04, 0.04) * isGold
          + vec3(0.015, 0.02, 0.035) * isNight;
        vec3 ground = mix(gHorizon, gNadir, pow(max(-d.y, 0.0), 0.44));
        vec3 c = d.y >= 0.0 ? sky : ground;

        // Crisp high-contrast sculpted cloud reflection ribbons gliding across hood, roof & fenders
        float band1 = smoothstep(0.32, 0.86, sin(d.x * 6.8 + d.z * 2.9) * sin(d.z * 8.4 - d.x * 2.3));
        float band2 = smoothstep(0.42, 0.90, cos(d.x * 11.4 - d.z * 5.2));
        float cloudMask = smoothstep(0.04, 0.22, d.y) * smoothstep(0.88, 0.26, d.y);
        vec3 cloudCol1 = vec3(0.86, 0.90, 0.98) * isDay
          + vec3(1.55, 0.72, 0.42) * isGold
          + vec3(0.16, 0.24, 0.42) * isNight;
        vec3 cloudCol2 = vec3(0.50, 0.56, 0.68) * isDay
          + vec3(0.85, 0.42, 0.52) * isGold
          + vec3(0.10, 0.16, 0.28) * isNight;
        c += cloudCol1 * band1 * cloudMask;
        c += cloudCol2 * band2 * smoothstep(0.10, 0.36, d.y) * smoothstep(0.84, 0.40, d.y);

        // Razor-sharp automotive horizon break line so clearcoat & chrome carve sculpted body creases
        float horizonBreak = exp(-abs(d.y + 0.015) * 52.0);
        c = mix(c, vec3(0.03, 0.05, 0.09), horizonBreak * (0.82 * isDay + 0.76 * isGold + 0.86 * isNight));
        float chromeRim = exp(-abs(d.y - 0.010) * 66.0);
        vec3 rimTint = vec3(1.52, 1.44, 1.32) * isDay
          + vec3(2.85, 1.45, 0.68) * isGold
          + vec3(0.68, 1.05, 1.65) * isNight;
        c += rimTint * chromeRim * 0.78;

        // Dual HDR directional specular lobes: razor sun/moon disc + broad atmospheric corona + cool sky fill
        vec3 sunDir = normalize(
          vec3(0.48, 0.62, 0.36) * isDay
          + vec3(-0.76, 0.19, -0.58) * isGold
          + vec3(0.52, 0.56, -0.62) * isNight
        );
        float sunDot = max(dot(d, sunDir), 0.0);
        vec3 sunHot = vec3(11.8, 10.4, 8.4) * isDay
          + vec3(13.5, 6.2, 2.4) * isGold
          + vec3(4.6, 5.8, 8.0) * isNight;
        vec3 sunHalo = vec3(1.55, 1.28, 0.94) * isDay
          + vec3(2.95, 1.18, 0.45) * isGold
          + vec3(0.48, 0.72, 1.12) * isNight;
        c += sunHot * pow(sunDot, 840.0) + sunHalo * pow(sunDot, 16.0);

        float fillDot = max(dot(d, normalize(vec3(-0.62, 0.42, -0.45))), 0.0);
        vec3 fillTint = vec3(1.08, 1.32, 1.88) * isDay
          + vec3(0.68, 0.78, 1.55) * isGold
          + vec3(0.26, 0.44, 0.92) * isNight;
        c += fillTint * pow(fillDot, 12.0);

        // City skyline silhouette + glowing office windows & coastal neon bounce (vivid at night!)
        float skyAng = atan(d.z, d.x);
        float skyCell = floor(skyAng * 20.0);
        float skyHash = fract(sin(skyCell * 91.7) * 43758.5453);
        float skyH = 0.024 + 0.115 * skyHash * skyHash;
        float inSkyline = step(0.0, d.y) * step(d.y, skyH);
        vec3 skylineBase = mix(vec3(0.06, 0.08, 0.13), vec3(0.22, 0.28, 0.38), fract(skyHash * 7.0)) * (1.0 - isNight * 0.65);
        float winGlint = step(0.68, fract(skyAng * 96.0)) * step(0.52, fract(d.y * 165.0)) * inSkyline;
        float winWarm = fract(skyHash * 17.3);
        vec3 winCol = mix(vec3(1.55, 1.24, 0.80), vec3(0.55, 1.35, 1.85), step(0.62, winWarm));
        skylineBase += winCol * winGlint * (0.58 * isDay + 1.35 * isGold + 2.85 * isNight);
        float cyanBounce = exp(-abs(d.z - 0.85) * 4.2) * exp(-abs(d.y - 0.032) * 16.0);
        float amberBounce = exp(-abs(d.z + 0.85) * 4.2) * exp(-abs(d.y - 0.032) * 16.0);
        float magentaBounce = exp(-abs(d.x - 0.82) * 4.8) * exp(-abs(d.y - 0.028) * 18.0);
        c = mix(c, skylineBase, inSkyline * 0.94);
        c += vec3(0.18, 0.82, 1.38) * cyanBounce * (0.54 * isDay + 0.88 * isGold + 2.55 * isNight);
        c += vec3(1.38, 0.68, 0.20) * amberBounce * (0.50 * isDay + 1.35 * isGold + 2.25 * isNight);
        c += vec3(1.35, 0.20, 0.92) * magentaBounce * (0.12 * isDay + 0.38 * isGold + 1.65 * isNight);

        // Overhead streetlamp / automotive showroom softbox strips for razor-sharp body highlight lines
        float strip1 = smoothstep(0.044, 0.011, abs(d.x - 0.18)) * smoothstep(0.38, 0.60, d.y) * smoothstep(0.99, 0.84, d.y);
        float strip2 = smoothstep(0.044, 0.011, abs(d.x + 0.36)) * smoothstep(0.38, 0.60, d.y) * smoothstep(0.99, 0.84, d.y);
        float strip3 = smoothstep(0.028, 0.007, abs(d.z - 0.46)) * smoothstep(0.18, 0.42, d.y) * smoothstep(0.78, 0.54, d.y);
        float sideRim = smoothstep(0.032, 0.009, abs(d.y - 0.20)) * (0.50 + 0.50 * abs(d.z));
        vec3 stripCol1 = vec3(4.8, 4.95, 5.2) * isDay + vec3(5.6, 3.8, 2.5) * isGold + vec3(3.4, 3.7, 4.4) * isNight;
        vec3 stripCol2 = vec3(3.4, 3.6, 3.95) * isDay + vec3(2.8, 3.1, 4.2) * isGold + vec3(1.9, 2.6, 3.8) * isNight;
        vec3 stripCol3 = vec3(2.4, 2.6, 2.85) * isDay + vec3(3.2, 2.2, 1.5) * isGold + vec3(2.6, 1.8, 1.2) * isNight;
        vec3 sideCol = vec3(1.48, 1.56, 1.72) * isDay + vec3(2.15, 1.32, 0.92) * isGold + vec3(0.95, 1.28, 1.82) * isNight;
        c += stripCol1 * strip1 + stripCol2 * strip2 + stripCol3 * strip3 + sideCol * sideRim;

        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(geo, mat));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(scene, 0.005).texture;
  pmrem.dispose();
  geo.dispose();
  mat.dispose();
  return tex;
}

/** سماء وأرض وشمس نقية تنعكس بوضوح على دهان السيارات والزجاج (تُحسب مرة واحدة). */
export function createOutdoorEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  return bakeOutdoorEnv(renderer, 'day');
}

/** ثلاث بيئات HDR متناسقة (نهار / غروب ذهبي / ليل بنيون المدينة) لانعكاسات واقعية متغيرة مع الوقت. */
export function createTimeOfDayEnvironments(renderer: THREE.WebGLRenderer): Record<EnvTimeMode, THREE.Texture> {
  return {
    day: bakeOutdoorEnv(renderer, 'day'),
    golden: bakeOutdoorEnv(renderer, 'golden'),
    night: bakeOutdoorEnv(renderer, 'night'),
  };
}

/** تنويع ناعم للأرض مع عمق ضوئي وملمس صخور/رمال واقعي بدون تشويش بكسلي أو بريق متقطع. */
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
          float macro = gNoise(vGroundXZ / 165.0) - 0.5;
          float broad = gNoise(vGroundXZ / 52.0) - 0.5;
          float patchy = gNoise(vGroundXZ / 9.5) - 0.5;
          float grain = gNoise(vGroundXZ * 0.62) - 0.5;
          float ripple = sin(vGroundXZ.x * 0.42 + vGroundXZ.y * 0.18 + gNoise(vGroundXZ * 0.12) * 3.5) * 0.032;
          float near = 1.0 - smoothstep(20.0, 95.0, gCamDist);
          float vTerm = (macro * 0.55 + broad * 0.85 + patchy * 0.48 + (grain * 0.42 + ripple) * near) * ${strength.toFixed(3)};
          diffuseColor.rgb *= 1.0 + vTerm;
          // Warm sun-baked crests vs cooler shadowed troughs for richer photographic depth
          vec3 warmShift = vec3(1.06, 1.015, 0.95);
          vec3 coolShift = vec3(0.945, 0.985, 1.045);
          diffuseColor.rgb *= mix(coolShift, warmShift, clamp(0.5 + (broad + macro * 0.6) * 1.4, 0.0, 1.0));
          diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, 1.34);
        }`
      );
  };
  mat.customProgramCacheKey = () => `ground-var-clean-v7-${strength}`;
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

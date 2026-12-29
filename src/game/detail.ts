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

        // Physically calibrated HDR sky dome matched to Day, Golden Hour Sunset, and Night City Neon
        vec3 zenith = vec3(0.025, 0.24, 0.98) * isDay
          + vec3(0.075, 0.11, 0.44) * isGold
          + vec3(0.014, 0.036, 0.13) * isNight;
        vec3 midSky = vec3(0.15, 0.58, 1.24) * isDay
          + vec3(0.86, 0.34, 0.40) * isGold
          + vec3(0.052, 0.105, 0.30) * isNight;
        vec3 horizon = vec3(1.02, 1.08, 1.20) * isDay
          + vec3(2.35, 0.90, 0.26) * isGold
          + vec3(0.13, 0.22, 0.44) * isNight;
        float up = max(d.y, 0.0);
        vec3 sky = mix(horizon, midSky, smoothstep(0.0, 0.20, up));
        sky = mix(sky, zenith, smoothstep(0.16, 0.78, up));

        // Ground asphalt & warm road bounce so curved lower doors & bumpers show sculpted real-world weight
        vec3 gHorizon = vec3(0.46, 0.43, 0.39) * isDay
          + vec3(0.62, 0.34, 0.20) * isGold
          + vec3(0.15, 0.14, 0.19) * isNight;
        vec3 gNadir = vec3(0.025, 0.032, 0.048) * isDay
          + vec3(0.04, 0.028, 0.030) * isGold
          + vec3(0.01, 0.014, 0.028) * isNight;
        vec3 ground = mix(gHorizon, gNadir, pow(max(-d.y, 0.0), 0.40));
        vec3 c = d.y >= 0.0 ? sky : ground;

        // Smooth multi-octave sculpted cloud ribbons gliding cleanly across hoods, roofs & fenders
        float cWave1 = sin(d.x * 5.2 + d.z * 2.4) * cos(d.z * 6.1 - d.x * 1.9);
        float cWave2 = sin(d.x * 9.8 - d.z * 4.7 + cWave1 * 0.9) * 0.5 + 0.5;
        float band1 = smoothstep(0.22, 0.88, cWave1 * 0.5 + 0.5) * smoothstep(0.28, 0.90, cWave2);
        float band2 = smoothstep(0.44, 0.94, cos(d.x * 7.6 - d.z * 3.8 + d.y * 2.2) * 0.5 + 0.5);
        float cloudMask = smoothstep(0.05, 0.22, d.y) * smoothstep(0.90, 0.26, d.y);
        vec3 cloudCol1 = vec3(0.95, 0.98, 1.05) * isDay
          + vec3(1.70, 0.78, 0.44) * isGold
          + vec3(0.17, 0.26, 0.46) * isNight;
        vec3 cloudCol2 = vec3(0.42, 0.50, 0.64) * isDay
          + vec3(0.88, 0.40, 0.50) * isGold
          + vec3(0.09, 0.15, 0.28) * isNight;
        c += cloudCol1 * band1 * cloudMask * 0.82;
        c += cloudCol2 * band2 * smoothstep(0.10, 0.34, d.y) * smoothstep(0.84, 0.38, d.y) * 0.62;

        // Iconic automotive horizon break line: dark grounded lower band + bright sky lip carves every crease
        float horizonBreak = exp(-abs(d.y + 0.014) * 58.0);
        c = mix(c, vec3(0.018, 0.032, 0.062), horizonBreak * (0.88 * isDay + 0.82 * isGold + 0.90 * isNight));
        float chromeRim = exp(-abs(d.y - 0.012) * 70.0);
        vec3 rimTint = vec3(1.75, 1.66, 1.50) * isDay
          + vec3(3.10, 1.52, 0.70) * isGold
          + vec3(0.75, 1.15, 1.85) * isNight;
        c += rimTint * chromeRim * 0.86;

        // Dual HDR directional specular lobes: crisp sun/moon disc + broad corona + cool atmospheric sky fill
        vec3 sunDir = normalize(
          vec3(0.48, 0.62, 0.36) * isDay
          + vec3(-0.76, 0.19, -0.58) * isGold
          + vec3(0.52, 0.56, -0.62) * isNight
        );
        float sunDot = max(dot(d, sunDir), 0.0);
        vec3 sunHot = vec3(14.5, 12.8, 10.2) * isDay
          + vec3(15.5, 7.0, 2.6) * isGold
          + vec3(5.2, 6.6, 9.2) * isNight;
        vec3 sunHalo = vec3(1.72, 1.42, 1.04) * isDay
          + vec3(3.25, 1.32, 0.48) * isGold
          + vec3(0.52, 0.78, 1.24) * isNight;
        c += sunHot * pow(sunDot, 960.0) + sunHalo * pow(sunDot, 16.0);

        float fillDot = max(dot(d, normalize(vec3(-0.62, 0.44, -0.46))), 0.0);
        vec3 fillTint = vec3(1.16, 1.42, 2.02) * isDay
          + vec3(0.74, 0.82, 1.68) * isGold
          + vec3(0.28, 0.48, 1.02) * isNight;
        c += fillTint * pow(fillDot, 10.0);

        // Smooth anti-aliased urban skyline reflection & warm/cool neon bounce (zero jagged window sparkle)
        float skyAng = atan(d.z, d.x);
        float skyCell = floor(skyAng * 18.0);
        float skyHash = fract(sin(skyCell * 91.7) * 43758.5453);
        float skyH = 0.026 + 0.105 * skyHash * skyHash;
        float inSkyline = smoothstep(-0.008, 0.008, d.y) * smoothstep(skyH + 0.012, skyH - 0.008, d.y);
        vec3 skylineBase = mix(vec3(0.045, 0.062, 0.105), vec3(0.18, 0.24, 0.34), fract(skyHash * 7.0)) * (1.0 - isNight * 0.62);
        float winBand = smoothstep(0.45, 0.85, sin(skyAng * 72.0) * 0.5 + 0.5) * smoothstep(0.40, 0.85, sin(d.y * 145.0) * 0.5 + 0.5) * inSkyline;
        float winWarm = fract(skyHash * 17.3);
        vec3 winCol = mix(vec3(1.65, 1.28, 0.78), vec3(0.55, 1.38, 1.95), step(0.62, winWarm));
        skylineBase += winCol * winBand * (0.42 * isDay + 1.18 * isGold + 2.65 * isNight);
        float cyanBounce = exp(-abs(d.z - 0.85) * 4.0) * exp(-abs(d.y - 0.036) * 14.0);
        float amberBounce = exp(-abs(d.z + 0.85) * 4.0) * exp(-abs(d.y - 0.036) * 14.0);
        float magentaBounce = exp(-abs(d.x - 0.82) * 4.5) * exp(-abs(d.y - 0.030) * 16.0);
        c = mix(c, skylineBase, inSkyline * 0.88);
        c += vec3(0.20, 0.86, 1.48) * cyanBounce * (0.58 * isDay + 0.92 * isGold + 2.75 * isNight);
        c += vec3(1.48, 0.72, 0.22) * amberBounce * (0.54 * isDay + 1.45 * isGold + 2.40 * isNight);
        c += vec3(1.45, 0.22, 0.98) * magentaBounce * (0.14 * isDay + 0.42 * isGold + 1.78 * isNight);

        // Long smooth studio/sky softbox light strips for unmistakable showroom automotive paint lines
        float strip1 = smoothstep(0.052, 0.012, abs(d.x - 0.20)) * smoothstep(0.32, 0.56, d.y) * smoothstep(0.99, 0.80, d.y);
        float strip2 = smoothstep(0.050, 0.012, abs(d.x + 0.36)) * smoothstep(0.32, 0.56, d.y) * smoothstep(0.99, 0.80, d.y);
        float strip3 = smoothstep(0.034, 0.008, abs(d.z - 0.48)) * smoothstep(0.16, 0.40, d.y) * smoothstep(0.78, 0.50, d.y);
        float sideRim = smoothstep(0.036, 0.008, abs(d.y - 0.18)) * (0.48 + 0.52 * abs(d.z));
        vec3 stripCol1 = vec3(5.6, 5.8, 6.1) * isDay + vec3(6.2, 4.1, 2.6) * isGold + vec3(3.8, 4.1, 4.9) * isNight;
        vec3 stripCol2 = vec3(3.8, 4.1, 4.5) * isDay + vec3(3.1, 3.4, 4.6) * isGold + vec3(2.2, 3.0, 4.3) * isNight;
        vec3 stripCol3 = vec3(2.8, 3.0, 3.3) * isDay + vec3(3.6, 2.4, 1.6) * isGold + vec3(2.9, 2.0, 1.3) * isNight;
        vec3 sideCol = vec3(1.68, 1.78, 1.96) * isDay + vec3(2.38, 1.44, 0.96) * isGold + vec3(1.08, 1.44, 2.05) * isNight;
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

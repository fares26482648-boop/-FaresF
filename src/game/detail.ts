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
        vec3 zenith = vec3(0.028, 0.14, 0.48) * isDay
          + vec3(0.045, 0.068, 0.24) * isGold
          + vec3(0.008, 0.020, 0.072) * isNight;
        vec3 midSky = vec3(0.12, 0.34, 0.68) * isDay
          + vec3(0.46, 0.20, 0.24) * isGold
          + vec3(0.028, 0.062, 0.165) * isNight;
        vec3 horizon = vec3(0.56, 0.60, 0.66) * isDay
          + vec3(0.88, 0.42, 0.18) * isGold
          + vec3(0.085, 0.135, 0.26) * isNight;
        float up = max(d.y, 0.0);
        vec3 sky = mix(horizon, midSky, smoothstep(0.0, 0.24, up));
        sky = mix(sky, zenith, smoothstep(0.20, 0.84, up));

        // Ground asphalt & warm road bounce so curved lower doors & bumpers show sculpted real-world weight
        vec3 gHorizon = vec3(0.18, 0.17, 0.16) * isDay
          + vec3(0.24, 0.15, 0.11) * isGold
          + vec3(0.06, 0.07, 0.10) * isNight;
        vec3 gMid = vec3(0.06, 0.065, 0.075) * isDay
          + vec3(0.07, 0.05, 0.048) * isGold
          + vec3(0.02, 0.026, 0.042) * isNight;
        vec3 gNadir = vec3(0.015, 0.018, 0.025) * isDay
          + vec3(0.018, 0.014, 0.015) * isGold
          + vec3(0.006, 0.008, 0.016) * isNight;
        float dn = max(-d.y, 0.0);
        vec3 ground = mix(gHorizon, gMid, smoothstep(0.0, 0.18, dn));
        ground = mix(ground, gNadir, smoothstep(0.16, 0.72, dn));
        // Subtle asphalt specular bounce line right below the horizon
        float roadBounce = exp(-pow((dn - 0.045) * 14.0, 2.0));
        ground += (vec3(0.09, 0.10, 0.12) * isDay + vec3(0.16, 0.09, 0.05) * isGold + vec3(0.035, 0.06, 0.12) * isNight) * roadBounce;
        vec3 c = d.y >= 0.0 ? sky : ground;

        // Soft multi-octave cloud ribbons gliding subtly across hoods, roofs & fenders
        float cWave1 = sin(d.x * 4.8 + d.z * 2.2) * cos(d.z * 5.8 - d.x * 1.8);
        float cWave2 = sin(d.x * 9.2 - d.z * 4.4 + cWave1 * 0.85) * 0.5 + 0.5;
        float band1 = smoothstep(0.28, 0.88, cWave1 * 0.5 + 0.5) * smoothstep(0.32, 0.90, cWave2);
        float band2 = smoothstep(0.48, 0.95, cos(d.x * 7.2 - d.z * 3.6 + d.y * 2.0) * 0.5 + 0.5);
        float cloudMask = smoothstep(0.06, 0.24, d.y) * smoothstep(0.92, 0.28, d.y);
        vec3 cloudCol1 = vec3(0.56, 0.58, 0.62) * isDay
          + vec3(0.76, 0.42, 0.24) * isGold
          + vec3(0.10, 0.15, 0.26) * isNight;
        vec3 cloudCol2 = vec3(0.24, 0.28, 0.36) * isDay
          + vec3(0.40, 0.20, 0.24) * isGold
          + vec3(0.06, 0.09, 0.16) * isNight;
        c += cloudCol1 * band1 * cloudMask * 0.42;
        c += cloudCol2 * band2 * smoothstep(0.10, 0.36, d.y) * smoothstep(0.86, 0.38, d.y) * 0.28;

        // Subtle automotive horizon break line: dark lower band + calm sky lip carves body creases without glare
        float horizonDark = exp(-pow((d.y + 0.012) * 52.0, 2.0));
        c = mix(c, vec3(0.012, 0.018, 0.030), horizonDark * (0.85 * isDay + 0.82 * isGold + 0.88 * isNight));
        float chromeRim = exp(-pow((d.y - 0.015) * 60.0, 2.0));
        vec3 rimTint = vec3(0.68, 0.66, 0.62) * isDay
          + vec3(1.05, 0.56, 0.28) * isGold
          + vec3(0.34, 0.50, 0.82) * isNight;
        c += rimTint * chromeRim * 0.55;

        // Realistic directional sun/moon glint + restrained corona (zero white wash across panels)
        vec3 sunDir = normalize(
          vec3(0.48, 0.56, 0.36) * isDay
          + vec3(-0.76, 0.19, -0.58) * isGold
          + vec3(0.52, 0.54, -0.62) * isNight
        );
        float sunDot = max(dot(d, sunDir), 0.0);
        vec3 sunHot = vec3(4.2, 3.85, 3.25) * isDay
          + vec3(4.8, 2.35, 0.95) * isGold
          + vec3(1.85, 2.4, 3.3) * isNight;
        vec3 sunHalo = vec3(0.72, 0.62, 0.48) * isDay
          + vec3(1.05, 0.48, 0.20) * isGold
          + vec3(0.24, 0.34, 0.54) * isNight;
        c += sunHot * pow(sunDot, 1200.0) + sunHalo * pow(sunDot, 22.0);

        // Gentle opposing skylight fill for natural warm-vs-cool panel separation
        float fillDot = max(dot(d, normalize(vec3(-0.62, 0.44, -0.44))), 0.0);
        vec3 fillTint = vec3(0.36, 0.46, 0.64) * isDay
          + vec3(0.28, 0.34, 0.62) * isGold
          + vec3(0.16, 0.26, 0.52) * isNight;
        c += fillTint * pow(fillDot, 9.0);

        // Subtle overhead sky gradient on roofs & hoods
        float zenithSoft = smoothstep(0.42, 0.96, d.y);
        c += (vec3(0.14, 0.22, 0.38) * isDay + vec3(0.14, 0.12, 0.26) * isGold + vec3(0.04, 0.07, 0.14) * isNight) * zenithSoft;

        // Smooth anti-aliased urban skyline reflection & calm warm/cool neon bounce
        float skyAng = atan(d.z, d.x);
        float skyCell = floor(skyAng * 20.0);
        float skyHash = fract(sin(skyCell * 91.7) * 43758.5453);
        float skyH = 0.022 + 0.098 * skyHash * skyHash;
        float inSkyline = smoothstep(-0.008, 0.006, d.y) * smoothstep(skyH + 0.012, skyH - 0.008, d.y);
        vec3 skylineBase = mix(vec3(0.024, 0.036, 0.064), vec3(0.09, 0.13, 0.19), fract(skyHash * 7.0)) * (1.0 - isNight * 0.58);
        float winBand = smoothstep(0.45, 0.85, sin(skyAng * 80.0) * 0.5 + 0.5) * smoothstep(0.42, 0.86, sin(d.y * 155.0) * 0.5 + 0.5) * inSkyline;
        float winWarm = fract(skyHash * 17.3);
        vec3 winCol = mix(vec3(0.85, 0.66, 0.40), vec3(0.32, 0.72, 1.05), step(0.62, winWarm));
        skylineBase += winCol * winBand * (0.16 * isDay + 0.45 * isGold + 0.95 * isNight);
        float cyanBounce = exp(-abs(d.z - 0.85) * 4.2) * exp(-abs(d.y - 0.038) * 14.0);
        float amberBounce = exp(-abs(d.z + 0.85) * 4.2) * exp(-abs(d.y - 0.038) * 14.0);
        float magentaBounce = exp(-abs(d.x - 0.82) * 4.6) * exp(-abs(d.y - 0.032) * 16.0);
        c = mix(c, skylineBase, inSkyline * 0.82);
        c += vec3(0.10, 0.44, 0.76) * cyanBounce * (0.10 * isDay + 0.28 * isGold + 0.92 * isNight);
        c += vec3(0.76, 0.38, 0.12) * amberBounce * (0.10 * isDay + 0.46 * isGold + 0.82 * isNight);
        c += vec3(0.70, 0.14, 0.50) * magentaBounce * (0.04 * isDay + 0.16 * isGold + 0.62 * isNight);

        // Restrained sky highlight ribbons (prevents white plastic streaks on outdoor paintwork)
        float arc1 = smoothstep(0.12, 0.016, abs(d.x - 0.22)) * smoothstep(0.30, 0.54, d.y) * smoothstep(0.98, 0.76, d.y);
        float arc2 = smoothstep(0.12, 0.016, abs(d.x + 0.34)) * smoothstep(0.28, 0.52, d.y) * smoothstep(0.98, 0.76, d.y);
        float sideBand = smoothstep(0.050, 0.010, abs(d.y - 0.165)) * (0.45 + 0.55 * abs(d.z));
        float lowRim = smoothstep(0.036, 0.008, abs(d.y + 0.115)) * (0.38 + 0.62 * abs(d.x));
        vec3 arcCol1 = vec3(0.72, 0.78, 0.88) * isDay + vec3(0.88, 0.60, 0.40) * isGold + vec3(0.62, 0.74, 0.95) * isNight;
        vec3 arcCol2 = vec3(0.50, 0.58, 0.70) * isDay + vec3(0.48, 0.56, 0.80) * isGold + vec3(0.42, 0.58, 0.86) * isNight;
        vec3 sideCol = vec3(0.42, 0.48, 0.56) * isDay + vec3(0.58, 0.38, 0.26) * isGold + vec3(0.30, 0.42, 0.60) * isNight;
        vec3 lowCol = vec3(0.20, 0.23, 0.28) * isDay + vec3(0.28, 0.18, 0.14) * isGold + vec3(0.14, 0.22, 0.36) * isNight;
        c += arcCol1 * arc1 + arcCol2 * arc2 + sideCol * sideBand + lowCol * lowRim;

        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(geo, mat));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(scene, 0.002).texture;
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
          diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, 1.04);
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

/** ثلاث سلاسل جبال متدرجة في العمق للأفق، تتبع لون الضباب وإضاءة الشمس ليلاً ونهاراً. */
export class HorizonRidge {
  private layers: { mesh: THREE.Mesh; tint: THREE.Color; baseOpacity: number }[] = [];
  private tmpColor = new THREE.Color();
  private warmTint = new THREE.Color(1.18, 0.96, 0.78);

  constructor(private scene: THREE.Scene) {
    const defs = [
      { r: 7400, base: 195, amp: 390, phase: 0.9, tint: new THREE.Color(0.95, 0.96, 1.02), opacity: 0.72, topMul: 0.92, botMul: 1.05 },
      { r: 6200, base: 115, amp: 270, phase: 2.3, tint: new THREE.Color(0.80, 0.84, 0.94), opacity: 0.88, topMul: 0.76, botMul: 1.02 },
      { r: 5150, base: 30, amp: 145, phase: 4.5, tint: new THREE.Color(0.62, 0.67, 0.78), opacity: 0.96, topMul: 0.62, botMul: 0.96 },
    ];
    for (const d of defs) {
      const segs = 360;
      const pos: number[] = [];
      const col: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const n =
          Math.abs(Math.sin(a * 5 + d.phase)) * 0.42 +
          Math.abs(Math.sin(a * 13 + d.phase * 2.7)) * 0.28 +
          Math.abs(Math.sin(a * 29 + d.phase * 4.1)) * 0.14 +
          Math.abs(Math.sin(a * 57 + d.phase * 6.3)) * 0.06 +
          Math.max(0, Math.sin(a * 3 + d.phase)) * 0.30;
        const x = Math.cos(a) * d.r;
        const z = Math.sin(a) * d.r;
        pos.push(x, -35, z, x, d.base + d.amp * n, z);
        col.push(d.botMul, d.botMul, d.botMul * 1.02, d.topMul, d.topMul * 1.02, d.topMul * 1.08);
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
        new THREE.MeshBasicMaterial({
          vertexColors: true,
          fog: false,
          side: THREE.DoubleSide,
          toneMapped: true,
          transparent: d.opacity < 0.99,
          opacity: d.opacity,
          depthWrite: d.opacity > 0.9,
        })
      );
      mesh.frustumCulled = false;
      mesh.renderOrder = -1;
      scene.add(mesh);
      this.layers.push({ mesh, tint: d.tint, baseOpacity: d.opacity });
    }
  }

  update(px: number, pz: number, sunDir?: THREE.Vector3) {
    const fog = this.scene.fog;
    // The ridges ignore scene fog, so they have to be hidden when fog closes in.
    const thickFog = fog instanceof THREE.Fog && fog.far < 900;
    const lowSun = sunDir ? Math.max(0, 1 - Math.abs(sunDir.y - 0.18) / 0.36) : 0;
    for (let i = 0; i < this.layers.length; i++) {
      const { mesh, tint } = this.layers[i];
      mesh.position.set(px, 0, pz);
      mesh.visible = !thickFog;
      const mat = mesh.material as THREE.MeshBasicMaterial;
      if (fog) {
        this.tmpColor.copy(fog.color).multiply(tint);
        if (lowSun > 0.02) {
          // Distant mountain silhouettes pick up gentle warm atmospheric glow near sunrise/sunset
          this.tmpColor.lerp(this.warmTint, lowSun * (i === 0 ? 0.20 : i === 1 ? 0.12 : 0.05));
        }
        mat.color.copy(this.tmpColor);
      }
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

import * as THREE from 'three';

interface SkyKeyframe {
  phase: number;
  zenith: THREE.Color;
  mid: THREE.Color;
  horizon: THREE.Color;
  groundFade: THREE.Color;
  sunCore: THREE.Color;
  sunGlow: THREE.Color;
  cirrusLit: THREE.Color;
  cirrusShade: THREE.Color;
  cloudTop: THREE.Color;
  cloudMid: THREE.Color;
  cloudBase: THREE.Color;
  cloudRim: THREE.Color;
  fogColor: THREE.Color;
  starVisibility: number;
  moonMode: number;
  sunDir: THREE.Vector3;
}

const KEYFRAMES: SkyKeyframe[] = [
  {
    phase: 0.0, // Midnight (00:00) — deep realistic nocturnal sky
    zenith: new THREE.Color(0x01040b),
    mid: new THREE.Color(0x040b1b),
    horizon: new THREE.Color(0x0a162c),
    groundFade: new THREE.Color(0x050912),
    sunCore: new THREE.Color(0xf4f8ff),
    sunGlow: new THREE.Color(0x5288d6),
    cirrusLit: new THREE.Color(0x6390c4),
    cirrusShade: new THREE.Color(0x0e1a30),
    cloudTop: new THREE.Color(0x5882b8),
    cloudMid: new THREE.Color(0x1a2d4d),
    cloudBase: new THREE.Color(0x050a14),
    cloudRim: new THREE.Color(0xaecff5),
    fogColor: new THREE.Color(0x070f1e),
    starVisibility: 1.0,
    moonMode: 1.0,
    sunDir: new THREE.Vector3(210, 210, -220).normalize(),
  },
  {
    phase: 0.21, // Pre-dawn Indigo (05:02)
    zenith: new THREE.Color(0x050d24),
    mid: new THREE.Color(0x152246),
    horizon: new THREE.Color(0x3a375c),
    groundFade: new THREE.Color(0x191a2e),
    sunCore: new THREE.Color(0xffdfc0),
    sunGlow: new THREE.Color(0xb6758e),
    cirrusLit: new THREE.Color(0xc996a8),
    cirrusShade: new THREE.Color(0x272d4d),
    cloudTop: new THREE.Color(0xdba8b8),
    cloudMid: new THREE.Color(0x453e63),
    cloudBase: new THREE.Color(0x111528),
    cloudRim: new THREE.Color(0xf6b58f),
    fogColor: new THREE.Color(0x282742),
    starVisibility: 0.65,
    moonMode: 0.6,
    sunDir: new THREE.Vector3(310, 42, -165).normalize(),
  },
  {
    phase: 0.268, // Sunrise Amber-Peach (06:26)
    zenith: new THREE.Color(0x0c42bf),
    mid: new THREE.Color(0x417de8),
    horizon: new THREE.Color(0xff943d),
    groundFade: new THREE.Color(0xf7a05a),
    sunCore: new THREE.Color(0xfffaf0),
    sunGlow: new THREE.Color(0xff8e24),
    cirrusLit: new THREE.Color(0xffedd0),
    cirrusShade: new THREE.Color(0x8860b8),
    cloudTop: new THREE.Color(0xfff5dc),
    cloudMid: new THREE.Color(0xf57a82),
    cloudBase: new THREE.Color(0x443568),
    cloudRim: new THREE.Color(0xffc64d),
    fogColor: new THREE.Color(0xf0ad76),
    starVisibility: 0.05,
    moonMode: 0.0,
    sunDir: new THREE.Vector3(320, 74, -175).normalize(),
  },
  {
    phase: 0.37, // Morning Crisp Blue (08:53)
    zenith: new THREE.Color(0x0052e8),
    mid: new THREE.Color(0x168dff),
    horizon: new THREE.Color(0x9ee0ff),
    groundFade: new THREE.Color(0xc2ebff),
    sunCore: new THREE.Color(0xffffff),
    sunGlow: new THREE.Color(0xfff0be),
    cirrusLit: new THREE.Color(0xffffff),
    cirrusShade: new THREE.Color(0x6eb3f2),
    cloudTop: new THREE.Color(0xffffff),
    cloudMid: new THREE.Color(0xf4faff),
    cloudBase: new THREE.Color(0x88acd4),
    cloudRim: new THREE.Color(0xffffff),
    fogColor: new THREE.Color(0x8cc2eb),
    starVisibility: 0.0,
    moonMode: 0.0,
    sunDir: new THREE.Vector3(240, 265, -185).normalize(),
  },
  {
    phase: 0.50, // High Noon (12:00)
    zenith: new THREE.Color(0x004ce2),
    mid: new THREE.Color(0x1086ff),
    horizon: new THREE.Color(0x9cdbff),
    groundFade: new THREE.Color(0xbee8ff),
    sunCore: new THREE.Color(0xffffff),
    sunGlow: new THREE.Color(0xfff6d8),
    cirrusLit: new THREE.Color(0xffffff),
    cirrusShade: new THREE.Color(0x6daef0),
    cloudTop: new THREE.Color(0xffffff),
    cloudMid: new THREE.Color(0xf5faff),
    cloudBase: new THREE.Color(0x86aad2),
    cloudRim: new THREE.Color(0xffffff),
    fogColor: new THREE.Color(0x88c0e8),
    starVisibility: 0.0,
    moonMode: 0.0,
    sunDir: new THREE.Vector3(60, 420, -170).normalize(),
  },
  {
    phase: 0.65, // Golden Afternoon (15:36)
    zenith: new THREE.Color(0x0446dc),
    mid: new THREE.Color(0x1e86f8),
    horizon: new THREE.Color(0xb4dfff),
    groundFade: new THREE.Color(0xbbe0f8),
    sunCore: new THREE.Color(0xffffff),
    sunGlow: new THREE.Color(0xffd27a),
    cirrusLit: new THREE.Color(0xffffff),
    cirrusShade: new THREE.Color(0x82b4ec),
    cloudTop: new THREE.Color(0xffffff),
    cloudMid: new THREE.Color(0xeaf3ff),
    cloudBase: new THREE.Color(0x7d9ec8),
    cloudRim: new THREE.Color(0xffe5a8),
    fogColor: new THREE.Color(0x92bce2),
    starVisibility: 0.0,
    moonMode: 0.0,
    sunDir: new THREE.Vector3(-220, 255, -205).normalize(),
  },
  {
    phase: 0.745, // Sunset Golden Hour (17:53)
    zenith: new THREE.Color(0x0c2e82),
    mid: new THREE.Color(0x3b58c2),
    horizon: new THREE.Color(0xff802c),
    groundFade: new THREE.Color(0xf09152),
    sunCore: new THREE.Color(0xfffbe6),
    sunGlow: new THREE.Color(0xff7d14),
    cirrusLit: new THREE.Color(0xffe8b8),
    cirrusShade: new THREE.Color(0x8055ac),
    cloudTop: new THREE.Color(0xfff2cc),
    cloudMid: new THREE.Color(0xec5f72),
    cloudBase: new THREE.Color(0x372c5e),
    cloudRim: new THREE.Color(0xffb83c),
    fogColor: new THREE.Color(0xf0a162),
    starVisibility: 0.14,
    moonMode: 0.0,
    sunDir: new THREE.Vector3(-315, 72, -215).normalize(),
  },
  {
    phase: 0.815, // Twilight Dusk (19:34)
    zenith: new THREE.Color(0x040a1a),
    mid: new THREE.Color(0x101c3d),
    horizon: new THREE.Color(0x3b2c4e),
    groundFade: new THREE.Color(0x141629),
    sunCore: new THREE.Color(0xeef5ff),
    sunGlow: new THREE.Color(0x7c6ea8),
    cirrusLit: new THREE.Color(0x968eb8),
    cirrusShade: new THREE.Color(0x1e2745),
    cloudTop: new THREE.Color(0x8899c2),
    cloudMid: new THREE.Color(0x313657),
    cloudBase: new THREE.Color(0x0c1121),
    cloudRim: new THREE.Color(0xbba6cf),
    fogColor: new THREE.Color(0x191c33),
    starVisibility: 0.78,
    moonMode: 0.7,
    sunDir: new THREE.Vector3(240, 145, -240).normalize(),
  },
  {
    phase: 0.885, // Nightfall (21:14)
    zenith: new THREE.Color(0x01040b),
    mid: new THREE.Color(0x050d20),
    horizon: new THREE.Color(0x0b1932),
    groundFade: new THREE.Color(0x060b16),
    sunCore: new THREE.Color(0xf2f8ff),
    sunGlow: new THREE.Color(0x578cd6),
    cirrusLit: new THREE.Color(0x6d99cc),
    cirrusShade: new THREE.Color(0x101d34),
    cloudTop: new THREE.Color(0x628bc2),
    cloudMid: new THREE.Color(0x1e3254),
    cloudBase: new THREE.Color(0x060b16),
    cloudRim: new THREE.Color(0xb8d4f5),
    fogColor: new THREE.Color(0x081020),
    starVisibility: 1.0,
    moonMode: 1.0,
    sunDir: new THREE.Vector3(240, 185, -245).normalize(),
  },
  {
    phase: 1.0, // Midnight wrap (24:00)
    zenith: new THREE.Color(0x01040b),
    mid: new THREE.Color(0x040b1b),
    horizon: new THREE.Color(0x0a162c),
    groundFade: new THREE.Color(0x050912),
    sunCore: new THREE.Color(0xf4f8ff),
    sunGlow: new THREE.Color(0x5288d6),
    cirrusLit: new THREE.Color(0x6390c4),
    cirrusShade: new THREE.Color(0x0e1a30),
    cloudTop: new THREE.Color(0x5882b8),
    cloudMid: new THREE.Color(0x1a2d4d),
    cloudBase: new THREE.Color(0x050a14),
    cloudRim: new THREE.Color(0xaecff5),
    fogColor: new THREE.Color(0x070f1e),
    starVisibility: 1.0,
    moonMode: 1.0,
    sunDir: new THREE.Vector3(210, 210, -220).normalize(),
  },
];

export interface DayCycleState {
  phase: number;
  nightBlend: number;
  goldenBlend: number;
  moonMode: number;
  sunDir: THREE.Vector3;
  fogColor: THREE.Color;
}

const SKY_DOME_VERT = `
  varying vec3 vLocalDir;
  varying vec3 vWorldPos;
  void main() {
    vLocalDir = normalize(position);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vec4 clipPos = projectionMatrix * viewMatrix * wp;
    // Clamp inside clip far plane so tightened mobile camera far planes never clip the sky dome.
    clipPos.z = clipPos.w * 0.999;
    gl_Position = clipPos;
  }
`;

const SKY_DOME_FRAG = `
  uniform float uTime;
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uGroundFade;
  uniform vec3 uSunDir;
  uniform vec3 uSunCore;
  uniform vec3 uSunGlow;
  uniform vec3 uCirrusLit;
  uniform vec3 uCirrusShade;
  uniform float uStarVis;
  uniform float uMoonMode;
  uniform float uGolden;
  uniform sampler2D uPhoto;
  uniform float uPhotoMix;
  uniform float uRainOvercast;
  uniform float uSandHaze;

  varying vec3 vLocalDir;
  varying vec3 vWorldPos;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float hash31(vec3 p) {
    p = fract(p * vec3(443.897, 441.423, 437.195));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbmCirrus(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 4; i++) {
      v += a * noise2(p);
      p = rot * p * 2.07 + vec2(13.1, 7.7);
      a *= 0.5;
    }
    return v;
  }

  vec3 starLayer(vec3 dir, float scale, float threshold) {
    vec3 p = dir * scale;
    vec3 cell = floor(p);
    vec3 f = fract(p) - 0.5;
    float rnd = hash31(cell);
    if (rnd < threshold) return vec3(0.0);

    vec3 jitter = vec3(
      hash31(cell + 1.3),
      hash31(cell + 2.7),
      hash31(cell + 4.1)
    ) - 0.5;
    float d = length(f - jitter * 0.52);
    float twinkle = 0.68 + 0.32 * sin(uTime * (1.8 + rnd * 3.6) + rnd * 62.8);
    float core = smoothstep(0.24, 0.02, d) * twinkle;
    float tint = hash31(cell + 9.2);
    vec3 starCol = mix(vec3(1.0, 0.86, 0.72), vec3(0.76, 0.89, 1.0), tint);
    return starCol * core * smoothstep(threshold, 1.0, rnd);
  }

  void main() {
    vec3 dir = normalize(vLocalDir);
    float y = clamp(dir.y, -1.0, 1.0);
    float h = max(y, 0.0);

    // Multi-band Rayleigh / Mie sky dome gradient
    vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h));
    sky = mix(sky, uZenith, smoothstep(0.18, 0.88, h));
    if (y < 0.0) {
      sky = mix(uHorizon, uGroundFade, smoothstep(0.0, -0.25, y));
    }

    float sunDot = max(dot(dir, uSunDir), 0.0);

    // Physically inspired Rayleigh / Mie atmospheric scatter band around sun & horizon for real depth
    float horizonGlow = pow(1.0 - h, 3.6) * 0.56;
    float aerialVeil = exp(-pow(h * 7.2, 2.0)) * 0.24;
    float mieForward = pow(sunDot, 4.4) * (0.38 + 0.62 * (1.0 - h));
    float mieBelt = exp(-pow(h * 3.8, 2.0)) * (0.18 + 0.48 * pow(sunDot, 2.6));
    sky = mix(sky, mix(uHorizon, uSunGlow, 0.25 * (1.0 - uMoonMode)), aerialVeil);
    sky += uSunGlow * (horizonGlow * mix(0.62, 0.18, uMoonMode) + (mieForward + mieBelt) * mix(0.52, 0.10, uMoonMode));

    // Night Sky: Procedural Milky Way ribbon & multi-scale twinkling stars
    if (uStarVis > 0.01 && y > 0.01) {
      float starMask = smoothstep(0.02, 0.34, y) * uStarVis;
      float mwPlane = abs(dir.x * 0.42 + dir.y * 0.55 - dir.z * 0.72);
      float mwBand = exp(-mwPlane * mwPlane * 13.0);
      float mwCloud = fbmCirrus(dir.xz * 3.8 + dir.y * 2.2);
      vec3 milkyWay = mix(vec3(0.09, 0.16, 0.30), vec3(0.26, 0.32, 0.56), mwCloud);
      sky += milkyWay * mwBand * smoothstep(0.32, 0.82, mwCloud) * starMask * 0.68;

      sky += starLayer(dir, 95.0, 0.908) * starMask * 1.55;
      sky += starLayer(dir, 175.0, 0.942) * starMask * 1.05;
    }

    // Base sky dome with user's photographed sky seamlessly mirrored 360° and drifting gently over time
    float photoCloudMask = 0.0;
    if (uPhotoMix > 0.001) {
      float az = atan(dir.z, dir.x) / 6.2831853 + 0.5;
      float cloudDrift = uTime * 0.0045;
      float elevV = clamp(asin(clamp(y, -1.0, 1.0)) / 1.5707963, 0.004, 0.996);
      vec2 photoUv = vec2(az * 2.0 + cloudDrift, elevV);
      vec3 cloudSky = linearToOutputTexel(texture2D(uPhoto, photoUv)).rgb;

      // Mirror-fold photo U into [0..1] to smoothly remove the static baked-in sun & lens flare
      // so the real moving sun (uSunDir) is the only sun in the sky.
      float uMod = mod(photoUv.x, 2.0);
      float rawU = uMod <= 1.0 ? uMod : 2.0 - uMod;
      vec2 rawUv = vec2(rawU, elevV);

      vec2 sunImgUv = vec2(0.7862, 0.6890);
      vec2 dSun = (rawUv - sunImgUv) * vec2(1.7768, 1.0);
      float sunImgDist = length(dSun);

      vec2 flareDir = normalize(vec2(0.290, 0.325) * vec2(1.7768, 1.0));
      float flareProj = dot(dSun, flareDir);
      float flarePerp = length(dSun - flareDir * flareProj);
      float flareBand =
        (1.0 - smoothstep(0.018, 0.068, flarePerp)) *
        smoothstep(-0.36, -0.25, flareProj) *
        (1.0 - smoothstep(0.19, 0.30, flareProj));

      vec3 cleanBlue = mix(vec3(0.165, 0.494, 0.816), vec3(0.125, 0.404, 0.718), smoothstep(0.40, 0.70, rawUv.y));
      cleanBlue = mix(cleanBlue, vec3(0.082, 0.322, 0.635), smoothstep(0.70, 0.95, rawUv.y));
      float texLum = dot(cloudSky, vec3(0.299, 0.587, 0.114));
      float sunMask = 1.0 - smoothstep(0.085, 0.255, sunImgDist);
      float flareLift = smoothstep(0.36, 0.70, texLum);
      cloudSky = mix(cloudSky, cleanBlue, clamp(max(sunMask, flareBand * flareLift), 0.0, 1.0));

      // Subtle golden-hour warmth near sunrise / sunset while keeping daytime blues crisp and faithful
      float warmAmt = uGolden * (1.0 - smoothstep(0.0, 0.55, h)) * 0.38;
      cloudSky = mix(cloudSky, cloudSky * vec3(1.18, 0.96, 0.74) + uSunGlow * 0.12, warmAmt);

      // Detect white/grey clouds vs clear blue sky so the moving sun softens naturally behind clouds
      float blueLead = cloudSky.b - cloudSky.r;
      photoCloudMask = (1.0 - smoothstep(0.14, 0.42, blueLead)) * smoothstep(0.25, 0.55, texLum);

      // Blend cleanly below the horizon into soft sky horizon fog color
      if (y < 0.02) {
        cloudSky = mix(uHorizon, cloudSky, smoothstep(-0.18, 0.02, y));
      }

      sky = mix(sky, cloudSky, uPhotoMix);
    }

    // Subtle secondary high-altitude wispy cirrus drifting on a separate wind vector for parallax depth
    if (y > 0.025) {
      vec2 skyUv = dir.xz / (y + 0.18);
      vec2 wind = vec2(uTime * 0.015, uTime * 0.006);
      vec2 q = skyUv * vec2(0.85, 1.45) + wind;
      float wisps = noise2(q * 1.4) * 0.65 + noise2(q * 2.8 + vec2(3.1, -1.7)) * 0.35;

      float cirrusDensity = smoothstep(0.54, 0.84, wisps);
      float elevFade = smoothstep(0.025, 0.22, y) * (1.0 - smoothstep(0.88, 1.0, y) * 0.22);
      cirrusDensity *= elevFade * mix(mix(0.26, 0.16, uPhotoMix), 0.20, uMoonMode);

      float lightMix = clamp(0.35 + 0.65 * pow(sunDot, 1.35), 0.0, 1.0);
      vec3 cirrusCol = mix(uCirrusShade, uCirrusLit, lightMix);

      sky = mix(sky, cirrusCol, clamp(cirrusDensity, 0.0, 0.72));
    }

    // Dynamic moving Sun disc + subtle starburst rays + corona rendered OVER the drifting sky photo
    vec3 sunSky = sky;
    if (uMoonMode < 0.999 && y > -0.04) {
      float cloudOcclude = mix(1.0, 0.36, photoCloudMask * uPhotoMix);
      float horizonVis = smoothstep(-0.03, 0.08, y);

      // Compute radial starburst rays oriented around the moving sun vector (NaN-safe on mobile GLSL)
      vec3 sunRight = normalize(cross(vec3(0.0, 1.0, 0.0), uSunDir));
      vec3 sunUp = normalize(cross(uSunDir, sunRight));
      vec3 dVec = dir - uSunDir * sunDot;
      float dLen = length(dVec);
      float ang = dLen > 0.0001 ? atan(dot(dVec, sunUp), dot(dVec, sunRight)) : 0.0;
      float rays = pow(abs(cos(ang * 7.0 + uTime * 0.03)), 18.0) * 0.55 + pow(abs(cos(ang * 12.0 - uTime * 0.02)), 26.0) * 0.35;
      float rayFalloff = pow(sunDot, 18.0) * (1.0 - smoothstep(0.99935, 0.99985, sunDot)) * 0.65;

      float sunDisc = smoothstep(0.99920, 0.99972, sunDot);
      float corona = pow(sunDot, 10.0) * 0.28 + pow(sunDot, 54.0) * 0.68 + pow(sunDot, 220.0) * 1.15;
      vec3 sunEnergy =
        uSunCore * sunDisc * 2.4 * cloudOcclude +
        uSunGlow * (corona * 0.72 + rays * rayFalloff * 1.05) * mix(1.0, 0.58, photoCloudMask * uPhotoMix);
      sunSky = sky + sunEnergy * horizonVis;
    }

    vec3 moonSky = sky;
    if (uMoonMode > 0.001 && y > -0.04) {
      float moonDisc = smoothstep(0.99915, 0.99965, sunDot);
      float moonHalo = pow(sunDot, 18.0) * 0.38 + pow(sunDot, 140.0) * 0.62;
      float crater = 0.84 + 0.16 * noise2(dir.zy * 280.0);
      moonSky = sky + (uSunCore * moonDisc * crater * 1.5 + uSunGlow * moonHalo * 0.48) * smoothstep(-0.02, 0.08, y);
    }

    sky = mix(sunSky, moonSky, uMoonMode);

    // Dynamic weather atmosphere: storm cloud slate overcast during rain & ochre desert haze during sandstorms
    if (uRainOvercast > 0.01) {
      float stormLuma = dot(sky, vec3(0.299, 0.587, 0.114));
      vec3 stormDeck = mix(vec3(0.20, 0.25, 0.31), vec3(0.05, 0.07, 0.11), uMoonMode);
      vec3 overcastCol = mix(vec3(stormLuma * 0.72), stormDeck, 0.62);
      sky = mix(sky, overcastCol, clamp(uRainOvercast * (0.48 + 0.30 * (1.0 - h)), 0.0, 0.80));
    }
    if (uSandHaze > 0.01) {
      vec3 dustHorizon = mix(vec3(0.76, 0.56, 0.35), vec3(0.22, 0.16, 0.11), uMoonMode);
      float dustMask = clamp(uSandHaze * (0.36 + 0.64 * pow(1.0 - h, 1.85)), 0.0, 0.90);
      sky = mix(sky, dustHorizon, dustMask);
    }

    gl_FragColor = vec4(sky, 1.0);
  }
`;

const CLOUD_PUFF_VERT = `
  attribute vec3 aCenter;
  attribute vec2 aSize;
  attribute vec4 aSeed;

  uniform float uTime;
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;

  varying vec2 vUv;
  varying vec4 vSeed;
  varying float vSunDot;
  varying float vDist;
  varying float vVertShade;

  void main() {
    vUv = uv;
    vSeed = aSeed;

    float span = 5200.0;
    float halfSpan = span * 0.5;
    vec2 windDrift = vec2(uTime * (6.2 + aSeed.y * 2.4), uTime * 2.1);
    vec2 relXZ = mod((aCenter.xz + windDrift) - uCamPos.xz + halfSpan, span) - halfSpan;
    vec3 worldCenter = vec3(
      uCamPos.x + relXZ.x,
      aCenter.y + sin(uTime * 0.22 + aSeed.x) * 4.5,
      uCamPos.z + relXZ.y
    );

    vec3 toCenter = worldCenter - uCamPos;
    vDist = length(toCenter);
    vec3 viewDir = toCenter / max(vDist, 0.001);
    vSunDot = dot(viewDir, uSunDir);

    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);

    float ang = sin(uTime * 0.08 + aSeed.x * 3.1) * 0.14 + aSeed.w * 0.35;
    float ca = cos(ang);
    float sa = sin(ang);
    vec2 localPos = vec2(
      position.x * ca - position.y * sa,
      position.x * sa + position.y * ca
    );

    vec3 worldPos =
      worldCenter +
      camRight * (localPos.x * aSize.x) +
      camUp * (localPos.y * aSize.y);

    vVertShade = clamp(uv.y * 0.72 + aSeed.y * 0.36, 0.0, 1.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const CLOUD_PUFF_FRAG = `
  uniform float uTime;
  uniform float uCloudQuality;
  uniform float uFade;
  uniform vec3 uCloudTop;
  uniform vec3 uCloudMid;
  uniform vec3 uCloudBase;
  uniform vec3 uCloudRim;
  uniform vec3 uFogColor;
  uniform vec3 uSunDir;

  varying vec2 vUv;
  varying vec4 vSeed;
  varying float vSunDot;
  varying float vDist;
  varying float vVertShade;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbmCloud(vec2 p) {
    float v = 0.56 * noise2(p);
    p = p * 2.12 + vec2(9.2, 5.4);
    v += 0.34 * noise2(p);
    return v;
  }

  void main() {
    if (uFade <= 0.001 || vDist > 2570.0 || vDist < 70.0) discard;
    vec2 centered = vUv - 0.5;
    vec2 shaped = centered * vec2(1.0, centered.y < 0.0 ? 1.24 : 1.04);
    float radial = length(shaped) * 2.0;
    if (radial > 1.02) discard;

    vec2 nUv = vUv * 3.0 + vec2(vSeed.x * 7.3 + uTime * 0.016, vSeed.w * 5.9 - uTime * 0.009);
    float fbm = fbmCloud(nUv);
    float detail = fbm * 0.94;
    float billowRidge = 1.0 - abs(detail * 2.0 - 1.0);

    float edgeGuard = 1.0 - smoothstep(0.66, 0.99, radial);
    float shapeField = radial - (fbm - 0.46) * 0.32 - (billowRidge - 0.5) * 0.12;
    float falloff = (1.0 - smoothstep(0.36, 0.94, shapeField)) * edgeGuard;
    float alpha = falloff * smoothstep(0.08, 0.38, fbm * 0.72 + billowRidge * 0.36) * vSeed.z;

    float distFade = (1.0 - smoothstep(2120.0, 2570.0, vDist)) * smoothstep(70.0, 190.0, vDist);
    alpha *= distFade * uFade;
    if (alpha < 0.015) discard;

    float nz = sqrt(max(0.0, 1.0 - clamp(radial * radial, 0.0, 0.96)));
    vec3 nrm = normalize(vec3(
      centered.x * 1.45 + (fbm - 0.5) * 0.65,
      centered.y * 1.35 + 0.34 + (billowRidge - 0.5) * 0.55,
      nz
    ));
    float sunLit = clamp(dot(nrm, normalize(vec3(uSunDir.x, max(0.34, uSunDir.y), uSunDir.z))) * 0.5 + 0.5, 0.0, 1.0);

    float litHeight = clamp(vVertShade * 0.62 + sunLit * 0.38 + (billowRidge - 0.5) * 0.22, 0.0, 1.0);
    vec3 col = mix(uCloudBase, uCloudMid, smoothstep(0.16, 0.56, litHeight));
    col = mix(col, uCloudTop, smoothstep(0.50, 0.86, litHeight));

    float forwardScatter = pow(max(vSunDot, 0.0), 3.6);
    float edgeTranslucency = (1.0 - falloff * 0.62) * smoothstep(0.04, 0.50, alpha);
    col += uCloudRim * (forwardScatter * 0.68 + edgeTranslucency * forwardScatter * 0.90);

    col *= 1.0 - (1.0 - litHeight) * 0.34 * falloff;

    // Subtle aerial perspective dissolves far clouds gently into horizon atmosphere for 3D sky depth
    float cloudAerial = smoothstep(950.0, 2500.0, vDist) * 0.42;
    col = mix(col, uFogColor, cloudAerial);

    gl_FragColor = vec4(col, clamp(alpha * 1.08, 0.0, 0.96));
  }
`;

function seededRandom(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class SkyCloudSystem {
  private scene: THREE.Scene;
  private skyGeom: THREE.SphereGeometry;
  private skyMat: THREE.ShaderMaterial;
  private skyMesh: THREE.Mesh;

  private puffGeom: THREE.PlaneGeometry;
  private puffMat: THREE.ShaderMaterial;
  private cloudMesh: THREE.InstancedMesh;

  // Reusable zero-GC interpolation state
  public readonly cycleState: DayCycleState = {
    phase: 0.66,
    nightBlend: 0,
    goldenBlend: 0,
    moonMode: 0,
    sunDir: new THREE.Vector3(260, 240, -210).normalize(),
    fogColor: new THREE.Color(0xb5e0ff),
  };

  constructor(scene: THREE.Scene, initialPhase = 0.66) {
    this.scene = scene;
    const pal = KEYFRAMES[5];

    this.skyGeom = new THREE.SphereGeometry(3600, 48, 24);
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uZenith: { value: pal.zenith.clone() },
        uMid: { value: pal.mid.clone() },
        uHorizon: { value: pal.horizon.clone() },
        uGroundFade: { value: pal.groundFade.clone() },
        uSunDir: { value: pal.sunDir.clone() },
        uSunCore: { value: pal.sunCore.clone() },
        uSunGlow: { value: pal.sunGlow.clone() },
        uCirrusLit: { value: pal.cirrusLit.clone() },
        uCirrusShade: { value: pal.cirrusShade.clone() },
        uStarVis: { value: pal.starVisibility },
        uMoonMode: { value: pal.moonMode },
        uGolden: { value: 0 },
        uPhoto: { value: null },
        uPhotoMix: { value: 0 },
        uRainOvercast: { value: 0 },
        uSandHaze: { value: 0 },
      },
      vertexShader: SKY_DOME_VERT,
      fragmentShader: SKY_DOME_FRAG,
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(this.skyGeom, this.skyMat);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -2;
    this.scene.add(this.skyMesh);

    const rand = seededRandom(20260417);
    const clusterCount = 8;
    const puffsPerCluster = 4;
    const totalPuffs = clusterCount * puffsPerCluster;

    this.puffGeom = new THREE.PlaneGeometry(1, 1);
    const centers = new Float32Array(totalPuffs * 3);
    const sizes = new Float32Array(totalPuffs * 2);
    const seeds = new Float32Array(totalPuffs * 4);

    let idx = 0;
    for (let c = 0; c < clusterCount; c++) {
      const gx = (c % 4) / 4;
      const gz = Math.floor(c / 4) / 4;
      const cx = (gx - 0.5 + (rand() - 0.5) * 0.16) * 5000;
      const cz = (gz - 0.5 + (rand() - 0.5) * 0.16) * 5000;
      const baseY = 220 + rand() * 210;
      const clusterScale = 0.95 + rand() * 0.9;

      for (let p = 0; p < puffsPerCluster; p++) {
        const isCrown = p >= 3;
        const angle = (p / puffsPerCluster) * Math.PI * 2 + rand() * 0.7;
        const spreadR = isCrown ? (35 + rand() * 105) * clusterScale : (55 + rand() * 145) * clusterScale;
        const px = cx + Math.cos(angle) * spreadR;
        const pz = cz + Math.sin(angle) * spreadR * 0.82;
        const py = baseY + (isCrown ? (52 + rand() * 88) * clusterScale : rand() * 24);

        const width = (isCrown ? 290 + rand() * 190 : 350 + rand() * 210) * clusterScale;
        const height = width * (isCrown ? 0.68 + rand() * 0.2 : 0.50 + rand() * 0.16);

        centers[idx * 3 + 0] = px;
        centers[idx * 3 + 1] = py;
        centers[idx * 3 + 2] = pz;

        sizes[idx * 2 + 0] = width;
        sizes[idx * 2 + 1] = height;

        seeds[idx * 4 + 0] = rand() * 10.0;
        seeds[idx * 4 + 1] = isCrown ? 0.65 + rand() * 0.35 : 0.12 + rand() * 0.28;
        seeds[idx * 4 + 2] = 0.82 + rand() * 0.18;
        seeds[idx * 4 + 3] = rand() * 6.28;

        idx++;
      }
    }

    this.puffGeom.setAttribute('aCenter', new THREE.InstancedBufferAttribute(centers, 3));
    this.puffGeom.setAttribute('aSize', new THREE.InstancedBufferAttribute(sizes, 2));
    this.puffGeom.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));

    this.puffMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCloudQuality: { value: 1.0 },
        uFade: { value: 1.0 },
        uCamPos: { value: new THREE.Vector3() },
        uSunDir: { value: pal.sunDir.clone() },
        uCloudTop: { value: pal.cloudTop.clone() },
        uCloudMid: { value: pal.cloudMid.clone() },
        uCloudBase: { value: pal.cloudBase.clone() },
        uCloudRim: { value: pal.cloudRim.clone() },
        uFogColor: { value: pal.fogColor.clone() },
      },
      vertexShader: CLOUD_PUFF_VERT,
      fragmentShader: CLOUD_PUFF_FRAG,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      fog: false,
    });

    this.cloudMesh = new THREE.InstancedMesh(this.puffGeom, this.puffMat, totalPuffs);
    const identity = new THREE.Matrix4();
    for (let i = 0; i < totalPuffs; i++) {
      this.cloudMesh.setMatrixAt(i, identity);
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;
    this.cloudMesh.frustumCulled = false;
    this.cloudMesh.renderOrder = -1;
    this.scene.add(this.cloudMesh);

    this.loadPhotoSky();
    this.setDayCycle(initialPhase);
  }

  private photo: THREE.Texture | null = null;
  private showClouds = true;

  private loadPhotoSky() {
    new THREE.TextureLoader().load(
      `${import.meta.env.BASE_URL}assets/aistudio/12a37481-bc2e-4457-99c4-15eda59f5955_42c5549c.png`,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.MirroredRepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        this.photo = tex;
        this.skyMat.uniforms.uPhoto.value = tex;
      },
      undefined,
      (err) => {
        console.warn('Custom sky photo failed to load, using procedural sky:', err);
      }
    );
  }

  public setDayCycle(phase01: number): DayCycleState {
    const p = ((phase01 % 1) + 1) % 1;
    let a = KEYFRAMES[0];
    let b = KEYFRAMES[1];
    for (let i = 0; i < KEYFRAMES.length - 1; i++) {
      if (p >= KEYFRAMES[i].phase && p <= KEYFRAMES[i + 1].phase) {
        a = KEYFRAMES[i];
        b = KEYFRAMES[i + 1];
        break;
      }
    }
    const span = Math.max(0.0001, b.phase - a.phase);
    const rawT = THREE.MathUtils.clamp((p - a.phase) / span, 0, 1);
    const t = rawT * rawT * (3 - 2 * rawT);

    this.skyMat.uniforms.uZenith.value.copy(a.zenith).lerp(b.zenith, t);
    this.skyMat.uniforms.uMid.value.copy(a.mid).lerp(b.mid, t);
    this.skyMat.uniforms.uHorizon.value.copy(a.horizon).lerp(b.horizon, t);
    this.skyMat.uniforms.uGroundFade.value.copy(a.groundFade).lerp(b.groundFade, t);
    this.skyMat.uniforms.uSunCore.value.copy(a.sunCore).lerp(b.sunCore, t);
    this.skyMat.uniforms.uSunGlow.value.copy(a.sunGlow).lerp(b.sunGlow, t);
    this.skyMat.uniforms.uCirrusLit.value.copy(a.cirrusLit).lerp(b.cirrusLit, t);
    this.skyMat.uniforms.uCirrusShade.value.copy(a.cirrusShade).lerp(b.cirrusShade, t);
    this.skyMat.uniforms.uStarVis.value = THREE.MathUtils.lerp(a.starVisibility, b.starVisibility, t);
    const moonMode = THREE.MathUtils.lerp(a.moonMode, b.moonMode, t);
    this.skyMat.uniforms.uMoonMode.value = moonMode;

    this.cycleState.sunDir.copy(a.sunDir).lerp(b.sunDir, t).normalize();
    this.skyMat.uniforms.uSunDir.value.copy(this.cycleState.sunDir);
    this.puffMat.uniforms.uSunDir.value.copy(this.cycleState.sunDir);

    this.puffMat.uniforms.uCloudTop.value.copy(a.cloudTop).lerp(b.cloudTop, t);
    this.puffMat.uniforms.uCloudMid.value.copy(a.cloudMid).lerp(b.cloudMid, t);
    this.puffMat.uniforms.uCloudBase.value.copy(a.cloudBase).lerp(b.cloudBase, t);
    this.puffMat.uniforms.uCloudRim.value.copy(a.cloudRim).lerp(b.cloudRim, t);
    this.cycleState.fogColor.copy(a.fogColor).lerp(b.fogColor, t);
    this.puffMat.uniforms.uFogColor.value.copy(this.cycleState.fogColor);

    // Night intensity (smoothly turns on headlights/streetlights at dusk 18:45 .. dawn 05:30)
    let nightBlend = 0;
    if (p >= 0.77 && p <= 0.85) {
      nightBlend = THREE.MathUtils.smoothstep(p, 0.77, 0.85);
    } else if (p > 0.85 || p < 0.20) {
      nightBlend = 1;
    } else if (p >= 0.20 && p <= 0.27) {
      nightBlend = 1 - THREE.MathUtils.smoothstep(p, 0.20, 0.27);
    }

    const sunriseGlow = Math.exp(-Math.pow((p - 0.268) / 0.055, 2));
    const sunsetGlow = Math.exp(-Math.pow((p - 0.745) / 0.065, 2));

    this.cycleState.phase = p;
    this.cycleState.nightBlend = nightBlend;
    this.cycleState.goldenBlend = Math.min(1, sunriseGlow + sunsetGlow);
    this.cycleState.moonMode = moonMode;
    this.skyMat.uniforms.uGolden.value = this.cycleState.goldenBlend;
    return this.cycleState;
  }

  public setQuality(highClouds: boolean, showClouds = true) {
    this.puffMat.uniforms.uCloudQuality.value = highClouds ? 1.0 : 0.0;
    this.showClouds = showClouds;
    this.cloudMesh.visible = showClouds;
  }

  public update(elapsedSec: number, camPos: THREE.Vector3, rainIntensity = 0, sandIntensity = 0) {
    this.skyMesh.position.set(camPos.x, 0, camPos.z);
    this.skyMat.uniforms.uTime.value = elapsedSec;
    this.skyMat.uniforms.uRainOvercast.value = THREE.MathUtils.clamp(rainIntensity, 0, 1);
    this.skyMat.uniforms.uSandHaze.value = THREE.MathUtils.clamp(sandIntensity, 0, 1);
    this.puffMat.uniforms.uTime.value = elapsedSec;
    this.puffMat.uniforms.uCamPos.value.copy(camPos);

    // Show the user's deep-blue daytime sky vividly across both maps; fade naturally in dusk, night, rain, or sandstorms.
    const { nightBlend, goldenBlend } = this.cycleState;
    const weatherFade = Math.max(rainIntensity * 0.68, sandIntensity * 0.85);
    const mix = this.photo
      ? (1 - nightBlend) *
        (1 - THREE.MathUtils.smoothstep(goldenBlend, 0.45, 0.95)) *
        Math.max(0.15, 1 - weatherFade) *
        0.94
      : 0;
    this.skyMat.uniforms.uPhotoMix.value = mix;
    // Keep soft foreground drifting volumetric clouds lightly layered on desktop while mobile uses the drifting sky photo.
    this.puffMat.uniforms.uFade.value = THREE.MathUtils.lerp(1.0, 0.34, mix);
    this.cloudMesh.visible = this.showClouds;
  }

  public dispose() {
    this.scene.remove(this.skyMesh);
    this.scene.remove(this.cloudMesh);
    this.photo?.dispose();
    this.skyGeom.dispose();
    this.skyMat.dispose();
    this.puffGeom.dispose();
    this.puffMat.dispose();
  }
}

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
    phase: 0.0, // Midnight (00:00)
    zenith: new THREE.Color(0x030814),
    mid: new THREE.Color(0x0a1730),
    horizon: new THREE.Color(0x162c4d),
    groundFade: new THREE.Color(0x0f1b2d),
    sunCore: new THREE.Color(0xf4f8ff),
    sunGlow: new THREE.Color(0x6fa6eb),
    cirrusLit: new THREE.Color(0x8cb8e8),
    cirrusShade: new THREE.Color(0x1a2c4a),
    cloudTop: new THREE.Color(0x8cb9ea),
    cloudMid: new THREE.Color(0x2d466e),
    cloudBase: new THREE.Color(0x0a1322),
    cloudRim: new THREE.Color(0xd8ecff),
    fogColor: new THREE.Color(0x121e31),
    starVisibility: 1.0,
    moonMode: 1.0,
    sunDir: new THREE.Vector3(210, 210, -220).normalize(),
  },
  {
    phase: 0.21, // Pre-dawn Indigo (05:02)
    zenith: new THREE.Color(0x091636),
    mid: new THREE.Color(0x22305d),
    horizon: new THREE.Color(0x524b75),
    groundFade: new THREE.Color(0x2c2b44),
    sunCore: new THREE.Color(0xffdfc0),
    sunGlow: new THREE.Color(0xb6758e),
    cirrusLit: new THREE.Color(0xd6a4b5),
    cirrusShade: new THREE.Color(0x363b5e),
    cloudTop: new THREE.Color(0xe6b4c2),
    cloudMid: new THREE.Color(0x554c75),
    cloudBase: new THREE.Color(0x191d33),
    cloudRim: new THREE.Color(0xf6b58f),
    fogColor: new THREE.Color(0x3d3b59),
    starVisibility: 0.58,
    moonMode: 0.55,
    sunDir: new THREE.Vector3(310, 42, -165).normalize(),
  },
  {
    phase: 0.268, // Sunrise Amber-Peach (06:26)
    zenith: new THREE.Color(0x1a417c),
    mid: new THREE.Color(0x5d72ad),
    horizon: new THREE.Color(0xf6b37d),
    groundFade: new THREE.Color(0xd9a17a),
    sunCore: new THREE.Color(0xfff8df),
    sunGlow: new THREE.Color(0xff9f4e),
    cirrusLit: new THREE.Color(0xffebd0),
    cirrusShade: new THREE.Color(0x886c9a),
    cloudTop: new THREE.Color(0xfff3d8),
    cloudMid: new THREE.Color(0xdf8286),
    cloudBase: new THREE.Color(0x463d61),
    cloudRim: new THREE.Color(0xffc76e),
    fogColor: new THREE.Color(0xe0bea0),
    starVisibility: 0.08,
    moonMode: 0.0,
    sunDir: new THREE.Vector3(320, 74, -175).normalize(),
  },
  {
    phase: 0.37, // Morning Crisp Blue (08:53)
    zenith: new THREE.Color(0x1453ad),
    mid: new THREE.Color(0x4b9ae6),
    horizon: new THREE.Color(0xcde9fc),
    groundFade: new THREE.Color(0xc4dfef),
    sunCore: new THREE.Color(0xffffff),
    sunGlow: new THREE.Color(0xfff0c8),
    cirrusLit: new THREE.Color(0xffffff),
    cirrusShade: new THREE.Color(0xa6cde9),
    cloudTop: new THREE.Color(0xffffff),
    cloudMid: new THREE.Color(0xdcebf9),
    cloudBase: new THREE.Color(0x6889b2),
    cloudRim: new THREE.Color(0xffffff),
    fogColor: new THREE.Color(0xd2e6f5),
    starVisibility: 0.0,
    moonMode: 0.0,
    sunDir: new THREE.Vector3(240, 265, -185).normalize(),
  },
  {
    phase: 0.50, // High Noon (12:00)
    zenith: new THREE.Color(0x0c49a3),
    mid: new THREE.Color(0x3b8ee0),
    horizon: new THREE.Color(0xc2e4fa),
    groundFade: new THREE.Color(0xbfdced),
    sunCore: new THREE.Color(0xffffff),
    sunGlow: new THREE.Color(0xfff5db),
    cirrusLit: new THREE.Color(0xffffff),
    cirrusShade: new THREE.Color(0xaacde8),
    cloudTop: new THREE.Color(0xffffff),
    cloudMid: new THREE.Color(0xdfeefb),
    cloudBase: new THREE.Color(0x6385af),
    cloudRim: new THREE.Color(0xffffff),
    fogColor: new THREE.Color(0xcde4f4),
    starVisibility: 0.0,
    moonMode: 0.0,
    sunDir: new THREE.Vector3(60, 420, -170).normalize(),
  },
  {
    phase: 0.65, // Golden Afternoon (15:36)
    zenith: new THREE.Color(0x154f9e),
    mid: new THREE.Color(0x528cc8),
    horizon: new THREE.Color(0xebcda8),
    groundFade: new THREE.Color(0xd7bd9f),
    sunCore: new THREE.Color(0xfffaf0),
    sunGlow: new THREE.Color(0xffd088),
    cirrusLit: new THREE.Color(0xfff4df),
    cirrusShade: new THREE.Color(0x9cb1d0),
    cloudTop: new THREE.Color(0xfff9ee),
    cloudMid: new THREE.Color(0xdfd7db),
    cloudBase: new THREE.Color(0x5d6d8e),
    cloudRim: new THREE.Color(0xffe1aa),
    fogColor: new THREE.Color(0xdcd0be),
    starVisibility: 0.0,
    moonMode: 0.0,
    sunDir: new THREE.Vector3(-220, 255, -205).normalize(),
  },
  {
    phase: 0.745, // Sunset Golden Hour (17:53)
    zenith: new THREE.Color(0x112f61),
    mid: new THREE.Color(0x4b629e),
    horizon: new THREE.Color(0xf5aa6a),
    groundFade: new THREE.Color(0xd99e72),
    sunCore: new THREE.Color(0xfff9e2),
    sunGlow: new THREE.Color(0xff9238),
    cirrusLit: new THREE.Color(0xffe6bf),
    cirrusShade: new THREE.Color(0x7d6194),
    cloudTop: new THREE.Color(0xfff1d0),
    cloudMid: new THREE.Color(0xd4717a),
    cloudBase: new THREE.Color(0x3a3459),
    cloudRim: new THREE.Color(0xffbc5c),
    fogColor: new THREE.Color(0xdfba98),
    starVisibility: 0.16,
    moonMode: 0.0,
    sunDir: new THREE.Vector3(-315, 72, -215).normalize(),
  },
  {
    phase: 0.815, // Twilight Dusk (19:34)
    zenith: new THREE.Color(0x07122b),
    mid: new THREE.Color(0x1a2852),
    horizon: new THREE.Color(0x523f66),
    groundFade: new THREE.Color(0x23243b),
    sunCore: new THREE.Color(0xeef5ff),
    sunGlow: new THREE.Color(0x887ab8),
    cirrusLit: new THREE.Color(0xa69ec9),
    cirrusShade: new THREE.Color(0x283254),
    cloudTop: new THREE.Color(0x9fb0d8),
    cloudMid: new THREE.Color(0x42476b),
    cloudBase: new THREE.Color(0x13192c),
    cloudRim: new THREE.Color(0xcab6dd),
    fogColor: new THREE.Color(0x282942),
    starVisibility: 0.72,
    moonMode: 0.65,
    sunDir: new THREE.Vector3(240, 145, -240).normalize(),
  },
  {
    phase: 0.885, // Nightfall (21:14)
    zenith: new THREE.Color(0x030814),
    mid: new THREE.Color(0x0b1a36),
    horizon: new THREE.Color(0x1a3458),
    groundFade: new THREE.Color(0x121e31),
    sunCore: new THREE.Color(0xf2f8ff),
    sunGlow: new THREE.Color(0x73aaee),
    cirrusLit: new THREE.Color(0x9bc4f0),
    cirrusShade: new THREE.Color(0x1e3252),
    cloudTop: new THREE.Color(0x9ac4f2),
    cloudMid: new THREE.Color(0x354f78),
    cloudBase: new THREE.Color(0x0c1526),
    cloudRim: new THREE.Color(0xe0f0ff),
    fogColor: new THREE.Color(0x132033),
    starVisibility: 1.0,
    moonMode: 1.0,
    sunDir: new THREE.Vector3(240, 185, -245).normalize(),
  },
  {
    phase: 1.0, // Midnight wrap (24:00)
    zenith: new THREE.Color(0x030814),
    mid: new THREE.Color(0x0a1730),
    horizon: new THREE.Color(0x162c4d),
    groundFade: new THREE.Color(0x0f1b2d),
    sunCore: new THREE.Color(0xf4f8ff),
    sunGlow: new THREE.Color(0x6fa6eb),
    cirrusLit: new THREE.Color(0x8cb8e8),
    cirrusShade: new THREE.Color(0x1a2c4a),
    cloudTop: new THREE.Color(0x8cb9ea),
    cloudMid: new THREE.Color(0x2d466e),
    cloudBase: new THREE.Color(0x0a1322),
    cloudRim: new THREE.Color(0xd8ecff),
    fogColor: new THREE.Color(0x121e31),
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
    gl_Position = projectionMatrix * viewMatrix * wp;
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
  uniform sampler2D uPhoto;
  uniform float uPhotoMix;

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

    // Horizon atmospheric warmth & solar scatter band
    float horizonGlow = pow(1.0 - h, 5.2) * 0.35;
    sky += uSunGlow * horizonGlow * mix(0.44, 0.14, uMoonMode);

    // Subtle azimuthal crepuscular rays near sun
    if (uMoonMode < 0.95 && y > -0.05) {
      float rayAngle = atan(dir.y - uSunDir.y, dir.z - uSunDir.z);
      float rays = 0.5 + 0.5 * sin(rayAngle * 14.0 + uTime * 0.06);
      rays *= 0.5 + 0.5 * cos(rayAngle * 23.0 - uTime * 0.04);
      sky += uSunGlow * pow(sunDot, 5.0) * rays * 0.0 * (1.0 - uMoonMode) * smoothstep(-0.04, 0.18, y);
    }

    // Night Sky: Procedural Milky Way ribbon & multi-scale twinkling stars
    if (uStarVis > 0.01 && y > 0.01) {
      float starMask = smoothstep(0.02, 0.34, y) * uStarVis;
      float mwPlane = abs(dir.x * 0.42 + dir.y * 0.55 - dir.z * 0.72);
      float mwBand = exp(-mwPlane * mwPlane * 13.0);
      float mwCloud = fbmCirrus(dir.xz * 3.8 + dir.y * 2.2);
      vec3 milkyWay = mix(vec3(0.09, 0.16, 0.30), vec3(0.24, 0.30, 0.52), mwCloud);
      sky += milkyWay * mwBand * smoothstep(0.32, 0.82, mwCloud) * starMask * 0.62;

      sky += starLayer(dir, 95.0, 0.91) * starMask * 1.45;
      sky += starLayer(dir, 175.0, 0.945) * starMask * 0.95;
    }

    // Smoothly cross-faded Sun / Moon Disc + Atmospheric Corona
    float moonDisc = smoothstep(0.99915, 0.99965, sunDot);
    float moonHalo = pow(sunDot, 22.0) * 0.34 + pow(sunDot, 160.0) * 0.55;
    float crater = 0.86 + 0.14 * noise2(dir.zy * 280.0);
    vec3 moonSky = sky;

    float sunDisc = smoothstep(0.99925, 0.99972, sunDot);
    float corona = pow(sunDot, 12.0) * 0.32 + pow(sunDot, 72.0) * 0.65;
    vec3 sunSky = sky;

    sky = mix(sunSky, moonSky, uMoonMode);

    // Layer 1: High-altitude domain-warped wispy cirrus & altocumulus veil
    if (y > 0.015) {
      vec2 skyUv = dir.xz / (y + 0.16);
      vec2 wind = vec2(uTime * 0.012, uTime * 0.005);
      vec2 q = skyUv * vec2(0.75, 1.45) + wind;
      float warp = fbmCirrus(q * 0.9 + vec2(3.1, -1.7));
      float wisps = fbmCirrus(q * 1.65 + vec2(warp * 1.35, -warp * 0.75) + wind * 0.5);
      float streaks = fbmCirrus(vec2(skyUv.x * 2.4 + wind.x * 1.3, skyUv.y * 0.65) + warp * 0.6);

      float cirrusDensity = smoothstep(0.46, 0.79, wisps * 0.68 + streaks * 0.38);
      float elevFade = smoothstep(0.015, 0.20, y) * (1.0 - smoothstep(0.88, 1.0, y) * 0.22);
      cirrusDensity *= elevFade * mix(0.34, 0.24, uMoonMode);

      float lightMix = clamp(0.30 + 0.70 * pow(sunDot, 1.35) + (streaks - 0.5) * 0.38, 0.0, 1.0);
      vec3 cirrusCol = mix(uCirrusShade, uCirrusLit, lightMix);
      

      sky = mix(sky, cirrusCol, clamp(cirrusDensity, 0.0, 0.88));
    }

    // Distant panoramic horizon cloud deck
    if (y > 0.005 && y < 0.24) {
      float az = atan(dir.z, dir.x);
      float hBand = fbmCirrus(vec2(az * 6.5 + uTime * 0.008, y * 14.0));
      float hPeak = 0.03 + 0.12 * smoothstep(0.38, 0.82, hBand);
      float bankMask = smoothstep(hPeak, hPeak - 0.045, y) * smoothstep(0.005, 0.028, y);
      float bankShade = smoothstep(0.015, hPeak, y);
      vec3 bankCol = mix(uCirrusShade * 0.82, uCirrusLit, bankShade * (0.45 + 0.55 * pow(sunDot, 1.5)));
      sky = mix(sky, bankCol, bankMask * mix(0.24, 0.2, uMoonMode));
    }

    // Photographed daytime sky (Poly Haven "quarry_03", CC0)
    if (uPhotoMix > 0.001) {
      vec2 photoUv = vec2(atan(dir.z, dir.x) / 6.2831853 + 0.5, clamp(asin(clamp(y, -1.0, 1.0)) / 1.5707963, 0.004, 0.996));
      sky = mix(sky, linearToOutputTexel(texture2D(uPhoto, photoUv)).rgb, uPhotoMix);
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
    float v = 0.52 * noise2(p);
    p = p * 2.12 + vec2(9.2, 5.4);
    v += 0.25 * noise2(p);
    if (uCloudQuality > 0.5) {
      p = p * 2.12 + vec2(9.2, 5.4);
      v += 0.12 * noise2(p);
      v += 0.06 * noise2(p * 2.3 + vec2(1.7, 8.3));
    }
    return v;
  }

  void main() {
    vec2 centered = vUv - 0.5;
    vec2 shaped = centered * vec2(1.0, centered.y < 0.0 ? 1.24 : 1.04);
    float radial = length(shaped) * 2.0;
    if (radial > 1.02) discard;

    vec2 nUv = vUv * 3.0 + vec2(vSeed.x * 7.3 + uTime * 0.016, vSeed.w * 5.9 - uTime * 0.009);
    float fbm = fbmCloud(nUv);
    float detail = uCloudQuality > 0.5 ? noise2(nUv * 2.35 + 4.1) : fbm * 0.92;
    float billowRidge = 1.0 - abs(detail * 2.0 - 1.0);

    float edgeGuard = 1.0 - smoothstep(0.66, 0.99, radial);
    float shapeField = radial - (fbm - 0.46) * 0.32 - (billowRidge - 0.5) * 0.12;
    float falloff = (1.0 - smoothstep(0.36, 0.94, shapeField)) * edgeGuard;
    float alpha = falloff * smoothstep(0.08, 0.38, fbm * 0.72 + billowRidge * 0.36) * vSeed.z;

    float distFade = (1.0 - smoothstep(2120.0, 2570.0, vDist)) * smoothstep(70.0, 190.0, vDist);
    alpha *= distFade;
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

    col *= 1.0 - (1.0 - litHeight) * 0.26 * falloff;

    float fogFactor = smoothstep(1600.0, 2590.0, vDist) * 0.28;
    col = mix(col, uFogColor, fogFactor);

    gl_FragColor = vec4(col, clamp(alpha * 1.05, 0.0, 0.96));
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
    fogColor: new THREE.Color(0xdcd0be),
  };

  constructor(scene: THREE.Scene, initialPhase = 0.66) {
    this.scene = scene;
    const pal = KEYFRAMES[5];

    this.skyGeom = new THREE.SphereGeometry(7800, 48, 32);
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
        uPhoto: { value: null },
        uPhotoMix: { value: 0 },
      },
      vertexShader: SKY_DOME_VERT,
      fragmentShader: SKY_DOME_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(this.skyGeom, this.skyMat);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -2;
    this.scene.add(this.skyMesh);

    const rand = seededRandom(20260417);
    const clusterCount = 14;
    const puffsPerCluster = 6;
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
      const baseY = 195 + rand() * 200;
      const clusterScale = 0.95 + rand() * 0.9;

      for (let p = 0; p < puffsPerCluster; p++) {
        const isCrown = p >= 3;
        const angle = (p / puffsPerCluster) * Math.PI * 2 + rand() * 0.7;
        const spreadR = isCrown ? (25 + rand() * 95) * clusterScale : (45 + rand() * 130) * clusterScale;
        const px = cx + Math.cos(angle) * spreadR;
        const pz = cz + Math.sin(angle) * spreadR * 0.82;
        const py = baseY + (isCrown ? (52 + rand() * 88) * clusterScale : rand() * 24);

        const width = (isCrown ? 260 + rand() * 170 : 320 + rand() * 195) * clusterScale;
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
    new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}sky/day.jpg`, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      this.photo = tex;
      this.skyMat.uniforms.uPhoto.value = tex;
    });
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
    return this.cycleState;
  }

  public setQuality(highClouds: boolean, showClouds = true) {
    this.puffMat.uniforms.uCloudQuality.value = highClouds ? 1.0 : 0.0;
    this.showClouds = showClouds;
    this.cloudMesh.visible = showClouds;
  }

  public update(elapsedSec: number, camPos: THREE.Vector3) {
    this.skyMesh.position.set(camPos.x, 0, camPos.z);
    this.skyMat.uniforms.uTime.value = elapsedSec;
    this.puffMat.uniforms.uTime.value = elapsedSec;
    this.puffMat.uniforms.uCamPos.value.copy(camPos);

    // The photo is a daytime sky: fade back to the drawn sky for dawn, dusk and night
    const { nightBlend, goldenBlend } = this.cycleState;
    const mix = this.photo ? (1 - nightBlend) * (1 - THREE.MathUtils.smoothstep(goldenBlend, 0.35, 0.9)) : 0;
    this.skyMat.uniforms.uPhotoMix.value = mix;
    this.cloudMesh.visible = this.showClouds && mix < 0.5;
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

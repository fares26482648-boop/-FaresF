// نخلة البلح من صورة حقيقية: تواجه الكاميرا دائماً فتظهر كما في الصورة من كل اتجاه.
import * as THREE from 'three';

const HEIGHT = 13;
const ASPECT = 988 / 1526;
const TRUNK_AT = 0.525; // horizontal position of the trunk inside the picture

let geometry: THREE.BufferGeometry | null = null;
let material: THREE.MeshBasicMaterial | null = null;

export function palmBillboardGeometry(): THREE.BufferGeometry {
  if (!geometry) {
    const w = HEIGHT * ASPECT;
    geometry = new THREE.PlaneGeometry(w, HEIGHT);
    geometry.translate(w * (0.5 - TRUNK_AT), HEIGHT / 2, 0);
  }
  return geometry;
}

export function palmBillboardMaterial(): THREE.MeshBasicMaterial {
  if (material) return material;
  const map = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}art/date-palm.webp`);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  // Unlit and not tone mapped, so the colours stay exactly as in the picture
  const mat = new THREE.MeshBasicMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, toneMapped: false });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `// Turn around the trunk to face the camera
      mat4 palmWorld = modelMatrix;
      #ifdef USE_INSTANCING
        palmWorld = modelMatrix * instanceMatrix;
      #endif
      vec3 palmBase = palmWorld[3].xyz;
      float palmScale = length(palmWorld[0].xyz);
      vec2 toCam = cameraPosition.xz - palmBase.xz;
      vec2 side = normalize(vec2(toCam.y, -toCam.x) + vec2(0.0001, 0.0));
      vec3 palmPos = palmBase + vec3(side.x * transformed.x, transformed.y, side.y * transformed.x) * palmScale;
      vec4 mvPosition = viewMatrix * vec4(palmPos, 1.0);
      gl_Position = projectionMatrix * mvPosition;`
    );
  };
  mat.customProgramCacheKey = () => 'palm-billboard';
  material = mat;
  return mat;
}

/** Dims the palms with the time of day (1 = noon). */
export function setPalmDaylight(level: number) {
  material?.color.setScalar(level);
}

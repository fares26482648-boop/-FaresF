import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { CarSpec } from './types';
import type { WheelAssembly } from './carBuilder';

const cache = new Map<string, Promise<GLTF>>();

function load(url: string): Promise<GLTF> {
  let p = cache.get(url);
  if (!p) {
    p = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}${url}`);
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}

/**
 * Swaps the procedural body and wheels for a downloaded 3D model once it has loaded.
 * The procedural car stays visible while loading, if loading fails, and in cockpit view.
 */
export function attachCarModel(
  spec: CarSpec,
  bodyTiltGroup: THREE.Group,
  root: THREE.Group,
  wheels: WheelAssembly[],
  colorHex: string,
  anisotropy = 8
) {
  const paint = { value: new THREE.Color(colorHex) };
  const tailGlow = { value: 0.14 };
  const materials: THREE.Material[] = [];
  const added: THREE.Object3D[] = [];
  const hidden: THREE.Object3D[] = [];
  let interior = false;
  let disposed = false;

  const apply = () => {
    for (const o of added) o.visible = !interior;
    for (const o of hidden) o.visible = interior;
  };

  if (!spec.modelUrl) {
    return {
      setPaintColor: (hex: string) => {
        paint.value.set(hex);
      },
      setTailGlow: (glow: number) => {
        tailGlow.value = glow;
      },
      setInteriorView: (active: boolean) => {
        interior = active;
        apply();
      },
      dispose: () => {
        disposed = true;
      },
    };
  }

  load(spec.modelUrl)
    .then((gltf) => {
      if (disposed) return;
      const bodyPart = gltf.scene.getObjectByName('body') as THREE.Mesh | undefined;
      if (!bodyPart || !bodyPart.geometry || !bodyPart.material) return;
      const source = (Array.isArray(bodyPart.material)
        ? bodyPart.material[0]
        : bodyPart.material) as THREE.MeshStandardMaterial | undefined;
      if (!source) return;

      const targetAniso = Math.max(1, Math.min(16, Math.round(anisotropy)));
      // Sharp textures at grazing angles (GLTF textures default to no anisotropic filtering).
      for (const tex of [source.map, source.normalMap, source.roughnessMap, source.metalnessMap]) {
        if (tex && tex.anisotropy !== targetAniso) {
          tex.anisotropy = targetAniso;
          tex.needsUpdate = true;
        }
      }
      const bodyMat = new THREE.MeshPhysicalMaterial({
        map: source.map,
        normalMap: source.normalMap,
        normalScale: source.normalScale ? source.normalScale.clone() : new THREE.Vector2(1, 1),
        roughnessMap: source.roughnessMap,
        metalnessMap: source.metalnessMap,
        roughness: 0.14,
        metalness: 0.64,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.95,
      });
      // Repaint only the blue bodywork and illuminate pure crimson taillight clusters (leaving gold bowtie intact).
      bodyMat.onBeforeCompile = (shader) => {
        shader.uniforms.uPaint = paint;
        shader.uniforms.uTailGlow = tailGlow;
        shader.fragmentShader =
          'uniform vec3 uPaint;\nuniform float uTailGlow;\n' +
          shader.fragmentShader
            .replace(
              '#include <map_fragment>',
              `#include <map_fragment>
               float paintArea = smoothstep(0.12, 0.30, diffuseColor.b - max(diffuseColor.r, diffuseColor.g * 0.82));
               diffuseColor.rgb = mix(diffuseColor.rgb, uPaint * clamp(diffuseColor.b * 1.44, 0.0, 1.3), paintArea);`
            )
            .replace(
              '#include <emissivemap_fragment>',
              `#include <emissivemap_fragment>
               float maxGB = max(diffuseColor.g, diffuseColor.b);
               float tailArea = smoothstep(0.28, 0.52, diffuseColor.r - maxGB * 1.45) * smoothstep(0.26, 0.52, diffuseColor.r);
               totalEmissiveRadiance += vec3(1.0, 0.035, 0.025) * tailArea * uTailGlow;`
            );
      };

      const wheelMat = new THREE.MeshPhysicalMaterial({
        map: source.map,
        normalMap: source.normalMap,
        normalScale: source.normalScale ? source.normalScale.clone() : new THREE.Vector2(1, 1),
        roughnessMap: source.roughnessMap,
        metalnessMap: source.metalnessMap,
        roughness: 0.24,
        metalness: 0.94,
        clearcoat: 0.72,
        clearcoatRoughness: 0.08,
        envMapIntensity: 2.05,
      });
      materials.push(bodyMat, wheelMat);

      // Procedural meshes to hide. Lights, flames and glows use additive or transparent materials and stay.
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || !o.visible) return;
        const m = mesh.material as THREE.Material;
        if (!Array.isArray(m) && m.transparent && !m.depthWrite) return;
        hidden.push(o);
      });

      const place = (name: string, mat: THREE.Material) => {
        const part = gltf.scene.getObjectByName(name) as THREE.Mesh | undefined;
        if (!part || !part.geometry) return null;
        const mesh = new THREE.Mesh(part.geometry, mat);
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        added.push(mesh);
        return { mesh, at: part.position };
      };

      const placedBody = place('body', bodyMat);
      if (placedBody) bodyTiltGroup.add(placedBody.mesh);
      for (let i = 0; i < 4; i++) {
        const placed = place(`wheel_${i}`, wheelMat);
        if (!placed) continue;
        const { mesh, at } = placed;
        const side = at.x < 0 ? -1 : 1;
        const front = at.z < 0;
        const wheel = wheels.find((w) => w.side === side && w.isFront === front);
        if (!wheel) continue;
        wheel.xLocal = at.x;
        wheel.zLocal = at.z;
        wheel.steerPivot.position.set(at.x, at.y, at.z);
        wheel.baseY = at.y;
        wheel.spinGroup.add(mesh);
      }
      apply();
    })
    .catch((error) => console.warn('Car model failed to load', error));

  return {
    setPaintColor: (hex: string) => {
      paint.value.set(hex);
    },
    setTailGlow: (glow: number) => {
      tailGlow.value = glow;
    },
    setInteriorView: (active: boolean) => {
      interior = active;
      apply();
    },
    dispose: () => {
      disposed = true;
      // Geometry and textures are shared through the cache; only the per-car material is ours.
      materials.forEach((m) => m.dispose());
    },
  };
}

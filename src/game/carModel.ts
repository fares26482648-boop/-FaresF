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
  colorHex: string
) {
  const paint = { value: new THREE.Color(colorHex) };
  const materials: THREE.Material[] = [];
  const added: THREE.Object3D[] = [];
  const hidden: THREE.Object3D[] = [];
  let interior = false;
  let disposed = false;

  const apply = () => {
    for (const o of added) o.visible = !interior;
    for (const o of hidden) o.visible = interior;
  };

  load(spec.modelUrl!)
    .then((gltf) => {
      if (disposed) return;
      const material = (
        (gltf.scene.getObjectByName('body') as THREE.Mesh).material as THREE.MeshStandardMaterial
      ).clone();
      // Repaint only the blue bodywork of the texture; glass, lights and trim keep their colours.
      material.onBeforeCompile = (shader) => {
        shader.uniforms.uPaint = paint;
        shader.fragmentShader = 'uniform vec3 uPaint;\n' + shader.fragmentShader.replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           float paintArea = smoothstep(0.12, 0.3, diffuseColor.b - diffuseColor.r);
           diffuseColor.rgb = mix(diffuseColor.rgb, uPaint * clamp(diffuseColor.b * 1.15, 0.0, 1.1), paintArea);`
        );
      };
      material.envMapIntensity = 0.9;
      materials.push(material);

      // Procedural meshes to hide. Lights, flames and glows use additive or transparent materials and stay.
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || !o.visible) return;
        const m = mesh.material as THREE.Material;
        if (!Array.isArray(m) && m.transparent && !m.depthWrite) return;
        hidden.push(o);
      });

      const place = (name: string) => {
        const source = gltf.scene.getObjectByName(name) as THREE.Mesh;
        const mesh = new THREE.Mesh(source.geometry, material);
        mesh.castShadow = mesh.receiveShadow = true;
        added.push(mesh);
        return { mesh, at: source.position };
      };

      bodyTiltGroup.add(place('body').mesh);
      for (let i = 0; i < 4; i++) {
        const { mesh, at } = place(`wheel_${i}`);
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

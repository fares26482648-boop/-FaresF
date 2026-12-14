import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { CarSpec } from './types';
import type { WheelAssembly } from './carBuilder';

const cache = new Map<string, Promise<GLTF>>();
let sharedLoader: GLTFLoader | null = null;

function getLoader(): GLTFLoader {
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
    const draco = new DRACOLoader();
    draco.setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
    sharedLoader.setDRACOLoader(draco);
    sharedLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return sharedLoader;
}

function load(url: string): Promise<GLTF> {
  let p = cache.get(url);
  if (!p) {
    p = getLoader().loadAsync(`${import.meta.env.BASE_URL}${url}`);
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}

/**
 * Swaps procedural body and wheels for a realistic production 3D car model once loaded.
 * Seamlessly handles multi-part rigs (Ferrari, Porsche, Lamborghini, Nissan, Camaro)
 * with animated rotating & steering wheels and real-time PBR clearcoat paint recoloring.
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
  const paintMaterials: THREE.MeshStandardMaterial[] = [];
  const tailMaterials: THREE.MeshStandardMaterial[] = [];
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
      const targetAniso = Math.max(1, Math.min(16, Math.round(anisotropy)));

      // Clone scene hierarchy so multiple cars can share the same model concurrently
      const carScene = gltf.scene.clone(true);
      bodyTiltGroup.add(carScene);
      added.push(carScene);

      // Auto-scale model if original size is out of bounds
      const rawBox = new THREE.Box3().setFromObject(carScene);
      const rawSize = new THREE.Vector3();
      rawBox.getSize(rawSize);
      if (rawSize.z > 5.8 || rawSize.z < 3.0) {
        const targetLen = Math.abs(spec.wheelBaseRear - spec.wheelBaseFront) + 1.8;
        const scale = targetLen / (rawSize.z || 4.7);
        carScene.scale.setScalar(scale);
      }
      root.updateMatrixWorld(true);

      const isCamaro = spec.id === 'chevrolet_camaro_1le' && carScene.getObjectByName('body');

      if (isCamaro) {
        const bodyPart = carScene.getObjectByName('body') as THREE.Mesh | undefined;
        if (bodyPart && bodyPart.material) {
          const source = (Array.isArray(bodyPart.material)
            ? bodyPart.material[0]
            : bodyPart.material) as THREE.MeshStandardMaterial | undefined;
          if (source) {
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

            bodyPart.material = bodyMat;
            paintMaterials.push(bodyMat as unknown as THREE.MeshStandardMaterial);
          }
        }

        // Setup Camaro wheels
        for (let i = 0; i < 4; i++) {
          const wNode = carScene.getObjectByName(`wheel_${i}`);
          if (!wNode) continue;
          const wBox = new THREE.Box3().setFromObject(wNode);
          const hub = new THREE.Vector3();
          wBox.getCenter(hub);
          root.worldToLocal(hub);

          const side = hub.x < 0 ? -1 : 1;
          const front = hub.z < 0;
          const wheel = wheels.find((w) => w.side === side && w.isFront === front);
          if (!wheel) continue;

          wheel.xLocal = hub.x;
          wheel.zLocal = hub.z;
          wheel.baseY = hub.y;
          wheel.steerPivot.position.set(hub.x, hub.y, hub.z);
          root.updateMatrixWorld(true);

          wheel.spinGroup.attach(wNode);
          added.push(wNode);
        }
      } else {
        // Universal multi-part realistic 3D production models
        let fl = carScene.getObjectByName('wheel-fl-lr') || carScene.getObjectByName('wheel_fl');
        let fr = carScene.getObjectByName('wheel-fr-lr') || carScene.getObjectByName('wheel_fr');
        let rl = carScene.getObjectByName('wheel-rl-lr') || carScene.getObjectByName('wheel_rl');
        let rr = carScene.getObjectByName('wheel-rr-lr') || carScene.getObjectByName('wheel_rr');

        if (!fl) {
          fl = carScene.getObjectByName('wheel_0');
          fr = carScene.getObjectByName('wheel_2');
          rl = carScene.getObjectByName('wheel_1');
          rr = carScene.getObjectByName('wheel_3');
        }

        const wheelPairs = [
          { node: fl, side: -1 as const, isFront: true },
          { node: fr, side: 1 as const, isFront: true },
          { node: rl, side: -1 as const, isFront: false },
          { node: rr, side: 1 as const, isFront: false },
        ];

        // Attach each wheel node to its respective physical steering & spin assembly
        for (const { node, side, isFront } of wheelPairs) {
          if (!node) continue;
          const targetWheel = wheels.find((w) => w.side === side && w.isFront === isFront);
          if (!targetWheel) continue;

          const wBox = new THREE.Box3().setFromObject(node);
          const hub = new THREE.Vector3();
          wBox.getCenter(hub);
          root.worldToLocal(hub);

          targetWheel.xLocal = hub.x;
          targetWheel.zLocal = hub.z;
          targetWheel.baseY = hub.y;
          targetWheel.steerPivot.position.set(hub.x, hub.y, hub.z);
          root.updateMatrixWorld(true);

          targetWheel.spinGroup.attach(node);
          added.push(node);
        }

        // Upgrade materials across the body shell with realistic PBR clearcoat
        carScene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;

          const mList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mList.forEach((m) => {
            if (!m) return;
            const name = (m.name || '').toLowerCase();
            for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap'] as const) {
              const tex = (m as any)[key] as THREE.Texture | undefined;
              if (tex && tex.anisotropy !== targetAniso) {
                tex.anisotropy = targetAniso;
                tex.needsUpdate = true;
              }
            }
            if (/paint|carosserie|body_color|body|exterior|color/i.test(name)) {
              if (m instanceof THREE.MeshStandardMaterial) {
                m.color.copy(paint.value);
                m.roughness = 0.12;
                m.metalness = 0.65;
                if ('clearcoat' in m) {
                  (m as any).clearcoat = 1.0;
                  (m as any).clearcoatRoughness = 0.04;
                  (m as any).envMapIntensity = 2.0;
                }
                paintMaterials.push(m);
              }
            } else if (/glass|windshield|window/i.test(name)) {
              if (m instanceof THREE.MeshStandardMaterial) {
                m.transparent = true;
                m.opacity = 0.45;
                m.roughness = 0.04;
                if ('clearcoat' in m) (m as any).clearcoat = 1.0;
              }
            } else if (/taillight|light_red|redlight|rear_light/i.test(name)) {
              if (m instanceof THREE.MeshStandardMaterial) {
                tailMaterials.push(m);
              }
            }
          });
        });
      }

      // Hide procedural body meshes while keeping lights, beams, and flame cones
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || !o.visible) return;
        if (added.includes(o)) return;
        const m = mesh.material as THREE.Material;
        if (!Array.isArray(m) && m.transparent && !m.depthWrite) return;
        // Keep lighting halos, beams, ground pools, shadow plane, and exhaust backfire cones
        if (
          o.name === 'headBeam' ||
          o.name === 'headGround' ||
          o.name === 'shadowPlane' ||
          mesh.geometry?.type === 'ConeGeometry' ||
          mesh.geometry?.type === 'PlaneGeometry'
        ) {
          return;
        }
        hidden.push(o);
      });

      apply();
    })
    .catch((error) => console.warn('Car model failed to load', error));

  return {
    setPaintColor: (hex: string) => {
      paint.value.set(hex);
      paintMaterials.forEach((m) => {
        m.color.copy(paint.value);
      });
    },
    setTailGlow: (glow: number) => {
      tailGlow.value = glow;
      tailMaterials.forEach((m) => {
        m.emissive = new THREE.Color(0xff1818);
        m.emissiveIntensity = 0.2 + glow * 2.5;
      });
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

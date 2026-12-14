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

/** Preloads all catalog GLB models in parallel so cars appear instantly without stutter. */
export function preloadCarModels(urls: string[]): void {
  for (const url of urls) {
    if (url) void load(url).catch(() => undefined);
  }
}

function getModelRotationY(url: string): number {
  if (url.includes('2009_renault_megane_grand_tour')) return Math.PI;
  if (url.includes('2003_ford_e-450_ambulance')) return Math.PI;
  if (url.includes('2017_lotus_exige_cup_380')) return Math.PI;
  if (url.includes('2018_aston_martin_vantage_gte')) return Math.PI;
  return 0; // camaro natively faces -Z
}

function findModelWheels(carScene: THREE.Object3D): {
  fl?: THREE.Object3D;
  fr?: THREE.Object3D;
  rl?: THREE.Object3D;
  rr?: THREE.Object3D;
} {
  let fl = carScene.getObjectByName('wheel_fl');
  let fr = carScene.getObjectByName('wheel_fr');
  let rl = carScene.getObjectByName('wheel_rl');
  let rr = carScene.getObjectByName('wheel_rr');

  if (!fl) {
    fl = carScene.getObjectByName('wheel_0');
    fr = carScene.getObjectByName('wheel_2');
    rl = carScene.getObjectByName('wheel_1');
    rr = carScene.getObjectByName('wheel_3');
  }

  return { fl: fl || undefined, fr: fr || undefined, rl: rl || undefined, rr: rr || undefined };
}

function hasBakedWheels(url: string): boolean {
  return url.includes('2009_renault_megane_grand_tour') || url.includes('2003_ford_e-450_ambulance');
}

interface WheelRigPlan {
  wheel: WheelAssembly;
  hub: THREE.Vector3;
  parts: THREE.Object3D[];
}

/**
 * Computes wheel hub positions in detached upright carScene space (yaw=0, pitch=0, roll=0)
 * so parent rotation/tilt during async load can never corrupt wheel placement or bounding boxes.
 */
function planMultiPartWheelsByQuadrant(
  carScene: THREE.Object3D,
  wheels: WheelAssembly[],
  matcher: (node: THREE.Object3D) => boolean
): WheelRigPlan[] {
  const parts: THREE.Object3D[] = [];
  carScene.traverse((child) => {
    if (matcher(child)) parts.push(child);
  });
  if (parts.length < 4) return [];

  const buckets = new Map<string, THREE.Object3D[]>();
  const box = new THREE.Box3();
  const center = new THREE.Vector3();

  for (const part of parts) {
    box.setFromObject(part);
    if (box.isEmpty()) continue;
    box.getCenter(center);
    const side = center.x < 0 ? -1 : 1;
    const isFront = center.z < 0;
    const key = `${side}_${isFront ? 'F' : 'R'}`;
    const list = buckets.get(key) || [];
    list.push(part);
    buckets.set(key, list);
  }

  if (buckets.size < 4) return [];

  const plans: WheelRigPlan[] = [];
  for (const [key, list] of buckets.entries()) {
    const side: -1 | 1 = key.startsWith('-1_') ? -1 : 1;
    const isFront = key.endsWith('_F');
    const targetWheel = wheels.find((w) => w.side === side && w.isFront === isFront);
    if (!targetWheel) continue;

    const combined = new THREE.Box3();
    for (const part of list) {
      combined.expandByObject(part);
    }
    const hub = new THREE.Vector3();
    combined.getCenter(hub);
    plans.push({ wheel: targetWheel, hub, parts: list });
  }
  return plans;
}

function hardenAndCloneGlbMaterial(
  srcMat: THREE.Material,
  clonedMap: Map<THREE.Material, THREE.Material>,
  disposableMats: THREE.Material[],
  preserveOriginalMaterials: boolean,
  targetAniso: number,
  paint: { value: THREE.Color },
  paintMaterials: THREE.MeshStandardMaterial[],
  tailMaterials: THREE.MeshStandardMaterial[]
): { mat: THREE.Material; isTransparentOverlay: boolean } {
  const existing = clonedMap.get(srcMat);
  if (existing) {
    const nm = (existing.name || '').toLowerCase();
    const isOverlay =
      existing.transparent ||
      /glass|windshield|window|badge|grill|alpha|add|glow|break|nozwrite/i.test(nm);
    return { mat: existing, isTransparentOverlay: isOverlay };
  }

  const mat = srcMat.clone();
  clonedMap.set(srcMat, mat);
  disposableMats.push(mat);

  if (!(mat instanceof THREE.MeshStandardMaterial)) {
    return { mat, isTransparentOverlay: Boolean(mat.transparent) };
  }

  const name = (mat.name || '').toLowerCase();
  for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap'] as const) {
    const tex = mat[key] as THREE.Texture | null | undefined;
    if (tex && tex.anisotropy !== targetAniso) {
      tex.anisotropy = targetAniso;
      tex.needsUpdate = true;
    }
  }

  // Draw both sides so thin panels & fenders never vanish at grazing angles
  mat.side = THREE.DoubleSide;

  // Disable KHR_materials_transmission (causes extra pass / invisible body artifacts with HDR bloom)
  const phys = mat as THREE.MeshPhysicalMaterial;
  const hadTransmission = typeof phys.transmission === 'number' && phys.transmission > 0;
  if (hadTransmission) {
    phys.transmission = 0;
    if ('thickness' in phys) phys.thickness = 0;
    if ('ior' in phys) phys.ior = 1.45;
  }

  const isExplicitOpaque = /black_opaque|surr|opaque/i.test(name);
  const isDecalOrAdditive = /badge|grill|alphaadd|layer92|nozwrite|breaks/i.test(name);
  const isNamedGlass = /glass|windshield|window|light_glass|red_glass/i.test(name);
  const isAnonymousAlphaGlass =
    !isExplicitOpaque && !isDecalOrAdditive && mat.transparent && mat.opacity < 0.96;
  const isGlassLike = (hadTransmission || isNamedGlass || isAnonymousAlphaGlass) && !isExplicitOpaque;

  if (isGlassLike && !isDecalOrAdditive) {
    mat.transparent = true;
    mat.depthWrite = false;
    mat.opacity = Math.min(Math.max(mat.opacity || 0.36, 0.24), 0.52);
    mat.roughness = Math.min(mat.roughness, 0.08);
    if ('clearcoat' in phys) phys.clearcoat = 1.0;
    phys.envMapIntensity = 1.85;
    mat.needsUpdate = true;
    return { mat, isTransparentOverlay: true };
  }

  if (isDecalOrAdditive && mat.transparent) {
    mat.depthWrite = false;
    if (/taillight|breaks/i.test(name)) {
      tailMaterials.push(mat);
    }
    mat.needsUpdate = true;
    return { mat, isTransparentOverlay: true };
  }

  // Guarantee solid opaque visibility on body, chassis, rims, tires, interior
  mat.transparent = false;
  mat.opacity = 1.0;
  mat.depthWrite = true;
  mat.alphaTest = 0;

  const isTailLight =
    /taillight|light_red|redlight|rear_light|breaks/i.test(name) ||
    (/emiss/i.test(name) && !/int|sw_|dash|steer|cabin/i.test(name));
  const isHeadLight = /headlight|e_light/i.test(name);

  if (isTailLight) {
    tailMaterials.push(mat);
  } else if (!isHeadLight && !/sw_emiss|emiss_int/i.test(name)) {
    // Prevent accidental GLTF self-emission (e.g. bright glowing alloy rims on Lotus)
    mat.emissive.setRGB(0, 0, 0);
    mat.emissiveIntensity = 0;
  }

  if (
    !preserveOriginalMaterials &&
    /paint|carosserie|body_color|body|exterior|color|coat|main|coloured/i.test(name) &&
    !/interior|seat|carpet|dash|leather/i.test(name)
  ) {
    mat.color.copy(paint.value);
    mat.roughness = 0.14;
    mat.metalness = 0.62;
    if ('clearcoat' in phys) {
      phys.clearcoat = 1.0;
      phys.clearcoatRoughness = 0.04;
      phys.envMapIntensity = 2.0;
    }
    paintMaterials.push(mat);
  }

  mat.needsUpdate = true;
  return { mat, isTransparentOverlay: false };
}

/**
 * Loads and rigs a production GLB 3D car model from public/cars/ directly onto the chassis root.
 * Zero procedural car body or wheel fallback meshes are used.
 */
export function attachCarModel(
  spec: CarSpec,
  bodyTiltGroup: THREE.Group,
  root: THREE.Group,
  wheels: WheelAssembly[],
  colorHex: string,
  anisotropy = 8,
  lightweight = false
) {
  const paint = { value: new THREE.Color(colorHex) };
  const tailGlow = { value: 0.14 };
  const paintMaterials: THREE.MeshStandardMaterial[] = [];
  const tailMaterials: THREE.MeshStandardMaterial[] = [];
  const disposableMats: THREE.Material[] = [];
  let wetness = 0;
  let dust = 0;
  let envEnabled = true;
  let disposed = false;

  const applySurfaceSheen = () => {
    const w = THREE.MathUtils.clamp(wetness, 0, 1);
    const d = THREE.MathUtils.clamp(dust, 0, 1) * (1 - w * 0.85);
    for (const m of paintMaterials) {
      m.roughness = THREE.MathUtils.clamp(0.14 - w * 0.05 + d * 0.3, 0.06, 0.55);
      if ('clearcoat' in m) {
        const phys = m as THREE.MeshPhysicalMaterial;
        phys.clearcoat = 1.0 - d * 0.58;
        phys.clearcoatRoughness = THREE.MathUtils.clamp(0.04 - w * 0.02 + d * 0.28, 0.02, 0.45);
        phys.envMapIntensity = envEnabled ? 1.95 : 0;
      }
    }
  };

  if (!spec.modelUrl) {
    return {
      setPaintColor: (hex: string) => paint.value.set(hex),
      setTailGlow: (glow: number) => {
        tailGlow.value = glow;
      },
      setEnvMap: (enabled: boolean) => {
        envEnabled = enabled;
      },
      setSurfaceState: (w: number, d: number) => {
        wetness = w;
        dust = d;
      },
      setInteriorView: (_active: boolean) => {},
      dispose: () => {
        disposed = true;
      },
    };
  }

  load(spec.modelUrl)
    .then((gltf) => {
      if (disposed) return;
      const targetAniso = Math.max(1, Math.min(16, Math.round(anisotropy)));
      const clonedMatMap = new Map<THREE.Material, THREE.Material>();

      // Clone scene hierarchy so multiple cars share geometry/textures safely
      const carScene = gltf.scene.clone(true);

      // Remove duplicate LOD mesh stacked over the primary Ford E-450 ambulance mesh
      const url = spec.modelUrl || '';
      if (url.includes('2003_ford_e-450_ambulance')) {
        const dupLod = carScene.getObjectByName('LOD');
        if (dupLod && dupLod.parent) dupLod.parent.remove(dupLod);
      }

      // 1. Measure, orient, scale, center, and ground IN ISOLATION (parent === null)
      // so root yaw / bodyTiltGroup suspension angles never corrupt Box3 extents!
      const rotY = getModelRotationY(url);
      carScene.position.set(0, 0, 0);
      carScene.rotation.set(0, rotY, 0);
      carScene.scale.setScalar(1);
      carScene.updateMatrixWorld(true);

      const orientedBox = new THREE.Box3().setFromObject(carScene);
      const orientedSize = new THREE.Vector3();
      orientedBox.getSize(orientedSize);

      const targetLen = Math.abs(spec.wheelBaseRear - spec.wheelBaseFront) + 1.8;
      const currentLen = orientedSize.z > 0.001 ? orientedSize.z : 4.6;
      const scale = targetLen / currentLen;
      carScene.scale.setScalar(scale);
      carScene.updateMatrixWorld(true);

      const scaledBox = new THREE.Box3().setFromObject(carScene);
      const scaledCenter = new THREE.Vector3();
      scaledBox.getCenter(scaledCenter);

      carScene.position.set(-scaledCenter.x, -scaledBox.min.y, -scaledCenter.z);
      carScene.matrixAutoUpdate = true;
      carScene.matrixWorldAutoUpdate = true;
      carScene.updateMatrixWorld(true);

      const isCamaro = spec.id === 'chevrolet_camaro_1le' && Boolean(carScene.getObjectByName('body'));
      let wheelPlans: WheelRigPlan[] = [];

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
              envMapIntensity: envEnabled ? 1.95 : 0,
              side: THREE.DoubleSide,
              transparent: false,
              opacity: 1.0,
              depthWrite: true,
            });
            disposableMats.push(bodyMat);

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
            bodyPart.castShadow = !lightweight;
            bodyPart.receiveShadow = true;
            bodyPart.visible = true;
            if (bodyPart.geometry && !bodyPart.geometry.boundingSphere) {
              bodyPart.geometry.computeBoundingSphere();
            }
            paintMaterials.push(bodyMat as unknown as THREE.MeshStandardMaterial);
          }
        }

        // Plan Camaro wheel hubs in detached upright carScene space
        for (let i = 0; i < 4; i++) {
          const wNode = carScene.getObjectByName(`wheel_${i}`);
          if (!wNode) continue;
          wNode.traverse((child) => {
            const wm = child as THREE.Mesh;
            if (!wm.isMesh) return;
            wm.castShadow = !lightweight;
            wm.receiveShadow = true;
            wm.visible = true;
            if (wm.geometry && !wm.geometry.boundingSphere) {
              wm.geometry.computeBoundingSphere();
            }
            const mats = Array.isArray(wm.material) ? wm.material : [wm.material];
            const nextMats = mats.map((mm) => {
              if (!mm) return mm;
              return hardenAndCloneGlbMaterial(
                mm,
                clonedMatMap,
                disposableMats,
                true,
                targetAniso,
                paint,
                paintMaterials,
                tailMaterials
              ).mat;
            });
            wm.material = Array.isArray(wm.material) ? nextMats : nextMats[0];
          });

          const wBox = new THREE.Box3().setFromObject(wNode);
          const hub = new THREE.Vector3();
          wBox.getCenter(hub);
          const side = hub.x < 0 ? -1 : 1;
          const isFront = hub.z < 0;
          const wheel = wheels.find((w) => w.side === side && w.isFront === isFront);
          if (wheel) {
            wheelPlans.push({ wheel, hub, parts: [wNode] });
          }
        }
      } else {
        // Multi-part GLB models (Renault Megane, Ford E-450 Ambulance, Lotus Exige, Aston Martin Vantage GTE)
        if (url.includes('2017_lotus_exige_cup_380')) {
          wheelPlans = planMultiPartWheelsByQuadrant(
            carScene,
            wheels,
            (node) => /^wheel_(FL|FR|RL|RR)_.+_0$/i.test(node.name) && (node as THREE.Mesh).isMesh
          );
        } else if (url.includes('2018_aston_martin_vantage_gte')) {
          wheelPlans = planMultiPartWheelsByQuadrant(carScene, wheels, (node) =>
            /^(?:vantage_gte:)?LOD_A_(TYRE|WHEEL|ROTOR)_mm_(?:tyre|wheel|rotor)\d*$/i.test(node.name)
          );
        } else if (!hasBakedWheels(url)) {
          const foundWheels = findModelWheels(carScene);
          if (foundWheels.fl && foundWheels.fr && foundWheels.rl && foundWheels.rr) {
            const pairs = [
              { node: foundWheels.fl, side: -1 as const, isFront: true },
              { node: foundWheels.fr, side: 1 as const, isFront: true },
              { node: foundWheels.rl, side: -1 as const, isFront: false },
              { node: foundWheels.rr, side: 1 as const, isFront: false },
            ];
            for (const { node, side, isFront } of pairs) {
              const wheel = wheels.find((w) => w.side === side && w.isFront === isFront);
              if (!wheel) continue;
              const wBox = new THREE.Box3().setFromObject(node);
              const hub = new THREE.Vector3();
              wBox.getCenter(hub);
              wheelPlans.push({ wheel, hub, parts: [node] });
            }
          }
        }

        // Harden & clone all materials across the GLB scene cleanly before attaching
        carScene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.visible = true;
          if (mesh.geometry && !mesh.geometry.boundingSphere) {
            mesh.geometry.computeBoundingSphere();
          }

          const rawMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          let hasOverlay = false;
          const nextMats = rawMats.map((m) => {
            if (!m) return m;
            const res = hardenAndCloneGlbMaterial(
              m,
              clonedMatMap,
              disposableMats,
              Boolean(spec.preserveOriginalMaterials),
              targetAniso,
              paint,
              paintMaterials,
              tailMaterials
            );
            if (res.isTransparentOverlay) hasOverlay = true;
            return res.mat;
          });
          mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
          mesh.castShadow = !lightweight && !hasOverlay;
          mesh.receiveShadow = true;
        });
      }

      // Attach oriented carScene to bodyTiltGroup with tilt momentarily zeroed so wheel re-parenting stays exact
      const savedRx = bodyTiltGroup.rotation.x;
      const savedRy = bodyTiltGroup.rotation.y;
      const savedRz = bodyTiltGroup.rotation.z;
      bodyTiltGroup.rotation.set(0, 0, 0);
      bodyTiltGroup.add(carScene);

      for (const plan of wheelPlans) {
        plan.wheel.xLocal = plan.hub.x;
        plan.wheel.zLocal = plan.hub.z;
        plan.wheel.baseY = plan.hub.y;
        plan.wheel.steerPivot.position.set(plan.hub.x, plan.hub.y, plan.hub.z);
        plan.wheel.steerPivot.updateMatrix();
      }
      root.updateMatrixWorld(true);

      for (const plan of wheelPlans) {
        for (const part of plan.parts) {
          plan.wheel.spinGroup.attach(part);
        }
      }

      bodyTiltGroup.rotation.set(savedRx, savedRy, savedRz);
      applySurfaceSheen();
      root.updateMatrixWorld(true);
    })
    .catch((error) => console.warn(`Car model failed to load (${spec.modelUrl}):`, error));

  return {
    setPaintColor: (hex: string) => {
      paint.value.set(hex);
      paintMaterials.forEach((m) => {
        if (!spec.preserveOriginalMaterials && m instanceof THREE.MeshStandardMaterial) {
          m.color.copy(paint.value);
          m.needsUpdate = true;
        }
      });
    },
    setTailGlow: (glow: number) => {
      tailGlow.value = glow;
      tailMaterials.forEach((m) => {
        m.emissive.setHex(0xff1818);
        m.emissiveIntensity = 0.2 + glow * 2.5;
      });
    },
    setEnvMap: (enabled: boolean) => {
      envEnabled = enabled;
      applySurfaceSheen();
    },
    setSurfaceState: (w: number, d: number) => {
      wetness = w;
      dust = d;
      applySurfaceSheen();
    },
    setInteriorView: (_active: boolean) => {
      // Never hide the GLB car model; hood/cowl camera sits cleanly above the front deck.
    },
    dispose: () => {
      disposed = true;
      for (const m of disposableMats) m.dispose();
      disposableMats.length = 0;
    },
  };
}

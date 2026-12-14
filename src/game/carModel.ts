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

function getModelRotationY(url: string): number {
  if (url.includes('centenario')) return Math.PI / 2; // front along -X -> rotate 90 deg to -Z
  if (url.includes('carrera')) return Math.PI; // front at +Z -> rotate 180 deg to -Z
  if (url.includes('concept')) return Math.PI; // front at +Z -> rotate 180 deg to -Z
  if (url.includes('g63')) return Math.PI; // front at +Z -> rotate 180 deg to -Z
  if (url.includes('sedan')) return Math.PI; // front at +Z -> rotate 180 deg to -Z
  if (url.includes('offroad')) return Math.PI; // front at +Z -> rotate 180 deg to -Z
  if (url.includes('suv')) return Math.PI; // front at +Z -> rotate 180 deg to -Z
  if (url.includes('2009_renault_megane_grand_tour')) return Math.PI; // front at +Z -> rotate 180 deg to -Z
  if (url.includes('2003_ford_e-450_ambulance')) return Math.PI; // front at +Z -> rotate 180 deg to -Z
  if (url.includes('2017_lotus_exige_cup_380')) return Math.PI; // front at +Z -> rotate 180 deg to -Z
  if (url.includes('2018_aston_martin_vantage_gte')) return Math.PI; // front at +Z -> rotate 180 deg to -Z
  return 0; // camaro and ferrari natively face -Z
}

function findModelWheels(carScene: THREE.Object3D): {
  fl?: THREE.Object3D;
  fr?: THREE.Object3D;
  rl?: THREE.Object3D;
  rr?: THREE.Object3D;
} {
  // Ferrari 458:
  let fl = carScene.getObjectByName('wheel_fl');
  let fr = carScene.getObjectByName('wheel_fr');
  let rl = carScene.getObjectByName('wheel_rl');
  let rr = carScene.getObjectByName('wheel_rr');

  // Centenario / Aventador:
  if (!fl) {
    fl = carScene.getObjectByName('Obj_Rim_T0A_FL') || carScene.getObjectByName('Obj_WheelHub_FL');
    fr = carScene.getObjectByName('Obj_Rim_T0A_FR') || carScene.getObjectByName('Obj_WheelHub_FR');
    rl = carScene.getObjectByName('Obj_Rim_T0A_RL') || carScene.getObjectByName('Obj_WheelHub_RL');
    rr = carScene.getObjectByName('Obj_Rim_T0A_RR') || carScene.getObjectByName('Obj_WheelHub_RR');
  }

  // Concept / Hypercar:
  if (!fl) {
    fl = carScene.getObjectByName('WheelFrontL');
    fr = carScene.getObjectByName('WheelFrontR');
    rl = carScene.getObjectByName('WheelRearL');
    rr = carScene.getObjectByName('WheelRearR');
  }

  // G63 / Mercedes SUV:
  if (!fl) {
    fl = carScene.getObjectByName('3DWheel Front L') || carScene.getObjectByName('3DWheel_Front_L');
    fr = carScene.getObjectByName('3DWheel Front R') || carScene.getObjectByName('3DWheel_Front_R');
    rl = carScene.getObjectByName('3DWheel Rear L') || carScene.getObjectByName('3DWheel_Rear_L');
    rr = carScene.getObjectByName('3DWheel Rear R') || carScene.getObjectByName('3DWheel_Rear_R');
  }

  // Camaro:
  if (!fl) {
    fl = carScene.getObjectByName('wheel_0');
    fr = carScene.getObjectByName('wheel_2');
    rl = carScene.getObjectByName('wheel_1');
    rr = carScene.getObjectByName('wheel_3');
  }

  // BMW Sedan / M-Power:
  if (!fl) {
    carScene.traverse((child) => {
      const name = child.name;
      if (/3DWheel Front L/i.test(name) && !fl) fl = child;
      if (/3DWheel Front R/i.test(name) && !fr) fr = child;
      if (/3DWheel Rear L/i.test(name) && !rl) rl = child;
      if (/3DWheel Rear R/i.test(name) && !rr) rr = child;
    });
  }

  return { fl: fl || undefined, fr: fr || undefined, rl: rl || undefined, rr: rr || undefined };
}

function hasBakedWheels(url: string): boolean {
  return url.includes('2009_renault_megane_grand_tour') || url.includes('2003_ford_e-450_ambulance');
}

function rigMultiPartWheelsByQuadrant(
  carScene: THREE.Object3D,
  root: THREE.Group,
  wheels: WheelAssembly[],
  added: THREE.Object3D[],
  matcher: (node: THREE.Object3D) => boolean
): boolean {
  const parts: THREE.Object3D[] = [];
  carScene.traverse((child) => {
    if (matcher(child)) parts.push(child);
  });
  if (parts.length < 4) return false;

  const buckets = new Map<string, THREE.Object3D[]>();
  const box = new THREE.Box3();
  const center = new THREE.Vector3();

  for (const part of parts) {
    box.setFromObject(part);
    if (box.isEmpty()) continue;
    box.getCenter(center);
    root.worldToLocal(center);
    const side = center.x < 0 ? -1 : 1;
    const isFront = center.z < 0;
    const key = `${side}_${isFront ? 'F' : 'R'}`;
    const list = buckets.get(key) || [];
    list.push(part);
    buckets.set(key, list);
  }

  if (buckets.size < 4) return false;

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
    root.worldToLocal(hub);

    targetWheel.xLocal = hub.x;
    targetWheel.zLocal = hub.z;
    targetWheel.baseY = hub.y;
    targetWheel.steerPivot.position.set(hub.x, hub.y, hub.z);
    targetWheel.steerPivot.updateMatrix();
    root.updateMatrixWorld(true);

    for (const part of list) {
      targetWheel.spinGroup.attach(part);
      added.push(part);
    }
  }
  return true;
}

function hardenGlbMaterial(
  mat: THREE.Material,
  preserveOriginalMaterials: boolean,
  targetAniso: number,
  paint: { value: THREE.Color },
  paintMaterials: THREE.MeshStandardMaterial[],
  tailMaterials: THREE.MeshStandardMaterial[]
) {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return;

  const name = (mat.name || '').toLowerCase();
  for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap'] as const) {
    const tex = mat[key] as THREE.Texture | null | undefined;
    if (tex && tex.anisotropy !== targetAniso) {
      tex.anisotropy = targetAniso;
      tex.needsUpdate = true;
    }
  }

  // Always draw both sides so thin or single-sided car panels never disappear at grazing angles
  mat.side = THREE.DoubleSide;

  // Disable KHR_materials_transmission — it triggers an extra render pass that conflicts with
  // EffectComposer HDR bloom and makes cars appear ghostly or invisible on mobile/software WebGL.
  const phys = mat as THREE.MeshPhysicalMaterial;
  const hadTransmission = typeof phys.transmission === 'number' && phys.transmission > 0;
  if (hadTransmission) {
    phys.transmission = 0;
    if ('thickness' in phys) phys.thickness = 0;
    if ('ior' in phys) phys.ior = 1.45;
  }

  const isGlassLike =
    hadTransmission || /glass|windshield|window|light_glass|red_glass/i.test(name);
  const isDecalOrAdditive =
    !isGlassLike && /badge|grill|alpha|add|glow|break|nozwrite/i.test(name);

  if (isGlassLike && (hadTransmission || mat.transparent || mat.opacity < 0.99 || !/black_opaque|surr/i.test(name))) {
    if (!/black_opaque|surr/i.test(name)) {
      mat.transparent = true;
      mat.depthWrite = false;
      mat.opacity = Math.min(Math.max(mat.opacity || 0.35, 0.22), 0.45);
      mat.roughness = Math.min(mat.roughness, 0.08);
      if ('clearcoat' in phys) phys.clearcoat = 1.0;
      phys.envMapIntensity = 1.8;
      mat.needsUpdate = true;
      return;
    }
  }

  if (isDecalOrAdditive && mat.transparent) {
    mat.depthWrite = false;
    mat.needsUpdate = true;
    return;
  }

  // Solid / opaque body, chassis, rim, tire, interior panels — guarantee full visibility
  if (!mat.transparent || /opaque/i.test(name) || !isGlassLike) {
    if (!isGlassLike && !isDecalOrAdditive) {
      mat.transparent = false;
      mat.opacity = 1.0;
      mat.depthWrite = true;
      mat.alphaTest = 0;
    }
  }

  if (
    !preserveOriginalMaterials &&
    /paint|carosserie|body_color|body|exterior|color|coat|main|coloured/i.test(name) &&
    !/interior|seat|carpet|dash|leather/i.test(name)
  ) {
    mat.color.copy(paint.value);
    mat.roughness = 0.12;
    mat.metalness = 0.65;
    if ('clearcoat' in phys) {
      phys.clearcoat = 1.0;
      phys.clearcoatRoughness = 0.04;
      phys.envMapIntensity = 2.0;
    }
    paintMaterials.push(mat);
  } else if (
    /taillight|light_red|redlight|rear_light/i.test(name) ||
    (/emiss/i.test(name) && !/int|sw_|dash|steer|cabin/i.test(name))
  ) {
    tailMaterials.push(mat);
  }

  mat.needsUpdate = true;
}

/**
 * Swaps procedural body and wheels for a realistic production 3D car model once loaded.
 * Seamlessly handles multi-part rigs (Ferrari, Porsche, Lamborghini, Nissan, Camaro, BMW, Mercedes)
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
      // Remove duplicate LOD mesh stacked over the primary Ford E-450 ambulance mesh
      if ((spec.modelUrl || '').includes('2003_ford_e-450_ambulance')) {
        const dupLod = carScene.getObjectByName('LOD');
        if (dupLod && dupLod.parent) dupLod.parent.remove(dupLod);
      }
      bodyTiltGroup.add(carScene);
      added.push(carScene);

      // 1. Orient model so front faces forward (-Z)
      const rotY = getModelRotationY(spec.modelUrl || '');
      carScene.rotation.y = rotY;
      carScene.updateMatrixWorld(true);

      // 2. Measure oriented bounding box and scale to realistic automotive proportions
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

      // 3. Center horizontally and longitudinally
      carScene.position.x = -scaledCenter.x;
      carScene.position.z = -scaledCenter.z;

      // 4. Ground alignment (align tire bottom flush with ground)
      carScene.position.y = -scaledBox.min.y;
      carScene.matrixAutoUpdate = true;
      carScene.matrixWorldAutoUpdate = true;
      carScene.updateMatrixWorld(true);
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
              side: THREE.DoubleSide,
              transparent: false,
              opacity: 1.0,
              depthWrite: true,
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
            bodyPart.castShadow = true;
            bodyPart.receiveShadow = true;
            bodyPart.visible = true;
            if (bodyPart.geometry && !bodyPart.geometry.boundingSphere) {
              bodyPart.geometry.computeBoundingSphere();
            }
            paintMaterials.push(bodyMat as unknown as THREE.MeshStandardMaterial);
          }
        }

        // Setup Camaro wheels
        for (let i = 0; i < 4; i++) {
          const wNode = carScene.getObjectByName(`wheel_${i}`);
          if (!wNode) continue;
          wNode.traverse((child) => {
            const wm = child as THREE.Mesh;
            if (!wm.isMesh) return;
            wm.castShadow = true;
            wm.receiveShadow = true;
            wm.visible = true;
            if (wm.geometry && !wm.geometry.boundingSphere) {
              wm.geometry.computeBoundingSphere();
            }
            const mats = Array.isArray(wm.material) ? wm.material : [wm.material];
            mats.forEach((mm) => {
              if (mm instanceof THREE.MeshStandardMaterial) {
                mm.side = THREE.DoubleSide;
                mm.transparent = false;
                mm.opacity = 1.0;
                mm.depthWrite = true;
                mm.needsUpdate = true;
              }
            });
          });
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
          wheel.steerPivot.updateMatrix();
          root.updateMatrixWorld(true);

          wheel.spinGroup.attach(wNode);
          added.push(wNode);
        }
      } else {
        // Universal multi-part realistic 3D production models
        const url = spec.modelUrl || '';
        let wheelsRigged = false;

        if (url.includes('2017_lotus_exige_cup_380')) {
          wheelsRigged = rigMultiPartWheelsByQuadrant(carScene, root, wheels, added, (node) =>
            /^wheel_(FL|FR|RL|RR)_.+_0$/i.test(node.name) && (node as THREE.Mesh).isMesh
          );
        } else if (url.includes('2018_aston_martin_vantage_gte')) {
          wheelsRigged = rigMultiPartWheelsByQuadrant(carScene, root, wheels, added, (node) =>
            /^(?:vantage_gte:)?LOD_A_(TYRE|WHEEL|ROTOR)_mm_(?:tyre|wheel|rotor)\d*$/i.test(node.name)
          );
        }

        if (!wheelsRigged) {
          const foundWheels = findModelWheels(carScene);
          if (foundWheels.fl && foundWheels.fr && foundWheels.rl && foundWheels.rr) {
            const wheelPairs = [
              { node: foundWheels.fl, side: -1 as const, isFront: true },
              { node: foundWheels.fr, side: 1 as const, isFront: true },
              { node: foundWheels.rl, side: -1 as const, isFront: false },
              { node: foundWheels.rr, side: 1 as const, isFront: false },
            ];

            // Attach each wheel node to physical steering & spin assembly
            for (const { node, side, isFront } of wheelPairs) {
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
            wheelsRigged = true;
          }
        }

        // Harden and upgrade materials across the body shell (no transmission glitches, solid opaque panels, DoubleSide)
        carScene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.visible = true;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          if (mesh.geometry && !mesh.geometry.boundingSphere) {
            mesh.geometry.computeBoundingSphere();
          }

          const mList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mList.forEach((m) => {
            if (!m) return;
            hardenGlbMaterial(
              m,
              Boolean(spec.preserveOriginalMaterials),
              targetAniso,
              paint,
              paintMaterials,
              tailMaterials
            );
          });
        });

        // Also harden materials on wheels that were already re-parented to wheel.spinGroup
        if (wheelsRigged) {
          wheels.forEach((w) => {
            w.spinGroup.traverse((o) => {
              const mesh = o as THREE.Mesh;
              if (!mesh.isMesh || !added.some((a) => {
                for (let p: THREE.Object3D | null = o; p; p = p.parent) {
                  if (p === a) return true;
                }
                return false;
              })) return;
              mesh.visible = true;
              mesh.castShadow = true;
              mesh.receiveShadow = true;
              if (mesh.geometry && !mesh.geometry.boundingSphere) {
                mesh.geometry.computeBoundingSphere();
              }
              const mList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              mList.forEach((m) => {
                if (!m) return;
                hardenGlbMaterial(
                  m,
                  Boolean(spec.preserveOriginalMaterials),
                  targetAniso,
                  paint,
                  paintMaterials,
                  tailMaterials
                );
              });
            });
          });
        }

        // If the model did not supply separate wheel nodes (and doesn't have baked-in wheels), keep procedural wheels
        if (!wheelsRigged && !hasBakedWheels(url)) {
          wheels.forEach((w) => {
            w.steerPivot.traverse((child) => {
              if ((child as THREE.Mesh).isMesh) {
                added.push(child);
              }
            });
          });
        }
      }

      // Hide procedural body meshes while keeping lights, beams, and flame cones
      const addedSet = new Set(added);
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || !o.visible) return;
        // The imported GLB root and attached wheel nodes are stored in "addedSet";
        // protect every mesh beneath them from the procedural-body cleanup below.
        let belongsToAddedModel = false;
        for (let parent: THREE.Object3D | null = o; parent; parent = parent.parent) {
          if (addedSet.has(parent)) {
            belongsToAddedModel = true;
            break;
          }
        }
        if (belongsToAddedModel) return;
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
      root.updateMatrixWorld(true);
    })
    .catch((error) => console.warn('Car model failed to load', error));

  return {
    setPaintColor: (hex: string) => {
      paint.value.set(hex);
      paintMaterials.forEach((m) => {
        m.color.copy(paint.value);
        m.needsUpdate = true;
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

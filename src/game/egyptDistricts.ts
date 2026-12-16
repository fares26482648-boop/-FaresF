import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EGYPT_GOVERNORATES } from './egyptData';

type District = { group: THREE.Group; x: number; z: number; radius: number };
export interface EgyptianDistrictWorld {
  update: (x: number, z: number, drawScale: number) => void;
  dispose: () => void;
}

/**
 * Real imported Egyptian urban blocks. This deliberately uses the repository's
 * authored brick-building.glb mesh instead of primitive box-shaped substitutes.
 * Clones share source geometry/materials and are streamed by governorate.
 */
export function buildEgyptianDistricts(
  scene: THREE.Scene,
  mobile: boolean,
  roadDistance: (x: number, z: number) => number,
): EgyptianDistrictWorld {
  const districts: District[] = [];
  const loader = new GLTFLoader();
  let disposed = false;
  let sourceRoot: THREE.Group | null = null;
  const sourceUrl = `${import.meta.env.BASE_URL}models/brick-building.glb`;

  EGYPT_GOVERNORATES.forEach((gov, index) => {
    const group = new THREE.Group();
    group.name = 'EgyptRealBuildings_' + gov.id;
    group.visible = false;
    const radius = gov.radius + 650;
    const rnd = (() => {
      let s = (0xE670 + index * 7919) >>> 0;
      return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
      };
    })();
    const count = mobile
      ? (gov.id === 'cairo' || gov.id === 'giza' || gov.id === 'alexandria' ? 5 : 2)
      : (gov.id === 'cairo' || gov.id === 'giza' || gov.id === 'alexandria' ? 10 : 5);
    const placements: { x: number; z: number; yaw: number; height: number }[] = [];
    for (let i = 0, tries = 0; i < count && tries < count * 15; tries++) {
      const a = rnd() * Math.PI * 2;
      const r = 95 + Math.sqrt(rnd()) * Math.max(40, gov.radius * 0.82);
      const x = gov.x + Math.cos(a) * r;
      const z = gov.z + Math.sin(a) * r;
      if (roadDistance(x, z) < 34) continue;
      placements.push({
        x, z,
        yaw: Math.round(rnd() * 3) * Math.PI * 0.5,
        height: gov.hubKind === 'capital' ? 28 + rnd() * 26 :
          gov.hubKind === 'coastal' ? 22 + rnd() * 22 :
          gov.hubKind === 'nile' ? 13 + rnd() * 13 : 9 + rnd() * 9,
      });
      i++;
    }
    scene.add(group);
    districts.push({ group, x: gov.x, z: gov.z, radius });
    group.userData.placements = placements;
  });

  loader.load(
    sourceUrl,
    (gltf) => {
      if (disposed) return;
      const source = gltf.scene;
      source.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(source);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      bounds.getSize(size);
      bounds.getCenter(center);
      const baseHeight = Math.max(size.y, 0.01);
      sourceRoot = source;
      for (const district of districts) {
        const placements = district.group.userData.placements as {
          x: number; z: number; yaw: number; height: number;
        }[];
        for (const p of placements) {
          const model = source.clone(true);
          model.position.set(
            p.x - center.x * (p.height / baseHeight),
            -bounds.min.y * (p.height / baseHeight),
            p.z - center.z * (p.height / baseHeight)
          );
          model.scale.setScalar(p.height / baseHeight);
          model.rotation.y = p.yaw;
          model.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.castShadow = !mobile;
            mesh.receiveShadow = true;
            // Keep original authored PBR maps/materials intact; no flat recoloring.
          });
          district.group.add(model);
        }
        delete district.group.userData.placements;
      }
    },
    undefined,
    (error) => console.warn('Egypt brick-building.glb failed to load:', error)
  );

  let lastX = Infinity, lastZ = Infinity, lastScale = -1;
  const update = (x: number, z: number, drawScale: number) => {
    if (Math.abs(x - lastX) < 65 && Math.abs(z - lastZ) < 65 && Math.abs(drawScale - lastScale) < 0.01) return;
    lastX = x; lastZ = z; lastScale = drawScale;
    for (const d of districts) {
      const dx = d.x - x, dz = d.z - z;
      const range = d.radius + 820 * drawScale;
      d.group.visible = dx * dx + dz * dz < range * range;
    }
  };
  return {
    update,
    dispose: () => {
      disposed = true;
      districts.forEach((d) => scene.remove(d.group));
      districts.length = 0;
      sourceRoot = null;
    },
  };
}

import * as THREE from 'three';

/**
 * Visual crash damage: pushes the body panels of a car model inward around an impact point
 * (dents, crumpled bumpers and bonnets). Geometry is cloned per car on first damage so shared
 * model assets are never modified, and the original is kept so a repair restores the car.
 */

const WHEEL_LIKE = /wheel|tire|tyre|rim|brake|caliper|disc|glow|shadow|beam|flame|halo/i;

const _toRoot = new THREE.Matrix4();
const _fromRoot = new THREE.Matrix4();
const _rootInv = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _c = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _dirMesh = new THREE.Vector3();
const _n = new THREE.Vector3();
const _disp = new THREE.Vector3();
const _origV = new THREE.Vector3();
const _sphere = new THREE.Sphere();

/** Largest total displacement a vertex may have from its undamaged position (metres). */
const MAX_TOTAL_DEFORM = 0.88;

function isExcluded(mesh: THREE.Object3D, root: THREE.Object3D, exclude?: Set<THREE.Object3D>): boolean {
  let o: THREE.Object3D | null = mesh;
  while (o && o !== root) {
    if (exclude?.has(o)) return true;
    if (o.userData.__isWheelPart) return true;
    if (o.name && WHEEL_LIKE.test(o.name)) return true;
    o = o.parent;
  }
  return false;
}

/**
 * @param root          the car's root object (its world transform defines the local space)
 * @param contactWorld  impact point in world space
 * @param intoWorld     horizontal direction the impact pushes the panels, in world space (into the car)
 * @param depth         dent depth in metres
 * @param radius        affected radius in metres
 * @returns number of moved vertices
 */
export function dentCar(
  root: THREE.Object3D,
  contactWorld: THREE.Vector3,
  intoWorld: THREE.Vector3,
  depth: number,
  radius: number,
  exclude?: Set<THREE.Object3D>
): number {
  root.updateMatrixWorld(true);
  _rootInv.copy(root.matrixWorld).invert();
  const worldScale = Math.max(1e-4, root.matrixWorld.getMaxScaleOnAxis());
  _c.copy(contactWorld).applyMatrix4(_rootInv);
  _dir.copy(intoWorld).transformDirection(_rootInv);
  const rLocal = radius / worldScale;
  const dLocal = depth / worldScale;
  const maxLocal = MAX_TOTAL_DEFORM / worldScale;
  let moved = 0;

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    const geo = mesh.geometry;
    if (!geo) return;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos || pos.count < 24) return;
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (mat && (mat as THREE.Material).transparent) return;
    if (isExcluded(mesh, root, exclude)) return;

    _toRoot.multiplyMatrices(_rootInv, mesh.matrixWorld);
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    if (!geo.boundingSphere) return;
    _sphere.copy(geo.boundingSphere).applyMatrix4(_toRoot);
    if (_sphere.center.distanceTo(_c) > _sphere.radius + rLocal) return;

    // Clone the geometry once per mesh so shared model assets stay untouched.
    if (!mesh.userData.__dmgOrigGeometry) {
      mesh.userData.__dmgOrigGeometry = geo;
      const copy = geo.clone();
      const origPos = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        origPos[i * 3] = pos.getX(i);
        origPos[i * 3 + 1] = pos.getY(i);
        origPos[i * 3 + 2] = pos.getZ(i);
      }
      copy.userData.__origPos = origPos;
      mesh.geometry = copy;
    }
    const g = mesh.geometry;
    const gp = g.getAttribute('position') as THREE.BufferAttribute;
    const gn = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const orig = g.userData.__origPos as Float32Array;
    _fromRoot.copy(_toRoot).invert();
    const meshScale = Math.max(1e-4, _toRoot.getMaxScaleOnAxis());
    const maxMesh = maxLocal / meshScale;
    _dirMesh.copy(_dir).transformDirection(_fromRoot);
    let changed = false;

    for (let i = 0; i < gp.count; i++) {
      _p.fromBufferAttribute(gp, i).applyMatrix4(_toRoot);
      const dx = _p.x - _c.x;
      const dy = _p.y - _c.y;
      const dz = _p.z - _c.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d >= rLocal) continue;
      let f = 1 - d / rLocal;
      f = f * f * (3 - 2 * f);
      const noise = 0.62 + 0.38 * Math.sin(_p.x * 17.3 + _p.y * 9.1 + _p.z * 13.7);
      // Fold-like ridges create a less uniform, more sheet-metal crumple profile around the impact.
      const foldWave = Math.sin(_p.x * 31.0 + _p.z * 24.0) * Math.cos(_p.y * 18.0 + _p.x * 9.0);
      const crumple = (0.42 * Math.sin(_p.x * 23.1 + _p.z * 19.7) + 0.20 * foldWave) * dLocal * f;
      _disp.copy(_dir).multiplyScalar(dLocal * f * noise);
      _disp.x += crumple * 0.6;
      _disp.y += crumple * 0.5 * Math.cos(_p.z * 11.0);
      _p.add(_disp).applyMatrix4(_fromRoot);

      // Limit the accumulated deformation from the undamaged shape.
      _origV.set(orig[i * 3], orig[i * 3 + 1], orig[i * 3 + 2]);
      _n.copy(_p).sub(_origV);
      const total = _n.length();
      if (total > maxMesh) {
        _n.multiplyScalar(maxMesh / total);
        _p.copy(_origV).add(_n);
      }
      gp.setXYZ(i, _p.x, _p.y, _p.z);
      if (gn) {
        _n.fromBufferAttribute(gn, i);
        _n.x += (-_dirMesh.x * 0.5 + Math.sin(_p.y * 31.0) * 0.28) * f;
        _n.y += (-_dirMesh.y * 0.5 + Math.cos(_p.z * 27.0) * 0.28) * f;
        _n.z += (-_dirMesh.z * 0.5 + Math.sin(_p.x * 29.0) * 0.28) * f;
        if (_n.lengthSq() > 1e-6) {
          _n.normalize();
        } else {
          _n.set(0, 1, 0);
        }
        gn.setXYZ(i, _n.x, _n.y, _n.z);
      }
      changed = true;
      moved++;
    }
    if (changed) {
      gp.needsUpdate = true;
      if (gn) gn.needsUpdate = true;
      g.computeBoundingSphere();
      g.computeBoundingBox();
    }
  });
  return moved;
}

/** Restores every damaged panel of `root` to its original shape. */
export function resetCarDamage(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const original = mesh.userData.__dmgOrigGeometry as THREE.BufferGeometry | undefined;
    if (!original) return;
    mesh.geometry.dispose();
    mesh.geometry = original;
    delete mesh.userData.__dmgOrigGeometry;
  });
}

/** تفاصيل مدينة القيادة الحرة: نوافذ منورة بالليل، أعمدة إنارة، ونخيل على الأرصفة. */
import * as THREE from 'three';
import { createSoftGlowTexture } from './textures';
import { palmBillboardGeometry, palmBillboardMaterial } from './palmTree';

/**
 * Lights some windows at night. The mask comes from the facade texture itself
 * (its dark pixels are the panes), so the light lines up with the painted windows.
 */
export function addWindowLights(material: THREE.MeshStandardMaterial, night: { value: number }): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCityNight = night;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCityPos;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvCityPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uCityNight;
varying vec3 vCityPos;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
#ifdef USE_MAP
if (uCityNight > 0.01) {
  vec3 faceNormal = normalize(cross(dFdx(vCityPos), dFdy(vCityPos)));
  float wall = 1.0 - smoothstep(0.35, 0.6, abs(faceNormal.y));
  float pane = 1.0 - smoothstep(0.025, 0.085, dot(texture2D(map, vMapUv).rgb, vec3(0.299, 0.587, 0.114)));
  vec3 room = floor(vec3(vCityPos.x / 5.0, vCityPos.y / 4.2, vCityPos.z / 5.0) + 0.01);
  float pick = fract(sin(dot(room, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float lit = step(0.62, pick) * step(3.0, vCityPos.y);
  vec3 tone = mix(vec3(1.0, 0.62, 0.28), vec3(0.72, 0.84, 1.0), step(0.9, pick));
  totalEmissiveRadiance += tone * pane * wall * lit * uCityNight * 0.9;
}
#endif`,
      );
  };
  material.customProgramCacheKey = () => 'city-window-lights';
  material.needsUpdate = true;
}

export interface StreetSpot {
  x: number;
  y: number;
  z: number;
  /** Unit vector pointing from the sidewalk back to the road. */
  toRoadX: number;
  toRoadZ: number;
}

export function createStreetscape(root: THREE.Object3D, lamps: StreetSpot[], palms: StreetSpot[]) {
  const poleGeo = new THREE.CylinderGeometry(0.1, 0.16, 8, 8);
  const armGeo = new THREE.BoxGeometry(2.2, 0.1, 0.12);
  const headGeo = new THREE.BoxGeometry(0.7, 0.18, 0.34);
  const poolGeo = new THREE.PlaneGeometry(15, 15);
  poolGeo.rotateX(-Math.PI / 2);
  const glowTex = createSoftGlowTexture();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3d444c, roughness: 0.5, metalness: 0.7 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xcfd6dd, emissive: 0xffd59a, emissiveIntensity: 0, roughness: 0.3 });
  const poolMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0xffc27a,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const dummy = new THREE.Object3D();
  const place = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    spots: StreetSpot[],
    pose: (s: StreetSpot) => void,
  ) => {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, spots.length));
    spots.forEach((s, i) => {
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      pose(s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.count = spots.length;
    mesh.computeBoundingSphere();
    root.add(mesh);
    return mesh;
  };
  const reach = (s: StreetSpot, distance: number, height: number) => {
    dummy.position.set(s.x + s.toRoadX * distance, s.y + height, s.z + s.toRoadZ * distance);
    dummy.rotation.y = Math.atan2(-s.toRoadZ, s.toRoadX);
  };

  place(poleGeo, poleMat, lamps, (s) => reach(s, 0, 4));
  place(armGeo, poleMat, lamps, (s) => reach(s, 1.1, 8));
  place(headGeo, headMat, lamps, (s) => reach(s, 2.2, 7.95));
  const pools = place(poolGeo, poolMat, lamps, (s) => reach(s, 3.4, 0.08));
  pools.visible = false;
  place(palmBillboardGeometry(), palmBillboardMaterial(), palms, (s) => {
    dummy.position.set(s.x, s.y - 0.2, s.z);
    dummy.scale.setScalar(0.62 + (Math.abs(Math.sin(s.x * 12.7 + s.z * 7.3)) * 0.22));
  });

  return {
    setNight(night: number) {
      headMat.emissiveIntensity = night * 3.2;
      poolMat.opacity = night * 0.34;
      pools.visible = night > 0.02;
    },
    dispose() {
      [poleGeo, armGeo, headGeo, poolGeo].forEach((g) => g.dispose());
      [poleMat, headMat, poolMat].forEach((m) => m.dispose());
      glowTex.dispose();
    },
  };
}

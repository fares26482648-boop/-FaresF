import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as THREE from 'three';
import {
  buildCollisionGrid,
  buildRoadSurfaceGrid,
  sampleRoadSurface,
  sampleRoadTriangle,
  type RoadTriangle,
} from './trackWorld';

const triangle: RoadTriangle = {
  a: new THREE.Vector3(0, 0, 0),
  b: new THREE.Vector3(10, 5, 0),
  c: new THREE.Vector3(0, 0, 10),
  minX: 0,
  maxX: 10,
  minZ: 0,
  maxZ: 10,
};

test('samples the height from the actual road triangle', () => {
  const sample = sampleRoadTriangle(2, 2, triangle);
  assert.equal(sample.distanceSq, 0);
  assert.equal(sample.y, 1);
});

test('finds the nearest road edge when outside the surface', () => {
  const sample = sampleRoadTriangle(6, 6, triangle);
  assert.equal(sample.distanceSq, 2);
  assert.equal(sample.y, 2.5);
});

test('road spatial query respects its search radius', () => {
  const grid = { '0,0': [triangle] };
  assert.deepEqual(sampleRoadSurface(grid, 2, 2, 10), { distance: 0, y: 1 });
  assert.equal(sampleRoadSurface(grid, 30, 30, 5), null);
});

test('chooses the road height nearest the car when road surfaces overlap', () => {
  const upperTriangle: RoadTriangle = {
    ...triangle,
    a: triangle.a.clone().add(new THREE.Vector3(0, 8, 0)),
    b: triangle.b.clone().add(new THREE.Vector3(0, 8, 0)),
    c: triangle.c.clone().add(new THREE.Vector3(0, 8, 0)),
  };
  const grid = { '0,0': [triangle, upperTriangle] };
  assert.deepEqual(sampleRoadSurface(grid, 2, 2, 10, 9), { distance: 0, y: 9 });
});

test('builds the road index from transformed map mesh triangles', () => {
  const scene = new THREE.Group();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0, 0, 10, 0, 0, 0, 0, 10], 3)
  );
  const road = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  road.name = 'DC_Road2.001_0';
  road.position.set(2, 3, 4);
  scene.add(road);
  scene.updateMatrixWorld(true);

  const grid = buildRoadSurfaceGrid(
    scene,
    'highway',
    new THREE.Vector3(1, 0, 1),
    1,
    2
  );
  assert.deepEqual(sampleRoadSurface(grid, 8.6, 12.6, 1, 4), { distance: 0, y: 4 });
});

test('does not turn map road surfaces or plaza floors into collision walls', () => {
  const scene = new THREE.Group();
  for (const name of [
    'shaidao_54_2_D_lujian_4_0',
    'dibiao_26_3_D_dibiao_4_0',
    'guangchang_1_4_D_concrete_0',
  ]) {
    const geometry = new THREE.BoxGeometry(12, 4, 12);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    mesh.name = name;
    scene.add(mesh);
  }
  scene.updateMatrixWorld(true);

  const solids = buildCollisionGrid(scene, 'paris', new THREE.Vector3(), 0, 1);
  assert.equal(Object.keys(solids).length, 0);
});

test('retains collision on named fence and building geometry', () => {
  const scene = new THREE.Group();
  for (const [name, position] of [
    ['shaidao_54_8_D_qiang_3_0', new THREE.Vector3(0, 2, 0)],
    ['DC_2.013_BuildBase_0', new THREE.Vector3(24, 4, 0)],
  ] as const) {
    const geometry = new THREE.BoxGeometry(8, 6, 1);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    mesh.name = name;
    mesh.position.copy(position);
    scene.add(mesh);
  }
  scene.updateMatrixWorld(true);

  const solids = buildCollisionGrid(scene, 'paris', new THREE.Vector3(), 0, 1);
  assert.ok(Object.values(solids).flat().length >= 2);
});

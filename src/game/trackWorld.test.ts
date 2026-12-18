import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as THREE from 'three';
import {
  buildCollisionGrid,
  buildRoadSurfaceGrid,
  getRoadMeshPlanarCentroid,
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
    new THREE.Vector3(1, 7, 1),
    1,
    2
  );
  assert.deepEqual(sampleRoadSurface(grid, 8.6, 12.6, 1, 4), { distance: 0, y: 4 });
});

test('does not turn map road surfaces or plaza floors into collision walls', () => {
  const scene = new THREE.Group();
  for (const name of [
    'DC_Road2001_0',
    'dibiao_26_3_D_dibiao_4_0',
    'guangchang_1_4_D_concrete_0',
    'DC_Track23.004_Concrete.001_0',
  ]) {
    const geometry = new THREE.BoxGeometry(12, 4, 12);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    mesh.name = name;
    scene.add(mesh);
  }
  scene.updateMatrixWorld(true);

  const solids = buildCollisionGrid(scene, 'highway', new THREE.Vector3(), 0, 1);
  assert.equal(Object.keys(solids).length, 0);
});

test('removes fence and roadside barrier collisions but retains buildings', () => {
  const scene = new THREE.Group();
  for (const [name, position] of [
    ['DC_2b.004_WallsA.001_0', new THREE.Vector3(0, 2, 0)],
    ['DC_2.013_BuildBase_0', new THREE.Vector3(24, 4, 0)],
  ] as const) {
    const geometry = new THREE.BoxGeometry(8, 6, 1);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    mesh.name = name;
    mesh.position.copy(position);
    scene.add(mesh);
  }
  scene.updateMatrixWorld(true);

  const solids = buildCollisionGrid(scene, 'highway', new THREE.Vector3(), 0, 1);
  const boxes = [...new Set(Object.values(solids).flat())];
  assert.equal(boxes.length, 1);
  assert.equal(boxes[0].x, 24);
});

test('prefers a nearby road layer that matches the current vehicle height', () => {
  const lower = triangle;
  const upper: RoadTriangle = {
    ...triangle,
    a: triangle.a.clone().add(new THREE.Vector3(0, 6, 0)),
    b: triangle.b.clone().add(new THREE.Vector3(0, 6, 0)),
    c: triangle.c.clone().add(new THREE.Vector3(0, 6, 0)),
  };
  const nearbyLower: RoadTriangle = {
    a: new THREE.Vector3(2, 0, 2),
    b: new THREE.Vector3(12, 0, 2),
    c: new THREE.Vector3(2, 0, 12),
    minX: 2,
    maxX: 12,
    minZ: 2,
    maxZ: 12,
  };
  const grid = { '0,0': [upper, lower, nearbyLower] };
  const sample = sampleRoadSurface(grid, 2.5, 2.5, 10, 0.1);
  assert.ok(sample);
  assert.ok(sample.y < 1);
});


test('uses the road surface area centroid instead of an oversized bounding-box center', () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([
      0, 0, 0, 10, 0, 0, 0, 0, 10,
      0, 0, 0, 0, 0, 10, 2, 0, 10,
    ], 3)
  );
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  mesh.position.set(5, 2, -3);
  const center = getRoadMeshPlanarCentroid(mesh);
  assert.ok(center.x > 7 && center.x < 10);
  assert.ok(center.z > 0 && center.z < 5);
  assert.equal(center.y, 2);
});

test('ignores steep side faces when building the drivable road height index', () => {
  const scene = new THREE.Group();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([
      // Flat asphalt triangle at Y=0.
      0, 0, 0, 10, 0, 0, 0, 0, 10,
      // A steep side face over the same X/Z footprint.
      0, 0, 0, 10, 42, 0, 0, 0, 10,
    ], 3)
  );
  const road = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  road.name = 'DC_Road2.001_0';
  scene.add(road);

  const grid = buildRoadSurfaceGrid(scene, 'highway', new THREE.Vector3(), 0, 1);
  const sample = sampleRoadSurface(grid, 2, 2, 1, 0);
  assert.ok(sample);
  assert.equal(sample.y, 0);
  assert.equal(Object.values(grid).flat().length, 1);
});

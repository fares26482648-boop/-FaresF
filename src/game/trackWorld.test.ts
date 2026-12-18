import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildTrackWorld } from './trackWorld';

test('builds a generated practice oval without external map assets', async () => {
  const scene = new THREE.Scene();
  const world = await buildTrackWorld(scene, 'practice');
  assert.equal(world.mapId, 'practice');
  assert.equal(world.waypoints.length, 24);
  assert.equal(world.solids && Object.keys(world.solids).length, 0);
  world.dispose();
});

test('returns road height on and outside the practice oval boundary', async () => {
  const scene = new THREE.Scene();
  const world = await buildTrackWorld(scene, 'practice');
  assert.deepEqual(world.getRoadSurfaceAt(260, 0, 20), { distance: 0, y: 0 });
  assert.equal(world.getRoadSurfaceAt(800, 800, 20), null);
  world.dispose();
});

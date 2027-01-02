import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CARS_CATALOG } from '../carsCatalog';
import { getVehiclePhysicsConfig } from './vehicleSpecs';
import { VehiclePhysicsSolver, type EnvironmentInput, type VehicleControlsInput } from './vehiclePhysics';

const DT = 1 / 120;
const env: EnvironmentInput = {
  groundY: 0, sinSlopePitch: 0, sinSlopeRoll: 0, wetness: 0, windWorldX: 0, windWorldZ: 0,
  isAirborne: false, airHeightM: 0, verticalLoadScale: 1, uniformSurface: 'asphalt',
};
const controls = (o: Partial<VehicleControlsInput> = {}): VehicleControlsInput => ({
  throttle: 0, brake: 0, steerTarget: 0, handbrake: false, nitro: false, nitroMult: 1.4,
  speedBoostMult: 1, speedLimitHintMs: Infinity, locked: false, ...o,
});
const raptor = (speed = 0) => {
  const s = new VehiclePhysicsSolver(getVehiclePhysicsConfig(CARS_CATALOG[0]));
  s.vf = speed;
  s.vz = -speed;
  s.wheels.forEach((w, i) => (w.omega = speed / s.wheelLayouts[i].radiusM));
  return s;
};
const run = (s: VehiclePhysicsSolver, seconds: number, c: VehicleControlsInput) => {
  for (let i = 0; i < seconds / DT; i++) s.stepFixed(DT, c, env);
};

test('drives straight with no steering input', () => {
  const s = raptor();
  run(s, 6, controls({ throttle: 1 }));
  assert.ok(Math.abs(s.x) < 0.05 && Math.abs(s.heading) < 0.005);
  assert.ok(s.vf * 3.6 > 100);
});

test('brakes from 100 km/h in a realistic distance', () => {
  const s = raptor(27.8);
  for (let i = 0; i < 1200 && s.vf > 0.4; i++) s.stepFixed(DT, controls({ brake: 1 }), env);
  assert.ok(Math.abs(s.z) > 30 && Math.abs(s.z) < 60, `${s.z}`);
});

test('inner front wheel steers more, and the wheels recentre on release', () => {
  const s = raptor(8);
  run(s, 0.6, controls({ throttle: 0.2, steerTarget: 1 }));
  assert.ok(s.wheels[1].steerRad > s.wheels[0].steerRad && s.wheels[0].steerRad > 0);
  assert.equal(s.wheels[2].steerRad, 0);
  run(s, 1.5, controls({ throttle: 0.2 }));
  assert.ok(Math.abs(s.wheels[1].steerRad) < 0.001 && Math.abs(s.yawRate) < 0.03);
});

test('stays controllable in a full-lock turn at speed', () => {
  for (const v of [15, 30, 50]) {
    const s = raptor(v);
    run(s, 3, controls({ throttle: 0.4, steerTarget: 1 }));
    assert.ok(Math.abs(s.sideslipRad) < 0.22 && Math.abs(s.rollRad) < 0.13, `speed ${v}`);
  }
});

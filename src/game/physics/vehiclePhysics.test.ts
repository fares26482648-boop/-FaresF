import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CARS_CATALOG } from '../carsCatalog';
import { getVehiclePhysicsConfig } from './vehicleSpecs';
import {
  VehiclePhysicsSolver,
  type EnvironmentInput,
  type VehicleControlsInput,
} from './vehiclePhysics';

function makeControls(overrides: Partial<VehicleControlsInput> = {}): VehicleControlsInput {
  return {
    throttle: 0,
    brake: 0,
    steerTarget: 0,
    handbrake: false,
    nitro: false,
    nitroMult: 1.35,
    speedBoostMult: 1.0,
    speedLimitHintMs: Infinity,
    locked: false,
    ...overrides,
  };
}

function makeEnv(overrides: Partial<EnvironmentInput> = {}): EnvironmentInput {
  return {
    groundY: 0,
    sinSlopePitch: 0,
    sinSlopeRoll: 0,
    wetness: 0,
    windWorldX: 0,
    windWorldZ: 0,
    isAirborne: false,
    airHeightM: 0,
    verticalLoadScale: 1.0,
    uniformSurface: 'asphalt',
    ...overrides,
  };
}

function makeSolver(carId: string): VehiclePhysicsSolver {
  const spec = CARS_CATALOG.find((c) => c.id === carId);
  assert.ok(spec, `car spec ${carId} should exist`);
  return new VehiclePhysicsSolver(getVehiclePhysicsConfig(spec));
}

function runFor(
  solver: VehiclePhysicsSolver,
  seconds: number,
  dt: number,
  controls: VehicleControlsInput,
  env: EnvironmentInput = makeEnv()
) {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    solver.stepFixed(dt, controls, env);
  }
}

test('acceleration: progressive from rest and clearly distinct per car', () => {
  const lotus = makeSolver('lotus_exige_cup_380_2017');
  const camaro = makeSolver('chevrolet_camaro_1le');
  const megane = makeSolver('renault_megane_grand_tour_2009');
  const ambulance = makeSolver('ford_e450_ambulance_2003');
  const tuktuk = makeSolver('tuktuk_classic');
  const bus = makeSolver('brisbane_metro_bus_25');

  const gas = makeControls({ throttle: 1 });
  const env = makeEnv();

  // First 0.25s: progressive, no instant speed jump
  runFor(camaro, 0.25, 1 / 120, gas, env);
  assert.ok(camaro.vf > 0.2 && camaro.vf < 6.0, `Expected smooth launch, got ${camaro.vf.toFixed(2)} m/s`);

  // Reset and run 4.0 seconds full throttle
  camaro.reset();
  runFor(lotus, 4.0, 1 / 120, gas, env);
  runFor(camaro, 4.0, 1 / 120, gas, env);
  runFor(megane, 4.0, 1 / 120, gas, env);
  runFor(ambulance, 4.0, 1 / 120, gas, env);
  runFor(tuktuk, 4.0, 1 / 120, gas, env);
  runFor(bus, 4.0, 1 / 120, gas, env);

  const kmh = (s: VehiclePhysicsSolver) => s.vf * 3.6;
  console.log(
    '4s accel km/h:',
    `Lotus=${kmh(lotus).toFixed(1)}`,
    `Camaro=${kmh(camaro).toFixed(1)}`,
    `Megane=${kmh(megane).toFixed(1)}`,
    `Ambulance=${kmh(ambulance).toFixed(1)}`,
    `Bus=${kmh(bus).toFixed(1)}`,
    `TukTuk=${kmh(tuktuk).toFixed(1)}`
  );

  assert.ok(kmh(lotus) > kmh(camaro), `Lotus (${kmh(lotus)}) should out-accelerate Camaro (${kmh(camaro)})`);
  assert.ok(kmh(camaro) > kmh(megane), `Camaro (${kmh(camaro)}) should out-accelerate Megane (${kmh(megane)})`);
  assert.ok(kmh(megane) > kmh(tuktuk), `Megane (${kmh(megane)}) should out-accelerate Tuk-Tuk (${kmh(tuktuk)})`);
  assert.ok(kmh(lotus) > 85 && kmh(lotus) < 165, `Lotus 4s speed realistic: ${kmh(lotus)}`);
  assert.ok(kmh(tuktuk) > 25 && kmh(tuktuk) < 80, `TukTuk 4s speed realistic: ${kmh(tuktuk)}`);
  // Rearward weight transfer during hard launch
  assert.ok(camaro.lastRearLoadShare > camaro.config.weightDistFront || camaro.pitchRad > 0, 'Launch should shift load rearward / squat');
});

test('braking: gradual deceleration, speed & surface dependent stopping distance', () => {
  const dry = makeSolver('chevrolet_camaro_1le');
  const wet = makeSolver('chevrolet_camaro_1le');
  const sand = makeSolver('chevrolet_camaro_1le');
  const fastDry = makeSolver('chevrolet_camaro_1le');

  for (const s of [dry, wet, sand]) {
    s.vf = 27.78; // 100 km/h
    s.vz = -27.78;
    for (let i = 0; i < s.wheelCount; i++) s.wheels[i].omega = s.vf / s.wheelLayouts[i].radiusM;
  }
  fastDry.vf = 41.67; // 150 km/h
  fastDry.vz = -41.67;
  for (let i = 0; i < fastDry.wheelCount; i++) fastDry.wheels[i].omega = fastDry.vf / fastDry.wheelLayouts[i].radiusM;

  const stopDist = (s: VehiclePhysicsSolver, env: EnvironmentInput) => {
    const startZ = s.z;
    const brk = makeControls({ brake: 1 });
    for (let i = 0; i < 120 * 12; i++) {
      s.stepFixed(1 / 120, brk, env);
      if (s.vf <= 0.4) break;
    }
    return Math.abs(s.z - startZ);
  };

  // Verify brakes don't stop instantly on first step
  dry.stepFixed(1 / 120, makeControls({ brake: 1 }), makeEnv());
  assert.ok(dry.vf > 27.0, 'Brakes must decelerate gradually, not stop instantly');
  // Verify forward weight transfer under braking
  runFor(dry, 0.2, 1 / 120, makeControls({ brake: 1 }), makeEnv());
  assert.ok(dry.lastFrontLoadShare > dry.config.weightDistFront, `Expected front load transfer on braking: ${dry.lastFrontLoadShare}`);

  const dDry = stopDist(dry, makeEnv({ uniformSurface: 'asphalt' }));
  const dWet = stopDist(wet, makeEnv({ uniformSurface: 'wet', wetness: 0.85 }));
  const dSand = stopDist(sand, makeEnv({ uniformSurface: 'sand' }));
  const dFast = stopDist(fastDry, makeEnv({ uniformSurface: 'asphalt' }));

  console.log(
    'Stop dist (m):',
    `100-dry=${dDry.toFixed(1)}`,
    `100-wet=${dWet.toFixed(1)}`,
    `100-sand=${dSand.toFixed(1)}`,
    `150-dry=${dFast.toFixed(1)}`
  );

  assert.ok(dDry > 22 && dDry < 65, `Dry 100-0m should be realistic, got ${dDry.toFixed(1)}m`);
  assert.ok(dWet > dDry * 1.15, `Wet stop (${dWet}) should be longer than dry (${dDry})`);
  assert.ok(dSand > dWet * 1.05, `Sand stop (${dSand}) should be longer than wet (${dWet})`);
  assert.ok(dFast > dDry * 1.85, `150 km/h stop (${dFast}) should be much longer than 100 km/h (${dDry})`);
});

test('steering: zero auto-drift, Ackermann geometry, high-speed lock reduction & body roll', () => {
  const car = makeSolver('chevrolet_camaro_1le');
  const gas = makeControls({ throttle: 0.65 });
  runFor(car, 3.0, 1 / 120, gas, makeEnv());
  assert.ok(Math.abs(car.x) < 0.05, `Car must track straight without steering drift, x=${car.x}`);
  assert.ok(Math.abs(car.heading) < 0.005, `Heading must remain dead straight, heading=${car.heading}`);

  // Low-speed right turn -> Ackermann: inner (right) wheel turns sharper than outer (left)
  const lowCar = makeSolver('chevrolet_camaro_1le');
  lowCar.vf = 8;
  lowCar.vz = -8;
  for (let i = 0; i < lowCar.wheelCount; i++) lowCar.wheels[i].omega = 8 / lowCar.wheelLayouts[i].radiusM;
  runFor(lowCar, 0.5, 1 / 120, makeControls({ throttle: 0.2, steerTarget: 1 }), makeEnv());
  const fl = lowCar.wheels[0];
  const fr = lowCar.wheels[1];
  assert.ok(fr.steerRad > fl.steerRad, `Right (inner) wheel (${fr.steerRad}) must turn sharper than left (${fl.steerRad})`);
  assert.ok(lowCar.yawRate > 0.25, `Right steer must produce positive right yawRate, got ${lowCar.yawRate}`);
  assert.ok(lowCar.rollRad < -0.004, `Turning right must roll body left (-roll), got ${lowCar.rollRad}`);

  // High-speed steering lock must be smaller than low-speed lock
  const hiCar = makeSolver('chevrolet_camaro_1le');
  hiCar.vf = 65;
  hiCar.vz = -65;
  for (let i = 0; i < hiCar.wheelCount; i++) hiCar.wheels[i].omega = 65 / hiCar.wheelLayouts[i].radiusM;
  runFor(hiCar, 0.5, 1 / 120, makeControls({ throttle: 0.5, steerTarget: 1 }), makeEnv());
  assert.ok(hiCar.wheels[1].steerRad < fr.steerRad * 0.65, `High-speed steering angle should shrink dramatically`);
});

test('suspension: absorbs bumps, stays grounded on flat, loses contact when airborne', () => {
  const jeep = makeSolver('jeep_gladiator_2020');
  const lotus = makeSolver('lotus_exige_cup_380_2017');
  assert.ok(
    lotus.config.frontSuspension.springRateNPerM > jeep.config.frontSuspension.springRateNPerM,
    'Sports car suspension must be stiffer than off-road 4x4'
  );
  assert.ok(
    jeep.config.frontSuspension.maxCompressionM > lotus.config.frontSuspension.maxCompressionM,
    'Off-road 4x4 must have longer suspension travel'
  );

  // Hit a bump on front-left wheel
  const bumpOffsets = [0.09, 0, 0, 0];
  runFor(jeep, 0.12, 1 / 120, makeControls(), makeEnv({ wheelGroundOffsets: bumpOffsets }));
  assert.ok(jeep.wheels[0].compressionM > 0.02, 'Front-left wheel must compress over bump');
  assert.ok(jeep.wheels[0].normalLoadN > jeep.wheels[1].normalLoadN, 'Bump must increase vertical load on compressed wheel');

  // Settle after bump: no continuous oscillation
  runFor(jeep, 1.5, 1 / 120, makeControls(), makeEnv());
  assert.ok(Math.abs(jeep.wheels[0].compressionM) < 0.01, `Suspension should settle cleanly, got ${jeep.wheels[0].compressionM}`);

  // Airborne: wheels lose contact, normal load drops to zero, wheels droop
  runFor(jeep, 0.25, 1 / 120, makeControls(), makeEnv({ isAirborne: true, airHeightM: 1.5, verticalLoadScale: 0 }));
  for (let i = 0; i < jeep.wheelCount; i++) {
    assert.equal(jeep.wheels[i].grounded, false, 'Airborne wheel must report ungrounded');
    assert.equal(jeep.wheels[i].normalLoadN, 0, 'Airborne wheel must have zero normal load');
    assert.ok(jeep.wheels[i].compressionM < -0.02, 'Airborne wheel should droop downward');
  }
});

test('collisions & damage: mass-aware impulse, directional subsystem degradation', () => {
  const camaro = makeSolver('chevrolet_camaro_1le');
  const bus = makeSolver('brisbane_metro_bus_25');
  camaro.vf = 20;
  camaro.vz = -20;
  bus.vf = 20;
  bus.vz = -20;

  const hitC = camaro.applyStaticImpact(0, 1, 0, -2.0);
  const hitB = bus.applyStaticImpact(0, 1, 0, -2.0);
  assert.ok(hitC && hitB);
  assert.ok(camaro.vz > 0, 'Head-on wall hit should rebound Camaro');
  assert.ok(Math.abs(camaro.extraAngularVel) <= 3.5, 'Collision angular velocity must stay bounded');

  // Directional damage
  const dmgCar = makeSolver('chevrolet_camaro_1le');
  dmgCar.applyDirectionalDamage(22, 0, -2.2); // front hit
  assert.ok(dmgCar.damage.engine < 0.9, 'Front crash must reduce engine health');
  dmgCar.applyDirectionalDamage(20, 0.9, -1.0); // front-right corner hit
  assert.ok(dmgCar.damage.steering < 0.95 && dmgCar.damage.suspension < 0.95, 'Side/corner hit must damage steering & suspension');
  assert.equal(dmgCar.damage.steeringPull, 0, 'Steering alignment must stay neutral (no unwanted auto-pull)');

  dmgCar.repairDamage();
  assert.equal(dmgCar.damage.engine, 1);
  assert.equal(dmgCar.damage.steeringPull, 0);
});

test('frame-rate independence: 30 FPS vs 60 FPS vs 120 FPS match closely', () => {
  const runAtFps = (fps: number) => {
    const s = makeSolver('chevrolet_camaro_1le');
    const frameDt = 1 / fps;
    const gas = makeControls({ throttle: 0.9, steerTarget: 0.25 });
    const env = makeEnv();
    for (let i = 0; i < fps * 3; i++) {
      s.advanceFrame(frameDt, gas, env, false);
    }
    return s;
  };

  const s30 = runAtFps(30);
  const s60 = runAtFps(60);
  const s120 = runAtFps(120);

  console.log(
    'FPS independence (3s):',
    `30=${s30.vf.toFixed(3)}`,
    `60=${s60.vf.toFixed(3)}`,
    `120=${s120.vf.toFixed(3)}`
  );

  assert.ok(Math.abs(s30.vf - s120.vf) < 0.25, `30fps (${s30.vf}) and 120fps (${s120.vf}) speed should match`);
  assert.ok(Math.abs(s60.vf - s120.vf) < 0.25, `60fps (${s60.vf}) and 120fps (${s120.vf}) speed should match`);
  assert.ok(Math.abs(s30.heading - s120.heading) < 0.03, `30fps and 120fps heading should match`);
});

test('drivetrain: manual shifting and RWD vs FWD difference', () => {
  const car = makeSolver('aston_martin_vantage_gte_2018');
  car.stability.manualTransmission = true;
  assert.equal(car.drivetrain.gear, 1);
  assert.equal(car.shiftUp(), true);
  runFor(car, 0.1, 1 / 120, makeControls({ throttle: 0.5 }));
  assert.equal(car.drivetrain.gear, 2, 'Manual shift up should engage 2nd gear after shift cut');
  assert.equal(car.shiftDown(), true);
  runFor(car, 0.1, 1 / 120, makeControls({ throttle: 0.5 }));
  assert.equal(car.drivetrain.gear, 1, 'Manual shift down should engage 1st gear');

  // Verify FWD Megane vs RWD Camaro drift/oversteer signature
  const fwd = makeSolver('renault_megane_grand_tour_2009');
  const rwd = makeSolver('chevrolet_camaro_1le');
  fwd.stability.escEnabled = false;
  rwd.stability.escEnabled = false;
  fwd.stability.steerAssist = 0;
  rwd.stability.steerAssist = 0;
  fwd.vf = 22;
  fwd.vz = -22;
  rwd.vf = 22;
  rwd.vz = -22;
  for (let i = 0; i < fwd.wheelCount; i++) fwd.wheels[i].omega = 22 / fwd.wheelLayouts[i].radiusM;
  for (let i = 0; i < rwd.wheelCount; i++) rwd.wheels[i].omega = 22 / rwd.wheelLayouts[i].radiusM;
  runFor(fwd, 1.0, 1 / 120, makeControls({ throttle: 1, steerTarget: 0.85 }));
  runFor(rwd, 1.0, 1 / 120, makeControls({ throttle: 1, steerTarget: 0.85 }));
  assert.ok(rwd.yawRate !== fwd.yawRate, 'RWD and FWD must exhibit distinct cornering yaw behavior under throttle');
});

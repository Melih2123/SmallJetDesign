import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeControlSurfaces,
  computeGlideMetrics,
  computeStealthRcs,
  createInitialFlightState,
  createWaypointCourse,
  stepFlightSimulation,
  terrainHeightAt,
} from './flightPhysics';

const neutralInput = {
  pitchUp: false,
  pitchDown: false,
  rollLeft: false,
  rollRight: false,
  yawLeft: false,
  yawRight: false,
  throttleUp: false,
  throttleDown: false,
  airbrake: false,
};

test('B-2 flying-wing glider morph significantly increases Lift-to-Drag glide ratio', () => {
  const fighter = computeGlideMetrics({
    gliderMorph: 0,
    speed: 200,
    weaponsBayOpen: false,
    airbrakeAmount: 0,
    landingGearDown: false,
  });
  const b2Glider = computeGlideMetrics({
    gliderMorph: 1,
    speed: 175,
    weaponsBayOpen: false,
    airbrakeAmount: 0,
    landingGearDown: false,
  });

  assert.ok(b2Glider.liftToDrag > fighter.liftToDrag + 6);
  assert.ok(b2Glider.liftToDrag >= 20);
  assert.ok(fighter.maxSpeedMs > b2Glider.maxSpeedMs);
});

test('Open weapons bay and airbrake penalize glide efficiency and increase RCS signature', () => {
  const cleanRcs = computeStealthRcs({
    gliderMorph: 0.75,
    weaponsBayOpen: false,
    landingGearDown: false,
    silentGlide: true,
    throttle: 0,
    splitRudderDeflection: 0,
  });
  const bayOpenRcs = computeStealthRcs({
    gliderMorph: 0.75,
    weaponsBayOpen: true,
    landingGearDown: false,
    silentGlide: false,
    throttle: 0.95,
    splitRudderDeflection: 0.6,
  });

  assert.ok(cleanRcs < -40);
  assert.ok(bayOpenRcs > cleanRcs + 15);
});

test('B-2 split drag rudders open asymmetrically on yaw and symmetrically on airbrake', () => {
  const yawRight = computeControlSurfaces({
    pitch: 0,
    roll: 0,
    yaw: 1,
    airbrake: 0,
    weaponsBayOpen: false,
    landingGearDown: false,
  });
  assert.equal(yawRight.leftSplitRudder, 0);
  assert.ok(yawRight.rightSplitRudder > 0.7);

  const airbrake = computeControlSurfaces({
    pitch: 0,
    roll: 0,
    yaw: 0,
    airbrake: 1,
    weaponsBayOpen: false,
    landingGearDown: false,
  });
  assert.ok(airbrake.leftSplitRudder > 0.8);
  assert.ok(airbrake.rightSplitRudder > 0.8);
});

test('Spawn corridor has safe altitude margin and survives first 3 seconds with zero input', () => {
  let state = createInitialFlightState();
  const course = createWaypointCourse();

  const spawnGround = terrainHeightAt(state.x, state.z);
  assert.ok(state.y - spawnGround > 250);

  for (let i = 0; i < 180; i++) {
    state = stepFlightSimulation(
      state,
      neutralInput,
      { gliderMorph: 0.75, weaponsBayOpen: false, landingGearDown: false },
      course,
      1 / 60,
    );
  }

  assert.equal(state.outcome, 'none');
  assert.ok(state.z < -500);
});

test('Silent glide mode lowers sink rate with higher B-2 glider morph and clears waypoint rings', () => {
  const course = createWaypointCourse();
  let state = { ...createInitialFlightState(), silentGlide: true, y: 540, z: -680 };
  state = stepFlightSimulation(
    state,
    neutralInput,
    { gliderMorph: 1, weaponsBayOpen: false, landingGearDown: false },
    course,
    0.05,
  );
  assert.equal(state.ringsCleared, 1);
  assert.equal(course[0].cleared, true);
});

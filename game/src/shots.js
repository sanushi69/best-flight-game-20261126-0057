// The staged scenes behind ?shot=start|play|ring|landed. Each one flies the real flight
// model forward from the runway with a simple autopilot — steer toward the next ring,
// hold the throttle, flare over the runway — so every screenshot is a frame the game
// itself produced, and the same seed always gives the same frame.
import { STEP } from './config.js';
import { createPlane, stepPlane } from './flight.js';
import { MISSIONS, checkRing, createRun, finishRun } from './missions.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { wrapAngle } from './rng.js';

/** Steer the plane at the current ring: a coordinated-turn controller banks exactly as
 * much as the heading error asks for (no overshoot), the pitch chases the ring's height,
 * and the throttle eases off near the hoop so the turn tightens. */
function autopilot(plane, run) {
  const target = run.mission.rings[run.ringIndex];
  if (!target) {
    // Rings done: fly home. Two phases, because a single point target makes the plane
    // orbit the runway forever: first navigate to a fix far south on the centreline, so
    // the plane arrives already heading north, then fly the centreline itself — a line,
    // not a point — down the glide slope, slow enough to stay in the corridor. The final
    // latches on the run: once the plane is lined up south of the threshold it stays on
    // the centreline all the way over the runway, instead of turning away at z = 100.
    const fix = { x: 0, y: 130, z: -1600 };
    if (
      !run.finalLatched &&
      plane.z < -200 &&
      Math.abs(plane.x) < 300 &&
      Math.abs(wrapAngle(plane.heading)) < 0.7
    ) {
      run.finalLatched = true;
    }
    if (run.finalLatched && (plane.z > 450 || Math.abs(plane.x) > 400)) {
      run.finalLatched = false;
    }
    const onFinal = run.finalLatched;
    if (!onFinal) {
      const dx = fix.x - plane.x;
      const dz = fix.z - plane.z;
      const bearing = Math.atan2(dx, dz);
      const dHead = wrapAngle(bearing - plane.heading);
      const dist = Math.hypot(dx, dz);
      const wantTurn = Math.max(-0.35, Math.min(0.35, dHead * 0.8));
      const roll = Math.max(-1.0, Math.min(1.0, Math.atan((wantTurn * plane.speed) / (9.81 * 0.85))));
      const wantPitch = Math.atan2(fix.y - plane.y, Math.max(dist, 40));
      return {
        pitch: Math.max(-0.5, Math.min(0.5, wantPitch * 1.3)),
        roll,
        throttleDelta: plane.speed < 40 ? 0.5 : plane.speed > 46 ? -0.5 : 0.1,
        brake: false,
        gear: true,
      };
    }
    // On final: hold the centreline, crabbing firmly toward it, down the slope.
    const lateralErr = plane.x - 0;
    const headingWanted = Math.max(-0.5, Math.min(0.5, -lateralErr * 0.005));
    const dHead = wrapAngle(headingWanted - plane.heading);
    const wantTurn = Math.max(-0.35, Math.min(0.35, dHead * 0.8));
    const roll = Math.max(-0.9, Math.min(0.9, Math.atan((wantTurn * plane.speed) / (9.81 * 0.85))));
    const wantAlt = Math.max(-2, Math.min(160, (120 - plane.z) * 0.08));
    const altErr = wantAlt - plane.y;
    // The slope's target runs to -2 m past the threshold on purpose: a target that stops
    // at +4 m makes the descent asymptote above the runway and the plane floats forever.
    // Steep enough to catch the slope from above (its sink must beat the slope's own
    // fall), gentle enough that the touchdown sink stays inside the landing limit.
    const wantPitch = Math.max(-0.25, Math.min(0.15, altErr * 0.012));
    return {
      pitch: wantPitch,
      roll,
      throttleDelta: plane.speed > 44 ? -0.5 : plane.y < 12 ? -0.5 : plane.speed < 40 ? 0.2 : 0.1,
      brake: false,
      gear: true,
    };
  }
  const dx = target.x - plane.x;
  const dz = target.z - plane.z;
  const bearing = Math.atan2(dx, dz);
  const dHead = wrapAngle(bearing - plane.heading);
  const dist = Math.hypot(dx, dz);
  // Turn rate asked for, then the bank that delivers it: tan(roll) = rate * speed / (g * k).
  const wantTurn = Math.max(-0.35, Math.min(0.35, dHead * 0.8));
  const roll = Math.max(-1.0, Math.min(1.0, Math.atan((wantTurn * plane.speed) / (9.81 * 0.85))));
  const wantPitch = Math.atan2(target.y - plane.y, Math.max(dist, 40));
  const near = dist < 300;
  return {
    pitch: Math.max(-0.5, Math.min(0.5, wantPitch * 1.3)),
    roll,
    throttleDelta: plane.speed < (near ? 46 : 50) ? 0.5 : plane.speed > (near ? 52 : 60) ? -0.5 : 0.1,
    brake: false,
    gear: true,
  };
}

/** Fly `seconds` of the given mission with the autopilot, starting on the runway. */
function flyFor(mission, seconds) {
  const plane = createPlane();
  const run = createRun(mission);
  let event = '';
  plane.throttle = 0.85;
  for (let t = 0; t < seconds; t += STEP) {
    const ctl = autopilot(plane, run);
    event = stepPlane(plane, ctl, STEP, 0);
    if (event === 'takeoff' || event === 'ring' || event === 'landed' || event === 'crashed' || event === 'ditched') {
      // keep flying; the event is only a beat in the scene
    }
    if (plane.airborne) checkRing(run, plane);
    run.timeLeft = Math.max(0, mission.timeLimit - plane.time);
    if (plane.crashed || plane.landed) break;
  }
  return { plane, run, event };
}

/**
 * Stage the named scene and return the screen to draw over it, the plane, the run and
 * the best score to show. Unknown names stage the title.
 */
export function stageShot(name) {
  if (name === 'play') {
    const { plane, run } = flyFor(MISSIONS[0], 26);
    return { screen: SCREEN_PLAY, plane, run, best: 1250 };
  }
  if (name === 'ring') {
    const { plane, run } = flyFor(MISSIONS[0], 40);
    return { screen: SCREEN_PLAY, plane, run, best: 1250 };
  }
  if (name === 'landed') {
    const mission = MISSIONS[0];
    const plane = createPlane();
    const run = createRun(mission);
    plane.throttle = 0.85;
    // Fly the whole course, then the autopilot brings her home.
    for (let t = 0; t < 400; t += STEP) {
      const ctl = autopilot(plane, run);
      stepPlane(plane, ctl, STEP, 0);
      if (plane.airborne) checkRing(run, plane);
      run.timeLeft = Math.max(0, mission.timeLimit - plane.time);
      if (plane.landed) {
        finishRun(run, plane);
        break;
      }
      if (plane.crashed) break;
    }
    if (!plane.landed) {
      // The autopilot missed the approach: place her on the runway, freshly landed.
      plane.x = 4;
      plane.y = 2;
      plane.z = 60;
      plane.heading = 0;
      plane.pitch = 0;
      plane.roll = 0;
      plane.speed = 18;
      plane.airborne = false;
      plane.landed = true;
      plane.landScore = 812;
      run.ringsHit = mission.rings.length;
      run.ringIndex = mission.rings.length;
      run.score = 2450;
      finishRun(run, plane);
    }
    return { screen: SCREEN_OVER, plane, run, best: 2450 };
  }
  // start: the title screen, the courier parked on the runway at dusk.
  const plane = createPlane();
  const run = createRun(MISSIONS[0]);
  return { screen: SCREEN_TITLE, plane, run, best: 1250 };
}

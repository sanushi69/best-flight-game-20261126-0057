// The flight model: a small prop plane with throttle, pitch, roll and a wing that stalls.
// It is deliberately forgiving at the stick but honest about speed: fly too slow and the
// nose drops, fly too fast into the ground and the sortie ends, and fuel always runs out.
// Positions are metres, angles radians, heading 0 is north (+z), turning clockwise.
import { PLANE, WORLD } from './config.js';
import { clamp, wrapAngle } from './rng.js';
import { groundKind, heightAt, isWater } from './terrain.js';

/** A fresh plane, parked on the runway threshold, engine off, facing north. */
export function createPlane() {
  return {
    x: WORLD.runway.x,
    y: 2,
    z: WORLD.runway.z0 + 60,
    heading: 0,
    pitch: 0,
    roll: 0,
    speed: 0,
    throttle: 0,
    fuel: 100,
    gearDown: true,
    airborne: false,
    verticalSpeed: 0,
    groundSpeed: 0,
    crashed: false,
    crashReason: '',
    landed: false,
    landScore: 0,
    time: 0,
  };
}

/**
 * Advance the plane one fixed step. `ctl` carries the pilot's stick: pitch and roll in
 * [-1, 1], throttleDelta per second, and the brake flag. Returns an event string:
 * 'takeoff' | 'stall' | 'crashed' | 'landed' | 'ditched' | ''.
 */
export function stepPlane(p, ctl, dt, gusts) {
  if (p.crashed || p.landed) return '';
  p.time += dt;

  // Throttle and fuel: the engine drinks faster the harder it works.
  p.throttle = clamp(p.throttle + ctl.throttleDelta * dt, 0, 1);
  if (p.fuel <= 0) p.throttle = 0;
  p.fuel = Math.max(0, p.fuel - (PLANE.fuelDrainIdle + p.throttle * PLANE.fuelDrainFull) * dt);

  // Pitch and roll chase the stick; the roll eases back toward level on its own.
  const targetPitch = ctl.pitch * PLANE.maxPitch;
  const targetRoll = ctl.roll * PLANE.maxRoll;
  p.pitch += clamp(targetPitch - p.pitch, -PLANE.pitchRate * dt, PLANE.pitchRate * dt);
  p.roll += clamp(targetRoll - p.roll, -PLANE.rollRate * dt, PLANE.rollRate * dt);
  if (ctl.roll === 0) p.roll *= Math.max(0, 1 - 1.4 * dt);

  // Bank turns the heading; a stalled wing cannot hold the nose up.
  const stalled = p.airborne && p.speed < PLANE.minSpeed;
  const turnRate = (Math.tan(p.roll) * 9.81) / Math.max(p.speed, 12) * PLANE.turnFactor;
  p.heading = wrapAngle(p.heading + turnRate * dt);
  if (stalled) p.pitch = Math.max(p.pitch - 0.5 * dt, -0.4);

  // Speed chases the throttle, with drag pulling it back at the top end.
  const targetSpeed = PLANE.minSpeed + p.throttle * (PLANE.maxSpeed - PLANE.minSpeed);
  const drag = p.airborne ? 0 : 1.6; // rolling drag on the runway
  p.speed += clamp(targetSpeed - p.speed, -PLANE.accel * drag * dt, PLANE.accel * dt);
  if (ctl.brake) p.speed = Math.max(0, p.speed - 22 * dt);

  // A gust shoves the nose sideways for a beat (storm mission only).
  if (gusts) {
    p.heading = wrapAngle(p.heading + gusts * dt * 0.12);
    p.roll += gusts * dt * 0.1;
  }

  const fwdX = Math.sin(p.heading) * Math.cos(p.pitch);
  const fwdY = Math.sin(p.pitch);
  const fwdZ = Math.cos(p.heading) * Math.cos(p.pitch);
  const wasAirborne = p.airborne;

  if (!p.airborne) {
    // On the ground: roll down the runway, steer gently with the stick.
    p.heading = wrapAngle(p.heading + ctl.roll * 0.35 * dt * Math.min(1, p.speed / 20));
    p.x += Math.sin(p.heading) * p.speed * dt;
    p.z += Math.cos(p.heading) * p.speed * dt;
    p.y = heightAt(p.x, p.z) + 2;
    p.verticalSpeed = 0;
    if (p.speed > PLANE.groundSpeed && p.pitch > 0.08) {
      p.airborne = true;
      return 'takeoff';
    }
    // Rolling off the strip into rough ground at speed ends the flight.
    if (p.speed > 26 && groundKind(p.x, p.z) !== 'runway' && groundKind(p.x, p.z) !== 'city') {
      p.crashed = true;
      p.crashReason = 'Ran off the runway into rough ground';
      return 'crashed';
    }
    return '';
  }

  // In the air: climb and sink follow the pitch, and the wing trades speed for height.
  const climb = fwdY * p.speed;
  const energyLoss = Math.max(0, climb) * 0.12;
  p.speed = Math.max(8, p.speed - energyLoss * dt);
  p.x += fwdX * p.speed * dt;
  p.y += climb * dt;
  p.z += fwdZ * p.speed * dt;
  p.verticalSpeed = climb;

  // Out of the island's bounds the sea swallows the horizon: turn back.
  if (Math.abs(p.x) > WORLD.size / 2 || Math.abs(p.z) > WORLD.size / 2) {
    p.heading = wrapAngle(p.heading + Math.PI);
    p.x = clamp(p.x, -WORLD.size / 2 + 80, WORLD.size / 2 - 80);
    p.z = clamp(p.z, -WORLD.size / 2 + 80, WORLD.size / 2 - 80);
  }

  // The ground arrives: a landing, a ditching or a crash.
  const ground = heightAt(p.x, p.z);
  if (p.y <= ground + 2) {
    const rw = WORLD.runway;
    const overRunway = Math.abs(p.x - rw.x) < rw.halfWidth && p.z > rw.z0 && p.z < rw.z1;
    if (overRunway && p.verticalSpeed > PLANE.crashSink && p.speed < PLANE.landSpeedMax && Math.abs(p.pitch) < 0.22) {
      if (!p.gearDown) {
        p.crashed = true;
        p.crashReason = 'Belly landing — the gear was up';
        return 'crashed';
      }
      p.landed = true;
      p.y = ground + 2;
      p.airborne = false;
      p.speed = Math.max(0, p.speed * 0.6);
      // Landing quality: centreline, touchdown zone and gentleness all count.
      const centre = 1 - Math.min(1, Math.abs(p.x - rw.x) / rw.halfWidth);
      const zone = 1 - Math.min(1, Math.abs(p.z - 120) / 420);
      const soft = clamp(1 - Math.abs(p.verticalSpeed) / 7, 0, 1);
      p.landScore = Math.round(500 + 300 * centre + 200 * zone + 200 * soft);
      return 'landed';
    }
    if (isWater(p.x, p.z) && p.verticalSpeed > -3.5 && p.speed < 42) {
      p.crashed = true;
      p.crashReason = 'Ditched in the bay — the plane floated, the sortie did not';
      return 'ditched';
    }
    p.crashed = true;
    p.crashReason =
      p.verticalSpeed <= PLANE.crashSink
        ? 'Hit the ground too hard'
        : ground > 300
          ? 'Flew into the ridge'
          : 'Clipped the terrain';
    return 'crashed';
  }
  if (stalled && !wasAirborne) return '';
  return stalled ? 'stall' : '';
}

/** Distance and bearing from the plane to a point, for the HUD's next-target readout. */
export function distanceTo(p, target) {
  return Math.hypot(target.x - p.x, target.y - p.y, target.z - p.z);
}

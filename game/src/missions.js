// The three sorties. Each one is a list of rings to fly through, then a landing back on
// runway 09 — the same island, three different ways to read it. A ring is a hoop in the
// sky: its centre, its radius and the direction it faces, so the renderer can draw it and
// the flight model can tell when the plane passes through it.
import { WORLD } from './config.js';

function ring(x, y, z, radius, headingDeg) {
  const h = (headingDeg * Math.PI) / 180;
  return { x, y, z, radius, axis: { x: Math.sin(h), y: 0, z: Math.cos(h) } };
}

export const MISSIONS = [
  {
    id: 'ring-run',
    name: 'Ring Run',
    tag: '8 rings · then land',
    brief:
      'Thread eight rings down the coast and over the bay, then bring her home to runway 09. Smooth throttle wins: every ring pays for accuracy, not speed.',
    timeLimit: 300,
    fuel: 100,
    gusts: 0,
    ringPoints: 250,
    rings: [
      ring(0, 120, 500, 30, 0),
      ring(260, 170, 950, 30, 20),
      ring(700, 210, 1250, 28, 45),
      ring(1050, 180, 950, 28, 90),
      ring(1150, 140, 420, 30, 140),
      ring(760, 190, 60, 28, 170),
      ring(320, 240, -260, 30, 200),
      ring(60, 150, -620, 30, 185),
    ],
  },
  {
    id: 'island-hop',
    name: 'Island Hop',
    tag: '3 beacons · long legs',
    brief:
      'Three beacon rings mark the hop: the lighthouse point, the ridge gap and the city towers. Long, quiet legs — mind the fuel gauge and the ridge on the way home.',
    timeLimit: 360,
    fuel: 100,
    gusts: 0,
    ringPoints: 400,
    rings: [
      ring(1420, 260, 1500, 46, 55),
      ring(-620, 520, 1750, 46, 300),
      ring(520, 330, 980, 46, 160),
    ],
  },
  {
    id: 'storm-sprint',
    name: 'Storm Sprint',
    tag: '6 rings · 180 s · gusts',
    brief:
      'A squall is rolling in off the bay and the clock is short. Six low rings, 180 seconds, and the wind keeps shoving the nose. Fly clean or fly twice.',
    timeLimit: 180,
    fuel: 100,
    gusts: 1,
    ringPoints: 350,
    rings: [
      ring(0, 90, 420, 26, 0),
      ring(420, 120, 900, 26, 35),
      ring(900, 100, 700, 26, 80),
      ring(980, 150, 150, 26, 130),
      ring(500, 130, -350, 26, 180),
      ring(80, 110, -700, 26, 190),
    ],
  },
];

/** A fresh run of a mission: rings unflown, clock and score at zero. */
export function createRun(mission) {
  return {
    mission,
    ringIndex: 0,
    ringsHit: 0,
    ringsMissed: 0,
    score: 0,
    timeLeft: mission.timeLimit,
    message: '',
    messageUntil: 0,
    lastRingAt: 0,
    finished: false,
    endReason: '',
    timeBonus: 0,
    fuelBonus: 0,
    prevSide: null,
  };
}

/**
 * Did the plane just cross the current ring's plane? A crossing inside the hoop scores;
 * one outside it is a miss. Both move on to the next ring.
 */
export function checkRing(run, plane) {
  const target = run.mission.rings[run.ringIndex];
  if (!target) return '';
  const dx = plane.x - target.x;
  const dy = plane.y - target.y;
  const dz = plane.z - target.z;
  const side = dx * target.axis.x + dy * target.axis.y + dz * target.axis.z;
  if (run.prevSide === null) {
    run.prevSide = side;
    return '';
  }
  if ((run.prevSide < 0 && side >= 0) || (run.prevSide > 0 && side <= 0)) {
    const radial = Math.hypot(
      dx - side * target.axis.x,
      dy - side * target.axis.y,
      dz - side * target.axis.z,
    );
    run.prevSide = side;
    if (radial <= target.radius) {
      const accuracy = 1 - radial / target.radius;
      const points = run.mission.ringPoints + Math.round(100 * accuracy);
      run.score += points;
      run.ringsHit += 1;
      run.ringIndex += 1;
      run.prevSide = null;
      run.lastRingAt = plane.time;
      run.message = `RING ${run.ringsHit}/${run.mission.rings.length}  +${points}`;
      run.messageUntil = plane.time + 2.2;
      return 'ring';
    }
    run.ringsMissed += 1;
    run.ringIndex += 1;
    run.prevSide = null;
    run.message = 'MISSED THE RING';
    run.messageUntil = plane.time + 2.2;
    return 'miss';
  }
  run.prevSide = side;
  return '';
}

/** Landing closes the sortie: time and fuel left become bonus points. */
export function finishRun(run, plane) {
  if (run.finished) return;
  run.finished = true;
  run.endReason = 'landed';
  run.timeBonus = Math.round(Math.max(0, run.timeLeft) * 2);
  run.fuelBonus = Math.round(plane.fuel * 3);
  run.score += plane.landScore + run.timeBonus + run.fuelBonus;
}

export function failRun(run, reason) {
  if (run.finished) return;
  run.finished = true;
  run.endReason = reason;
}

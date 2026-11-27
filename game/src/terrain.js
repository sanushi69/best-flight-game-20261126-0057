// Coral Bay itself: one height function every system shares — the flight model for
// collisions, the renderer for the mesh, the missions for ring altitudes. The island reads
// as a place: open sea to the east, a mountain ridge to the west, a river valley cutting
// from the hills down to the bay, a city grid north-east of the runway, and the runway's
// own flat strip. Everything is a pure function of (x, z), so it needs no map file.
import { WORLD } from './config.js';
import { clamp, hash2, lerp, noise2, sstep } from './rng.js';

const SEED = 20261126;

/** The river's centreline wanders east as it runs north. */
export function riverX(z) {
  return -420 + WORLD.riverBend * Math.sin(z * 0.00045) + 120 * Math.sin(z * 0.0013 + 1.7);
}

/** Ground height in metres at (x, z). Sea floor sits below the waterline. */
export function heightAt(x, z) {
  // Rolling hills over the whole island, two octaves of value noise.
  let h = noise2(x, z, SEED, 900) * WORLD.hillHeight;
  h += noise2(x, z, SEED + 7, 260) * 42;

  // The western ridge: high, rocky, snow-dusted at the top.
  const ridge = sstep(WORLD.ridgeX + 500, WORLD.ridgeX - 900, x);
  h += ridge * ridge * WORLD.ridgeHeight * (0.55 + 0.45 * noise2(x, z, SEED + 11, 700) + 0.5);

  // The sea: east of the coast the ground falls away under the water.
  const sea = sstep(WORLD.coastX - 260, WORLD.coastX + 420, x);
  h = lerp(h, WORLD.seaLevel - 26, sea);

  // The river valley: a smooth carve along the river's centreline.
  const dRiver = Math.abs(x - riverX(z));
  h -= 74 * Math.exp(-((dRiver * dRiver) / (150 * 150)));

  // The runway strip is graded dead flat, and so is the city apron.
  const rw = WORLD.runway;
  const dRunway = Math.max(Math.abs(x - rw.x) - rw.halfWidth - 60, 0)
    + Math.max(Math.max(rw.z0 - z, z - rw.z1) - 60, 0);
  h = lerp(0, h, sstep(0, 260, dRunway));
  const c = WORLD.city;
  const dCity = Math.hypot(x - c.x, z - c.z) - c.radius;
  h = lerp(c.ground, h, sstep(0, 320, dCity));

  return h;
}

/** What kind of ground a point is: water, sand, grass, rock, snow, city or runway. */
export function groundKind(x, z) {
  const rw = WORLD.runway;
  if (Math.abs(x - rw.x) < rw.halfWidth + 6 && z > rw.z0 - 6 && z < rw.z1 + 6) return 'runway';
  const h = heightAt(x, z);
  if (h < -2) return 'water';
  const c = WORLD.city;
  if (Math.hypot(x - c.x, z - c.z) < c.radius) return 'city';
  if (h < 4) return 'sand';
  if (h > 560) return 'snow';
  if (h > 330) return 'rock';
  return 'grass';
}

/** Is this point over open water? (A ditching, not a crash, when it is slow and gentle.) */
export function isWater(x, z) {
  return heightAt(x, z) < -2;
}

/**
 * The city blocks: a deterministic grid of buildings around the city centre. Each entry
 * carries its footprint, height and whether its windows are lit at dusk.
 */
export function cityBuildings() {
  const out = [];
  const c = WORLD.city;
  const step = 95;
  for (let gx = -4; gx <= 4; gx += 1) {
    for (let gz = -4; gz <= 4; gz += 1) {
      if (gx === 0 && Math.abs(gz) <= 1) continue; // the main avenue stays open
      const bx = c.x + gx * step + (hash2(gx, gz, 5) - 0.5) * 26;
      const bz = c.z + gz * step + (hash2(gx, gz, 9) - 0.5) * 26;
      if (Math.hypot(bx - c.x, bz - c.z) > c.radius - 30) continue;
      const tall = hash2(gx, gz, 13) > 0.72;
      out.push({
        x: bx,
        z: bz,
        w: 34 + hash2(gx, gz, 21) * 26,
        d: 34 + hash2(gx, gz, 29) * 26,
        h: tall ? 95 + hash2(gx, gz, 33) * 70 : 22 + hash2(gx, gz, 41) * 42,
        lit: hash2(gx, gz, 47) > 0.35,
      });
    }
  }
  return out;
}

/** A few drifting cloud puffs, fixed in the sky above the island. */
export function clouds() {
  const out = [];
  for (let i = 0; i < 26; i += 1) {
    out.push({
      x: -2600 + hash2(i, 3, 51) * 5200,
      z: -2600 + hash2(i, 7, 53) * 5200,
      y: 620 + hash2(i, 11, 59) * 320,
      s: 180 + hash2(i, 15, 61) * 260,
    });
  }
  return out;
}

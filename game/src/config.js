// Every tuning number, colour and mission constant for Skyline Courier, in one place.
// The world is metres: x east, z north, y up. The runway sits at the origin, pointing north.
// One fixed simulation step (STEP) keeps the flight model identical on any display rate.
export const STEP = 1 / 60;

/** Logical play area the renderer scales to the window. */
export const VIEW = { width: 1280, height: 720 };

/** The plane's flight envelope. Speeds are m/s, angles are radians. */
export const PLANE = {
  minSpeed: 24, // below this the wing stalls and the nose drops
  maxSpeed: 95, // full throttle, level flight
  cruiseSpeed: 55,
  accel: 14, // how fast speed chases the throttle target
  pitchRate: 0.9, // rad/s at full stick
  rollRate: 1.9,
  maxPitch: 0.55,
  maxRoll: 1.15,
  turnFactor: 0.85, // how much bank turns the heading
  groundSpeed: 38, // rotate speed on the runway
  fuelDrainIdle: 0.05, // fuel % per second
  fuelDrainFull: 0.30,
  crashSink: -7, // vertical speed (m/s) that breaks the gear on touchdown
  landSpeedMax: 62,
};

/** The island of Coral Bay: sea east, ridge west, river valley, city and runway. */
export const WORLD = {
  size: 6000,
  seaLevel: -18,
  coastX: 1250, // east of here is open water
  ridgeX: -750, // west of here the mountain ridge rises
  ridgeHeight: 720,
  hillHeight: 150,
  runway: { x: 0, z0: -420, z1: 420, halfWidth: 34 },
  city: { x: 520, z: 980, radius: 430, ground: 10 },
  riverBend: 260,
};

/** Golden-hour palette: dusk sky, warm sun, lit instruments. */
export const PALETTE = {
  skyTop: '#1b2a52',
  skyMid: '#4a5f8f',
  skyHorizon: '#e8873f',
  sun: '#ffd9a0',
  sunGlow: 'rgba(255, 190, 110, 0.35)',
  sea: '#1d4e6e',
  seaDeep: '#123652',
  sand: '#c9a86a',
  grassLow: '#4d7a3a',
  grassHigh: '#6d8f4a',
  rock: '#7d7468',
  snow: '#dfe6ea',
  cityGround: '#5a5f66',
  building: '#525d6b',
  buildingLit: '#f2c94c',
  runway: '#23262b',
  runwayLine: '#e8e8e8',
  ringNext: '#ffc233',
  ringFar: '#39c6e8',
  ringDone: '#58d68d',
  hud: '#eaf2ff',
  hudDim: '#9fb2cc',
  hudWarn: '#ff5d4d',
  hudGood: '#58d68d',
  panel: 'rgba(10, 16, 30, 0.62)',
  panelEdge: 'rgba(160, 190, 235, 0.35)',
  planeBody: '#e8e4da',
  planeTrim: '#c0392b',
  planeGlass: '#9fd8ef',
};

/** System font stack: no webfont is ever fetched, the game stays offline. */
export const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export const BEST_KEY = 'skyline-courier-best';

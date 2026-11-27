// The painter: sky, sun, clouds, terrain mesh, city, runway, rings, the plane itself and
// every instrument. The world is real 3D — a chase camera behind the plane, a perspective
// projection and a painter-sorted terrain mesh — drawn with plain canvas 2D so the game
// needs no library and no network. Screens (title, briefing, pause, results) are drawn
// here too, over the live scene.
import { PALETTE, VIEW, WORLD } from './config.js';
import { clamp, deg, lerp, sstep, wrapAngle } from './rng.js';
import { cityBuildings, clouds, groundKind, heightAt, riverX } from './terrain.js';
import { distanceTo } from './flight.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_BRIEF = 'brief';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const CELL = 150;
const VIEW_DIST = 2500;
const FOV = (68 * Math.PI) / 180;

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixColor(a, b, t) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return `rgb(${Math.round(lerp(ca[0], cb[0], t))},${Math.round(lerp(ca[1], cb[1], t))},${Math.round(lerp(ca[2], cb[2], t))})`;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const buildings = cityBuildings();
  const cloudList = clouds();
  let w = VIEW.width;
  let h = VIEW.height;
  let focal = 500;

  function resize() {
    w = canvas.clientWidth || VIEW.width;
    h = canvas.clientHeight || VIEW.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    focal = (h / 2) / Math.tan(FOV / 2);
  }
  resize();
  window.addEventListener('resize', resize);

  // --- camera ---------------------------------------------------------------
  function camera(plane) {
    const heading = plane.heading;
    const pitch = plane.pitch * 0.65;
    const fh = { x: Math.sin(heading), y: 0, z: Math.cos(heading) };
    const pos = {
      x: plane.x - fh.x * 15,
      y: plane.y + 4.5,
      z: plane.z - fh.z * 15,
    };
    const look = {
      x: Math.sin(heading) * Math.cos(pitch),
      y: Math.sin(pitch),
      z: Math.cos(heading) * Math.cos(pitch),
    };
    const up = { x: 0, y: 1, z: 0 };
    let right = {
      x: up.y * look.z - up.z * look.y,
      y: up.z * look.x - up.x * look.z,
      z: up.x * look.y - up.y * look.x,
    };
    const rl = Math.hypot(right.x, right.y, right.z) || 1;
    right = { x: right.x / rl, y: right.y / rl, z: right.z / rl };
    const camUp = {
      x: look.y * right.z - look.z * right.y,
      y: look.z * right.x - look.x * right.z,
      z: look.x * right.y - look.y * right.x,
    };
    return { pos, look, right, up: camUp };
  }

  function project(cam, p) {
    const dx = p.x - cam.pos.x;
    const dy = p.y - cam.pos.y;
    const dz = p.z - cam.pos.z;
    const cz = dx * cam.look.x + dy * cam.look.y + dz * cam.look.z;
    const cx = dx * cam.right.x + dy * cam.right.y + dz * cam.right.z;
    const cy = dx * cam.up.x + dy * cam.up.y + dz * cam.up.z;
    const z = Math.max(cz, 1.5);
    return {
      x: w / 2 + (cx / z) * focal,
      y: h * 0.55 - (cy / z) * focal,
      depth: cz,
      behind: cz < 0.5,
    };
  }

  // --- sky ------------------------------------------------------------------
  function drawSky(plane, now) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, PALETTE.skyTop);
    g.addColorStop(0.45, PALETTE.skyMid);
    g.addColorStop(0.72, PALETTE.skyHorizon);
    g.addColorStop(1, '#2a1e33');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // The low sun, west over the ridge: a glow and a disc that track the heading.
    const sunBearing = wrapAngle(Math.atan2(-1, 0) - plane.heading);
    const sunX = w / 2 + Math.tan(clamp(sunBearing, -1.1, 1.1)) * focal * 0.9;
    const sunY = h * 0.42 - Math.sin(now * 0.00002) * 4;
    const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, h * 0.42);
    glow.addColorStop(0, PALETTE.sunGlow);
    glow.addColorStop(1, 'rgba(255,190,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = PALETTE.sun;
    ctx.beginPath();
    ctx.arc(sunX, sunY, Math.max(18, h * 0.045), 0, Math.PI * 2);
    ctx.fill();
  }

  // --- terrain --------------------------------------------------------------
  function terrainColor(kind, height, slope, depth) {
    let base;
    if (kind === 'water') base = depth > 900 ? PALETTE.seaDeep : PALETTE.sea;
    else if (kind === 'sand') base = PALETTE.sand;
    else if (kind === 'city') base = PALETTE.cityGround;
    else if (kind === 'snow') base = PALETTE.snow;
    else if (kind === 'rock') base = PALETTE.rock;
    else if (kind === 'runway') base = PALETTE.runway;
    else base = height > 200 ? PALETTE.grassHigh : PALETTE.grassLow;
    // Water reads as one flat bay, not patchy tiles: no slope shading on it.
    const shade = kind === 'water' ? 1 : clamp(1 - slope * 0.9, 0.55, 1.08);
    const c = hexToRgb(base);
    const fog = sstep(900, VIEW_DIST, depth);
    const fr = lerp(c[0] * shade, 232, fog * 0.75);
    const fg = lerp(c[1] * shade, 158, fog * 0.75);
    const fb = lerp(c[2] * shade, 120, fog * 0.75);
    return `rgb(${Math.round(fr)},${Math.round(fg)},${Math.round(fb)})`;
  }

  function drawTerrain(cam, plane) {
    const quads = [];
    const px = plane.x;
    const pz = plane.z;
    const range = Math.ceil(VIEW_DIST / CELL);
    const cx0 = Math.floor((px - VIEW_DIST) / CELL);
    const cz0 = Math.floor((pz - VIEW_DIST) / CELL);
    for (let ix = cx0; ix < cx0 + range * 2; ix += 1) {
      for (let iz = cz0; iz < cz0 + range * 2; iz += 1) {
        const x0 = ix * CELL;
        const z0 = iz * CELL;
        const cxp = x0 + CELL / 2;
        const czp = z0 + CELL / 2;
        const dx = cxp - cam.pos.x;
        const dy = 0;
        const dz = czp - cam.pos.z;
        const depth = dx * cam.look.x + dy * cam.look.y + dz * cam.look.z;
        if (depth < -120 || depth > VIEW_DIST) continue;
        const lat = Math.abs(dx * cam.right.x + dz * cam.right.z);
        if (lat > depth * 1.25 + 260) continue;
        const h00 = heightAt(x0, z0);
        const h10 = heightAt(x0 + CELL, z0);
        const h01 = heightAt(x0, z0 + CELL);
        const h11 = heightAt(x0 + CELL, z0 + CELL);
        const kind = groundKind(cxp, czp);
        const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / CELL;
        quads.push({
          depth,
          x0,
          z0,
          h00,
          h10,
          h01,
          h11,
          color: terrainColor(kind, (h00 + h10 + h01 + h11) / 4, slope, depth),
        });
      }
    }
    quads.sort((a, b) => b.depth - a.depth);
    for (const q of quads) {
      const a = project(cam, { x: q.x0, y: q.h00, z: q.z0 });
      const b = project(cam, { x: q.x0 + CELL, y: q.h10, z: q.z0 });
      const c = project(cam, { x: q.x0 + CELL, y: q.h11, z: q.z0 + CELL });
      const d = project(cam, { x: q.x0, y: q.h01, z: q.z0 + CELL });
      if (a.behind && b.behind && c.behind && d.behind) continue;
      ctx.fillStyle = q.color;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.lineTo(d.x, d.y);
      ctx.closePath();
      ctx.fill();
    }

    // The river's bright thread, drawn as a ribbon along its centreline.
    ctx.strokeStyle = 'rgba(120, 190, 235, 0.85)';
    ctx.lineWidth = Math.max(2, focal / 260);
    ctx.beginPath();
    let started = false;
    for (let z = -2400; z <= 2600; z += 120) {
      const rx = riverX(z);
      const p = project(cam, { x: rx, y: heightAt(rx, z) + 1.5, z });
      if (p.behind) continue;
      if (!started) {
        ctx.moveTo(p.x, p.y);
        started = true;
      } else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }

  // --- runway, city ---------------------------------------------------------
  function drawRunway(cam) {
    const rw = WORLD.runway;
    const corners = [
      project(cam, { x: rw.x - rw.halfWidth, y: 0.8, z: rw.z0 }),
      project(cam, { x: rw.x + rw.halfWidth, y: 0.8, z: rw.z0 }),
      project(cam, { x: rw.x + rw.halfWidth, y: 0.8, z: rw.z1 }),
      project(cam, { x: rw.x - rw.halfWidth, y: 0.8, z: rw.z1 }),
    ];
    if (corners.every((p) => p.behind)) return;
    ctx.fillStyle = 'rgba(24,27,31,0.92)';
    ctx.beginPath();
    ctx.moveTo(corners[0].x, corners[0].y);
    for (let i = 1; i < 4; i += 1) ctx.lineTo(corners[i].x, corners[i].y);
    ctx.closePath();
    ctx.fill();
    // Centreline dashes and the two thresholds.
    ctx.fillStyle = PALETTE.runwayLine;
    for (let z = rw.z0 + 40; z < rw.z1 - 20; z += 80) {
      const a = project(cam, { x: rw.x - 1.6, y: 1.1, z });
      const b = project(cam, { x: rw.x + 1.6, y: 1.1, z });
      const c = project(cam, { x: rw.x + 1.6, y: 1.1, z: z + 34 });
      const d = project(cam, { x: rw.x - 1.6, y: 1.1, z: z + 34 });
      if (a.behind || b.behind || c.behind || d.behind) continue;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.lineTo(d.x, d.y);
      ctx.closePath();
      ctx.fill();
    }
    // Edge lights, warm at dusk.
    for (let z = rw.z0; z <= rw.z1; z += 70) {
      for (const side of [-1, 1]) {
        const p = project(cam, { x: rw.x + side * (rw.halfWidth - 2), y: 2, z });
        if (p.behind || p.depth > VIEW_DIST) continue;
        const r = clamp(focal / Math.max(p.depth, 60) * 0.9, 1, 5);
        ctx.fillStyle = '#ffd27a';
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawBuildings(cam) {
    const items = [];
    for (const b of buildings) {
      const dx = b.x - cam.pos.x;
      const dz = b.z - cam.pos.z;
      const depth = dx * cam.look.x + dz * cam.look.z;
      if (depth < 0 || depth > VIEW_DIST) continue;
      items.push({ b, depth });
    }
    items.sort((a, b) => b.depth - a.depth);
    for (const { b } of items) {
      const ground = heightAt(b.x, b.z);
      const hw = b.w / 2;
      const hd = b.d / 2;
      // Front face (the side facing the camera) and the roof, as two quads.
      const f1 = project(cam, { x: b.x - hw, y: ground, z: b.z - hd });
      const f2 = project(cam, { x: b.x + hw, y: ground, z: b.z - hd });
      const f3 = project(cam, { x: b.x + hw, y: ground + b.h, z: b.z - hd });
      const f4 = project(cam, { x: b.x - hw, y: ground + b.h, z: b.z - hd });
      if (!(f1.behind && f2.behind && f3.behind && f4.behind)) {
        ctx.fillStyle = mixColor(PALETTE.building, '#e8873f', 0.12);
        ctx.beginPath();
        ctx.moveTo(f1.x, f1.y);
        ctx.lineTo(f2.x, f2.y);
        ctx.lineTo(f3.x, f3.y);
        ctx.lineTo(f4.x, f4.y);
        ctx.closePath();
        ctx.fill();
        if (b.lit) {
          // A few small lit windows on the face, never one big yellow block.
          const fw = Math.abs(f2.x - f1.x);
          const fh = Math.abs(f4.y - f1.y);
          if (fw > 8 && fh > 10) {
            ctx.fillStyle = 'rgba(242, 201, 76, 0.85)';
            for (let r = 0; r < 3; r += 1) {
              for (let c = 0; c < 2; c += 1) {
                if ((r * 2 + c + Math.floor(b.h)) % 3 === 0) continue;
                const wx = f1.x + fw * (0.22 + c * 0.42);
                const wy = f1.y + fh * (0.2 + r * 0.26);
                ctx.fillRect(wx, wy, Math.max(2, fw * 0.12), Math.max(2, fh * 0.1));
              }
            }
          }
        }
      }
      const r1 = project(cam, { x: b.x - hw, y: ground + b.h, z: b.z - hd });
      const r2 = project(cam, { x: b.x + hw, y: ground + b.h, z: b.z - hd });
      const r3 = project(cam, { x: b.x + hw, y: ground + b.h, z: b.z + hd });
      const r4 = project(cam, { x: b.x - hw, y: ground + b.h, z: b.z + hd });
      if (!(r1.behind && r2.behind && r3.behind && r4.behind)) {
        ctx.fillStyle = '#4a5160';
        ctx.beginPath();
        ctx.moveTo(r1.x, r1.y);
        ctx.lineTo(r2.x, r2.y);
        ctx.lineTo(r3.x, r3.y);
        ctx.lineTo(r4.x, r4.y);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  function drawClouds(cam, now) {
    const items = [];
    for (const c of cloudList) {
      const dx = c.x - cam.pos.x;
      const dy = c.y - cam.pos.y;
      const dz = c.z - cam.pos.z;
      const depth = dx * cam.look.x + dy * cam.look.y + dz * cam.look.z;
      if (depth < 10 || depth > 5200) continue;
      items.push({ c, depth });
    }
    items.sort((a, b) => b.depth - a.depth);
    for (const { c } of items) {
      const p = project(cam, c);
      if (p.behind) continue;
      const s = (c.s / Math.max(p.depth, 60)) * focal;
      if (s < 4) continue;
      const drift = Math.sin(now * 0.0001 + c.x * 0.01) * s * 0.04;
      ctx.fillStyle = 'rgba(255, 236, 214, 0.42)';
      ctx.beginPath();
      ctx.ellipse(p.x + drift, p.y, s * 0.5, s * 0.16, 0, 0, Math.PI * 2);
      ctx.ellipse(p.x + drift + s * 0.18, p.y - s * 0.05, s * 0.32, s * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // --- rings ----------------------------------------------------------------
  function drawRings(cam, run, now) {
    for (let i = 0; i < run.mission.rings.length; i += 1) {
      const ring = run.mission.rings[i];
      const centre = project(cam, ring);
      if (centre.behind || centre.depth < 0 || centre.depth > VIEW_DIST) continue;
      const done = i < run.ringIndex;
      const next = i === run.ringIndex;
      const color = done ? PALETTE.ringDone : next ? PALETTE.ringNext : PALETTE.ringFar;
      const pulse = next ? 1 + 0.12 * Math.sin(now * 0.006) : 1;
      // A dashed guide line from the ring down to the ground helps read its height.
      if (next) {
        const ground = project(cam, { x: ring.x, y: heightAt(ring.x, ring.z) + 1, z: ring.z });
        if (!ground.behind) {
          ctx.strokeStyle = 'rgba(255, 194, 51, 0.4)';
          ctx.setLineDash([8, 10]);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(centre.x, centre.y);
          ctx.lineTo(ground.x, ground.y);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      // The hoop itself: a circle in the plane facing the course direction.
      const axis = ring.axis;
      const ref = Math.abs(axis.y) > 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
      let u = {
        x: ref.y * axis.z - ref.z * axis.y,
        y: ref.z * axis.x - ref.x * axis.z,
        z: ref.x * axis.y - ref.y * axis.x,
      };
      const ul = Math.hypot(u.x, u.y, u.z) || 1;
      u = { x: u.x / ul, y: u.y / ul, z: u.z / ul };
      const v = {
        x: axis.y * u.z - axis.z * u.y,
        y: axis.z * u.x - axis.x * u.z,
        z: axis.x * u.y - axis.y * u.x,
      };
      const width = clamp((focal / Math.max(centre.depth, 60)) * 0.09, 1.5, 9) * pulse;
      ctx.lineJoin = 'round';
      for (const [lw, alpha] of [[width * 3, 0.25], [width, 0.95]]) {
        ctx.strokeStyle = color;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = lw;
        ctx.beginPath();
        for (let s = 0; s <= 28; s += 1) {
          const a = (s / 28) * Math.PI * 2;
          const px = ring.x + (Math.cos(a) * u.x + Math.sin(a) * v.x) * ring.radius;
          const py = ring.y + (Math.cos(a) * u.y + Math.sin(a) * v.y) * ring.radius;
          const pz = ring.z + (Math.cos(a) * u.z + Math.sin(a) * v.z) * ring.radius;
          const p = project(cam, { x: px, y: py, z: pz });
          if (s === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // The next ring's number, floating above it.
      if (next) {
        ctx.fillStyle = PALETTE.ringNext;
        ctx.font = `700 ${Math.max(13, Math.round(focal / Math.max(centre.depth, 60) * 0.55))}px ${'system-ui, sans-serif'}`;
        ctx.textAlign = 'center';
        ctx.fillText(`${i + 1}`, centre.x, centre.y - ring.radius * (focal / Math.max(centre.depth, 60)) * 0.55 - 14);
      }
    }
  }

  // --- the plane ------------------------------------------------------------
  function drawPlaneShadow(cam, plane) {
    const ground = heightAt(plane.x, plane.z);
    if (plane.y - ground > 420) return;
    const p = project(cam, { x: plane.x, y: ground + 1.5, z: plane.z });
    if (p.behind) return;
    const s = clamp((focal / Math.max(p.depth, 40)) * 0.5, 2, 90);
    const fade = clamp(1 - (plane.y - ground) / 420, 0.08, 0.5);
    ctx.fillStyle = `rgba(8, 12, 22, ${fade})`;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, s * 1.9, s * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  /** The courier herself, drawn from behind and slightly above, banking with the roll. */
  function drawPlane(plane, now) {
    const cx = w / 2;
    const cy = h * 0.6 - plane.pitch * 130;
    const s = Math.min(w / 1280, h / 720);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-plane.roll);
    ctx.scale(s, s);
    // The prop blur at the nose (far end, top of the sprite): faint, so it reads as motion.
    ctx.fillStyle = 'rgba(220, 230, 240, 0.16)';
    ctx.beginPath();
    ctx.ellipse(0, -148, 5, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    // Wings: a wide, slightly swept pair with red tips and lit nav lights.
    ctx.fillStyle = PALETTE.planeBody;
    ctx.beginPath();
    ctx.moveTo(-168, -52);
    ctx.lineTo(-30, -78);
    ctx.lineTo(30, -78);
    ctx.lineTo(168, -52);
    ctx.lineTo(150, -30);
    ctx.lineTo(28, -46);
    ctx.lineTo(-28, -46);
    ctx.lineTo(-150, -30);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.planeTrim;
    ctx.fillRect(-168, -54, 22, 22);
    ctx.fillRect(146, -54, 22, 22);
    const blink = Math.sin(now * 0.008) > 0 ? 1 : 0.35;
    ctx.fillStyle = `rgba(255, 70, 60, ${blink})`;
    ctx.beginPath();
    ctx.arc(-170, -42, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(80, 255, 140, ${blink})`;
    ctx.beginPath();
    ctx.arc(170, -42, 5, 0, Math.PI * 2);
    ctx.fill();
    // Fuselage: tapering from the tail (near, bottom) to the nose (far, top).
    const body = ctx.createLinearGradient(-26, 0, 26, 0);
    body.addColorStop(0, '#cfc9ba');
    body.addColorStop(0.5, PALETTE.planeBody);
    body.addColorStop(1, '#cfc9ba');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(-24, 96);
    ctx.quadraticCurveTo(-30, -40, -12, -138);
    ctx.quadraticCurveTo(0, -152, 12, -138);
    ctx.quadraticCurveTo(30, -40, 24, 96);
    ctx.quadraticCurveTo(0, 108, -24, 96);
    ctx.closePath();
    ctx.fill();
    // Red cheatline down the fuselage.
    ctx.fillStyle = PALETTE.planeTrim;
    ctx.fillRect(-24, -30, 48, 9);
    // Cockpit glass, lit from inside at dusk.
    ctx.fillStyle = PALETTE.planeGlass;
    ctx.beginPath();
    ctx.ellipse(0, -104, 13, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.ellipse(-4, -112, 4, 8, -0.4, 0, Math.PI * 2);
    ctx.fill();
    // Tail: fin up, stabilisers out.
    ctx.fillStyle = PALETTE.planeTrim;
    ctx.beginPath();
    ctx.moveTo(-6, 92);
    ctx.lineTo(-8, 46);
    ctx.lineTo(8, 46);
    ctx.lineTo(6, 92);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.planeBody;
    ctx.beginPath();
    ctx.moveTo(-64, 78);
    ctx.lineTo(-12, 62);
    ctx.lineTo(12, 62);
    ctx.lineTo(64, 78);
    ctx.lineTo(56, 90);
    ctx.lineTo(-56, 90);
    ctx.closePath();
    ctx.fill();
    // Landing light under the nose when the gear is down.
    if (plane.gearDown) {
      ctx.fillStyle = 'rgba(255, 240, 190, 0.9)';
      ctx.beginPath();
      ctx.arc(0, -132, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // --- HUD ------------------------------------------------------------------
  function panel(x, y, pw, ph) {
    ctx.fillStyle = PALETTE.panel;
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, pw, ph, 8);
    ctx.fill();
    ctx.stroke();
  }

  function hudText(text, x, y, size, color, align = 'left', weight = 600) {
    ctx.fillStyle = color;
    ctx.font = `${weight} ${size}px ${'system-ui, sans-serif'}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(text, x, y);
  }

  function fmtTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function drawCompass(plane) {
    const cx = w / 2;
    const y = 30;
    const span = 90;
    panel(cx - 170, 12, 340, 44);
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - 170, 12, 340, 44);
    ctx.clip();
    for (let d = -span; d <= span; d += 5) {
      const heading = (Math.round(deg(plane.heading) / 5) * 5 + d + 360) % 360;
      const dx = (d / span) * 165;
      const major = heading % 45 === 0;
      ctx.strokeStyle = major ? PALETTE.hud : PALETTE.hudDim;
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + dx, 22);
      ctx.lineTo(cx + dx, major ? 34 : 29);
      ctx.stroke();
      if (major && Math.abs(dx) < 150) {
        const label = heading === 0 ? 'N' : heading === 90 ? 'E' : heading === 180 ? 'S' : heading === 270 ? 'W' : String(heading).padStart(3, '0');
        hudText(label, cx + dx, 50, 12, PALETTE.hud, 'center', 700);
      }
    }
    ctx.restore();
    ctx.fillStyle = PALETTE.ringNext;
    ctx.beginPath();
    ctx.moveTo(cx - 7, 14);
    ctx.lineTo(cx + 7, 14);
    ctx.lineTo(cx, 24);
    ctx.closePath();
    ctx.fill();
    hudText(`${String(Math.round(((deg(plane.heading) % 360) + 360) % 360)).padStart(3, '0')}°`, cx, 74, 13, PALETTE.hudDim, 'center');
  }

  function drawArtificialHorizon(plane) {
    const cx = 92;
    const cy = h - 92;
    const r = 62;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(-plane.roll);
    ctx.translate(0, clamp(plane.pitch, -0.6, 0.6) * 90);
    ctx.fillStyle = '#3d6ea8';
    ctx.fillRect(-r - 4, -r - 4, (r + 4) * 2, r + 4);
    ctx.fillStyle = '#6b4a2f';
    ctx.fillRect(-r - 4, 0, (r + 4) * 2, r + 4);
    ctx.strokeStyle = '#eaf2ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-r, 0);
    ctx.lineTo(r, 0);
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    // Fixed wings marker.
    ctx.fillStyle = PALETTE.ringNext;
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy - 4);
    ctx.lineTo(cx + 4, cy - 4);
    ctx.lineTo(cx, cy + 5);
    ctx.closePath();
    ctx.fill();
    hudText('ATTITUDE', cx, cy + r + 18, 11, PALETTE.hudDim, 'center');
  }

  function drawHud(plane, run, now, best) {
    const altFt = Math.round(plane.y * 3.28084);
    const spdKt = Math.round(plane.speed * 1.94384);
    const vsi = Math.round(plane.verticalSpeed * 196.85); // ft per minute
    // Left: the six-pack, flight-instrument style.
    panel(14, 12, 208, 108);
    hudText('ALT', 28, 38, 12, PALETTE.hudDim);
    hudText(`${altFt.toLocaleString('en-US')} ft`, 28, 62, 22, PALETTE.hud);
    hudText(vsi >= 0 ? `▲ ${vsi.toLocaleString('en-US')} ft/min` : `▼ ${(-vsi).toLocaleString('en-US')} ft/min`, 28, 86, 13, vsi >= 0 ? PALETTE.hudGood : PALETTE.hudWarn);
    // Right: throttle, fuel, clock, score.
    panel(w - 222, 12, 208, 184);
    hudText('SPD', w - 208, 38, 12, PALETTE.hudDim);
    hudText(`${spdKt} kt`, w - 208, 62, 22, PALETTE.hud);
    hudText(`THR ${Math.round(plane.throttle * 100)}%`, w - 208, 86, 13, PALETTE.hud);
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(w - 208, 94, 180, 6);
    ctx.fillStyle = PALETTE.ringNext;
    ctx.fillRect(w - 208, 94, 180 * plane.throttle, 6);
    hudText('FUEL', w - 208, 122, 12, PALETTE.hudDim);
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(w - 208, 130, 180, 6);
    ctx.fillStyle = plane.fuel < 20 ? PALETTE.hudWarn : PALETTE.hudGood;
    ctx.fillRect(w - 208, 130, 180 * (plane.fuel / 100), 6);
    hudText(`TIME ${fmtTime(run.timeLeft)}`, w - 208, 158, 13, run.timeLeft < 30 ? PALETTE.hudWarn : PALETTE.hud, 'left', 700);
    hudText(`SCORE ${run.score.toLocaleString('en-US')}`, w - 208, 182, 13, PALETTE.hud, 'left', 700);

    drawCompass(plane);
    drawArtificialHorizon(plane);

    // Bottom-right: what to do next.
    const target = run.mission.rings[run.ringIndex];
    panel(w - 268, h - 92, 254, 78);
    if (target) {
      const d = Math.round(distanceTo(plane, target));
      hudText(`NEXT RING ${run.ringIndex + 1}/${run.mission.rings.length}`, w - 254, h - 66, 12, PALETTE.hudDim);
      hudText(`${d} m ahead`, w - 254, h - 42, 17, PALETTE.ringNext);
      hudText(plane.gearDown ? 'GEAR DOWN' : 'GEAR UP — G', w - 254, h - 22, 12, plane.gearDown ? PALETTE.hudGood : PALETTE.hudDim);
    } else {
      hudText('ALL RINGS FLOWN', w - 254, h - 66, 12, PALETTE.hudGood);
      hudText('LAND ON RUNWAY 09', w - 254, h - 42, 17, PALETTE.ringNext);
      hudText(plane.gearDown ? 'GEAR DOWN' : 'GEAR UP — G', w - 254, h - 22, 12, plane.gearDown ? PALETTE.hudGood : PALETTE.hudDim);
    }

    // Centre crosshair.
    ctx.strokeStyle = 'rgba(234, 242, 255, 0.75)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(w / 2, h * 0.52, 10, 0, Math.PI * 2);
    ctx.moveTo(w / 2 - 18, h * 0.52);
    ctx.lineTo(w / 2 - 8, h * 0.52);
    ctx.moveTo(w / 2 + 8, h * 0.52);
    ctx.lineTo(w / 2 + 18, h * 0.52);
    ctx.stroke();

    // Warnings, centre-top, flashing.
    const ground = heightAt(plane.x, plane.z);
    const warnings = [];
    if (plane.airborne && plane.speed < 30) warnings.push('STALL — NOSE DOWN, THROTTLE UP');
    if (plane.fuel < 20 && plane.fuel > 0) warnings.push('LOW FUEL');
    if (plane.fuel <= 0) warnings.push('FUEL EMPTY — GLIDING');
    if (plane.airborne && plane.y - ground < 45 && plane.verticalSpeed < -4) warnings.push('TERRAIN — PULL UP');
    if (warnings.length && Math.sin(now * 0.012) > -0.2) {
      hudText(warnings.join('   ·   '), w / 2, 100, 17, PALETTE.hudWarn, 'center', 800);
    }

    // Transient message banner.
    if (run.message && plane.time < run.messageUntil) {
      const fade = clamp((run.messageUntil - plane.time) / 0.6, 0, 1);
      ctx.globalAlpha = fade;
      hudText(run.message, w / 2, h * 0.3, 26, PALETTE.ringNext, 'center', 800);
      ctx.globalAlpha = 1;
    }

    if (best > 0) hudText(`BEST ${best.toLocaleString('en-US')}`, 14, 140, 12, PALETTE.hudDim);
    hudText('P pause · M sound · G gear · B brake', w / 2, h - 16, 12, PALETTE.hudDim, 'center');
  }

  // --- screens ----------------------------------------------------------------
  function dim(alpha) {
    ctx.fillStyle = `rgba(8, 12, 24, ${alpha})`;
    ctx.fillRect(0, 0, w, h);
  }

  function drawTitle(plane, missions, best, now) {
    dim(0.42);
    const cx = w / 2;
    hudText('SKYLINE COURIER', cx, h * 0.2, Math.round(Math.min(64, w * 0.055)), '#f5ead2', 'center', 800);
    hudText('A flight game over Coral Bay  ·  rings, fuel and one runway home', cx, h * 0.2 + 34, 16, PALETTE.hudDim, 'center');
    const cardW = Math.min(300, (w - 120) / 3);
    const cardH = 168;
    const gap = 24;
    const totalW = cardW * 3 + gap * 2;
    const x0 = cx - totalW / 2;
    const y0 = h * 0.34;
    missions.forEach((m, i) => {
      const x = x0 + i * (cardW + gap);
      const hover = false;
      panel(x, y0, cardW, cardH);
      if (hover) {
        ctx.strokeStyle = PALETTE.ringNext;
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y0, cardW, cardH);
      }
      hudText(`${i + 1}`, x + 18, y0 + 34, 15, PALETTE.ringNext, 'left', 800);
      hudText(m.name.toUpperCase(), x + 18, y0 + 62, 21, PALETTE.hud, 'left', 800);
      hudText(m.tag, x + 18, y0 + 86, 13, PALETTE.hudDim, 'left', 600);
      ctx.fillStyle = PALETTE.hudDim;
      ctx.font = `400 13px ${'system-ui, sans-serif'}`;
      ctx.textAlign = 'left';
      wrapText(m.brief, x + 18, y0 + 108, cardW - 36, 18);
    });
    hudText('Click a mission, or press 1 / 2 / 3', cx, y0 + cardH + 34, 16, PALETTE.hud, 'center');
    hudText('W/S pitch · A/D roll · Shift/Ctrl throttle · mouse steers too · G gear · P pause', cx, y0 + cardH + 62, 13, PALETTE.hudDim, 'center');
    if (best > 0) hudText(`Best score: ${best.toLocaleString('en-US')}`, cx, y0 + cardH + 88, 13, PALETTE.hudGood, 'center');
  }

  function wrapText(text, x, y, maxW, lineH) {
    const words = text.split(' ');
    let line = '';
    let yy = y;
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, yy);
        line = word;
        yy += lineH;
      } else line = test;
    }
    if (line) ctx.fillText(line, x, yy);
  }

  function drawBrief(mission) {
    dim(0.5);
    const cx = w / 2;
    panel(cx - 300, h * 0.3, 600, 210);
    hudText(mission.name.toUpperCase(), cx, h * 0.3 + 48, 28, PALETTE.hud, 'center', 800);
    hudText(mission.tag, cx, h * 0.3 + 76, 14, PALETTE.ringNext, 'center');
    ctx.fillStyle = PALETTE.hud;
    ctx.font = `400 15px ${'system-ui, sans-serif'}`;
    ctx.textAlign = 'center';
    wrapText(mission.brief, cx - 260, h * 0.3 + 108, 520, 21);
    hudText('Press SPACE or click to take off', cx, h * 0.3 + 186, 16, PALETTE.hud, 'center', 700);
  }

  function drawPaused() {
    dim(0.55);
    hudText('PAUSED', w / 2, h * 0.44, 44, PALETTE.hud, 'center', 800);
    hudText('P to resume  ·  R to restart the sortie', w / 2, h * 0.44 + 36, 15, PALETTE.hudDim, 'center');
  }

  function drawOver(plane, run, best) {
    dim(0.55);
    const cx = w / 2;
    const won = run.endReason === 'landed';
    const title = won ? 'LANDED — WELCOME HOME' : run.endReason === 'timeout' ? 'OUT OF TIME' : 'CRASHED';
    const color = won ? PALETTE.hudGood : PALETTE.hudWarn;
    hudText(title, cx, h * 0.26, 40, color, 'center', 800);
    if (!won && plane.crashReason) hudText(plane.crashReason, cx, h * 0.26 + 32, 16, PALETTE.hud, 'center');
    if (run.endReason === 'timeout') hudText('The clock ran out over the bay.', cx, h * 0.26 + 32, 16, PALETTE.hud, 'center');
    const lines = [
      [`Rings flown`, `${run.ringsHit}/${run.mission.rings.length}`],
      [`Ring points`, `${(run.score - (won ? plane.landScore + run.timeBonus + run.fuelBonus : 0)).toLocaleString('en-US')}`],
    ];
    if (won) {
      lines.push(['Landing', `${plane.landScore.toLocaleString('en-US')}`]);
      lines.push(['Time bonus', `+${run.timeBonus.toLocaleString('en-US')}`]);
      lines.push(['Fuel bonus', `+${run.fuelBonus.toLocaleString('en-US')}`]);
    }
    lines.push(['TOTAL SCORE', run.score.toLocaleString('en-US')]);
    let y = h * 0.38;
    for (const [label, value] of lines) {
      const big = label === 'TOTAL SCORE';
      hudText(label, cx - 180, y, big ? 18 : 15, big ? PALETTE.ringNext : PALETTE.hudDim, 'left', big ? 800 : 600);
      hudText(value, cx + 180, y, big ? 18 : 15, big ? PALETTE.ringNext : PALETTE.hud, 'right', big ? 800 : 600);
      y += big ? 40 : 28;
    }
    if (run.score >= best && run.score > 0) hudText('NEW BEST SCORE', cx, y + 8, 15, PALETTE.hudGood, 'center', 800);
    else hudText(`Best: ${best.toLocaleString('en-US')}`, cx, y + 8, 14, PALETTE.hudDim, 'center');
    hudText('Press R or click to fly again', cx, y + 44, 16, PALETTE.hud, 'center');
  }

  // --- the frame --------------------------------------------------------------
  function drawScene(plane, run, now) {
    const cam = camera(plane);
    drawSky(plane, now);
    drawTerrain(cam, plane);
    drawRunway(cam);
    drawBuildings(cam);
    drawClouds(cam, now);
    if (run) drawRings(cam, run, now);
    drawPlaneShadow(cam, plane);
    drawPlane(plane, now);
  }

  return {
    resize,
    draw(plane, run, screen, missions, best, now) {
      drawScene(plane, run, now);
      if (screen === SCREEN_PLAY) drawHud(plane, run, now, best);
      else if (screen === SCREEN_TITLE) drawTitle(plane, missions, best, now);
      else if (screen === SCREEN_BRIEF) drawBrief(run.mission);
      else if (screen === SCREEN_PAUSED) {
        drawHud(plane, run, now, best);
        drawPaused();
      } else if (screen === SCREEN_OVER) drawOver(plane, run, best);
    },
    /** Title-screen mission card hit-test: which card (0-based) holds (x, y)? */
    missionCardAt(x, y) {
      const cardW = Math.min(300, (w - 120) / 3);
      const cardH = 168;
      const gap = 24;
      const totalW = cardW * 3 + gap * 2;
      const x0 = w / 2 - totalW / 2;
      const y0 = h * 0.34;
      if (y < y0 || y > y0 + cardH) return -1;
      for (let i = 0; i < 3; i += 1) {
        const cx0 = x0 + i * (cardW + gap);
        if (x >= cx0 && x <= cx0 + cardW) return i;
      }
      return -1;
    },
  };
}

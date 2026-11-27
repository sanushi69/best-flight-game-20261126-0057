// Boot and the one loop: input is read every frame, the flight model advances in fixed
// 1/60 s steps, and the renderer paints what is there. The game moves between five
// screens: title, briefing, play, paused and over (landed, crashed or out of time).
//
// ?seed=N fixes the island's weather drift. ?shot=start|play|ring|landed (with &seed=N)
// stages that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.
import { BEST_KEY, STEP } from './config.js';
import { createPlane, stepPlane } from './flight.js';
import { MISSIONS, checkRing, createRun, failRun, finishRun } from './missions.js';
import { ACTION_CONFIRM, ACTION_MUTE, ACTION_PAUSE, ACTION_RESTART, createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer, SCREEN_BRIEF, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const renderer = createRenderer(canvas);
const audio = createAudio();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name);
  let painted = 0;
  function paint() {
    renderer.draw(scene.plane, scene.run, scene.screen, MISSIONS, scene.best, performance.now());
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let plane = createPlane();
  let run = createRun(MISSIONS[0]);
  let missionIndex = 0;
  let accumulator = 0;
  let last = performance.now();
  let stallWarnedAt = -10;
  let gearHeld = false;

  function announce(message) {
    status.textContent = message;
  }

  function pickMission(index) {
    missionIndex = index;
    run = createRun(MISSIONS[index]);
    plane = createPlane();
    screen = SCREEN_BRIEF;
    audio.click();
    announce(`${MISSIONS[index].name}. Press Space or click to fly.`);
  }

  function startFlight() {
    plane = createPlane();
    run = createRun(MISSIONS[missionIndex]);
    accumulator = 0;
    screen = SCREEN_PLAY;
    announce(`Flying ${MISSIONS[missionIndex].name}. Shift for throttle, W and S to climb and dive.`);
  }

  function endFlight(reason) {
    screen = SCREEN_OVER;
    if (run.score > best) {
      best = run.score;
      saveBest(best);
    }
    announce(
      reason === 'landed'
        ? `Landed. Score ${run.score}. Best ${best}.`
        : `Flight over. Score ${run.score}. Best ${best}.`,
    );
  }

  function step() {
    const now = performance.now();
    const ctl = input.stick(now);
    // The gear key toggles on press, not while held.
    if (ctl.gear && !gearHeld) {
      plane.gearDown = !plane.gearDown;
      audio.click();
    }
    gearHeld = ctl.gear;

    // Storm gusts: a slow wandering push on the nose.
    let gust = 0;
    if (run.mission.gusts) {
      gust = Math.sin(plane.time * 0.7) * 0.8 + Math.sin(plane.time * 1.9) * 0.4;
    }
    const event = stepPlane(plane, ctl, STEP, gust);
    if (event === 'takeoff') audio.takeoff();
    if (event === 'stall' && plane.time - stallWarnedAt > 2) {
      stallWarnedAt = plane.time;
      audio.stall();
    }
    if (event === 'crashed' || event === 'ditched') {
      audio.crash();
      failRun(run, 'crashed');
      endFlight('crashed');
      return;
    }
    if (event === 'landed') {
      audio.touchdown();
      finishRun(run, plane);
      endFlight('landed');
      return;
    }
    if (plane.airborne) {
      const ringEvent = checkRing(run, plane);
      if (ringEvent === 'ring') audio.ring();
      if (ringEvent === 'miss') audio.miss();
    }
    run.timeLeft = Math.max(0, run.mission.timeLimit - plane.time);
    if (run.timeLeft <= 0 && !run.finished) {
      failRun(run, 'timeout');
      endFlight('timeout');
      return;
    }
    audio.update(plane.throttle, plane.speed, plane.airborne);
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_MUTE) audio.setMuted(!audio.isMuted());
    if (actions & ACTION_RESTART && (screen === SCREEN_OVER || screen === SCREEN_PAUSED)) {
      startFlight();
      return;
    }
    if (screen === SCREEN_TITLE) {
      const pick = input.missionPick();
      if (pick >= 1 && pick <= 3) {
        pickMission(pick - 1);
        return;
      }
      if (actions & ACTION_CONFIRM) {
        const pos = input.clickPosition();
        const card = renderer.missionCardAt(pos.x, pos.y);
        if (card >= 0) pickMission(card);
      }
      return;
    }
    if (screen === SCREEN_BRIEF) {
      if (actions & ACTION_CONFIRM) {
        audio.unlock();
        startFlight();
      }
      return;
    }
    if (screen === SCREEN_PLAY) {
      if (actions & ACTION_CONFIRM) audio.unlock();
      if (actions & ACTION_PAUSE) {
        screen = SCREEN_PAUSED;
        announce('Paused.');
      }
      return;
    }
    if (screen === SCREEN_PAUSED) {
      if (actions & (ACTION_PAUSE | ACTION_CONFIRM)) {
        screen = SCREEN_PLAY;
        announce('Playing.');
      }
      return;
    }
    if (screen === SCREEN_OVER) {
      if (actions & ACTION_CONFIRM) startFlight();
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_PLAY) {
      while (accumulator >= STEP && screen === SCREEN_PLAY) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(plane, run, screen, MISSIONS, best, now);
  }

  // Leaving the tab pauses a running game rather than letting the plane fly unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Skyline Courier. Choose a mission to fly.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();

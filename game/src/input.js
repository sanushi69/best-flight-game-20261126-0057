// Keyboard and mouse, read as one stick. Arrow keys / WASD fly the plane, Shift and
// Ctrl work the throttle, G drops the gear, P pauses, M mutes, Space or a click confirms.
// The mouse steers too: where the pointer sits relative to the middle of the screen is
// where the pilot is asking the nose to go, so a mouse-only pilot can fly the whole game.
import { clamp } from './rng.js';

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_MUTE = 4;
export const ACTION_RESTART = 8;

export function createInput(canvas) {
  const keys = new Set();
  let actions = 0;
  let mouseX = 0;
  let mouseY = 0;
  let mouseActive = false;
  let lastMouseMove = 0;

  function onKeyDown(e) {
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'Space' || e.code === 'Enter') {
      actions |= ACTION_CONFIRM;
      e.preventDefault();
    }
    if (e.code === 'KeyP' || e.code === 'Escape') actions |= ACTION_PAUSE;
    if (e.code === 'KeyM') actions |= ACTION_MUTE;
    if (e.code === 'KeyR') actions |= ACTION_RESTART;
    if (e.code.startsWith('Arrow')) e.preventDefault();
  }
  function onKeyUp(e) {
    keys.delete(e.code);
  }
  function onMouseMove(e) {
    const rect = canvas.getBoundingClientRect();
    mouseX = (e.clientX - rect.left) / rect.width - 0.5;
    mouseY = (e.clientY - rect.top) / rect.height - 0.5;
    mouseActive = true;
    lastMouseMove = performance.now();
  }
  function onMouseDown(e) {
    onMouseMove(e);
    actions |= ACTION_CONFIRM;
  }
  function onBlur() {
    keys.clear();
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);

  function down(...codes) {
    return codes.some((c) => keys.has(c));
  }

  return {
    /** Stick position this frame: keyboard rates plus the mouse's gentle pull. */
    stick(now) {
      let pitch = 0;
      let roll = 0;
      if (down('ArrowUp', 'KeyW')) pitch += 1;
      if (down('ArrowDown', 'KeyS')) pitch -= 1;
      if (down('ArrowLeft', 'KeyA')) roll -= 1;
      if (down('ArrowRight', 'KeyD')) roll += 1;
      // The mouse only steers while it has moved recently, and never fights the keys.
      if (mouseActive && now - lastMouseMove < 4000 && pitch === 0 && roll === 0) {
        pitch = clamp(-mouseY * 2.4, -1, 1);
        roll = clamp(mouseX * 2.4, -1, 1);
      }
      let throttleDelta = 0;
      if (down('ShiftLeft', 'ShiftRight', 'Equal', 'NumpadAdd')) throttleDelta += 0.55;
      if (down('ControlLeft', 'ControlRight', 'Minus', 'NumpadSubtract')) throttleDelta -= 0.55;
      return {
        pitch: clamp(pitch, -1, 1),
        roll: clamp(roll, -1, 1),
        throttleDelta,
        brake: down('KeyB'),
        gear: keys.has('KeyG'),
      };
    },
    /** One-shot actions since the last read; each is delivered once. */
    takeActions() {
      const out = actions;
      actions = 0;
      return out;
    },
    /** Which mission card (1-3) the pilot just picked, or 0. */
    missionPick() {
      if (keys.has('Digit1')) return 1;
      if (keys.has('Digit2')) return 2;
      if (keys.has('Digit3')) return 3;
      return 0;
    },
    /** Where the last click landed, in canvas pixels, for the title-screen cards. */
    clickPosition() {
      return { x: (mouseX + 0.5) * canvas.width, y: (mouseY + 0.5) * canvas.height };
    },
    consumeClick() {
      const had = (actions & ACTION_CONFIRM) !== 0;
      return had;
    },
  };
}

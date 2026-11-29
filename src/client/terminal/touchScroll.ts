// Finger scrolling for the embedded terminal.
//
// xterm.js does not turn touch drags into mouse-wheel reports, so on a phone a
// drag never reached tmux (mouse mode on) or a full-screen program such as Claude
// Code. Desktop scrolling works because the wheel does reach them. This converts a
// vertical drag into synthetic wheel events on the xterm screen, which xterm then
// encodes exactly as it would a real wheel; a flick keeps scrolling with momentum.
//
// Taps are made explicit too. xterm only sees taps through the browser's
// compatibility mouse events, which phones fire unreliably (iOS often skips them,
// and a little finger wobble cancels them), so tapping an earlier word did not move
// Claude Code's cursor there. A tap now becomes a click at that spot (a mouse report
// for mouse-mode programs, which is how Claude Code places its cursor) and focuses
// the terminal so the keyboard opens.

const dragStartThresholdPx = 8;
// One wheel report per this many rows of finger travel. tmux scrolls 5 lines per
// report, so ~3 rows feels close to the content following the finger.
const rowsPerWheelReport = 3;
const momentumFriction = 0.94;
const momentumStopPxPerMs = 0.04;
const tapMaxDurationMs = 500;

interface DragState {
  startX: number;
  startY: number;
  startTime: number;
  lastY: number;
  lastTime: number;
  velocity: number;
  carry: number;
  dragging: boolean;
  clientX: number;
}

export function attachTerminalTouchScroll(
  container: HTMLElement,
  rowHeightPx: () => number,
  focusTerminal: () => void
): () => void {
  let drag: DragState | null = null;
  let momentumFrame: number | null = null;
  let momentumCarry = 0;

  const screen = (): HTMLElement | null => container.querySelector<HTMLElement>(".xterm-screen");

  const stepPx = () => Math.max(12, rowHeightPx() * rowsPerWheelReport);

  // Positive travel = finger moving down = scroll back towards older output.
  const emitWheels = (carry: number, clientX: number, clientY: number): number => {
    const target = screen();
    const step = stepPx();
    while (target && Math.abs(carry) >= step) {
      const direction = carry > 0 ? 1 : -1;
      target.dispatchEvent(
        new WheelEvent("wheel", {
          bubbles: true,
          cancelable: true,
          deltaMode: WheelEvent.DOM_DELTA_PIXEL,
          deltaY: -direction * step,
          clientX,
          clientY
        })
      );
      carry -= direction * step;
    }
    return carry;
  };

  const stopMomentum = () => {
    if (momentumFrame !== null) {
      cancelAnimationFrame(momentumFrame);
      momentumFrame = null;
    }
  };

  const startMomentum = (velocity: number, clientX: number, clientY: number) => {
    let currentVelocity = velocity;
    let lastTime = performance.now();
    momentumCarry = 0;

    const tick = (now: number) => {
      const elapsed = Math.min(48, now - lastTime);
      lastTime = now;
      momentumCarry = emitWheels(momentumCarry + currentVelocity * elapsed, clientX, clientY);
      currentVelocity *= Math.pow(momentumFriction, elapsed / 16);
      momentumFrame = Math.abs(currentVelocity) < momentumStopPxPerMs ? null : requestAnimationFrame(tick);
    };

    momentumFrame = requestAnimationFrame(tick);
  };

  const handleTouchStart = (event: TouchEvent) => {
    stopMomentum();
    const touch = event.touches[0];
    drag =
      event.touches.length === 1 && touch
        ? {
            startX: touch.clientX,
            startY: touch.clientY,
            startTime: event.timeStamp,
            lastY: touch.clientY,
            lastTime: event.timeStamp,
            velocity: 0,
            carry: 0,
            dragging: false,
            clientX: touch.clientX
          }
        : null;
  };

  const handleTouchMove = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (!drag || event.touches.length !== 1 || !touch) {
      drag = null;
      return;
    }

    if (!drag.dragging && Math.abs(touch.clientY - drag.startY) < dragStartThresholdPx) {
      return;
    }
    drag.dragging = true;
    // Keep xterm's own touch handling (which scrolls only its local buffer) and the
    // browser's page scroll out of it.
    event.preventDefault();
    event.stopPropagation();

    const dy = touch.clientY - drag.lastY;
    const dt = Math.max(1, event.timeStamp - drag.lastTime);
    drag.velocity = drag.velocity * 0.6 + (dy / dt) * 0.4;
    drag.lastY = touch.clientY;
    drag.lastTime = event.timeStamp;
    drag.carry = emitWheels(drag.carry + dy, touch.clientX, touch.clientY);
  };

  const tapAt = (clientX: number, clientY: number) => {
    const target = screen();
    if (!target) {
      return;
    }
    const init = { bubbles: true, cancelable: true, view: window, clientX, clientY, button: 0, detail: 1 };
    target.dispatchEvent(new MouseEvent("mousedown", { ...init, buttons: 1 }));
    target.dispatchEvent(new MouseEvent("mouseup", { ...init, buttons: 0 }));
    focusTerminal();
  };

  const handleTouchEnd = (event: TouchEvent) => {
    const finished = drag;
    drag = null;
    if (!finished) {
      return;
    }
    if (!finished.dragging) {
      const touch = event.changedTouches[0];
      const isTap =
        touch &&
        event.timeStamp - finished.startTime <= tapMaxDurationMs &&
        Math.hypot(touch.clientX - finished.startX, touch.clientY - finished.startY) < dragStartThresholdPx &&
        event.target instanceof Element &&
        event.target.closest(".xterm-screen");
      if (isTap) {
        // Stop the browser's own (unreliable) compatibility mouse events so the
        // tap is not delivered twice, then deliver it explicitly.
        event.preventDefault();
        tapAt(touch.clientX, touch.clientY);
      }
      return;
    }
    // A scroll must not also count as a tap (which would focus the terminal and
    // raise the keyboard).
    event.preventDefault();
    event.stopPropagation();
    const idleMs = event.timeStamp - finished.lastTime;
    if (idleMs < 80 && Math.abs(finished.velocity) > 0.2) {
      startMomentum(finished.velocity, finished.clientX, finished.lastY);
    }
  };

  const handleTouchCancel = () => {
    drag = null;
  };

  container.addEventListener("touchstart", handleTouchStart, { capture: true, passive: true });
  container.addEventListener("touchmove", handleTouchMove, { capture: true, passive: false });
  container.addEventListener("touchend", handleTouchEnd, { capture: true, passive: false });
  container.addEventListener("touchcancel", handleTouchCancel, { capture: true, passive: true });

  return () => {
    stopMomentum();
    container.removeEventListener("touchstart", handleTouchStart, { capture: true });
    container.removeEventListener("touchmove", handleTouchMove, { capture: true });
    container.removeEventListener("touchend", handleTouchEnd, { capture: true });
    container.removeEventListener("touchcancel", handleTouchCancel, { capture: true });
  };
}

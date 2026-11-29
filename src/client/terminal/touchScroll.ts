// Finger scrolling for the embedded terminal.
//
// xterm.js does not turn touch drags into mouse-wheel reports, so on a phone a
// drag never reached tmux (mouse mode on) or a full-screen program such as Claude
// Code. Desktop scrolling works because the wheel does reach them. This converts a
// vertical drag into synthetic wheel events on the xterm screen, which xterm then
// encodes exactly as it would a real wheel; a flick keeps scrolling with momentum.

const dragStartThresholdPx = 8;
// One wheel report per this many rows of finger travel. tmux scrolls 5 lines per
// report, so ~3 rows feels close to the content following the finger.
const rowsPerWheelReport = 3;
const momentumFriction = 0.94;
const momentumStopPxPerMs = 0.04;

interface DragState {
  startY: number;
  lastY: number;
  lastTime: number;
  velocity: number;
  carry: number;
  dragging: boolean;
  clientX: number;
}

export function attachTerminalTouchScroll(container: HTMLElement, rowHeightPx: () => number): () => void {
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
            startY: touch.clientY,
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

  const handleTouchEnd = (event: TouchEvent) => {
    const finished = drag;
    drag = null;
    if (!finished?.dragging) {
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

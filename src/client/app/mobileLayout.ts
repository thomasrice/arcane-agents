import { useEffect, useState } from "react";

// Single phone breakpoint, shared with the `@media (max-width: 900px)` block in
// styles.css. Below it the map fills the screen and the terminal column becomes a
// full-screen panel that slides over it.
export const mobileLayoutMaxWidthPx = 900;
const mobileLayoutQuery = `(max-width: ${mobileLayoutMaxWidthPx}px)`;

export function isMobileLayoutViewport(): boolean {
  return typeof window !== "undefined" && window.matchMedia(mobileLayoutQuery).matches;
}

export function useMobileLayout(): boolean {
  const [mobile, setMobile] = useState(isMobileLayoutViewport);

  useEffect(() => {
    const query = window.matchMedia(mobileLayoutQuery);
    const update = () => setMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return mobile;
}

// Sizes the shell to the visible viewport, so the layout shrinks above the on-screen
// keyboard instead of being pushed under it. `100dvh` in the CSS is the fallback.
export function useVisualViewportHeight(enabled: boolean): void {
  useEffect(() => {
    const root = document.documentElement;
    if (!enabled) {
      root.style.removeProperty("--app-height");
      return;
    }

    const viewport = window.visualViewport;
    const update = () => {
      const height = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
      root.style.setProperty("--app-height", `${Math.max(220, Math.round(height))}px`);
    };

    update();
    window.addEventListener("resize", update);
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    return () => {
      window.removeEventListener("resize", update);
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      root.style.removeProperty("--app-height");
    };
  }, [enabled]);
}

export interface SwipeStart {
  x: number;
  y: number;
  viewportWidth: number;
}

// Back-to-map swipes: a rightward swipe from the left
// edge, or a mostly horizontal leftward swipe anywhere (browsers often claim the edge
// swipe for history navigation).
export function isBackToMapSwipe(start: SwipeStart, endX: number, endY: number): boolean {
  const dx = endX - start.x;
  const dy = Math.abs(endY - start.y);
  const fromLeftEdge = start.x <= 28 && dx >= 72 && dy <= 60;
  const leftward = dx <= -90 && dy < Math.abs(dx) / 2;
  return fromLeftEdge || leftward;
}

export function startsInHorizontalScroller(target: EventTarget | null, boundary: Element): boolean {
  let element = target instanceof Element ? target : null;
  while (element && element !== boundary) {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      return true;
    }
    const overflowX = window.getComputedStyle(element).overflowX;
    if ((overflowX === "auto" || overflowX === "scroll") && element.scrollWidth > element.clientWidth) {
      return true;
    }
    element = element.parentElement;
  }
  return false;
}

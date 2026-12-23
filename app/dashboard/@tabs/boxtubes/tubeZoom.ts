/**
 * The card-to-setup morph: the clicked tube card grows into the setup page's
 * preview panel with a same-document view transition. Browsers without view
 * transitions, and people who ask for reduced motion, get a plain navigation.
 */

/** The shared view-transition name; the setup page's preview panel carries it. */
export const TUBE_ZOOM = "tube-zoom";

/** Marks the setup page's preview panel (or its placeholder) as the morph's target. */
export const TUBE_ZOOM_TARGET = "data-tube-zoom";

const LONGEST_WAIT_MS = 900;

function waitForTarget(): Promise<void> {
  // Rendering is paused during the update callback, so poll with timers, not frames.
  return new Promise((resolve) => {
    const started = performance.now();
    const check = () => {
      if (document.querySelector(`[${TUBE_ZOOM_TARGET}]`) || performance.now() - started > LONGEST_WAIT_MS) resolve();
      else window.setTimeout(check, 16);
    };
    check();
  });
}

/**
 * Run `navigate` inside a view transition from `card` to the setup preview.
 * Returns false (and does nothing) when the morph can't or shouldn't run.
 */
export function zoomIntoSetup(card: HTMLElement, navigate: () => void): boolean {
  if (typeof document.startViewTransition !== "function") return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  card.style.viewTransitionName = TUBE_ZOOM;
  const transition = document.startViewTransition(async () => {
    // The old card is captured; drop its name so only the new panel holds it.
    card.style.viewTransitionName = "";
    navigate();
    await waitForTarget();
  });
  transition.finished.finally(() => {
    card.style.viewTransitionName = "";
  });
  return true;
}

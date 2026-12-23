/**
 * How long a sheet's CAM takes, from how long it has taken before: seconds =
 * base + perPart × parts placed, fitted to recent successful CAM jobs. Only a
 * guide for the page, so people know to wait; nothing depends on it.
 */

export interface CamPace {
  /** Seconds every job takes: queue, Fusion opening the document, posting. */
  base: number;
  /** Seconds each placed part adds. */
  perPart: number;
}

export interface CamSample {
  parts: number;
  seconds: number;
}

/** Before a team has CAM history: about what the Runner took in December 2026. */
export const DEFAULT_PACE: CamPace = { base: 20, perPart: 2.5 };

const MIN_SAMPLES = 3;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** A least-squares line through the samples, kept sensible; the default when too few. */
export function fitPace(samples: CamSample[]): CamPace {
  const ok = samples.filter((s) => s.parts > 0 && s.seconds > 0 && s.seconds < 3600);
  if (ok.length < MIN_SAMPLES) return DEFAULT_PACE;
  const n = ok.length;
  const mx = ok.reduce((a, s) => a + s.parts, 0) / n;
  const my = ok.reduce((a, s) => a + s.seconds, 0) / n;
  const sxx = ok.reduce((a, s) => a + (s.parts - mx) ** 2, 0);
  const sxy = ok.reduce((a, s) => a + (s.parts - mx) * (s.seconds - my), 0);
  // All the same size: no slope to learn, so keep the default's and fit the rest.
  const perPart = clamp(sxx > 0 ? sxy / sxx : DEFAULT_PACE.perPart, 0.5, 60);
  const base = clamp(my - perPart * mx, 5, 600);
  return { base, perPart };
}

/** The expected seconds for a sheet with this many parts. */
export function estimateSeconds(pace: CamPace, parts: number): number {
  return Math.round(pace.base + pace.perPart * Math.max(1, parts));
}

/** What the page says with this many seconds left (negative: past the estimate). */
export function etaText(remaining: number): string {
  if (remaining <= -60) return "Taking longer than usual; still working";
  if (remaining <= 5) return "Almost done…";
  if (remaining < 60) return `About ${Math.ceil(remaining / 5) * 5} s left`;
  const minutes = Math.round(remaining / 60);
  return `About ${minutes} min left`;
}

/**
 * How long a CAM job takes, from how long earlier ones took: the same sheet or
 * tube's last runs when it has any, else what recent jobs suggest. Only a guide
 * for the page, so people know to wait; nothing depends on it.
 */

export interface CamPace {
  /** Seconds every job takes: Fusion opening the document, posting. */
  base: number;
  /** Seconds each placed part adds. */
  perPart: number;
}

export interface CamSample {
  parts: number;
  seconds: number;
}

/** A finished job, or the one being estimated: the plate or tube it was for. */
export interface CamRun {
  target: number | null;
  parts: number;
}

/** What the page gets about a job still going (seconds, by the server's clock). */
export interface CamEta {
  /** How long it should take from when Fusion starts it; null with nothing to go on. */
  expected: number | null;
  /** How long Fusion has been on it; 0 while it's queued. */
  elapsed: number;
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

const median = (ns: number[]) => {
  const s = [...ns].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/** Earlier runs of the same sheet to go by: enough to smooth one odd run. */
const SAME_TARGET_RUNS = 3;

/**
 * The seconds a job should take. `history` is finished, successful jobs of its
 * kind, newest first. The same plate or tube with as many parts is the best
 * guide; else a plate goes by its part count and a tube by the usual tube.
 */
export function expectedSeconds(kind: "plate" | "tube", job: CamRun, history: (CamRun & { seconds: number })[]): number | null {
  const ok = history.filter((h) => h.seconds > 0 && h.seconds < 3600);
  const same = ok.filter((h) => h.target !== null && h.target === job.target && h.parts === job.parts).slice(0, SAME_TARGET_RUNS);
  if (same.length) return Math.round(median(same.map((h) => h.seconds)));
  if (kind === "tube") return ok.length ? Math.round(median(ok.map((h) => h.seconds))) : null;
  const pace = fitPace(ok);
  return Math.round(pace.base + pace.perPart * Math.max(1, job.parts));
}

/** Seconds as a person says them: "42 s", "1 min 5 s". */
export function secondsText(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const rest = s % 60;
  return `${Math.floor(s / 60)} min${rest ? ` ${rest} s` : ""}`;
}

/** What the page says with this many seconds left (negative: past the estimate). */
export function etaText(remaining: number): string {
  if (remaining <= -45) return "Taking longer than usual; still working";
  if (remaining < 1) return "Finishing up…";
  return `About ${secondsText(Math.ceil(remaining))} left`;
}

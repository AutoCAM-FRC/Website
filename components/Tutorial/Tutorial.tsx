'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { CircleCheck, Compass } from 'lucide-react';
import { Button, GhostButton, PrimaryButton } from '@/components/Buttons/Buttons';
import styles from './tutorial.module.css';

type Practice = { team_id: number; category_id: number; part_id: number; plate_id: number; mode: 'onboarding' | 'demo' };
type State = {
  required?: boolean;
  step?: number;
  practice?: Practice | null;
  verify?: boolean;
  email?: string;
  uploaded?: boolean;
  /** The practice sheet is sent to CAM (locked). */
  sent?: boolean;
  camReady?: boolean;
  /** The sent sheet was deleted as cut. */
  sheetDeleted?: boolean;
  /** The demo workspace stays after the tour (sites where guests use Fusion). */
  keepsDemo?: boolean;
};
type Rect = { left: number; top: number; width: number; height: number };

const LAST_STEP = 9;
const STEP_COUNT = LAST_STEP + 1;

// Steps 5 to 10 run on the material's page, where parts are nested onto sheets.
const copy: Array<[string, string]> = [
  ['Welcome to AutoCAM', 'This short tour uses sample robot parts in a practice team, so nothing you do here touches real work. You can skip it at any time.'],
  ['Your machine, material, and tools', 'The Machines, Materials, and Tools tabs hold the preset for this part: a Laguna IQ, AL 6061, and the AluminumIQ tool library.'],
  ['Upload a part', 'Choose “Load tutorial part” to fill this form with a sample DXF, then click Upload. This saves a practice copy using the normal upload flow.'],
  ['Parts are grouped by stock', 'Each row is one material and thickness. Click Next to open AL 6061, where its parts are nested onto sheets.'],
  ['Your parts, by subsystem', 'Your upload and two sample robot parts, grouped by subsystem, with how many are still to place. AutoCAM nests them onto sheets for you.'],
  ['Sheets are nested by true shape', 'The parts are laid out on a 24 × 48 in sheet by their real outlines, not their bounding boxes. Drag a part to move it.'],
  ['Send the sheet to CAM', 'Click CAM on the sheet. The preset Laguna IQ and all nine AluminumIQ tools are already picked, so click Send.'],
  ['CAM is running', 'The Runner checks the layout, then Fusion makes the toolpaths. This tour returns a saved result for these three parts, so it’s ready in a moment.'],
  ['Download the CAM', 'Click Open CAM on the sheet, then Download. The bundle has the Fusion document and three NC programs. Review and simulate them before cutting.'],
  ['Delete the cut sheet', 'Once a sheet is cut, click Delete and confirm. Its parts count as made, and the sheet moves to Recently deleted, where you can restore it.'],
];

function readMessage(result: unknown, fallback: string) {
  const message = (result as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message ? message : fallback;
}

async function tutorialAction(body: object) {
  const response = await fetch('/api/tutorial', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(readMessage(result, 'The tour could not save your progress. Check your connection and try again.'));
  return result;
}

export default function Tutorial() {
  const path = usePathname();
  const router = useRouter();
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmingSkip, setConfirmingSkip] = useState(false);
  const [rect, setRect] = useState<Rect | null>(null);
  const revision = useRef(0);
  const transitioning = useRef(false);
  const starting = useRef(false);
  const lastStep = useRef<number | null>(null);
  const [navigatingTo, setNavigatingTo] = useState<string | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const target = useRef<Element | null>(null);

  const activeRoute = path.startsWith('/dashboard') || path.startsWith('/pc/');

  // Other parts of the app pause the tour (demo access dialog) or report a failed step.
  useEffect(() => {
    const gate = (event: Event) => setPaused(!!(event as CustomEvent<boolean>).detail);
    const failed = (event: Event) => setError((event as CustomEvent<string>).detail);
    window.addEventListener('autocam:demo-gate', gate);
    window.addEventListener('autocam:tutorial-error', failed);
    return () => {
      window.removeEventListener('autocam:demo-gate', gate);
      window.removeEventListener('autocam:tutorial-error', failed);
    };
  }, []);

  const load = useCallback(async () => {
    if (!activeRoute) return;
    const version = ++revision.current;
    const response = await fetch('/api/tutorial', { cache: 'no-store' }).catch(() => null);
    const result = response?.ok ? await response.json().catch(() => null) : null;
    if (result && version === revision.current && !transitioning.current) setState(result);
  }, [activeRoute]);

  useEffect(() => {
    const refresh = () => void load();
    window.addEventListener('autocam:tutorial-update', refresh);
    return () => window.removeEventListener('autocam:tutorial-update', refresh);
  }, [load]);

  useEffect(() => {
    if (!activeRoute) return;
    const initial = setTimeout(() => void load(), 0);
    const timer = state?.required ? setInterval(() => void load(), 2000) : null;
    return () => {
      clearTimeout(initial);
      if (timer) clearInterval(timer);
    };
  }, [activeRoute, path, load, state?.required]);

  useEffect(() => {
    if (!activeRoute || !state) return;
    if (state.verify) {
      router.replace('/verify-email');
      return;
    }
    if (state.required && !state.practice && !starting.current && !error) {
      starting.current = true;
      tutorialAction({ action: 'start', mode: 'onboarding' })
        .then((result) => window.location.replace(`/dashboard/plates?team=${result.practice.team_id}`))
        .catch((e: Error) => setError(e.message))
        .finally(() => {
          starting.current = false;
        });
    }
  }, [activeRoute, state, error, router]);

  const practice = state?.practice;
  const step = state?.step ?? 0;
  const running = !!(activeRoute && state?.required && practice && !paused);

  const destinations = useMemo(() => {
    if (!practice) return [];
    const workspace = `/pc/${practice.category_id}/${practice.team_id}`;
    return [
      `/dashboard/plates?team=${practice.team_id}`,
      `/dashboard/settings/teams/${practice.team_id}?team=${practice.team_id}`,
      `/dashboard/upload?team=${practice.team_id}`,
      `/dashboard/plates?team=${practice.team_id}`,
      ...Array<string>(6).fill(workspace),
    ];
  }, [practice]);

  const destination = destinations[step];
  const destinationPath = destination?.split('?')[0];
  const onRoute = !destinationPath || path === destinationPath;
  const visible = running && onRoute;

  // Move to the next screen only when the step itself changes. Leaving the tour's
  // screen on purpose shows a "Return to tour" chip instead of pulling the user back.
  useEffect(() => {
    if (!running || !destination) return;
    const previous = lastStep.current;
    lastStep.current = step;
    if (previous !== null && previous !== step && !onRoute) {
      setNavigatingTo(destination.split('?')[0]);
      router.push(destination);
    }
  }, [running, step, destination, onRoute, router]);

  // Arrived where the step sent us: clear the flag during render (no extra effect pass).
  if (navigatingTo && path === navigatingTo) setNavigatingTo(null);

  useEffect(() => {
    if (!visible || !practice) return;
    // On the nest page the sheet's CAM panel replaces the sheets while it's open, so either is the target.
    const sheetOrCam = '[data-tour="nest-cam"],[data-tour="nest-sheet"]';
    const selectors = [
      '[data-tour="main"]',
      '[data-tour="fusion-inputs"]',
      '[data-tour="upload-form"]',
      '[data-tour="main"]',
      '[data-tour="nest-parts"]',
      '[data-tour="nest-sheets"]',
      sheetOrCam,
      '[data-tour="nest-cam"],[data-tour="nest-sheets"]',
      sheetOrCam,
      sheetOrCam,
    ];
    function measure() {
      const modal = Array.from(document.querySelectorAll('[data-tour-modal="true"]')).at(-1);
      // No spotlight until the real target renders, so the whole page is never outlined by mistake.
      const node = (step >= 6 && modal) || document.querySelector(selectors[step]);
      target.current = node;
      if (!node) {
        setRect(null);
        return;
      }
      let r = node.getBoundingClientRect();
      if (r.bottom < 48 || r.top > window.innerHeight - 100) {
        node.scrollIntoView({ block: 'center', behavior: 'instant' });
        r = node.getBoundingClientRect();
      }
      const next = {
        left: Math.max(8, Math.min(r.left - 12, window.innerWidth - 24)),
        top: Math.max(8, Math.min(r.top - 12, window.innerHeight - 24)),
        width: Math.min(r.width + 24, window.innerWidth - 16),
        height: Math.min(r.bottom + 12, window.innerHeight - 8) - Math.max(8, r.top - 12),
      };
      next.width = Math.min(next.width, window.innerWidth - next.left - 8);
      next.height = Math.min(next.height, window.innerHeight - next.top - 8);
      setRect((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    }
    const timer = setInterval(measure, 200);
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      clearInterval(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [visible, step, path, practice]);

  useEffect(() => {
    if (visible) card.current?.focus();
  }, [visible, step]);

  // Keep Tab inside the highlighted area and the tour card; Esc asks to end the tour.
  useEffect(() => {
    if (!visible) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (document.querySelector('[data-tour-modal="true"]')) return;
        e.preventDefault();
        setConfirmingSkip((open) => !open);
        return;
      }
      if (e.key !== 'Tab') return;
      const controls = [
        ...(target.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,a[href],[tabindex="0"]') ?? []),
        ...(card.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]') ?? []),
      ].filter((el) => el.getClientRects().length > 0);
      if (!controls.length) return;
      const current = controls.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && current <= 0) {
        e.preventDefault();
        controls.at(-1)?.focus();
      } else if (!e.shiftKey && (current === -1 || current === controls.length - 1)) {
        e.preventDefault();
        controls[0].focus();
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [visible]);

  const next = useCallback(
    async (back = false) => {
      if (transitioning.current) return;
      transitioning.current = true;
      ++revision.current;
      setBusy(true);
      setError('');
      try {
        if (step === LAST_STEP && !back) {
          const result = await tutorialAction({ action: 'finish' });
          setState((previous) => (previous ? { ...previous, required: false } : previous));
          // A deleted demo has nothing left to show, and a guest has no session left.
          if (result.mode === 'demo' && result.removed) window.location.replace('/demo/done');
          else router.replace(result.mode === 'demo' ? `/dashboard/upload?team=${practice!.team_id}` : '/welcome');
        } else {
          const result = await tutorialAction({ action: 'step', step: step + (back ? -1 : 1) });
          setState((previous) => (previous ? { ...previous, step: result.step } : previous));
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'The tour could not continue. Try again.');
      } finally {
        transitioning.current = false;
        setBusy(false);
        void load();
      }
    },
    [step, router, practice, load],
  );

  const skip = useCallback(async () => {
    if (transitioning.current) return;
    transitioning.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await tutorialAction({ action: 'skip' });
      setState((previous) => (previous ? { ...previous, required: false } : previous));
      setConfirmingSkip(false);
      if (result.mode === 'demo' && result.removed) window.location.replace('/demo/done');
      else router.replace(result.kept && practice ? `/dashboard/plates?team=${practice.team_id}` : '/welcome');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The tour could not end. Try again.');
    } finally {
      transitioning.current = false;
      setBusy(false);
    }
  }, [router, practice]);

  // Sending the sheet moves the tour on by itself. Polling cannot rewind this move.
  useEffect(() => {
    if (!visible || step !== 6 || !state?.sent || busy) return;
    const timer = setTimeout(() => void next(), 0);
    return () => clearTimeout(timer);
  }, [visible, step, state?.sent, busy, next]);

  if (!activeRoute) return null;

  if (!running && state?.required && error) {
    return (
      <div className={styles.card} role="alert">
        <h2>Could not prepare your tour</h2>
        <p>{error}</p>
        <div className={styles.controls}>
          <GhostButton onClick={() => void skip()} disabled={busy}>Skip tour</GhostButton>
          <PrimaryButton onClick={() => setError('')}>Try again</PrimaryButton>
        </div>
      </div>
    );
  }

  if (running && !onRoute && !navigatingTo) {
    return (
      <div className={styles.chip} role="status">
        <Compass aria-hidden="true" />
        <span>Tour paused · step {step + 1} of {STEP_COUNT}</span>
        <Button size="sm" variant="secondary" onClick={() => destination && router.push(destination)}>Return to tour</Button>
        <Button size="sm" variant="ghost" onClick={() => void skip()} disabled={busy}>Skip tour</Button>
      </div>
    );
  }

  if (!visible || !state || !practice) return null;
  const keptDemo = practice.mode === 'demo' && state.keepsDemo;
  const endedDemo = practice.mode === 'demo' && !state.keepsDemo;

  const allowed =
    (step !== 2 || state.uploaded) &&
    (step !== 6 || state.sent) &&
    (step !== 7 || state.camReady) &&
    step !== 8 &&
    (step !== 9 || state.sheetDeleted);
  const uploadComplete = step === 2 && !!state.uploaded;
  const finished = step === LAST_STEP && !!state.sheetDeleted;

  // The "Do this" line only appears when the step asks for an action beyond Next.
  const actionHint: Array<string | null> = [
    null,
    'Open the Machines, Materials, and Tools tabs.',
    uploadComplete ? null : 'Click Load tutorial part, then Upload.',
    null,
    null,
    null,
    'Click CAM on the sheet, then Send.',
    null,
    'Click Open CAM on the sheet, then Download.',
    finished ? null : 'Click Delete, then Delete again to confirm.',
  ];
  const hint = actionHint[step];

  const title = uploadComplete
    ? 'Upload complete'
    : finished
      ? 'You’re ready to use AutoCAM'
      : step === 7 && state.camReady
        ? 'CAM is ready'
        : copy[step][0];
  const body = uploadComplete
    ? 'Your practice part is saved. You don’t need to upload it again.'
    : step === 7 && state.camReady
      ? 'CAM is done. Click Next to download it.'
      : finished
        ? keptDemo
          ? 'The sheet is deleted. Finish the tour to keep this workspace and nest your own parts.'
          : endedDemo
            ? 'The sheet is deleted. Finish to end the demo; the demo team and its files are deleted. Create an account to use AutoCAM with your own Fusion server.'
            : 'The sheet is deleted. Finish to create your team, or cancel that screen to join a teammate’s team.'
        : copy[step][1];

  const done: string | null = uploadComplete ? 'Part uploaded' : finished ? 'Sheet deleted' : null;

  const cardOnLeft = step === 1 || step >= 6 || (rect && rect.left > window.innerWidth / 2 - 100);

  return (
    <>
      {rect && (
        <>
          <div className={styles.shade} style={{ left: 0, top: 0, width: '100vw', height: rect.top }} />
          <div className={styles.shade} style={{ left: 0, top: rect.top, width: rect.left, height: rect.height }} />
          <div className={styles.shade} style={{ left: rect.left + rect.width, top: rect.top, right: 0, height: rect.height }} />
          <div className={styles.shade} style={{ left: 0, top: rect.top + rect.height, right: 0, bottom: 0 }} />
          <div className={styles.spotlight} style={rect} />
        </>
      )}
      <div
        className={`${styles.card} ${cardOnLeft ? styles.cardLeft : ''}`}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-title"
        tabIndex={-1}
        ref={card}
      >
        <div className={styles.cardHead}>
          <span className={styles.stepCount}>Step {step + 1} of {STEP_COUNT}</span>
          {!confirmingSkip && (
            <Button size="sm" variant="ghost" onClick={() => setConfirmingSkip(true)} disabled={busy}>
              Skip tour
            </Button>
          )}
        </div>
        <div className={styles.progress} aria-hidden="true">
          {Array.from({ length: STEP_COUNT }, (_, i) => (
            <span key={i} data-done={i <= step} />
          ))}
        </div>

        {confirmingSkip ? (
          <>
            <h2 id="tour-title">End the tour?</h2>
            <p>
              {keptDemo
                ? 'You’ll keep this demo workspace and can explore it on your own.'
                : endedDemo
                ? 'The demo ends here. The demo team and its sample parts will be deleted.'
                : 'The practice team and its sample parts will be removed. You can create or join a real team next.'}
            </p>
            {error && <p role="alert" className={styles.error}>{error}</p>}
            <div className={styles.controls}>
              <Button variant="secondary" onClick={() => setConfirmingSkip(false)} disabled={busy}>Keep going</Button>
              <Button variant="primary" onClick={() => void skip()} loading={busy}>End tour</Button>
            </div>
          </>
        ) : (
          <>
            <h2 id="tour-title">{title}</h2>
            {done && (
              <p className={styles.complete} role="status">
                <CircleCheck aria-hidden="true" />
                {done}
              </p>
            )}
            <p>{body}</p>
            {hint && (
              <p className={styles.nextAction}>
                <strong>Do this</strong>
                {hint}
              </p>
            )}
            {error && (
              <div role="alert" className={styles.errorBox}>
                <p className={styles.error}>{error}</p>
                <Button size="sm" variant="secondary" onClick={() => { setError(''); void load(); }}>Try again</Button>
              </div>
            )}
            <div className={styles.controls}>
              <Button variant="secondary" disabled={busy || step === 0} onClick={() => void next(true)}>Back</Button>
              <Button variant="primary" disabled={!allowed} loading={busy} onClick={() => void next()}>
                {step === LAST_STEP ? 'Finish tour' : 'Next'}
              </Button>
            </div>
          </>
        )}
      </div>
    </>
  );
}

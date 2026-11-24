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
  arranged?: boolean;
  interactive?: boolean;
  placed?: boolean;
  jobsDeleted?: boolean;
  camReady?: boolean;
};
type Rect = { left: number; top: number; width: number; height: number };

const LAST_STEP = 9;
const STEP_COUNT = LAST_STEP + 1;

const copy: Array<[string, string]> = [
  ['Welcome to AutoCAM', 'This short tour uses sample robot parts in a practice team, so nothing you do here touches real work. You can skip it at any time.'],
  ['Your machine, material, and tools', 'The Machines, Materials, and Tools tabs hold the preset for this part: a Laguna IQ, AL 6061, and the AluminumIQ tool library.'],
  ['Upload a STEP file', 'Choose “Load tutorial part” to fill this form, then click Upload. This saves a practice copy using the normal upload flow.'],
  ['Parts are grouped by stock', 'The AL 6061 card groups parts by nominal thickness. Click Next to open its plate workspace.'],
  ['Choose parts and quantities', 'Available parts shows what is left to assign. One sample part is already on the tutorial plate.'],
  ['Check the physical stock', 'Width, height, and measured thickness describe the sheet you will load. This plate is a 24 × 48 × 0.125 in sheet.'],
  ['Review the arrangement', 'Click View arrangement in the highlighted job row to inspect the layout and open its CAM settings.'],
  ['Choose tools and review CAM', 'The preset machine and all nine tools are selected. Click Start CAM to open the three-program result.'],
  ['Inspect and download the result', 'Click the CAM result in the highlighted job row. The bundle contains the Fusion document and three verified NC programs. Review and simulate before any cutting.'],
  ['You are ready to use AutoCAM', 'Finish to remove the practice team. Next, create your own team, or cancel that step if a teammate is inviting you to theirs.'],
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
  const onRoute = !destination || path === destination.split('?')[0];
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
    const selectors = [
      '[data-tour="main"]',
      '[data-tour="fusion-inputs"]',
      '[data-tour="upload-form"]',
      '[data-tour="main"]',
      state?.interactive ? '#mt-placement' : '#mt-parts',
      '#mt-plates',
      state?.arranged
        ? `[data-tour="arrangement-result"][data-plate-id="${practice.plate_id}"]`
        : `[data-tour="arrange-action"][data-plate-id="${practice.plate_id}"]`,
      '#mt-arrange',
      `[data-tour="cam-result"][data-plate-id="${practice.plate_id}"]`,
      '#mt-arrange',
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
  }, [visible, step, path, state?.interactive, state?.arranged, practice]);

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
          router.replace(result.mode === 'demo' ? `/dashboard/upload?team=${practice!.team_id}` : '/welcome');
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
      router.replace(result.mode === 'demo' && practice ? `/dashboard/plates?team=${practice.team_id}` : '/welcome');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The tour could not end. Try again.');
    } finally {
      transitioning.current = false;
      setBusy(false);
    }
  }, [router, practice]);

  // A completed arrangement opens its controls directly. Polling cannot rewind this move.
  useEffect(() => {
    if (!visible || step !== 6 || !state?.arranged || busy) return;
    const timer = setTimeout(() => void next(), 0);
    return () => clearTimeout(timer);
  }, [visible, step, state?.arranged, busy, next]);

  useEffect(() => {
    if (!visible || step !== 7 || state?.camReady || !practice) return;
    const open = () => window.dispatchEvent(new CustomEvent('autocam:tutorial-open-arrangement', { detail: practice.plate_id }));
    open();
    const timer = setInterval(open, 500);
    return () => clearInterval(timer);
  }, [visible, step, state?.camReady, practice]);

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

  const allowed =
    (step !== 2 || state.uploaded) &&
    (step !== 4 || !state.interactive || state.placed) &&
    (step !== 6 || state.arranged) &&
    (step !== 7 || state.camReady) &&
    step !== 8 &&
    (step !== 9 || state.jobsDeleted);
  const uploadComplete = step === 2 && !!state.uploaded;

  const interactiveCopy: Record<number, [string, string]> | null = state.interactive
    ? {
        0: copy[0],
        4: ['Drag your part onto the plate', state.placed
          ? 'Your part is placed. We added the robot gusset and mounting rail automatically. Click Next to check the stock.'
          : 'Drag your uploaded part from Unassigned onto the empty plate on the right. We’ll add the other two sample parts after you place yours.'],
        6: ['Arrange the three parts', 'Click Arrange at the bottom of your plate. The layout and CAM settings open when it is ready.'],
        7: ['Choose tools and start CAM', state.camReady
          ? 'CAM is complete. Click Next to open your result.'
          : 'Review the machine and selected tools, then click Start CAM at the bottom of the window. The result opens after a short preparation step.'],
        8: ['Download your bundle', 'Click the completed CAM result, inspect the layout, then click Download CAM. The bundle includes the Fusion document and three NC programs.'],
        9: [state.jobsDeleted ? 'You’re ready to use AutoCAM' : 'Delete the practice job', state.jobsDeleted
          ? practice.mode === 'demo'
            ? 'Your practice job is deleted. Finish to keep this workspace and try your own parts.'
            : 'Your practice job is deleted. Finish to create your team, or cancel that screen to join a teammate’s team.'
          : 'Click Delete CAM job in the After download window. If you closed it, use Delete job beside your completed result. This removes the arrangement and CAM job but keeps the parts and stock.'],
      }
    : null;

  // The "Do this" line only appears when the step asks for an action beyond Next.
  const actionHint: Array<string | null> = [
    null,
    'Open the Machines, Materials, and Tools tabs.',
    uploadComplete ? null : 'Click Load tutorial part, then Upload.',
    null,
    state.interactive && !state.placed ? 'Drag your uploaded part from Unassigned onto the empty plate.' : null,
    null,
    'Click Arrange on your plate. The CAM settings open automatically.',
    state.camReady ? null : 'Review the selected tools, then click Start CAM at the bottom right.',
    'Open the completed CAM result, then click Download CAM.',
    state.jobsDeleted ? null : 'Click Delete CAM job in the After download window.',
  ];
  const hint = actionHint[step];

  const title = interactiveCopy?.[step]?.[0] ?? (uploadComplete ? 'Upload complete' : copy[step][0]);
  const body =
    interactiveCopy?.[step]?.[1] ??
    (uploadComplete
      ? 'Your practice part is saved. You don’t need to upload it again.'
      : practice.mode === 'demo' && step === 7
        ? 'Inspect the preset tools, then close this window and click the completed CAM tile to review the result.'
        : practice.mode === 'demo' && step === LAST_STEP
          ? 'Finish the tour to keep this workspace and upload your own STEP files.'
          : copy[step][1]);

  const done: string | null = uploadComplete
    ? 'STEP file uploaded'
    : step === LAST_STEP && state.jobsDeleted
      ? 'Practice job deleted'
      : step === 4 && state.interactive && state.placed
        ? 'All three parts placed'
        : null;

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
              {practice.mode === 'demo'
                ? 'You’ll keep this demo workspace and can explore it on your own.'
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

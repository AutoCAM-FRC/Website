/**
 * How the guest demo ends, per site.
 *
 * Off (the default): the demo is the tour only. It replays recorded results, so
 * no Fusion server does any work, and the demo team is deleted when the tour ends.
 *
 * `AUTOCAM_GUEST_DEMO_FUSION=true`: the visitor keeps the demo workspace after the
 * tour and can send their own parts to the hosted runner (`AUTOCAM_DEMO_RUNNER_KEY_ID`),
 * within the limits in ./limits.ts.
 */
export function demoUsesFusion() {
  return process.env.AUTOCAM_GUEST_DEMO_FUSION === 'true';
}

/** The preset machine's names. Where the demo has no Fusion server it is only a sample. */
export const DEMO_MACHINE_NAMES = ['Laguna IQ · hosted demo', 'Laguna IQ · sample'];
export function demoMachineName() {
  return DEMO_MACHINE_NAMES[demoUsesFusion() ? 0 : 1];
}

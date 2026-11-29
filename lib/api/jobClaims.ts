import type { Jobs } from '../db/schema/cam';
export const LEASE_MS = 120_000;
export type Claim = {token:string;expires_at:number};
export function claimFrom(payload:unknown): Claim|undefined {
  const c=(payload as {_claim?:Claim}|null)?._claim;
  return c && typeof c.token==='string' && Number.isFinite(c.expires_at) ? c : undefined;
}
export function expired(job: Pick<typeof Jobs.$inferSelect,'payload'|'created_at'>, now=Date.now()) {
  const claim=claimFrom(job.payload);
  return claim ? claim.expires_at<=now : now-job.created_at.getTime()>15*60_000;
}
export function ownsClaim(payload:unknown, token:string|null) {
  const claim=claimFrom(payload);
  return !!token && !!claim && token===claim.token;
}

// @vitest-environment jsdom
import { afterEach,describe,expect,test,vi } from 'vitest';
import { demoFetch } from './client';
afterEach(()=>vi.restoreAllMocks());
const gated=()=>Response.json({message:'check required'},{status:403,headers:{'x-autocam-demo-check':'required'}});
describe('First guest job resumes only after a successful check',()=>{
 test('retries the refused request exactly once after verification',async()=>{
  const fetcher=vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(gated()).mockResolvedValueOnce(Response.json({id:1},{status:201}));
  window.addEventListener('autocam:demo-check',()=>queueMicrotask(()=>window.dispatchEvent(new CustomEvent('autocam:demo-ready',{detail:true}))),{once:true});
  const response=await demoFetch('/api/plates/1/jobs',{method:'POST',body:'{"type":"arrange"}'});expect(response.status).toBe(201);expect(fetcher).toHaveBeenCalledTimes(2);expect(fetcher.mock.calls[1]).toEqual(fetcher.mock.calls[0]);
 });
 test('cancelling the check never submits another request',async()=>{
  const fetcher=vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(gated());window.addEventListener('autocam:demo-check',()=>queueMicrotask(()=>window.dispatchEvent(new CustomEvent('autocam:demo-ready',{detail:false}))),{once:true});expect((await demoFetch('/api/plates/1/jobs',{method:'POST'})).status).toBe(403);expect(fetcher).toHaveBeenCalledTimes(1);
 });
 test('never retries an ordinary error or successful job response',async()=>{
  const fetcher=vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(Response.json({},{status:503})).mockResolvedValueOnce(Response.json({id:2},{status:201}));expect((await demoFetch('/api/plates/1/jobs',{method:'POST'})).status).toBe(503);expect((await demoFetch('/api/plates/1/jobs',{method:'POST'})).status).toBe(201);expect(fetcher).toHaveBeenCalledTimes(2);
 });
});

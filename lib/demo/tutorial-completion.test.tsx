// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import Tutorial from '@/components/Tutorial/Tutorial';
let pathname = '/dashboard/upload';
vi.mock('next/navigation', () => ({usePathname: () => pathname, useRouter: () => ({push: vi.fn(), replace: vi.fn()})}));
const state = (uploaded: boolean) => ({required: true, step: 2, uploaded, practice: {team_id: 1, category_id: 2, part_id: 3, plate_id: 4, mode: 'demo'}});
afterEach(() => { cleanup(); vi.restoreAllMocks(); pathname = '/dashboard/upload'; });
test('a saved upload remains visibly complete after the tutorial is mounted again', async () => {
 vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(state(true)));
 render(<Tutorial/>);
 expect(await screen.findByRole('heading', {name: 'Upload complete'})).toBeTruthy();
 expect(screen.getByRole('status').textContent).toContain('STEP file uploaded');
 expect(screen.getByText(/You don’t need to upload it again/)).toBeTruthy();
 expect((screen.getByRole('button', {name: 'Next'}) as HTMLButtonElement).disabled).toBe(false);
});
test('only a confirmed server upload changes the step to complete and unlocks Next', async () => {
 let uploaded = false;
 vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(state(uploaded)));
 render(<Tutorial/>);
 await screen.findByRole('heading', {name: 'Upload a STEP file'});
 expect(screen.queryByRole('status')).toBeNull();
 expect((screen.getByRole('button', {name: 'Next'}) as HTMLButtonElement).disabled).toBe(true);
 uploaded = true;
 act(() => {window.dispatchEvent(new Event('autocam:tutorial-update'));});
 await waitFor(() => expect(screen.getByRole('status').textContent).toContain('STEP file uploaded'));
 expect((screen.getByRole('button', {name: 'Next'}) as HTMLButtonElement).disabled).toBe(false);
});
test('Start CAM cannot be skipped, and stale background responses cannot rewind a completed step',async()=>{
 pathname='/pc/2/1';let current=7;let ready=false;let late:((value:Response)=>void)|undefined;
 const fetcher=vi.spyOn(globalThis,'fetch').mockImplementation(async(_url,options)=>{
  if(options?.method==='POST'){current=8;return Response.json({step:8});}
  if(late===undefined&&ready)return new Promise<Response>(resolve=>{late=resolve;});
  return Response.json({...state(true),step:current,interactive:true,camReady:ready});
 });
 render(<Tutorial/>);
 await screen.findByRole('heading',{name:'Choose tools and start CAM'});
 expect((screen.getByRole('button',{name:'Next'}) as HTMLButtonElement).disabled).toBe(true);
 ready=true;
 act(()=>window.dispatchEvent(new Event('autocam:tutorial-update')));
 await waitFor(()=>expect(late).toBeTypeOf('function'));
 act(()=>window.dispatchEvent(new Event('autocam:tutorial-update')));
 await waitFor(()=>expect((screen.getByRole('button',{name:'Next'}) as HTMLButtonElement).disabled).toBe(false));
 const {fireEvent}=await import('@testing-library/react');fireEvent.click(screen.getByRole('button',{name:'Next'}));
 await screen.findByRole('heading',{name:'Download your bundle'});
 await act(async()=>late!(Response.json({...state(true),step:7,interactive:true,camReady:false})));
 expect(screen.getByRole('heading',{name:'Download your bundle'})).toBeTruthy();
 expect((screen.getByRole('button',{name:'Next'}) as HTMLButtonElement).disabled).toBe(true);
 expect(fetcher.mock.calls.filter(([,options])=>options?.method==='POST')).toHaveLength(1);
});
test('finishing stays locked until the downloaded practice job is deleted',async()=>{
 pathname='/pc/2/1';let jobsDeleted=false;
 vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({...state(true),step:9,interactive:true,jobsDeleted}));
 render(<Tutorial/>);await screen.findByRole('heading',{name:'Delete the practice job'});
 expect((screen.getByRole('button',{name:'Finish tour'}) as HTMLButtonElement).disabled).toBe(true);
 jobsDeleted=true;act(()=>window.dispatchEvent(new Event('autocam:tutorial-update')));
 await screen.findByRole('heading',{name:'You’re ready to use AutoCAM'});
 expect((screen.getByRole('button',{name:'Finish tour'}) as HTMLButtonElement).disabled).toBe(false);
});

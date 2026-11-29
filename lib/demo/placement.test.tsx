// @vitest-environment jsdom
import { useEffect } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MaterialEventsProvider,useMaterialEvents } from '@/app/pc/[id]/[teamid]/materialEvents';
import DemoPlacement from '@/components/Tutorial/DemoPlacement';
import type { Part } from '@/app/types';
afterEach(()=>{cleanup();vi.restoreAllMocks();});
function Harness(){const events=useMaterialEvents();useEffect(()=>{events.setParts([{id:1,name:'Preset marker',quantity:0,ticket:''},{id:2,name:'Gusset',quantity:1,ticket:'TUTORIAL-EXTRA'},{id:3,name:'Rail',quantity:1,ticket:'TUTORIAL-EXTRA'},{id:4,name:'Uploaded part',quantity:1,ticket:'TUTORIAL'}] as Part[]);},[]);return <><DemoPlacement categoryId={1}/><p>Draggable quantity: {events.unassignedParts[4]??0}</p><p>Placed count: {events.partsToPlates[10]?.length??0}</p><button onClick={()=>events.setPartsToPlates({10:[{partId:4,quantity:1}]})}>Place uploaded part</button></>;}
test('waits for the visitor’s first placement before adding and saving both other samples once',async()=>{
 let placed=false;
 const fetcher=vi.spyOn(globalThis,'fetch').mockImplementation(async(_input,options)=>{
  if(options?.method==='PUT'){placed=true;return new Response(null,{status:204});}
  return Response.json({required:true,interactive:true,step:4,placed,practice:{category_id:1,part_id:1,plate_id:10}});
 });
 render(<MaterialEventsProvider><Harness/></MaterialEventsProvider>);
 await screen.findByText('Draggable quantity: 1');expect(fetcher.mock.calls.some(([,options])=>options?.method==='PUT')).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'Place uploaded part'}));
 await waitFor(()=>expect(screen.getByText('Placed count: 3')).toBeTruthy());
 const writes=fetcher.mock.calls.filter(([,options])=>options?.method==='PUT');expect(writes).toHaveLength(1);
 expect(JSON.parse(String(writes[0][1]?.body))).toEqual({plate_id:10,assignments:[{part_id:4,quantity:1},{part_id:2,quantity:1},{part_id:3,quantity:1}]});
});

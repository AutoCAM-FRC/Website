import { routeResponse } from './common';
export async function validateStepFile(file:unknown) {
  if (!(file instanceof File) || !/\.(step|stp)$/i.test(file.name) || file.size===0 || file.size>100*1024*1024) throw routeResponse(422,{message:'Upload a nonempty STEP (.step/.stp) file smaller than 100 MiB'});
  const prefix=await file.slice(0,4096).text();
  if(!prefix.includes('ISO-10303-21')) throw routeResponse(422,{message:'File contents are not STEP data'});
}

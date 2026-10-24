import { describe,expect,test } from 'vitest';
import { buildPlateJobRuns } from '@/app/pc/[id]/[teamid]/PartsToPlates/components/helpers';
import type { PlatesJob } from '@/app/types';
const job=(id:number,kind:'arrange'|'cam',queue?:number,reference?:number)=>({id,kind,status:'completed',...(queue!==undefined?{queue_position:queue}:{}),payload:reference?{arrange_job_id:reference}:{}} as PlatesJob);
describe('Recorded and live job history pairing',()=>{
 test('claimed jobs without queue positions stay in their original runs',()=>{const runs=buildPlateJobRuns([job(4,'cam',undefined,3),job(1,'arrange',1),job(2,'cam',2,1),job(3,'arrange')]);expect(runs.map(r=>[r.arrange.id,r.cam?.id])).toEqual([[1,2],[3,4]]);});
 test('CAM is paired to the selected arrangement rather than the first empty row',()=>{const runs=buildPlateJobRuns([job(1,'arrange'),job(2,'arrange'),job(3,'cam',undefined,2)]);expect(runs.map(r=>[r.arrange.id,r.cam?.id])).toEqual([[1,undefined],[2,3]]);});
 test('repeated exports retain their actual preview reference',()=>{const runs=buildPlateJobRuns([job(1,'arrange'),job(2,'cam',undefined,1),job(3,'cam',undefined,1)]);expect(runs.map(r=>[r.arrange.id,r.cam?.id])).toEqual([[1,2],[1,3]]);});
});

import { NextRequest } from 'next/server';
import db from '@/lib/db';
import { consume } from './limits';
import { DemoError,trustedIpHash } from './identity';
export async function guardGuestRequest(req:NextRequest,owner:string){
 await db.transaction(async tx=>{await consume(tx,'mutation:guest:'+owner,40,Date.now(),60000);await consume(tx,'mutation:ip:'+trustedIpHash(req.headers),60,Date.now(),60000);});
 const cap=21*1024*1024;
 if(Number(req.headers.get('content-length')??0)>cap)throw new DemoError(413,'Guest requests must be 20 MB or smaller.');
 if(!req.body)return req;
 const reader=req.body.getReader();const chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>cap){await reader.cancel();throw new DemoError(413,'Guest requests must be 20 MB or smaller.');}chunks.push(value);}}finally{reader.releaseLock();}
 return new NextRequest(req.url,{method:req.method,headers:req.headers,body:Buffer.concat(chunks)});
}

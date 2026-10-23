import { describe, expect, test, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { auth } from '@/lib/auth/server';
import { recordDelivery } from './delivery';
import { POST } from '@/app/api/email/verification/route';
const sender=vi.spyOn(auth.api,'sendVerificationEmail');
function req(email:string,origin='http://localhost:3000'){return new NextRequest('http://localhost:3000/api/email/verification',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({email})});}
describe('Verification delivery recovery',()=>{
 test('reports provider failure instead of false email-sent success',async()=>{sender.mockImplementationOnce(async()=>{recordDelivery('delivery-fail@example.test',false);return {status:true};});expect((await POST(req('delivery-fail@example.test'))).status).toBe(503);});
 test('success remains generic and resends are rate limited',async()=>{sender.mockResolvedValueOnce({status:true});const r=await POST(req('delivery-ok@example.test'));expect(r.status).toBe(200);expect((await r.json()).message).toContain('If this account');expect((await POST(req('delivery-ok@example.test'))).status).toBe(429);});
 test('rejects cross-site requests and invalid addresses',async()=>{expect((await POST(req('a@example.test','https://other.example'))).status).toBe(403);expect((await POST(req('invalid'))).status).toBe(422);});
});

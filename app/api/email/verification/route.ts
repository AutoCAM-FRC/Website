import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth/server';
import { deliverySince } from '@/lib/email/delivery';
const limits=new Map<string,number>();
export async function POST(req:NextRequest){
 if(req.headers.get('origin')!==new URL(process.env.BASE_URL??req.url).origin)return NextResponse.json({message:'Open AutoCAM to request verification.'},{status:403});
 let email:string,next:string;try{const body=await req.json();email=String(body.email??'').trim().toLowerCase();next=body.next==='keep-demo'?'keep-demo':body.next==='demo'?'demo':'dashboard';}catch{return NextResponse.json({message:'Enter your account email.'},{status:422});}
 if(email.length>254||!/^\S+@\S+\.\S+$/.test(email))return NextResponse.json({message:'Enter a valid email address.'},{status:422});
 const now=Date.now();if(limits.size>1000)limits.clear();if(now-(limits.get(email)??0)<60000)return NextResponse.json({message:'Wait one minute before requesting another email.'},{status:429});limits.set(email,now);
 try{
  await auth.api.sendVerificationEmail({body:{email,callbackURL:`/verify-email?verified=1&next=${next}`},headers:req.headers});
  if(deliverySince(email,now)?.ok===false)return NextResponse.json({message:'Email delivery is temporarily unavailable. Please try again in a minute.'},{status:503});
  return NextResponse.json({message:'If this account needs verification, a new link is on its way. Check your inbox and spam folder.'});
 }catch{return NextResponse.json({message:'Could not request verification. Check your email and try again.'},{status:400});}
}

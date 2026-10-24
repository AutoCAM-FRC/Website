export async function register(){
 if(process.env.NEXT_RUNTIME==='nodejs'){
  const {cleanupExpiredGuests}=await import('./lib/demo/cleanup');
  const run=()=>void cleanupExpiredGuests().catch(()=>console.error('Guest demo cleanup will retry.'));
  setTimeout(run,15000).unref();setInterval(run,15*60*1000).unref();
 }
}

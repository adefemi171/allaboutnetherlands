export async function send(key, payload, id) {
  const response = await fetch('https://api.resend.com/emails',{
    method:'POST', redirect:'error', signal:AbortSignal.timeout(15000),
    headers:{'Authorization':'Bearer '+key,'Content-Type':'application/json',
      'Idempotency-Key':'aan/'+id,'User-Agent':'AllAboutNetherlands/1.0'},
    body:payload,
  });
  if (!response.ok) throw Object.assign(Error('Resend rejected delivery'),{status:response.status});
  return (await response.json()).id;
}

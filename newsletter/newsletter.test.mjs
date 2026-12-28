import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {once} from 'node:events';
import {open} from './store.mjs';
import {day, edition, message, periods, sender, site} from './editions.mjs';
import {server} from './http.mjs';

const start = Date.parse('2027-01-31T12:00Z');
const due = Date.parse('2027-02-01T09:00Z');
const sample = {
  checked:'2027-02-01',
  deadlines:[{date:'2027-02-03',topic:'Travel',month:'2027-02',id:'trains',title:'Schedule',action:'Check your departure.'}],
  items:[
    {date:'2027-01-30',topic:'Work',title:'A <test>',source:'IND',url:'https://ind.nl/en/news/test'},
    {date:'2027-01-29',topic:'Work',title:'Untrusted URL',url:'https://ind.nl.fake.invalid/'},
    {date:'2027-01-20',topic:'Work',title:'Old headline',url:'https://ind.nl/en/news/old'},
  ],
  trips:[{month:'2027-02',url:'/things-to-do/2027-02/',regions:Array.from({length:12},(_,i)=>({
    code:'PV'+(20+i),province:'Province '+i,place:'Town '+i,name:'Walk '+i,tip:'Visit in the afternoon.',
  }))}],
};
const read = s=>s.db.prepare('SELECT * FROM readers').get();
function subscribe(s,email='visitor@example.org',weekly=true,monthly=true,now=start) {
  s.signup(email,now);
  const {token} = s.db.prepare('SELECT token FROM readers WHERE email=?').get(email);
  s.save(token,weekly,monthly,now);
  return token;
}
async function drain(s,at) {
  const list=[];
  while (await s.deliver(async (payload,id)=>{list.push(JSON.parse(payload));return 'receipt-'+id;},at)) {}
  return list;
}
async function endpoint(t,s,config=()=>({})) {
  const app=server(s,config,()=>start);
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>app.close());
  const base='http://127.0.0.1:'+app.address().port+'/api/newsletter/';
  return (path,body,headers={})=>fetch(base+path,body===undefined?{}:{method:'POST',body,headers});
}

test('Signup, explicit confirmation, welcome once, preferences, unsubscribe and old links',async t=>{
  const s=open(':memory:');
  const request=await endpoint(t,s);
  const signup=()=>request('signup',JSON.stringify({email:'Visitor@Example.org'}),{'Content-Type':'application/json'});
  assert.deepEqual(await (await signup()).json(),{ok:true,pending:true});
  await signup();
  const member=read(s);
  const [confirm,...others]=await drain(s,start);
  assert.equal(others.length,0);
  assert.equal(confirm.from,sender);
  assert.deepEqual(confirm.to,['visitor@example.org']);
  assert.ok(confirm.text.includes('manage/'+member.token));
  const path='manage/'+member.token;
  assert.equal((await request(path)).status,200);
  assert.equal(read(s).confirmed,null);
  assert.equal((await request(path,new URLSearchParams())).status,400);
  const weekly=new URLSearchParams({weekly:'on'});
  await request(path,weekly);
  await request(path,weekly);
  const welcome=await drain(s,start);
  assert.equal(welcome.length,1);
  assert.match(welcome[0].subject,/Welcome/);
  assert.match(welcome[0].text,/Monday expat/);
  assert.equal(welcome[0].headers['List-Unsubscribe-Post'],'List-Unsubscribe=One-Click');
  assert.equal(read(s).monthly,0);
  await request(path,new URLSearchParams({monthly:'on'}));
  assert.equal(read(s).weekly,0);
  assert.equal(read(s).monthly,1);
  s.schedule(sample,due);
  const stop='unsubscribe/'+member.stop;
  await request(stop);
  assert.ok(read(s));
  assert.equal((await request(stop,new URLSearchParams({'List-Unsubscribe':'One-Click'}))).status,200);
  assert.equal(read(s),undefined);
  assert.deepEqual(await drain(s,due),[]);
  assert.equal((await request(path,weekly)).status,410);
  await signup();
  assert.notEqual(read(s).token,member.token);
  await request(stop,new URLSearchParams({stop:'yes'}));
  assert.ok(read(s));
});

test('Bad input, bots, cross-site posts, and a burst of requests',async t=>{
  const s=open(':memory:');
  const request=await endpoint(t,s);
  const form=new URLSearchParams({email:'person@example.org'});
  assert.equal((await request('signup',form,{origin:'https://other.invalid'})).status,403);
  assert.equal((await request('signup',new URLSearchParams({email:'bad\r\n@example.org'}))).status,400);
  form.append('_gotcha','spam');
  await request('signup',form);
  assert.equal(read(s),undefined);
  form.delete('_gotcha');
  for(let i=0;i<10;i++) assert.equal((await request('signup',form,{origin:site})).status,202);
  assert.equal((await request('signup',form)).status,429);
  assert.equal((await drain(s,start)).length,1);
});

test('Only confirmed readers get selected editions, once, including a Monday month boundary',async()=>{
  const s=open(':memory:');
  subscribe(s);
  subscribe(s,'monthly@example.org',false,true);
  subscribe(s,'late@example.org',true,true,due-1);
  s.signup('pending@example.org',start);
  await drain(s,due);
  s.schedule(sample,due);
  s.schedule(sample,due+60000);
  const sent=await drain(s,due+60000);
  assert.equal(sent.length,4);
  const week=sent.filter(m=>m.subject.includes('expat'));
  assert.equal(week.length,1);
  assert.match(week[0].html,/A &lt;test&gt;/);
  assert.match(week[0].text,/Check your departure/);
  assert.doesNotMatch(week[0].text,/Old headline|Untrusted URL/);
  assert.equal(sent.filter(m=>m.text.includes('Province 11')).length,3);
  assert.equal(sent.filter(m=>m.to[0]==='pending@example.org').length,0);
  s.schedule(sample,due+day);
  assert.deepEqual(await drain(s,due+day),[]);
});

test('Postcards embed only the art they use and keep private links in both formats',()=>{
  const member={email:'reader@example.org',confirmed:start,token:'abc',stop:'xyz',weekly:true,monthly:true};
  const [weekly,monthly]=periods(due);
  for (const [kind,issue,images] of [
    ['welcome',null,['bicycle','windmill']],
    ['weekly',edition(sample,weekly),['bicycle']],
    ['monthly',edition(sample,monthly),['windmill']],
  ]) {
    const {html,text,attachments,headers,from,reply_to}=message(member,kind,issue);
    assert.equal(from,sender);
    assert.equal(reply_to,'hello@runeward.io');
    assert.match(html,/prefers-color-scheme:dark/);
    assert.doesNotMatch(html,/\[Test\]|newsletter\/#privacy|undefined|<script|<svg|data:image/);
    assert.deepEqual(attachments.map(a=>a.filename),['lion','canal',...images].map(x=>x+'.png'));
    assert.deepEqual(Array.from(html.matchAll(/src="cid:([^"]+)"/g),m=>m[1]),attachments.map(a=>a.content_id));
    for (const a of attachments) {
      assert.equal(a.content_type,'image/png');
      assert.equal(Buffer.from(a.content,'base64').subarray(1,4).toString(),'PNG');
    }
    for (const path of ['manage/abc','unsubscribe/xyz']) {
      const url=site+'/api/newsletter/'+path;
      assert.ok(html.includes('href="'+url+'"') && text.includes(url));
    }
    assert.equal(headers['List-Unsubscribe'],'<'+site+'/api/newsletter/unsubscribe/xyz>');
    assert.equal(headers['List-Unsubscribe-Post'],'List-Unsubscribe=One-Click');
    for(const [,name,detail,url] of issue?.rows ?? []) {
      assert.ok(text.includes(name) && text.includes(detail) && text.includes(url));
      assert.ok(html.includes('href="'+url+'"') && html.includes(detail));
    }
    if(kind==='monthly') assert.equal(html.match(/#PV\d\d"/g).length,12);
    if(kind==='weekly') assert.ok(html.includes('A &lt;test&gt;') && !html.includes('A <test>'));
    assert.ok(Buffer.byteLength(html)<80000);
  }
  for (const kind of ['confirm','manage']) {
    const mail=message({...member,confirmed:kind==='manage'?start:null},kind);
    assert.equal(mail.attachments,undefined);
    assert.ok(mail.html.includes('/manage/abc'));
  }
});

test('Welcome shows only the editions selected by the reader',async()=>{
  const s=open(':memory:');
  subscribe(s,'weekly@example.org',true,false);
  subscribe(s,'monthly@example.org',false,true);
  const messages=await drain(s,start);
  assert.equal(messages.length,2);
  for(const mail of messages) {
    const weekly=mail.to[0]==='weekly@example.org';
    assert.equal(mail.html.includes('Every Monday'),weekly);
    assert.equal(mail.html.includes('First of every month'),!weekly);
    for (const body of [mail.html,mail.text]) {
      assert.equal(body.includes('/whats-new/'),weekly);
      assert.equal(body.includes('/things-to-do/'),!weekly);
    }
    assert.deepEqual(mail.attachments.map(a=>a.filename),['lion.png','canal.png',weekly?'bicycle.png':'windmill.png']);
  }
});

test('Both spring and autumn time changes use Amsterdam local hour',()=>{
  for (const [date,hour] of [['2027-03-29','07'],['2027-11-01','08']]) {
    const when=Date.parse(date+'T'+hour+':00Z');
    assert.equal(periods(when-1).length,0);
    assert.equal(periods(when)[0].kind,'weekly');
  }
  assert.equal(periods(due-1).length,1);
  assert.equal(periods(due).length,2);
  assert.equal(periods(due+6*day).length,0);
});

test('Missing or repeated provinces, wrong month and stale feeds fail closed',()=>{
  const [week,month]=periods(due);
  const feed=structuredClone(sample);
  feed.trips[0].regions[11].code='PV20';
  assert.throws(()=>edition(feed,month));
  feed.trips[0].regions.pop();
  assert.throws(()=>edition(feed,month));
  assert.throws(()=>edition({...sample,trips:[]},month));
  assert.throws(()=>edition({...sample,checked:'2027-01-20'},week));
  assert.equal(edition(sample,month).rows.length,12);
});

test('Provider timeout retries use a stable payload and idempotency key',async()=>{
  const s=open(':memory:');
  s.signup('test@example.org',start);
  const calls=[];
  await s.deliver(async (...args)=>{calls.push(args);throw Error('timeout');},start);
  assert.equal(await s.deliver(()=>assert.fail(),start+1),false);
  await s.deliver(async (...args)=>{calls.push(args);return 'received';},start+60001);
  assert.deepEqual(calls[0],calls[1]);
  assert.deepEqual(await drain(s,start+2*day),[]);
  const m=read(s);
  assert.equal(s.find(m.token,start+14*day),undefined);
  s.clean(start+14*day);
  assert.equal(read(s),undefined);
});

test('Signed bounce events affect only messages sent by this application',async t=>{
  const s=open(':memory:');
  const secret=Buffer.from('fixture-key');
  const request=await endpoint(t,s,()=>({webhook:'whsec_'+secret.toString('base64')}));
  subscribe(s);
  await s.deliver(async ()=>'mail-id',start);
  const notify=(id,time=start,valid=true)=>{
    const payload=JSON.stringify({type:'email.bounced',data:{email_id:id,bounce:{type:'Permanent'}}});
    const stamp=String(time/1000);
    const signature=createHmac('sha256',secret).update('test.'+stamp+'.'+payload).digest('base64');
    return request('events',payload,{'svix-id':'test','svix-timestamp':stamp,'svix-signature':'v1,'+(valid?signature:'bad')});
  };
  assert.equal((await notify('mail-id',start,false)).status,401);
  assert.equal((await notify('mail-id',start-day)).status,401);
  await notify('different-id');
  assert.ok(read(s));
  await notify('mail-id');
  assert.equal(read(s),undefined);
});

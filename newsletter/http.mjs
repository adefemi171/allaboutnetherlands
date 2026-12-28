import {createServer} from 'node:http';
import {createHash, createHmac, timingSafeEqual} from 'node:crypto';
import {escape,site} from './editions.mjs';

const base = '/api/newsletter/';
const address = /^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function page(title,body='') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)} · All About Netherlands</title>
  <style>body{background:#f5f6f1;color:#122d39;font:17px/1.5 system-ui;margin:0}
  main{max-width:31rem;margin:8vh auto;padding:clamp(20px,5vw,44px);background:white;border-top:5px solid #ef7900}
  h1{line-height:1.12;letter-spacing:-.03em}a{color:#075b56}label{display:flex;align-items:center;gap:12px;padding:12px 0}
  input{width:24px;height:24px;accent-color:#075b56}button{padding:14px 20px;font:bold 1rem system-ui;cursor:pointer;
  background:#075b56;color:white;border:0;border-radius:6px;margin:12px 0}button.stop{background:none;color:#075b56;text-decoration:underline;padding-left:0}</style>
  </head><body><main><strong>All About Netherlands</strong><h1>${escape(title)}</h1>${body}
  <p><a href="/newsletter/">Newsletter details</a> · <a href="/">Back to the site</a></p></main></body></html>`;
}

function preferences(member) {
  return page(member.confirmed ? 'Manage your newsletters' : 'Confirm your subscription',
    `<p>Choose the emails you want from All About Netherlands.</p>
    <form method="post">
    <label><input type="checkbox" name="weekly" ${member.weekly?'checked':''}>Weekly expat updates</label>
    <label><input type="checkbox" name="monthly" ${member.monthly?'checked':''}>Monthly day trips in all 12 provinces</label>
    <button>${member.confirmed?'Save preferences':'Confirm subscription'}</button></form>
    <form method="post" action="${base}unsubscribe/${member.stop}"><button class="stop" name="stop" value="yes">${member.confirmed?'Unsubscribe from all':'Cancel signup'}</button></form>`);
}

function verified(headers, raw, secret, now) {
  const id = headers['svix-id'], ts = headers['svix-timestamp'];
  if (!secret?.startsWith('whsec_') || !id || !/^\d+$/.test(ts) || Math.abs(now/1000-Number(ts)) > 300) return false;
  const expected = createHmac('sha256',Buffer.from(secret.slice(6),'base64'))
    .update(id+'.'+ts+'.'+raw).digest();
  return (headers['svix-signature'] || '').split(' ').some(item => {
    const [version,value] = item.split(',');
    const got = Buffer.from(value || '', 'base64');
    return version==='v1' && got.length===expected.length && timingSafeEqual(got,expected);
  });
}

export function server(store, config, clock=Date.now) {
  return createServer({requestTimeout:12000,headersTimeout:10000},async (req,res) => {
    function respond(code, value) {
      const html = typeof value === 'string';
      res.writeHead(code,{
        'Content-Type':(html?'text/html':'application/json')+'; charset=utf-8',
        'Cache-Control':'private, no-store', 'Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
        'X-Content-Type-Options':'nosniff',
      });
      res.end(html ? value : JSON.stringify(value));
    }
    const fail = code => respond(code,{ok:false});
    try {
      const now = clock();
      const path = req.url.split('?')[0];
      if (path==='/health' && req.method==='GET') return respond(200,{ok:true});
      if (!path.startsWith(base)) return fail(404);
      const route = path.slice(base.length);
      const post = req.method==='POST';
      if (route==='status' && req.method==='GET') return respond(200,{pending:!config().key});
      if (!post && req.method!=='GET') return fail(405);
      let raw = '';
      if (post) {
        req.setEncoding('utf8');
        for await (const chunk of req) {
          raw+=chunk;
          if (raw.length > (route==='events'?32768:2048)) return fail(413);
        }
      }
      if (route==='events' && post) {
        if (!verified(req.headers,raw,config().webhook,now)) return fail(401);
        store.report(JSON.parse(raw));
        return respond(200,{ok:true});
      }
      const type = (req.headers['content-type']||'').split(';')[0];
      const data = new URLSearchParams(raw);
      const match = /^(manage|unsubscribe)\/([A-Za-z0-9_-]{43})$/.exec(route);
      // GET is safe for mail scanners. Only a specific POST can unsubscribe.
      if (match?.[1]==='unsubscribe') {
        if (!post) return respond(200,page('Unsubscribe from all emails',
          '<form method="post"><button name="stop" value="yes">Unsubscribe</button></form>'));
        const oneClick = (type==='application/x-www-form-urlencoded' && data.get('List-Unsubscribe')==='One-Click') ||
          (type==='multipart/form-data' && /name="List-Unsubscribe"\r\n\r\nOne-Click\r\n/.test(raw));
        if (!oneClick && data.get('stop')!=='yes') return fail(400);
        store.stop(match[2]);
        return respond(200,page('You’re unsubscribed','<p>You won’t receive any more newsletters.</p>'));
      }
      if (post && req.headers.origin && req.headers.origin!==site) return fail(403);
      if (match?.[1]==='manage') {
        const member = store.find(match[2],now);
        if (!member) return respond(410,page('This link is no longer active','<p>Request a new link on the newsletter page.</p>'));
        if (!post) return respond(200,preferences(member));
        if (type!=='application/x-www-form-urlencoded') return fail(415);
        if (!store.save(member.token,data.has('weekly'),data.has('monthly'),now))
          return respond(400,page('Choose at least one edition','<p>Go back to choose an edition or unsubscribe from all emails.</p>'));
        return respond(200,page(member.confirmed?'Your choices are saved':'You’re subscribed',
          '<p>You can update your preferences from any newsletter.</p>'));
      }
      if (route!=='signup') return fail(404);
      if (!post) return fail(405);
      if (!['application/json','application/x-www-form-urlencoded'].includes(type)) return fail(415);
      const json = type==='application/json';
      const fields = json ? JSON.parse(raw) : Object.fromEntries(data);
      const email = typeof fields?.email==='string' ? fields.email.trim().toLowerCase() : '';
      if (!address.test(email) || email.length>254 || email.indexOf('@')>64 ||
          /^\./.test(email) || email.includes('..') || email.includes('.@')) return fail(400);
      if (!fields._gotcha) {
        const ip = req.headers['x-reader-ip'] || req.socket.remoteAddress;
        const bucket = createHash('sha256').update(ip).digest('hex');
        if (!store.limit(bucket,10,3600000,now) || !store.limit('all',80,3600000,now)) return fail(429);
        store.signup(email,now);
      }
      const pending = !config().key;
      return json ? respond(202,{ok:true,pending}) : respond(202,page('Request received',
        pending ? '<p>Delivery is being set up. You’ll need to confirm by email. Requests expire after 14 days.</p>'
          : '<p>Check your inbox for a confirmation or preferences link.</p>'));
    } catch (error) {
      if (error instanceof SyntaxError) return fail(400);
      console.warn('Newsletter request failed');
      return fail(500);
    }
  });
}

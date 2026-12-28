import {readFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {open} from './store.mjs';
import {server} from './http.mjs';
import {send} from './resend.mjs';
import {periods} from './editions.mjs';

process.umask(0o077);
const store = open('/data/newsletter.sqlite');
function config() {
  try { return JSON.parse(readFileSync('/config/resend.json','utf8')); }
  catch { return {}; }
}
function status() {
  const {db} = store;
  console.log(JSON.stringify({
    delivery:config().key?'enabled':'waiting for Resend',
    webhook:!!config().webhook,
    readers:db.prepare('SELECT count(*) total,count(confirmed) confirmed,sum(weekly AND confirmed IS NOT NULL) weekly,sum(monthly AND confirmed IS NOT NULL) monthly FROM readers').get(),
    jobs:db.prepare('SELECT count(*) total,count(sent) accepted,sum(failed) failed FROM jobs').get(),
    editions:db.prepare('SELECT name FROM issues ORDER BY created DESC LIMIT 6').all(),
  }));
}

async function run() {
  server(store,config).listen(8080,'0.0.0.0');
  status();
  let nextCheck = 0;
  while (true) {
    const now = Date.now();
    if (now >= nextCheck) {
      nextCheck = now + 5*60000;
      store.clean(now);
      if (periods(now).length) {
        try {
          const response = await fetch('http://netherlands/newsletter/feed.json',
            {redirect:'error',signal:AbortSignal.timeout(8000)});
          if (!response.ok) throw Error();
          store.schedule(await response.json(),now);
        } catch { console.warn('Could not schedule from the published newsletter feed. Retrying in five minutes.'); }
      }
    }
    const {key} = config();
    if (key) {
      try {
        if (await store.deliver((payload,id) => send(key,payload,id),now)) {
          await wait(1100);
          continue;
        }
      } catch (error) {
        if (![401,403,429].includes(error.status)) throw error;
        await wait(60000);
      }
    }
    await wait(5000);
  }
}

switch (process.argv[2]) {
  case 'status': status(); break;
  case 'list':
    console.log(JSON.stringify(store.db.prepare('SELECT email,requested,confirmed,weekly,monthly FROM readers ORDER BY requested DESC').all()));
    break;
  case 'remove': {
    const email = readFileSync(0,'utf8').trim().toLowerCase();
    console.log('Removed:',store.db.prepare('DELETE FROM readers WHERE email=?').run(email).changes);
    break;
  }
  case 'serve': await run(); break;
  default: throw Error('Expected serve, status, list or remove');
}

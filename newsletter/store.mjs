import {DatabaseSync} from 'node:sqlite';
import {randomBytes} from 'node:crypto';
import {day, edition, eligible, message, periods} from './editions.mjs';

const token = () => randomBytes(32).toString('base64url');
const hour = day/24;

export function open(file) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS readers(
      id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, token TEXT UNIQUE, stop TEXT UNIQUE,
      requested INTEGER, last_request INTEGER, confirmed INTEGER, weekly INTEGER, monthly INTEGER
    );
    CREATE TABLE IF NOT EXISTS issues(
      name TEXT PRIMARY KEY, created INTEGER, content TEXT
    );
    CREATE TABLE IF NOT EXISTS jobs(
      id TEXT PRIMARY KEY, reader INTEGER REFERENCES readers ON DELETE CASCADE,
      kind TEXT, issue TEXT REFERENCES issues, due INTEGER, first_try INTEGER,
      attempts INTEGER DEFAULT 0, payload TEXT, sent INTEGER, receipt TEXT, failed INTEGER DEFAULT 0,
      UNIQUE(reader,issue)
    );
    CREATE INDEX IF NOT EXISTS ready ON jobs(sent,failed,due);
    CREATE INDEX IF NOT EXISTS receipts ON jobs(receipt);
    CREATE TABLE IF NOT EXISTS limits(bucket TEXT PRIMARY KEY, hits INTEGER, expires INTEGER);`);

  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function limit(bucket, max, duration, now) {
    const row = db.prepare(`INSERT INTO limits VALUES(?,1,?) ON CONFLICT(bucket)
      DO UPDATE SET hits=CASE WHEN expires<=? THEN 1 ELSE hits+1 END,
      expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING hits`)
      .get(bucket,now+duration,now,now);
    return row.hits <= max;
  }
  function queue(reader,kind,now,issue=null) {
    db.prepare('INSERT INTO jobs(id,reader,kind,issue,due) VALUES(?,?,?,?,?)')
      .run(token(),reader,kind,issue,now);
  }
  function signup(email, now) {
    transaction(() => {
      const old = db.prepare('SELECT * FROM readers WHERE email=?').get(email);
      if (old && now-old.last_request < 6*hour) return;
      if (old && !old.confirmed && now-old.requested >= 14*day)
        db.prepare('DELETE FROM readers WHERE id=?').run(old.id);
      const member = db.prepare(`INSERT INTO readers(email,token,stop,requested,last_request,weekly,monthly)
        VALUES(?,?,?,?,?,1,1) ON CONFLICT(email) DO UPDATE SET last_request=excluded.last_request
        RETURNING *`).get(email,token(),token(),now,now);
      const kind = member.confirmed ? 'manage' : 'confirm';
      if (!db.prepare('SELECT 1 FROM jobs WHERE reader=? AND kind=? AND sent IS NULL AND failed=0')
        .get(member.id,kind)) queue(member.id,kind,now);
    });
  }
  function find(key, now) {
    return db.prepare('SELECT * FROM readers WHERE token=? AND (confirmed IS NOT NULL OR requested>?)')
      .get(key,now-14*day);
  }
  function save(key,weekly,monthly,now) {
    if (!weekly && !monthly) return false;
    return transaction(() => {
      const member = find(key,now);
      if (!member) return false;
      db.prepare('UPDATE readers SET confirmed=coalesce(confirmed,?),weekly=?,monthly=? WHERE id=?')
        .run(now,+weekly,+monthly,member.id);
      db.prepare(`DELETE FROM jobs WHERE reader=? AND sent IS NULL AND
        (kind='confirm' OR (kind='weekly' AND ?=0) OR (kind='monthly' AND ?=0))`)
        .run(member.id,+weekly,+monthly);
      if (!member.confirmed) queue(member.id,'welcome',now);
      return true;
    });
  }
  function schedule(feed, now) {
    for (const period of periods(now)) {
      if (db.prepare('SELECT 1 FROM issues WHERE name=?').get(period.key)) continue;
      let info;
      try { info = edition(feed,period); }
      catch { console.warn('Edition held for updated content:',period.key); continue; }
      transaction(() => {
        if (!db.prepare('INSERT OR IGNORE INTO issues VALUES(?,?,?)').run(period.key,now,JSON.stringify(info)).changes) return;
        const all = db.prepare('SELECT * FROM readers WHERE confirmed IS NOT NULL').all();
        for (const member of all)
          if (member[period.kind] && eligible(member.confirmed,period))
            queue(member.id,period.kind,now,period.key);
      });
    }
  }
  // One worker per database. Claim jobs before calling Resend. The payload
  // and idempotency key stay fixed across timeouts and process restarts.
  function claim(now) {
    return transaction(() => {
      db.prepare('UPDATE jobs SET failed=1,payload=NULL WHERE sent IS NULL AND failed=0 AND first_try<=?')
        .run(now-23*hour);
      const job = db.prepare(`SELECT j.*, i.content FROM jobs j LEFT JOIN issues i ON i.name=j.issue
        WHERE j.sent IS NULL AND j.failed=0 AND j.due<=?
        ORDER BY j.issue IS NOT NULL,j.due LIMIT 1`).get(now);
      if (!job) return;
      const member = db.prepare('SELECT * FROM readers WHERE id=?').get(job.reader);
      if ((!member.confirmed && (job.kind !== 'confirm' || now-member.requested >= 14*day)) ||
          (job.issue && !member[job.kind])) {
        db.prepare('DELETE FROM jobs WHERE id=?').run(job.id);
        return;
      }
      const payload = job.payload ?? JSON.stringify(message(member,job.kind,JSON.parse(job.content)));
      db.prepare(`UPDATE jobs SET due=?,first_try=coalesce(first_try,?),attempts=attempts+1,payload=?
        WHERE id=?`).run(now+60000,now,payload,job.id);
      return {...job,payload};
    });
  }
  async function deliver(send,now) {
    const job = claim(now);
    if (!job) return false;
    try {
      const receipt = await send(job.payload,job.id);
      if (!receipt) throw Error();
      db.prepare('UPDATE jobs SET sent=?,receipt=?,payload=NULL WHERE id=?').run(now,receipt,job.id);
    } catch (error) {
      const permanent = [400,409,422].includes(error.status);
      const delay = Math.min(60,2**job.attempts)*60000;
      db.prepare('UPDATE jobs SET due=?,failed=? WHERE id=?').run(now+delay,+permanent,job.id);
      console.warn('Newsletter delivery failed',job.kind,error.status || 'network');
      if ([401,403,429].includes(error.status)) throw error;
    }
    return true;
  }
  function clean(now) {
    db.prepare('DELETE FROM readers WHERE confirmed IS NULL AND requested<=?').run(now-14*day);
    db.prepare('DELETE FROM jobs WHERE sent<? OR (sent IS NULL AND due<?)').run(now-45*day,now-14*day);
    db.prepare('DELETE FROM issues WHERE created<? AND name NOT IN (SELECT issue FROM jobs WHERE issue IS NOT NULL)').run(now-60*day);
    db.prepare('DELETE FROM limits WHERE expires<=?').run(now);
  }
  function stop(key) { db.prepare('DELETE FROM readers WHERE stop=?').run(key); }
  function report(event) {
    if (event.type === 'email.complained' || event.type === 'email.suppressed' ||
        (event.type === 'email.bounced' && event.data?.bounce?.type === 'Permanent')) {
      if (typeof event.data?.email_id !== 'string') return;
      // Ignore other applications using the same domain and old subscriptions.
      db.prepare('DELETE FROM readers WHERE id IN (SELECT reader FROM jobs WHERE receipt=?)').run(event.data.email_id);
    }
  }
  return {db,signup,find,save,stop,limit,clean,schedule,deliver,report};
}

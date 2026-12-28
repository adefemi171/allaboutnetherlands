export const site = 'https://allaboutnetherlands.nl';
export const sender = 'All About Netherlands <hello@runeward.io>';
export const day = 86400_000;
const zone = 'Europe/Amsterdam';
const dutchDate = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short' });
const dutchHour = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour:'2-digit', hourCycle:'h23' });
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const pretty = date => new Date(date + 'T12:00Z').toLocaleDateString('en-GB',
  {day:'numeric', month:'long', timeZone:zone});
const guides = [
  ['Health insurance', 'Compare cover and check when your policy needs to start.', 'health-insurance'],
  ['Finding a home', 'Check the paperwork before signing a rental contract.', 'find-a-home'],
  ['Getting a DigiD', 'Set up access to Dutch public services online.', 'digid'],
  ['Registering with the municipality', 'Plan your appointment and see what to bring for a BSN.', 'register-and-get-a-bsn'],
  ['Opening a bank account', 'Prepare your ID and check which documents the bank needs.', 'bank-account'],
  ['Food shopping', 'Plan a grocery shop and compare supermarket prices.', 'groceries'],
];
const official = new Set(['www.cbs.nl','www.belastingdienst.nl','nieuws.ns.nl','ind.nl','www.thehagueinternationalcentre.nl']);
function approved(url) {
  try {
    const link = new URL(url);
    return link.protocol === 'https:' && official.has(link.host) && !link.username && !link.password;
  } catch { return false; }
}

// The period key stays the same during catch-up, including across DST changes.
// Only queue readers who had confirmed before this edition was due.
export function periods(now) {
  const today = dutchDate.format(now);
  const hour = Number(dutchHour.format(now));
  const monday = iso(Date.parse(today) - ((new Date(today).getUTCDay()+6)%7)*day);
  const first = today.slice(0,7) + '-01';
  return [
    {kind:'weekly', date:monday, hour:9, window:3},
    {kind:'monthly', date:first, hour:10, window:5},
  ].filter(p => (today > p.date || hour >= p.hour) && Date.parse(today)-Date.parse(p.date) < p.window*day)
    .map(p => ({...p, key:p.kind+'-'+p.date, today}));
}

export function eligible(confirmed, period) {
  const date = dutchDate.format(confirmed);
  return date < period.date || (date === period.date && Number(dutchHour.format(confirmed)) < period.hour);
}

export function edition(feed, period) {
  const {kind, date, today} = period;
  if (kind === 'monthly') {
    const month = date.slice(0,7);
    const trip = feed.trips.find(t => t.month === month);
    const codes = new Set(Array.from({length:12}, (_,i) => 'PV'+(20+i)));
    if (!trip || trip.url !== '/things-to-do/'+month+'/' || trip.regions.length !== 12 ||
        !trip.regions.every(r => codes.delete(r.code) && r.name && r.place && r.province && r.tip))
      throw new Error('Missing or incomplete 12-province edition');
    const label = new Date(date+'T12:00Z').toLocaleDateString('en-GB', {month:'long', year:'numeric', timeZone:zone});
    return {
      subject:'12 day trips in the Netherlands for '+label, label:'Things to do · '+label,
      title:'Where will you go this month?',
      intro:'One day out in every province. Follow a place name for travel ideas, local events and opening information.',
      rows:trip.regions.map(r => [r.province, r.name+' · '+r.place, r.tip, site+trip.url+'#'+r.code]),
      cta:['Explore all 12 provinces',site+trip.url],
    };
  }
  const age = Date.parse(today)-Date.parse(feed.checked);
  if (!Number.isFinite(age) || age < 0 || age > 7*day) throw new Error('News snapshot is stale');
  const from = iso(Date.parse(date)-7*day);
  const rows = feed.deadlines.filter(n => n.date >= today && n.date < iso(Date.parse(date)+7*day))
    .sort((a,b) => a.date.localeCompare(b.date)).slice(0,3).map(n => [pretty(n.date)+' · '+n.topic, n.title, n.action, site+'/whats-new/'+n.month+'/#'+n.id]);
  const seen = new Set();
  for (const n of feed.items) {
    if (n.date < from || n.date >= date || !approved(n.url) || seen.has(n.url)) continue;
    seen.add(n.url);
    rows.push([n.topic+' · '+pretty(n.date),n.title,n.source,n.url]);
    if (rows.length >= 8) break;
  }
  const [title,tip,slug] = guides[Math.floor(Date.parse(date)/(7*day))%guides.length];
  const intro = rows.length ? 'Dates to keep in mind and recent announcements for people living in the Netherlands.'
    : 'A quiet week in our official feeds. Here’s one practical guide to keep handy.';
  rows.push(['Guide of the week',title,tip,site+'/guides/'+slug+'/']);
  return {subject:'Netherlands expat update · '+pretty(date),label:'Weekly update · '+pretty(date),
    title:'This week in the Netherlands',intro,rows,cta:['See all expat updates',site+'/whats-new/']};
}

export const escape = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const brand = 'All About Netherlands';
const route = site+'/api/newsletter/';
export function message(member, kind, issue) {
  const manage = route+'manage/'+member.token;
  const stop = route+'unsubscribe/'+member.stop;
  const confirmed = !!member.confirmed;
  const preferences = [member.weekly && 'Monday expat updates',member.monthly && 'monthly day trips'].filter(Boolean).join(' and ');
  const info = {
    confirm:{subject:'Confirm your All About Netherlands subscription', title:'Choose your newsletters',
      intro:'Someone entered your email on All About Netherlands. Choose weekly expat updates, monthly day trips or both. Nothing starts until you confirm. If this wasn’t you, you can ignore this email.',
      cta:['Choose and confirm',manage]},
    manage:{subject:'Your All About Netherlands email preferences', title:'Update your subscription',
      intro:'Use your private link to change which emails you get. If you didn’t request a link, no action is needed.',
      cta:['Manage my emails',manage]},
    welcome:{subject:'Welcome to All About Netherlands',title:'You’re on the list',
      intro:'Thanks for confirming. You’ll receive '+preferences+'. Here are two places to start.',
      rows:[['Living here','What’s new for expats','Find official updates on work, housing and immigration.',site+'/whats-new/'],
        ['Exploring','Things to do','Pick a day out in any of the 12 provinces.',site+'/things-to-do/']],
      cta:['Explore the guides',site+'/guides/']},
  }[kind] ?? issue;
  const {subject,title,intro,rows=[],cta,label} = info;
  const footer = confirmed ? 'You confirmed your subscription at allaboutnetherlands.nl.' : 'This request expires 14 days after signup.';
  const link = (url, name) => `<a style="color:#075b56" href="${escape(url)}">${escape(name)}</a>`;
  const text = [brand, label, title, intro, ...rows.map(([tag,name,detail,url]) => [tag,name,detail,url].join('\n')),
    cta.join('\n'),footer,'Runeward Labs · hello@runeward.io',confirmed && 'Manage emails: '+manage,
    (confirmed ? 'Unsubscribe: ' : 'Cancel this request: ')+stop].filter(Boolean).join('\n\n');
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#f3f5f2;color:#132c36;font:16px/1.55 Arial,sans-serif">
  <div style="max-width:580px;margin:auto;padding:28px 22px;background:#fff;border-top:5px solid #ee7700">
  <strong>${brand}</strong><p style="color:#08665d">${escape(label || 'Newsletter')}</p>
  <h1 style="line-height:1.15;font-size:30px">${escape(title)}</h1><p>${escape(intro)}</p>
  ${rows.map(([tag,name,detail,url]) => `<div style="border-top:1px solid #dfe5e3;padding:16px 0">
  <small>${escape(tag)}</small><br><b style="font-size:19px">${link(url,name)}</b><br>${escape(detail)}</div>`).join('')}
  <p><a style="display:inline-block;background:#075b56;color:white;padding:12px 18px;border-radius:6px;font-weight:bold;text-decoration:none" href="${escape(cta[1])}">${escape(cta[0])} →</a></p>
  <p style="font-size:14px;color:#465c63">${footer}<br>Runeward Labs · hello@runeward.io<br>
  ${confirmed ? link(manage,'Manage emails')+' · ' : ''}${link(stop,confirmed?'Unsubscribe':'Cancel this request')}</p></div></body></html>`;
  return {from:sender, reply_to:'hello@runeward.io', to:[member.email], subject, html, text,
    headers:{'List-Unsubscribe':'<'+stop+'>','List-Unsubscribe-Post':'List-Unsubscribe=One-Click'}};
}

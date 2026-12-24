// Run from the repository root with Node 22+. Only public, first-party
// calendars are read. Keep fetched strings as plain text in JSON, never MDX.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { toRD } from "./rd.mjs";

const read = file => JSON.parse(readFileSync(file, "utf8"));
export const catalog = read("scripts/day-trips.json");
const output = "src/data/day-trips.json";
const grid = read("src/data/grid-meta.json");
const cells = grid.width * grid.height;
const flags = gunzipSync(readFileSync("public/data/nl-grid.dat")).subarray(2 * cells, 3 * cells);
const codes = grid.provinces.map(p => p.code);
const dayNL = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Amsterdam" });
const monthOf = date => date.slice(0, 7);
const validDay = date => /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) &&
  new Date(date).toISOString().slice(0, 10) === date;
export const todayNL = (now = new Date()) => dayNL.format(now);

export function dueMonths(today) {
  const month = monthOf(today);
  const next = new Date(month + "-01T00:00:00Z");
  next.setUTCMonth(next.getUTCMonth() + 1);
  // December 2026 already has a hand-written guide at its original URL.
  return [month, ...(today.slice(8) >= "24" ? [monthOf(next.toISOString())] : [])]
    .filter(key => key >= "2027-01");
}

export function provinceAt({ latitude, longitude } = {}) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
  const [x,y] = toRD(latitude, longitude);
  const i = Math.floor((x - grid.xMin) / grid.cell);
  const j = Math.floor((grid.yMax - y) / grid.cell);
  if (i < 0 || j < 0 || i >= grid.width || j >= grid.height) return;
  const flag = flags[j * grid.width + i];
  if (((flag >> 4) & 3) === 1) return codes[(flag & 15) - 1];
}

function text(value) {
  if (typeof value !== "string") return "";
  return value.replaceAll("&amp;", "&").replaceAll("&#039;", "'").replaceAll("&quot;", '"')
    .replace(/\s+/g, " ").trim();
}

function clean(s, length) {
  return typeof s === "string" && s.length > 1 && s.length <= length &&
    !/[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]|https?:\/\/|www\./i.test(s);
}

function safeLink(url, calendar) {
  try {
    const target = new URL(url);
    return target.protocol === "https:" && target.origin === new URL(calendar).origin &&
      !target.username && !target.password && !target.search && !target.hash &&
      target.pathname !== "/" && url !== calendar && !/[\s\\<>]/.test(url);
  } catch { return false; }
}

const months = "januari februari maart april mei juni juli augustus september oktober november december".split(" ");
function* records(source, html) {
  // These two official city/venue calendars publish dated HTML lists.
  if (source.code === "PV23") {
    const line = /<a href="(https:\/\/www\.uitinenschede\.nl\/evenementen\/[^"]+)">([^<]+)<\/a>\s*<time datetime="(\d{4}-\d\d-\d\d)">/g;
    for (const [,url,title,date] of html.matchAll(line)) yield { title, date, place: "Enschede", url };
  } else if (source.code === "PV29") {
    for (const card of html.split('class="agenda_archief_item ').slice(1)) {
      const match = card.match(/<h1>([^<]+)<\/h1>[^]*?<span>\S+ (\d{1,2}) (\w+) (\d{4})<\/span>/i);
      const url = card.match(/href="(https:\/\/www\.zeeuwseconcertzaal\.nl\/agenda\/maandoverzicht\/[^"]+)"/)?.[1];
      if (!match || !url || /afgelast|uitverkocht/i.test(card)) continue;
      const [,title,d,m,y] = match;
      const month = months.indexOf(m.toLowerCase()) + 1;
      yield { title, date: [y, String(month).padStart(2, "0"), d.padStart(2, "0")].join("-"), place: "Middelburg", url };
    }
  } else {
    // The other regional calendars expose Schema.org lists. Their top-level
    // startDate can be the publication date. Only use actual scheduled days.
    for (const block of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
      let data;
      try { data = JSON.parse(block[1]); } catch { continue; }
      for (const list of [data].flat()) {
        if (!Array.isArray(list?.itemListElement)) continue;
        for (const row of list.itemListElement) {
          const item = row?.item;
          if (item?.["@type"] !== "Event" || !Array.isArray(item.eventSchedule) ||
              (item.eventStatus && !item.eventStatus.endsWith("EventScheduled")) ||
              item.location?.address?.addressCountry !== "NL" ||
              provinceAt(item.location.geo) !== source.code) continue;
          for (const slot of item.eventSchedule) {
            if (slot?.["@type"] !== "Schedule" || typeof slot.startDate !== "string" ||
                slot.eventStatus || !/^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)?)?$/.test(slot.startDate)) continue;
            const start = slot.startDate;
            if (!validDay(start.slice(0,10)) || !Number.isFinite(Date.parse(start))) continue;
            const date = /Z|[+-]\d\d:\d\d$/.test(start) ? todayNL(new Date(start)) : start.slice(0,10);
            yield { date, place: item.location.address.addressLocality, title: item.name, url: item.url ?? item.URL };
          }
        }
      }
    }
  }
}

export function candidates(source, html, month, today) {
  const rows = new Map();
  // Spread suggested dates across the month instead of selecting the same
  // weekend for all twelve provinces.
  const preferred = 5 + ((codes.indexOf(source.code) * 8 + Number(month.slice(5))) % 21);
  const target = Math.max(month === monthOf(today) ? Number(today.slice(8)) + 4 : 1, preferred);
  for (const entry of records(source, html)) {
    const { date, url } = entry;
    const title = text(entry.title), town = text(entry.place);
    const place = town === town.toUpperCase() ? town.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : town;
    if (!validDay(date) || monthOf(date) !== month || date < today ||
        (source.code === "PV29" && !url.includes("/maandoverzicht/" + Number(month.slice(5)) + "/" + month.slice(0,4) + "/")) ||
        !safeLink(url, source.calendar) || !clean(title, 115) || !clean(place, 60) ||
        /sold out|cancelled|afgelast|geannuleerd|uitverkocht|verplaatst/i.test(title)) continue;
    const weekend = [0,6].includes(new Date(date).getUTCDay());
    const score = Math.abs(+date.slice(8) - target) - (weekend ? 4 : 0);
    if (rows.has(url) && rows.get(url).score <= score) continue;
    rows.set(url, { score, listing: { title, place, date, url } });
  }
  return [...rows.values()].sort((a,b) => a.score - b.score).map(row => row.listing);
}

export async function download(url, hops = 0) {
  const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(12000),
    headers: { "User-Agent": "AllAboutNetherlands/1.0 (+https://allaboutnetherlands.nl/about/)" } });
  // Some calendars translate Dutch slugs to English on the same origin.
  if ([301,302,303,307,308].includes(response.status) && hops < 2 && response.headers.has("location")) {
    const next = new URL(response.headers.get("location"), url).href;
    await response.body?.cancel();
    if (!safeLink(next, url)) throw Error("Unexpected redirect");
    return download(next, hops + 1);
  }
  if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) throw Error("No HTML");
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 3500000) throw Error("Page too large");
    chunks.push(chunk);
  }
  const html = Buffer.concat(chunks).toString("utf8");
  if (!/<title[^>]*>[^<]+/i.test(html) || /<title[^>]*>\s*(?:404|Just a moment|Access denied)/i.test(html)) throw Error("No page");
  return { html, url };
}

function reader(fetchPage) {
  const cache = new Map();
  return url => {
    if (!cache.has(url)) cache.set(url, fetchPage(url).catch(async () => {
      await new Promise(resolve => setTimeout(resolve, 750));
      return fetchPage(url).catch(() => null);
    }));
    return cache.get(url);
  };
}

// Require the public detail page to corroborate the calendar date.
export function confirmsDate(code, date, html) {
  if (!validDay(date)) return false;
  if (code === "PV29") {
    const [,month,day] = date.split("-");
    return html.toLowerCase().includes(" " + Number(day) + " " + months[Number(month)-1]);
  }
  return [...html.matchAll(/"startDate"\s*:\s*"(\d{4}-\d\d-\d\d)(?:T|")/g)].some(match => match[1] === date);
}

function unavailable(html) {
  return /EventCancelled|EventPostponed|schema\.org\/SoldOut|>\s*(?:by appointment|op afspraak|uitverkocht|afgelast|sold out)\s*</i.test(html);
}

async function region(source, month, today, previous, existing, get) {
  const { code, calendar, picks } = source;
  const prior = previous?.regions.find(r => r.code === code);
  const index = (Number(month.slice(0,4)) * 12 + Number(month.slice(5)) - 1 + codes.indexOf(code)) % picks.length;
  const choices = [...picks.slice(index), ...picks.slice(0, index)];
  // Prefer a new destination. Keep the published pick during event refreshes.
  choices.sort((a,b) => Number(a.url === prior?.pick.url) - Number(b.url === prior?.pick.url));
  let pick = existing?.pick;
  if (pick && !(await get(pick.url))) pick = undefined;
  if (!pick) for (const candidate of choices) {
    if (await get(candidate.url)) { pick = candidate; break; }
  }
  if (!pick) throw Error(code + " has no reachable destination");
  const events = [];
  for (const event of existing?.events ?? []) {
    if (event.date < today) events.push(event);
    else {
      const page = await get(event.url);
      if (page && confirmsDate(code, event.date, page.html) && !unavailable(page.html)) events.push(event);
    }
  }
  if (events.some(e => e.date >= today)) return { code, pick, calendar, events };
  const agenda = (await get(calendar))?.html ?? "";
  if (!agenda) console.warn("::warning::" + code + " calendar unavailable. Keeping the day trip.");
  const options = candidates(source, agenda, month, today)
    .filter(e => !events.some(old => old.url === e.url));
  const recent = prior?.events.map(e => e.url) ?? [];
  options.sort((a,b) => Number(recent.includes(a.url)) - Number(recent.includes(b.url)));
  for (const option of options.slice(0, 3)) {
    const page = await get(option.url);
    if (!page || !safeLink(page.url, calendar) || events.some(e => e.url === page.url)) continue;
    if (!confirmsDate(code, option.date, page.html) || unavailable(page.html)) continue;
    events.push({ ...option, url: page.url });
    break;
  }
  return { code, pick, calendar, events };
}

export function validate(data) {
  const check = (v, why) => { if (!v) throw Error(why); };
  check(validDay(data.current + "-01"), "Invalid publication month");
  check(catalog.map(s => s.code).join() === codes.join() && codes.length === 12, "Invalid source catalog");
  const seen = new Set();
  for (const issue of data.editions) {
    check(validDay(issue.month + "-01") && !seen.has(issue.month) && validDay(issue.published) &&
      validDay(issue.checked) && issue.checked >= issue.published && dueMonths(issue.published).includes(issue.month),
      "Duplicate or invalid issue");
    seen.add(issue.month);
    check(issue.regions.map(r => r.code).join() === codes.join(), "Incomplete province coverage");
    const urls = new Set();
    for (const [i,r] of issue.regions.entries()) {
      check(r.calendar === catalog[i].calendar && r.pick.url.startsWith("https://") &&
        clean(r.pick.name, 95) && clean(r.pick.place, 60) && clean(r.pick.tip, 350) &&
        !urls.has(r.pick.url), "Invalid destination " + r.code);
      urls.add(r.pick.url);
      for (const event of r.events) {
        check(validDay(event.date) && monthOf(event.date) === issue.month && clean(event.title,115) &&
          clean(event.place,60) && safeLink(event.url, r.calendar) && !urls.has(event.url), "Invalid event " + r.code);
        urls.add(event.url);
      }
    }
  }
  return data;
}

export async function collect(input, today, fetchPage = download) {
  const data = structuredClone(input);
  if (!validDay(today)) throw Error("Invalid publication date");
  const get = reader(fetchPage);
  for (const month of dueMonths(today)) {
    const existing = data.editions.find(issue => issue.month === month);
    // Refresh a current issue weekly. Never rewrite a past month.
    const week = date => Math.floor((Number(date.slice(8)) - 1) / 7);
    const missing = existing?.regions.filter(r => !r.events.length);
    const retry = month > monthOf(today) && missing?.length && existing.checked < today;
    if (existing && !retry && (month !== monthOf(today) ||
        (monthOf(existing.checked) === month && week(existing.checked) >= week(today)))) continue;
    const previous = data.editions.filter(issue => issue.month < month).at(-1);
    const regions = [];
    for (let i = 0; i < catalog.length; i += 4) {
      regions.push(...await Promise.all(catalog.slice(i,i+4).map(source =>
        retry && !missing.some(r => r.code === source.code)
          ? existing.regions.find(r => r.code === source.code)
          : region(source, month, today, previous, existing?.regions.find(r => r.code === source.code), get))));
    }
    if (retry && JSON.stringify(existing.regions) === JSON.stringify(regions)) continue;
    const issue = { month, published: existing?.published ?? today, checked: today, regions };
    if (existing) Object.assign(existing, issue);
    else data.editions.push(issue);
    console.log(month + " — 12 destinations, " + regions.filter(r => r.events.length).length + " calendars with events");
  }
  data.current = monthOf(today);
  return validate(data);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const before = existsSync(output) ? read(output) : { editions: [] };
  const result = await collect(before, todayNL());
  if (JSON.stringify(result) !== JSON.stringify(before)) {
    writeFileSync(output, JSON.stringify(result, null, 2) + "\n");
  }
}

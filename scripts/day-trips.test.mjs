import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { todayNL, dueMonths, candidates, confirmsDate, catalog, collect, validate } from "./day-trips.mjs";

const blank = { editions: [] };
const ok = async url => ({ url, html: "<title>Visitor information</title>" });
const first = catalog[0];
const event = {
  "@type": "Event", name: "Winter festival", URL: first.calendar + "/123/winter",
  location: { address: { addressLocality: "Groningen", addressCountry: "NL" },
    geo: { latitude: 53.21889, longitude: 6.569829 } },
  eventSchedule: [{ "@type": "Schedule", startDate: "2027-01-16T12:00:00" }],
};
const page = items => '<script type="application/ld+json">' +
  JSON.stringify([{ itemListElement: items.map(item => ({ item })) }]) + '</script>';

test("Dutch clock, publishing window and year boundary", () => {
  assert.equal(todayNL(new Date("2026-12-23T23:15:00Z")), "2026-12-24");
  assert.equal(todayNL(new Date("2027-06-30T22:10:00Z")), "2027-07-01");
  assert.deepEqual(dueMonths("2026-12-23"), []);
  assert.deepEqual(dueMonths("2026-12-24"), ["2027-01"]);
  assert.deepEqual(dueMonths("2027-12-31"), ["2027-12","2028-01"]);
  assert.deepEqual(dueMonths("2028-02-29"), ["2028-02","2028-03"]);
});

test("only explicit in-month dates, Dutch locations and trusted links", () => {
  const change = changes => ({...event, ...changes});
  const data = page([event, event, change({ url: "https://example.net/fake" }),
    change({ url: "https://www.visitgroningen.nl@example.net/bad" }),
    change({ name: "<b>Bad</b>" }), change({ name: "Afgelast" }),
    change({ eventStatus: "https://schema.org/EventCancelled" }),
    change({ location: {...event.location,geo: {latitude:52.375,longitude:4.89}} }),
    change({ startDate:"2027-01-12", eventSchedule:[] }),
    change({ eventSchedule:[{"@type":"Schedule",startDate:"2027-01-32"}] })]);
  const actual = candidates(first, data, "2027-01", "2027-01-01");
  assert.ok(confirmsDate("PV20","2027-01-16",data));
  assert.ok(!confirmsDate("PV20","2027-01-17",data));
  assert.ok(confirmsDate("PV29","2027-01-17","<span>zondag 17 Januari</span>"));
  assert.deepEqual(actual, [{title:event.name, place:"Groningen", url:event.URL, date:"2027-01-16"}]);
  assert.equal(candidates(first,data,"2027-01","2027-01-17").length, 0);
  assert.equal(candidates(first,data,"2027-02","2027-01-30").length, 0);
});

test("Enschede and Middelburg use the date attached to each listing", () => {
  const east = '<a href="https://www.uitinenschede.nl/evenementen/art">Art</a> <time datetime="2027-01-23">';
  const south = '<div class="agenda_archief_item bg_wit"><h1>Concert</h1><span>zondag 17 Januari 2027</span>' +
    '<a href="https://www.zeeuwseconcertzaal.nl/agenda/maandoverzicht/1/2027/1/show.html">';
  assert.equal(candidates(catalog[3],east,"2027-01","2026-12-24")[0].date, "2027-01-23");
  assert.equal(candidates(catalog[9],south,"2027-01","2026-12-24")[0].date, "2027-01-17");
  assert.deepEqual(candidates(catalog[9],south+" uitverkocht","2027-01","2026-12-24"), []);
});

test("idempotent previews, calendar retries, rollover and stable archives", async () => {
  const jan = await collect(blank, "2026-12-24", ok);
  const none = async () => { throw Error("No fetch expected"); };
  assert.deepEqual(await collect(jan,"2026-12-24",none),jan);
  const get = async url => url === first.calendar || url === event.URL ? {url,html:page([event])} : ok(url);
  const retry = await collect(jan,"2026-12-25",get);
  assert.equal(retry.editions[0].regions[0].events.length,1);
  assert.equal(retry.editions[0].published,"2026-12-24");
  const current = await collect(retry,"2027-01-02",get);
  assert.equal(current.current,"2027-01");
  assert.deepEqual(await collect(current,"2027-01-05",none),current);
  const preview = await collect(current,"2027-01-25",get);
  const feb = await collect(preview,"2027-02-01",get);
  assert.deepEqual(feb.editions[0],preview.editions[0]);
  assert.equal(feb.editions.length,2);
  assert.equal(new Set(feb.editions.flatMap(e => e.regions.map(r => r.pick.url))).size,24);
  assert.equal(feb.editions[0].regions[0].events.length,1);
  assert.equal(feb.editions[1].regions[0].events.length,0);
});

test("blocked destinations use alternatives and never publish an incomplete guide", async () => {
  const disabled = new Set([first.picks[0].url]);
  const fetch = async url => disabled.has(url) ? null : ok(url);
  const jan = await collect(blank,"2027-01-01",fetch);
  assert.equal(jan.editions[0].regions[0].pick.url,first.picks[1].url);
  for (const p of first.picks) disabled.add(p.url);
  await assert.rejects(collect(jan,"2027-01-08",fetch),/no reachable destination/);
  assert.equal(jan.editions[0].checked,"2027-01-01");
  const bad = structuredClone(jan);
  bad.editions[0].regions.pop();
  assert.throws(() => validate(bad),/Incomplete province/);
});

test("committed archive has exactly one entry per province for each month", () => {
  const data = validate(JSON.parse(readFileSync("src/data/day-trips.json","utf8")));
  assert.ok(data.editions.length);
  for (const source of catalog) {
    assert.ok(source.picks.length >= 2);
    for (const pick of source.picks) assert.equal(new URL(pick.url).protocol,"https:");
  }
});

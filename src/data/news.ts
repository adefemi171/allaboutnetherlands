import feed from "./official-news.json";
import notes from "./expat-briefs.json";
import { tripEditions, tripIntro, tripMonth, tripTitle, tripURL } from "./trips";

export const checked = feed.checked;
export const sources = feed.sources;
export const notices = feed.items;
type Brief = typeof notes[number] & { trip?: string };
// Keep next month's news roundup closed until the Dutch month starts.
// The advance guide is already available through Things to do.
const outings: Brief[] = tripEditions.filter(issue => issue.month <= tripMonth).map(issue => ({
  month: issue.month, id: "trips-" + issue.month, topic: "Things to do",
  title: tripTitle(issue.month), body: tripIntro(issue),
  action: "Check the local calendar for opening times and tickets before travelling.",
  sources: [], trip: tripURL(issue.month),
}));
export const briefs: Brief[] = [...outings, ...notes];
export const months = [...new Set([...notices.map(n => n.date.slice(0, 7)), ...briefs.map(b => b.month)])].sort().reverse();
export const current = checked.slice(0, 7);
export const monthName = (month: string) => new Date(month + "-01T12:00Z").toLocaleDateString("en-GB",
  { month: "long", year: "numeric", timeZone: "Europe/Amsterdam" });
export const day = (date: string) => new Date(date + "T12:00Z").toLocaleDateString("en-GB",
  { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Amsterdam" });
export const monthURL = (key: string) => `/whats-new/${key}/`;
export const briefURL = (note: typeof briefs[number]) => monthURL(note.month) + "#" + note.id;

const summaries: Record<string, string> = {
  "2026-12": "Plan a winter day trip in any province, check salary and rent changes, and keep track of year-end insurance and consulate deadlines.",
  "2026-11": "NS postponed a fare increase. Families preparing for 2027 also need to check the new asset limits for benefits.",
};

// Dates belong to the Dutch calendar. A roundup grows throughout the month.
// Archive pages stay available after links leave the publishers’ feeds.
export function edition(key: string) {
  const links = notices.filter(n => n.date.startsWith(key + "-"));
  const stories = briefs.filter(n => n.month === key);
  const topics = [...new Set([...stories, ...links].map(n => n.topic))];
  const lead = topics.map(topic => links.find(n => n.topic === topic)).filter(n => n !== undefined);
  const summary = summaries[key] ?? stories.find(s => s.trip)?.body ?? `Updates on ${new Intl.ListFormat("en-GB").format(topics.map(t => t.toLowerCase()))} from ${new Intl.ListFormat("en-GB").format([...new Set(links.map(n => n.source))])}.`;
  return { key, links, stories, topics, lead, summary };
}

export const deadlines = briefs
  .filter(b => b.date && b.when && b.date >= checked)
  .sort((a,b) => a.date!.localeCompare(b.date!));

export const previews = [
  ...briefs.filter(b => b.month === current).slice(0, 2).map(b =>
    ({ title: b.title, tag: b.topic, url: b.trip ?? (b.guide && b.guideLabel ? `/guides/${b.guide}/` : briefURL(b)) })),
  ...notices.slice(0, 3).map(n =>
    ({ title: n.title, tag: n.source, url: monthURL(n.date.slice(0,7)) + "#official" })),
].slice(0, 3);

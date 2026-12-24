import calendar from "./day-trips.json";
import grid from "./grid-meta.json";

export const tripMonth = calendar.current;
interface TripEdition {
  month: string;
  published: string;
  checked: string;
  regions: {
    code: string;
    pick: { name: string; place: string; tip: string; url: string };
    calendar: string;
    events: { title: string; place: string; date: string; url: string; note?: string }[];
  }[];
}
export const tripEditions: TripEdition[] = calendar.editions;
export const tripName = (key: string) => new Date(key + "-01T12:00Z").toLocaleDateString("en-GB",
  { month: "long", year: "numeric", timeZone: "Europe/Amsterdam" });
export const tripURL = (key: string) => key === "2026-12"
  ? "/guides/december-day-trips-2026/" : `/things-to-do/${key}/`;
export const tripMonths = ["2026-12", ...tripEditions.map(e => e.month)].sort().reverse();
export const province = (code: string) => grid.provinces.find(p => p.code === code)!.name;
export const tripTitle = (key: string) => `Things to do in ${tripName(key)} across all 12 provinces`;
export const tripIntro = (issue: typeof tripEditions[number]) => {
  const highlights = issue.regions.filter((_,i) => [0,5,10].includes(i)).map(r => r.pick.name);
  return `Explore ${new Intl.ListFormat("en-GB").format(highlights)}, plus nine more day trips around the Netherlands.`;
};

// The search index: every guide and every named place on the map.

import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { places } from "../data/places";
import meta from "../data/grid-meta.json";
import { briefs, briefURL, months, monthName, monthURL } from "../data/news";
import { stages } from "../data/site";

const aliases: Record<string, string> = {
  "Fryslân": "Friesland", "Noord-Holland": "North Holland", "Zuid-Holland": "South Holland",
  "Noord-Brabant": "North Brabant",
};

const kinds = {
  city: "City",
  university: "University",
  landmark: "Landmark",
  water: "Water",
} as const;

export const GET: APIRoute = async () => {
  const guides = await getCollection("guides");
  const entries = [
    ...guides
      .sort((a, b) => a.data.order - b.data.order)
      .map((guide) => ({
        type: "guide",
        title: guide.data.title,
        also: "",
        detail: guide.data.summary,
        tag: `Guide · ${stages[guide.data.stage].label}`,
        url: `/guides/${guide.id}/`,
      })),
    { type: "news", title: "What’s new for expats", also: "news updates expat deadlines", tag: "News", detail: "Official notices and changes in the Netherlands", url: "/whats-new/" },
    ...months.map(month => ({
      type: "news", title: monthName(month) + " roundup", also: "news archive", tag: "Monthly roundup", detail: "Dutch news for expats", url: monthURL(month),
    })),
    ...briefs.map(note => ({
      type: "news", title: note.title, also: note.topic, tag: monthName(note.month), detail: note.action, url: briefURL(note),
    })),
    ...places.map((place) => ({
      type: "place",
      title: place.name,
      also: place.english ?? "",
      detail: place.english ? `${place.english}. ${place.blurb}` : place.blurb,
      tag: kinds[place.kind],
      url: `/map/?place=${place.id}`,
      id: place.id,
    })),
    ...meta.provinces.map(({ code, name }) => ({
      type: "province", title: name, tag: "Province", also: aliases[name] ?? "",
      detail: "View this province on the 3D map", url: `/map/?province=${code}`, id: code,
    })),
  ];
  return new Response(JSON.stringify(entries), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
};

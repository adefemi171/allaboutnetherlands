import snapshot from "../data/atlas.json";
import { DRIVE_AREAS, drivePath } from "../drive/data";

export const atlas = snapshot;
export type Municipality = typeof atlas.municipalities[number];

export const layers = {
  people: {
    name: "Population",
    label: "Residents per municipality",
    breaks: [10_000, 30_000, 75_000, 150_000, 350_000],
    colors: ["#294e68", "#34738d", "#49a39e", "#8ec4a0", "#d0d993", "#fae497"],
  },
  density: {
    name: "Density",
    label: "Residents per km² of land",
    breaks: [100, 350, 800, 1_800, 3_500],
    colors: ["#39476e", "#565d89", "#7d71a2", "#ac82a6", "#d9a196", "#ffcb81"],
  },
  land: {
    name: "Land area",
    label: "Land area in km²",
    breaks: [20, 50, 100, 200, 350],
    colors: ["#36524e", "#52735a", "#72905d", "#a7ab68", "#d3bc78", "#f4d18e"],
  },
} as const;
export type Layer = keyof typeof layers;

const routeIds: Record<string, string> = {
  GM0344: "utrecht", GM0321: "utrecht", GM0363: "amsterdam", GM0384: "amsterdam", GM0518: "scheveningen",
};

export const routes = DRIVE_AREAS.map((area) => ({ id: area.id, name: area.name, href: drivePath(area) }));
export function municipalityRoute(code: string) {
  return routes.find((route) => route.id === routeIds[code]);
}

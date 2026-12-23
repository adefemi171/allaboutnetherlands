import meta from "../data/atlas-meta.json";
import { DRIVE_AREAS, drivePath } from "../drive/data";

export { meta };

export interface City {
  code: string;
  name: string;
  people: number;
  land: number;
  /** Index into World.provinces. */
  province: number;
  /** The hex its banner stands on. */
  hex: number;
  density: number;
  /** Average home value, in thousands of euros. */
  home: number | null;
  /** Average income per resident, in thousands of euros. */
  income: number | null;
  farms: number | null;
  industry: number | null;
  culture: number | null;
  businesses: number | null;
  graduates: number | null;
  students: number;
  /** Total personal income, in millions of euros. */
  wealth: number | null;
}

export interface World {
  radius: number;
  cols: number;
  rows: number;
  /** One letter per hex, see TERRAIN. */
  terrain: string;
  /** Decimetres above sea level (NAP). */
  height: number[];
  people: number[];
  /** City index, or -1. */
  owner: number[];
  /** Province number from 1, or 0. */
  province: number[];
  cities: City[];
  provinces: { name: string; at: [number, number]; people: number }[];
  landmarks: { name: string; note: string; hex: number }[];
  routes: { id: string; name: string; hex: number }[];
}

export const TERRAIN: Record<string, { name: string; color: [number, number, number] }> = {
  s: { name: "Sea", color: [27, 70, 106] },
  w: { name: "Water", color: [58, 132, 184] },
  x: { name: "Abroad", color: [58, 70, 62] },
  a: { name: "Farmland", color: [128, 164, 76] },
  f: { name: "Forest", color: [52, 108, 58] },
  d: { name: "Dunes and heath", color: [214, 196, 132] },
  m: { name: "Marsh", color: [84, 148, 122] },
  g: { name: "Greenhouses", color: [150, 188, 170] },
  u: { name: "Town", color: [196, 164, 122] },
  c: { name: "City", color: [198, 112, 74] },
};

export const YIELDS = [
  { key: "farms", icon: "farm", label: "Farms", note: "Farm, forestry and fishing businesses", color: "#9bd060" },
  { key: "industry", icon: "industry", label: "Industry", note: "Industry and energy businesses", color: "#f0a04e" },
  { key: "wealth", icon: "coin", label: "Income", note: "Total personal income per year", color: "#f2d264" },
  { key: "graduates", icon: "degree", label: "Graduates", note: "Residents with a college or university degree", color: "#74c0f2" },
  { key: "culture", icon: "culture", label: "Culture", note: "Culture, recreation and other service businesses", color: "#c79af0" },
] as const;
export type YieldKey = typeof YIELDS[number]["key"];

/** Inner SVG of each 24 x 24 icon. Filled unless marked as a line drawing. */
export const ICONS: Record<string, string> = {
  people: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.400 3.600-7 8-7s8 2.600 8 7z"/>',
  farm: '<path fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" d="M12 22V9M12 15c-4 0-6-2-6-6 4 0 6 2 6 6Zm0-5c0-4 2-6 6-6 0 4-2 6-6 6Z"/>',
  industry: '<path d="M3 21V11l6 3v-3l6 3V5h4v16z"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path fill="none" stroke="#17242c" stroke-width="2" stroke-linecap="round" d="M15.500 8.500a4.500 4.500 0 1 0 0 7M7.500 11h6M7.500 13.500h5"/>',
  degree: '<path d="M1.500 9 12 4l10.500 5L12 14z"/><path d="M6 13v4.500c3.500 2.300 8.500 2.300 12 0V13l-6 3z"/>',
  culture: '<path d="M12 2.500 14.800 8.600 21.400 9.300 16.500 13.800 17.900 20.300 12 17 6.100 20.300 7.500 13.800 2.600 9.300 9.200 8.600z"/>',
  sea: '<path fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" d="M2 10c2.500 0 2.500-3 5-3s2.500 3 5 3 2.500-3 5-3 2.500 3 5 3M2 17c2.500 0 2.500-3 5-3s2.500 3 5 3 2.500-3 5-3 2.500 3 5 3"/>',
};

interface LensScale {
  name: string;
  unit: string;
  breaks: number[];
  colors: string[];
  format: (value: number) => string;
}
const euros = (value: number) => `€${value}K`;
export const LENSES: Record<string, LensScale | null> = {
  terrain: null,
  provinces: null,
  height: {
    name: "Height", unit: "Metres above sea level",
    breaks: [-4, -2, 0, 2, 5, 15, 50],
    colors: ["#1f3f9a", "#2f6fc4", "#69addd", "#7fbf7b", "#b9d37b", "#e7d47c", "#d9a35c", "#b0693b"],
    format: (value) => `${value < 0 ? "−" : ""}${Math.abs(value)} m`,
  },
  people: {
    name: "People", unit: "Residents per km²",
    breaks: [50, 200, 500, 1000, 2500, 5000],
    colors: ["#1d1338", "#43226f", "#84357f", "#c85174", "#f08b56", "#fbc75a", "#fff3a8"],
    format: (value) => value >= 1000 ? `${value / 1000}K` : String(value),
  },
  home: {
    name: "Homes", unit: "Average home value",
    breaks: [300, 350, 400, 450, 550, 700],
    colors: ["#12343b", "#1c5b5e", "#2f8a7c", "#6fb68a", "#c2d588", "#f2d77a", "#ffb35c"],
    format: euros,
  },
  income: {
    name: "Income", unit: "Average income per resident",
    breaks: [28, 30, 32, 34, 37, 42],
    colors: ["#2a1b3d", "#44306e", "#3f5c9c", "#3b8fb0", "#62bfa5", "#b7df8c", "#f6ee8f"],
    format: euros,
  },
};
export type Lens = keyof typeof LENSES;

export const PROVINCE_COLORS = [
  "#5fa8d3", "#62c0a8", "#d9a441", "#c97b63", "#8fbf5a", "#b98ad6",
  "#e0c15a", "#e2725b", "#5b9bd5", "#4fb3bf", "#d98cb3", "#a3b86c",
];

const routePaths = new Map(DRIVE_AREAS.map((area) => [area.id, drivePath(area)]));
export const routePath = (id: string) => routePaths.get(id) ?? "/drive/";

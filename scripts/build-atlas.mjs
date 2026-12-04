import { readFile, writeFile } from "node:fs/promises";

const source = "https://api.pdok.nl/cbs/wijken-en-buurten-2025/ogc/v1/collections/gemeenten/items";
const query = new URLSearchParams({
  f: "json", limit: "1000", crs: "http://www.opengis.net/def/crs/EPSG/0/28992",
});
const radius = 2.8;
const stepX = Math.sqrt(3) * radius;
const stepY = 1.5 * radius;

async function load(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`CBS municipalities: HTTP ${response.status}`);
  return response.json();
}

const page = process.argv[2] ? JSON.parse(await readFile(process.argv[2], "utf8"))
  : await load(`${source}?${query}`);
if (page.links?.some(({ rel }) => rel === "next")) throw new Error("CBS municipality download is incomplete");

function insideRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const cityNames = { GM0518: "Den Haag" };
const municipalities = page.features.filter(({ properties }) =>
  properties.water === "NEE" && properties.aantal_inwoners > 0 && properties.oppervlakte_land_in_ha > 0)
  .map(({ geometry, properties: row }) => {
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    const parts = polygons.map((polygon) => {
      const rings = polygon.map((ring) => ring.map(([x, y]) => [x / 1000, 650 - y / 1000]));
      let box = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of rings[0]) {
        box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
      }
      return { rings, box, area: (box[2] - box[0]) * (box[3] - box[1]) };
    }).sort((a, b) => b.area - a.area);
    const [left, top, right, bottom] = parts[0].box;
    return {
      code: row.gemeentecode,
      name: cityNames[row.gemeentecode] ?? row.gemeentenaam,
      people: row.aantal_inwoners,
      density: row.bevolkingsdichtheid_inwoners_per_km2,
      land: row.oppervlakte_land_in_ha / 100,
      center: [(left + right) / 2, (top + bottom) / 2],
      parts,
    };
  })
  .sort((a, b) => a.name.localeCompare(b.name, "nl"));

if (municipalities.length !== 342 || new Set(municipalities.map(({ code }) => code)).size !== 342
  || municipalities.some(({ density }) => !Number.isFinite(density) || density < 0)) {
  throw new Error("Expected 342 unique Dutch municipalities with 2025 population and land data");
}

const parts = municipalities.flatMap((city, index) => city.parts.map((part) => ({ ...part, index })));
const west = Math.min(...parts.map(({ box }) => box[0]));
const east = Math.max(...parts.map(({ box }) => box[2]));
const north = Math.min(...parts.map(({ box }) => box[1]));
const south = Math.max(...parts.map(({ box }) => box[3]));
const cells = [];
const closest = new Map();
for (let row = Math.ceil(north / stepY); row * stepY < south; row++) {
  const y = row * stepY;
  const band = parts.filter(({ box }) => box[1] <= y && y <= box[3]);
  for (let column = Math.floor(west / stepX); column * stepX < east; column++) {
    const x = (column + (row & 1) / 2) * stepX;
    const land = band.find(({ box, rings }) => box[0] <= x && x <= box[2]
      && insideRing(x, y, rings[0]) && !rings.slice(1).some((ring) => insideRing(x, y, ring)));
    if (!land) continue;
    cells.push([column, row, land.index]);
    const [cx, cy] = municipalities[land.index].center;
    const distance = Math.hypot(x - cx, y - cy);
    if (distance < (closest.get(land.index)?.distance ?? Infinity)) closest.set(land.index, { x, y, distance });
  }
}

if (cells.length < 1500) throw new Error("The projected hex grid is incomplete");
const rows = municipalities.map(({ parts: _parts, ...city }, index) => {
  const tile = closest.get(index);
  if (tile) city.center = [tile.x, tile.y];
  city.center = city.center.map((coordinate) => Math.round(coordinate * 100) / 100);
  return city;
});
const lines = (values) => values.map((value) => `    ${JSON.stringify(value)}`).join(",\n");
await writeFile(new URL("../src/data/atlas.json", import.meta.url),
  `{\n  "year": 2025,\n  "source": "CBS Wijk- en Buurtkaart 2025, Kadaster / CBS via PDOK",\n  "license": "https://creativecommons.org/licenses/by/4.0/",\n  "radius": ${radius},\n  "municipalities": [\n${lines(rows)}\n  ],\n  "cells": [\n${lines(cells)}\n  ]\n}\n`);
console.log(`Prepared ${municipalities.length} municipalities and ${cells.length} hexes`);

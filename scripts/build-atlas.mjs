// Builds the strategy-map atlas: the Netherlands as terrain hexes with a city on every municipality.
//
//   node scripts/build-atlas.mjs
//
// Output
//   public/data/atlas.json   hexes (terrain, height, people, owner), municipalities, provinces, landmarks
//   src/data/atlas-meta.json national totals and vintages, for the page shell
//
// Sources (downloads are cached in .cache/atlas/)
//   Heights, water, provinces, people per 500 m   public/data/nl-grid.dat (npm run data)
//   Land use       CBS Bestand Bodemgebruik 2017 via PDOK WMS
//   Boundaries     CBS Wijk- en Buurtkaart 2025 via PDOK
//   City figures   CBS Kerncijfers wijken en buurten 2023 and 2024 (open data)
import fs from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { toRD } from "./rd.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = path.join(ROOT, ".cache/atlas");
const meta = JSON.parse(await fs.readFile(path.join(ROOT, "src/data/grid-meta.json"), "utf8"));
const areas = JSON.parse(await fs.readFile(path.join(ROOT, "src/drive/areas.json"), "utf8"));

async function cached(name, url, tries = 3) {
  const file = path.join(CACHE, name);
  try { return await fs.readFile(file); } catch { /* Download it. */ }
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url).catch((error) => ({ ok: false, status: String(error) }));
    if (response.ok) {
      const data = Buffer.from(await response.arrayBuffer());
      await fs.mkdir(CACHE, { recursive: true });
      await fs.writeFile(file, data);
      return data;
    }
    if (attempt === tries - 1) throw new Error(`${name}: ${response.status}`);
    await new Promise((done) => setTimeout(done, 1500 * (attempt + 1)));
  }
}

// ---------------------------------------------------------------- hex grid --
// Pointy-top hexes in odd-r offset rows. World units are kilometres from the grid's north-west corner.
const RADIUS = 1.4;
const STEP_X = Math.sqrt(3) * RADIUS;
const STEP_Y = 1.5 * RADIUS;
const KM_W = meta.width * meta.cell / 1000;
const KM_H = meta.height * meta.cell / 1000;
const COLS = Math.ceil(KM_W / STEP_X) + 1;
const ROWS = Math.ceil(KM_H / STEP_Y) + 1;
const COUNT = COLS * ROWS;
const centreX = (h) => ((h % COLS) + (Math.floor(h / COLS) & 1) / 2) * STEP_X;
const centreY = (h) => Math.floor(h / COLS) * STEP_Y;
const worldOf = (rdX, rdY) => [(rdX - meta.xMin) / 1000, (meta.yMax - rdY) / 1000];

function hexAt(x, y) {
  const guess = Math.round(y / STEP_Y);
  let best = -1;
  let bestDistance = Infinity;
  for (let row = guess - 1; row <= guess + 1; row++) {
    if (row < 0 || row >= ROWS) continue;
    const col = Math.round(x / STEP_X - (row & 1) / 2);
    if (col < 0 || col >= COLS) continue;
    const distance = (x - (col + (row & 1) / 2) * STEP_X) ** 2 + (y - row * STEP_Y) ** 2;
    if (distance < bestDistance) [best, bestDistance] = [row * COLS + col, distance];
  }
  return best;
}

// ------------------------------------------------- heights, water, people --
const raw = zlib.gunzipSync(await fs.readFile(path.join(ROOT, "public/data/nl-grid.dat")));
const cells = meta.width * meta.height;
const elevation = new Int16Array(raw.buffer, raw.byteOffset, cells);
const flags = new Uint8Array(raw.buffer, raw.byteOffset + cells * 2, cells);
const population = new Uint8Array(raw.buffer, raw.byteOffset + cells * 3, cells);

const tally = Array.from({ length: COUNT }, () => ({
  sea: 0, abroad: 0, dry: 0, inland: 0, height: 0, people: 0, provinces: new Uint16Array(13),
  use: { built: 0, farm: 0, forest: 0, dune: 0, marsh: 0, glass: 0, water: 0 },
}));
let dryCells = 0;
let lowCells = 0;
for (let j = 0; j < meta.height; j++) {
  for (let i = 0; i < meta.width; i++) {
    const c = j * meta.width + i;
    const hex = tally[hexAt((i + 0.5) * 0.5, (j + 0.5) * 0.5)];
    if (!hex) continue;
    const kind = (flags[c] >> 4) & 3;
    if (kind === 0) hex.sea++;
    else if (kind === 2) hex.abroad++;
    else if (flags[c] & 0x40) hex.inland++;
    else {
      hex.dry++;
      hex.height += elevation[c];
      dryCells++;
      if (elevation[c] < 0) lowCells++;
    }
    if (kind === 1) {
      hex.provinces[flags[c] & 15]++;
      const root = population[c] / 3;
      hex.people += root * root;
    }
  }
}

// ---------------------------------------------------------------- land use --
const USES = [
  ["farm", [233, 255, 190], [199, 215, 158], [152, 230, 0], [205, 245, 122], [215, 215, 158], [76, 230, 0]],
  ["water", [190, 232, 255], [190, 232, 250], [0, 197, 255], [115, 223, 255], [0, 92, 230]],
  ["forest", [38, 115, 0]],
  ["built", [255, 170, 0], [115, 38, 0], [214, 157, 188], [255, 85, 0], [255, 115, 223], [230, 152, 0],
    [255, 127, 127], [0, 0, 0], [168, 56, 0], [204, 204, 204], [178, 178, 178], [130, 130, 130]],
  ["dune", [255, 255, 115]],
  ["marsh", [0, 168, 132]],
  ["glass", [158, 187, 215]],
].flatMap(([use, ...colors]) => colors.map((color) => ({ use, color })));
const useCache = new Map();
function useOf(r, g, b) {
  const key = (r << 16) | (g << 8) | b;
  let use = useCache.get(key);
  if (use === undefined) {
    let best = 40 ** 2;
    use = null;
    for (const { use: name, color } of USES) {
      const distance = (r - color[0]) ** 2 + (g - color[1]) ** 2 + (b - color[2]) ** 2;
      if (distance < best) [use, best] = [name, distance];
    }
    useCache.set(key, use);
  }
  return use;
}

const TILE = 100_000;
const service = "https://service.pdok.nl/cbs/bestandbodemgebruik/2017/wms/v1_0";
for (let k = 0; k * TILE < KM_W * 1000; k++) {
  for (let l = 0; l * TILE < KM_H * 1000; l++) {
    const west = meta.xMin + k * TILE;
    const north = meta.yMax - l * TILE;
    const png = PNG.sync.read(await cached(`land-use-${k}-${l}.png`, `${service}?service=WMS&version=1.3.0`
      + "&request=GetMap&layers=bestandbodemgebruik_2017_categorie&styles=&crs=EPSG:28992"
      + `&bbox=${west},${north - TILE},${west + TILE},${north}&width=4000&height=4000&format=image/png&transparent=true`));
    const metres = TILE / png.width;
    for (let y = 2; y < png.height; y += 4) {
      for (let x = 2; x < png.width; x += 4) {
        const i = (y * png.width + x) * 4;
        if (png.data[i + 3] < 128) continue;
        const use = useOf(png.data[i], png.data[i + 1], png.data[i + 2]);
        if (!use) continue;
        const hex = tally[hexAt(...worldOf(west + (x + 0.5) * metres, north - (y + 0.5) * metres))];
        if (hex) hex.use[use]++;
      }
    }
  }
}

// ------------------------------------------------------------ municipalities --
const boundaries = JSON.parse(await cached("municipalities-2025.json",
  "https://api.pdok.nl/cbs/wijken-en-buurten-2025/ogc/v1/collections/gemeenten/items?f=json&limit=1000"
  + "&crs=http://www.opengis.net/def/crs/EPSG/0/28992"));
if (boundaries.links?.some(({ rel }) => rel === "next")) throw new Error("CBS municipality download is incomplete");

async function keyFigures(table, columns) {
  const select = ["WijkenEnBuurten", ...Object.values(columns)].join(",");
  const rows = new Map();
  let url = `https://opendata.cbs.nl/ODataApi/odata/${table}/TypedDataSet?$format=json`
    + `&$filter=startswith(WijkenEnBuurten,'GM')&$select=${select}`;
  for (let page = 0; url; page++) {
    const data = JSON.parse(await cached(`figures-${table}-${page}.json`, url));
    for (const row of data.value) {
      rows.set(row.WijkenEnBuurten.trim(), Object.fromEntries(Object.entries(columns).map(([name, key]) => [name, row[key]])));
    }
    url = data["odata.nextLink"];
  }
  return rows;
}
const figures2024 = await keyFigures("85984NED", {
  home: "GemiddeldeWOZWaardeVanWoningen_39", farms: "ALandbouwBosbouwEnVisserij_96", industry: "BFNijverheidEnEnergie_97",
  culture: "RUCultuurRecreatieOverigeDiensten_103", businesses: "BedrijfsvestigingenTotaal_95",
  students: "StudentenWo_66", college: "StudentenHbo_65",
});
const figures2023 = await keyFigures("85618NED", {
  income: "GemiddeldInkomenPerInwoner_81", graduates: "HboWo_72", people: "AantalInwoners_5",
});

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
const municipalities = boundaries.features.filter(({ properties }) =>
  properties.water === "NEE" && properties.aantal_inwoners > 0 && properties.oppervlakte_land_in_ha > 0)
  .map(({ geometry, properties: row }) => ({
    code: row.gemeentecode,
    name: cityNames[row.gemeentecode] ?? row.gemeentenaam,
    people: row.aantal_inwoners,
    land: row.oppervlakte_land_in_ha / 100,
    parts: (geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates).map((polygon) => {
      const rings = polygon.map((ring) => ring.map(([x, y]) => worldOf(x, y)));
      const box = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of rings[0]) {
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y);
        box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
      }
      return { rings, box };
    }),
  }))
  .sort((a, b) => a.name.localeCompare(b.name, "nl"));
if (municipalities.length !== 342) throw new Error(`Expected 342 municipalities, found ${municipalities.length}`);

const parts = municipalities.flatMap((city, index) => city.parts.map((part) => ({ ...part, index })));
function municipalityAt(x, y) {
  for (const { box, rings, index } of parts) {
    if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
    if (insideRing(x, y, rings[0]) && !rings.slice(1).some((ring) => insideRing(x, y, ring))) return index;
  }
  return -1;
}

// ------------------------------------------------------------------- hexes --
// Terrain codes: s sea, w inland water, x abroad, a farmland, f forest, d dunes and heath, m marsh,
// g greenhouses, u town, c city.
const LAND = "afdmguc";
const terrain = [];
const height = [];
const people = [];
const owner = [];
const province = [];
const samples = [[0, 0], ...Array.from({ length: 6 }, (_, i) => {
  const angle = i * Math.PI / 3;
  return [Math.cos(angle) * RADIUS * 0.55, Math.sin(angle) * RADIUS * 0.55];
})];
for (let h = 0; h < COUNT; h++) {
  const hex = tally[h];
  const total = hex.sea + hex.abroad + hex.dry + hex.inland;
  const dutch = hex.dry + hex.inland;
  let code = "s";
  let town = -1;
  if (total && hex.abroad > total / 2) code = "x";
  else if (total && dutch >= total * 0.4) {
    const use = hex.use;
    const seen = use.built + use.farm + use.forest + use.dune + use.marsh + use.glass + use.water;
    // The land-use map also paints the sea, so it only decides for hexes away from the coast.
    const wet = Math.max(hex.inland / dutch, seen && !hex.sea ? use.water / seen : 0);
    if (wet >= 0.5) code = "w";
    else {
      const residents = hex.people / (dutch * 0.25);
      const scores = { a: use.farm, f: use.forest * 1.15, d: use.dune * 1.2, m: use.marsh * 1.2, g: use.glass * 1.6, u: use.built * 1.5 };
      code = seen ? Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0] : "a";
      if (residents >= 3500) code = "c";
      else if (residents >= 1500 && code !== "f") code = "u";
    }
    const votes = new Map();
    for (const [dx, dy] of samples) {
      const index = municipalityAt(centreX(h) + dx, centreY(h) + dy);
      if (index >= 0) votes.set(index, (votes.get(index) ?? 0) + (dx || dy ? 1 : 1.5));
    }
    town = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1;
    if (code !== "w" && town < 0) code = hex.sea > dutch ? "s" : "w";
  }
  const land = LAND.includes(code);
  terrain.push(code);
  height.push(land && hex.dry ? Math.round(hex.height / hex.dry) : 0);
  people.push(land ? Math.round(hex.people) : 0);
  owner.push(land ? town : -1);
  let top = 0;
  for (let p = 1; p < 13; p++) if (hex.provinces[p] > hex.provinces[top]) top = p;
  province.push(code === "x" || code === "s" ? 0 : hex.provinces[top] ? top : 0);
}

// ------------------------------------------------------- cities and totals --
const number = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
const hexless = [];
const cities = municipalities.map(({ parts: _parts, ...city }, index) => {
  const own = [];
  for (let h = 0; h < COUNT; h++) if (owner[h] === index) own.push(h);
  // The capital hex is where most residents live; a municipality too small to own a hex takes its nearest.
  let capital = own.sort((a, b) => people[b] - people[a])[0];
  if (capital === undefined) {
    const { box } = municipalities[index].parts[0];
    capital = hexAt((box[0] + box[2]) / 2, (box[1] + box[3]) / 2);
    hexless.push(city.name);
  }
  const votes = new Uint16Array(13);
  for (const h of own.length ? own : [capital]) votes[province[h]]++;
  let home = 1;
  for (let p = 1; p < 13; p++) if (votes[p] > votes[home]) home = p;
  const now = figures2024.get(city.code) ?? {};
  const before = figures2023.get(city.code) ?? {};
  const income = number(before.income);
  return {
    ...city,
    province: home - 1,
    hex: capital,
    density: Math.round(city.people / city.land),
    home: number(now.home),
    income,
    farms: number(now.farms),
    industry: number(now.industry),
    culture: number(now.culture),
    businesses: number(now.businesses),
    graduates: number(before.graduates),
    students: (number(now.students) ?? 0) + (number(now.college) ?? 0),
    // Total income in millions of euros: average income per resident times the residents of that year.
    wealth: income !== null && number(before.people) !== null ? Math.round(income * before.people / 1000) : null,
  };
});

const sum = (rows, key) => rows.reduce((total, row) => total + (row[key] ?? 0), 0);
const totals = (rows) => ({
  people: sum(rows, "people"), land: Math.round(sum(rows, "land")), farms: sum(rows, "farms"),
  industry: sum(rows, "industry"), culture: sum(rows, "culture"), graduates: sum(rows, "graduates"),
  wealth: sum(rows, "wealth"), businesses: sum(rows, "businesses"),
});
const provinces = meta.provinces.map(({ name, x, y }, index) => ({
  name, at: worldOf(x, y).map((value) => Math.round(value * 10) / 10),
  ...totals(cities.filter((city) => city.province === index)),
}));

// Well-known places, drawn as markers. Coordinates are WGS84.
const landmarks = [
  ["Afsluitdijk", "The 32 km dam that turned the Zuiderzee into a lake in 1932.", 53.005, 5.17],
  ["Oosterscheldekering", "Storm surge barrier, the largest of the Delta Works.", 51.63, 3.70],
  ["Maeslantkering", "Two floating gates that can close the waterway to Rotterdam.", 51.955, 4.164],
  ["Kinderdijk", "Nineteen windmills that have drained the polder since 1740.", 51.883, 4.637],
  ["Keukenhof", "Seven million flower bulbs, open eight weeks each spring.", 52.271, 4.546],
  ["Schiphol", "The national airport, on a drained lake bed 4 m below sea level.", 52.31, 4.764],
  ["Port of Rotterdam", "Europe's largest seaport, stretching 40 km to the sea.", 51.95, 4.05],
  ["Zaanse Schans", "Working windmills and wooden houses on the river Zaan.", 52.474, 4.817],
  ["Giethoorn", "A village of canals and footbridges, with almost no roads.", 52.74, 6.08],
  ["De Hoge Veluwe", "National park of heath, drift sand and forest.", 52.08, 5.83],
  ["Vaalserberg", "The highest point of the mainland, 322 m, where three countries meet.", 50.755, 6.021],
  ["Zuidplaspolder", "The lowest land in the country, almost 7 m below sea level.", 51.985, 4.641],
  ["Texel", "The largest Wadden island, known for its sheep and beaches.", 53.06, 4.8],
  ["Brainport Eindhoven", "The chip-machine and design region around ASML and Philips.", 51.41, 5.42],
  ["Binnenhof", "Seat of the Dutch parliament in The Hague since 1446.", 52.0796, 4.3131],
  ["Markermeer", "The lake left when the planned Markerwaard polder was never drained.", 52.55, 5.25],
].map(([name, note, lat, lon]) => ({ name, note, hex: hexAt(...worldOf(...toRD(lat, lon))) }));
// A drive area sits on the nearest hex that belongs to a municipality.
function ownedHexNear(hex) {
  let best = hex;
  let bestDistance = Infinity;
  for (let h = 0; h < COUNT; h++) {
    if (owner[h] < 0) continue;
    const distance = (centreX(h) - centreX(hex)) ** 2 + (centreY(h) - centreY(hex)) ** 2;
    if (distance < bestDistance) [best, bestDistance] = [h, distance];
  }
  return best;
}
const routes = areas.map((area) => ({
  id: area.id, name: area.name, hex: ownedHexNear(hexAt(...worldOf(...toRD(...area.center)))),
}));
for (const { name, hex } of [...landmarks, ...routes]) {
  if (hex < 0) throw new Error(`${name} is off the map`);
}

const nation = { ...totals(cities), belowSea: Math.round(lowCells / dryCells * 1000) / 10 };
const vintage = { people: 2025, businesses: 2024, home: 2024, income: 2023, landUse: 2017 };
await fs.writeFile(path.join(ROOT, "public/data/atlas.json"), JSON.stringify({
  radius: RADIUS, cols: COLS, rows: ROWS,
  terrain: terrain.join(""), height, people, owner, province,
  cities, provinces, landmarks, routes,
}));
await fs.writeFile(path.join(ROOT, "src/data/atlas-meta.json"),
  `${JSON.stringify({ nation, vintage, cities: cities.length, hexes: terrain.filter((code) => LAND.includes(code)).length }, null, 2)}\n`);

const census = {};
for (const code of terrain) census[code] = (census[code] ?? 0) + 1;
console.log(`Atlas: ${COLS} x ${ROWS} hexes`, census);
console.log(`  ${cities.length} municipalities; without a hex of their own: ${hexless.join(", ") || "none"}`);
console.log("  nation", nation);
console.log(`  landmarks: ${landmarks.map(({ name, hex }) => `${name} → ${cities[owner[hex]]?.name ?? terrain[hex]}`).join(", ")}`);
console.log(`  routes: ${routes.map(({ name, hex }) => `${name} → ${cities[owner[hex]]?.name ?? terrain[hex]}`).join(", ")}`);
console.log(`  missing figures: ${cities.filter((city) => city.home === null || city.income === null).map(({ name }) => name).join(", ") || "none"}`);

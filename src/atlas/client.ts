import grid from "../data/grid-meta.json";
import { terrainTile } from "./terrain";
import { feedback } from "../scripts/feedback";
import { meta, LENSES, PROVINCE_COLORS, TERRAIN, YIELDS, routePath, type City, type Lens, type World } from "./data";

type Point = { x: number; y: number };
type Box = { x: number; y: number; w: number; h: number };

const LAND = "afdmguc";
const SQRT3 = Math.sqrt(3);
/** Pixels per kilometre of the pre-drawn map. Closer than this the hexes are drawn one by one. */
const CACHE_SCALE = 6;
const num = new Intl.NumberFormat("en");
const short = new Intl.NumberFormat("en", { notation: "compact", maximumSignificantDigits: 3 }).format;
const money = (millions: number) => millions >= 1000 ? `€${(millions / 1000).toFixed(1)}B` : `€${Math.round(millions)}M`;
const aliases: Record<string, string> = {
  "the hague": "den haag", "'s-gravenhage": "den haag", scheveningen: "den haag", "amsterdam oost": "amsterdam",
};
const searchKey = (value: string) =>
  value.trim().toLocaleLowerCase("nl").normalize("NFD").replace(/\p{Diacritic}/gu, "");

export async function startAtlas(root: HTMLElement): Promise<void> {
  const status = root.querySelector<HTMLElement>("[data-status]")!;
  try {
    const response = await fetch("/data/atlas.json");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    run(root, await response.json() as World, status);
  } catch {
    status.textContent = "The map could not load. Reload to try again.";
  }
}

function run(root: HTMLElement, world: World, status: HTMLElement): void {
  const query = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const pulse = feedback(root);
  const canvas = query<HTMLCanvasElement>("[data-atlas-map]");
  const ctx = canvas.getContext("2d", { alpha: false })!;
  const { radius, cols, rows, terrain, owner, cities } = world;
  const count = cols * rows;
  const stepX = SQRT3 * radius;
  const stepY = 1.5 * radius;
  const cx = new Float32Array(count);
  const cy = new Float32Array(count);
  for (let h = 0; h < count; h++) {
    const row = Math.floor(h / cols);
    cx[h] = ((h % cols) + (row & 1) / 2) * stepX;
    cy[h] = row * stepY;
  }
  const corners = Array.from({ length: 7 }, (_, index) => {
    const angle = (index * 60 - 30) * Math.PI / 180;
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });
  const isLand = (h: number) => LAND.includes(terrain[h]);
  const isWater = (h: number) => terrain[h] === "s" || terrain[h] === "w";
  /** Neighbour across edge 0-5: east, south-east, south-west, west, north-west, north-east. */
  function neighbour(h: number, edge: number): number {
    const row = Math.floor(h / cols);
    const col = h % cols;
    const odd = row & 1;
    const [dc, dr] = [[1, 0], [odd, 1], [odd - 1, 1], [-1, 0], [odd - 1, -1], [odd, -1]][edge];
    const c = col + dc;
    const r = row + dr;
    return c < 0 || c >= cols || r < 0 || r >= rows ? -1 : r * cols + c;
  }
  function hexAt(x: number, y: number): number {
    const guess = Math.round(y / stepY);
    let best = -1;
    let bestDistance = Infinity;
    for (let row = guess - 1; row <= guess + 1; row++) {
      if (row < 0 || row >= rows) continue;
      const col = Math.round(x / stepX - (row & 1) / 2);
      if (col < 0 || col >= cols) continue;
      const h = row * cols + col;
      const distance = (x - cx[h]) ** 2 + (y - cy[h]) ** 2;
      if (distance < bestDistance) [best, bestDistance] = [h, distance];
    }
    return best;
  }

  // ---- what never changes: coast distance, borders, the bounds of the country
  const depth = new Uint8Array(count).fill(9);
  let ring: number[] = [];
  for (let h = 0; h < count; h++) if (!isWater(h)) { depth[h] = 0; ring.push(h); }
  for (let step = 1; step <= 5 && ring.length; step++) {
    const next: number[] = [];
    for (const h of ring) for (let e = 0; e < 6; e++) {
      const n = neighbour(h, e);
      if (n >= 0 && depth[n] > step) { depth[n] = step; next.push(n); }
    }
    ring = next;
  }
  const provinceOf = (h: number) => owner[h] >= 0 ? cities[owner[h]].province + 1 : world.province[h];
  const coast: number[] = [];
  const frontier: number[] = [];
  const provinceLines: number[] = [];
  const townLines: number[] = [];
  const bounds = { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity };
  for (let h = 0; h < count; h++) {
    if (isLand(h)) {
      bounds.west = Math.min(bounds.west, cx[h]); bounds.east = Math.max(bounds.east, cx[h]);
      bounds.north = Math.min(bounds.north, cy[h]); bounds.south = Math.max(bounds.south, cy[h]);
    }
    for (let e = 0; e < 3; e++) {
      const n = neighbour(h, e);
      if (n < 0) continue;
      const list = isWater(h) !== isWater(n) ? coast
        : (isLand(h) && terrain[n] === "x") || (isLand(n) && terrain[h] === "x") ? frontier
          : !isLand(h) || !isLand(n) || owner[h] === owner[n] ? null
            : provinceOf(h) !== provinceOf(n) ? provinceLines : townLines;
      list?.push(cx[h] + corners[e].x, cy[h] + corners[e].y, cx[h] + corners[e + 1].x, cy[h] + corners[e + 1].y);
    }
  }
  const middle = { x: (bounds.west + bounds.east) / 2, y: (bounds.north + bounds.south) / 2 };
  const span = { x: bounds.east - bounds.west + 4 * radius, y: bounds.south - bounds.north + 4 * radius };

  // ---- state
  const params = new URLSearchParams(location.search);
  const requested = params.get("lens") ?? "";
  let lens: Lens = Object.hasOwn(LENSES, requested) ? requested : "terrain";
  let selected: City | null = cities.find(({ code }) => code === params.get("municipality")) ?? null;
  let outline: number[] = [];
  let width = 1;
  let height = 1;
  let pixelRatio = 1;
  let fit = 1;
  let zoom = 1;
  let camera = { ...middle };
  /** Screen space the bars take at the top and bottom of the map. */
  let inset = { top: 0, bottom: 0 };
  const home = () => ({ x: middle.x, y: middle.y - (inset.top - inset.bottom) / 2 / fit });
  let pending = 0;
  let hexColors: string[] = [];
  let banners: (Box & { city: City })[] = [];
  let hovered = -1;
  const cache = document.createElement("canvas");
  const cacheCtx = cache.getContext("2d", { alpha: false })!;
  cache.width = Math.ceil((cols * stepX + 2 * radius) * CACHE_SCALE);
  cache.height = Math.ceil((rows * stepY + 2 * radius) * CACHE_SCALE);
  const sortedCities = [...cities].sort((a, b) => b.people - a.people);
  const rank = new Map(sortedCities.map((city, index) => [city, index]));
  const markers = [
    ...world.routes.map((route) => ({ ...route, kind: "route" as const, note: "" })),
    ...world.landmarks.map((landmark) => ({ ...landmark, kind: "landmark" as const, id: "" })),
  ];

  const scale = () => fit * zoom;
  const project = (x: number, y: number) => ({
    x: (x - camera.x) * scale() + width / 2,
    y: (y - camera.y) * scale() + height / 2,
  });
  const unproject = (point: Point) => ({
    x: camera.x + (point.x - width / 2) / scale(),
    y: camera.y + (point.y - height / 2) / scale(),
  });

  // ---- colours
  function jitter(h: number): number {
    const hash = Math.sin(h * 12.9898 + 78.233) * 43758.5453;
    return hash - Math.floor(hash) - 0.5;
  }
  function terrainColor(h: number): string {
    const code = terrain[h];
    let [r, g, b] = TERRAIN[code].color;
    let light = 1 + jitter(h) * (code === "s" ? 0.04 : 0.08);
    if (isLand(h)) {
      // North-west hillshade from measured elevation, exaggerated for the lowlands.
      const nw = neighbour(h, 4), se = neighbour(h, 1);
      if (nw >= 0 && se >= 0 && isLand(nw) && isLand(se)) {
        light *= 1 + .21 * Math.tanh((world.height[se] - world.height[nw]) / 125);
      }
    }
    if (code === "s") {
      const shallows = Math.max(0, 1 - (depth[h] - 1) / 5);
      g += 65 * shallows;
      b += 49 * shallows;
    }
    else if (code === "a") {
      // Polders below sea level are a wetter green; higher sandy ground is drier.
      const metres = world.height[h] / 10;
      if (metres < 0) { r -= 10; b += 12; } else if (metres > 12) { r += Math.min(46, metres * 1.2); g -= 4; b -= 8; }
    }
    return `rgb(${Math.round(r * light)},${Math.round(g * light)},${Math.round(b * light)})`;
  }
  function lensValue(h: number): number | null {
    if (!isLand(h)) return null;
    const city = owner[h] >= 0 ? cities[owner[h]] : null;
    if (lens === "height") return world.height[h] / 10;
    if (lens === "people") return world.people[h] / (1.5 * SQRT3 * radius * radius);
    if (lens === "home") return city?.home ?? null;
    if (lens === "income") return city?.income ?? null;
    return null;
  }
  function recolor(): void {
    const scaleOf = LENSES[lens];
    hexColors = Array.from({ length: count }, (_, h) => {
      if (lens === "provinces") return isLand(h) ? PROVINCE_COLORS[provinceOf(h) - 1] : backdrop();
      if (!scaleOf) return terrainColor(h);
      if (isWater(h)) return terrain[h] === "s" ? "#10202e" : "#16303f";
      const value = lensValue(h);
      if (value === null) return terrain[h] === "x" ? "#1c2428" : "#33404a";
      const band = scaleOf.breaks.findIndex((limit) => value < limit);
      return scaleOf.colors[band < 0 ? scaleOf.breaks.length : band];
    });
    paintCache();
  }

  // ---- drawing
  function hexPath(target: CanvasRenderingContext2D, h: number, grow: number): void {
    target.moveTo(cx[h] + corners[0].x * grow, cy[h] + corners[0].y * grow);
    for (let i = 1; i < 6; i++) target.lineTo(cx[h] + corners[i].x * grow, cy[h] + corners[i].y * grow);
    target.closePath();
  }
  const paths = new WeakMap<number[], Path2D>();
  function strokeLines(target: CanvasRenderingContext2D, lines: number[], style: string, lineWidth: number, dash: number[] = []): void {
    let path = paths.get(lines);
    if (!path) {
      path = new Path2D();
      for (let i = 0; i < lines.length; i += 4) {
        path.moveTo(lines[i], lines[i + 1]);
        path.lineTo(lines[i + 2], lines[i + 3]);
      }
      paths.set(lines, path);
    }
    target.strokeStyle = style;
    target.lineWidth = lineWidth;
    target.setLineDash(dash);
    target.stroke(path);
    target.setLineDash([]);
  }
  /** Draws hexes and borders in world units. `px` is the size of one screen pixel in kilometres. */
  function paintWorld(target: CanvasRenderingContext2D, px: number, from: Point, to: Point, detail: boolean): void {
    const firstRow = Math.max(0, Math.floor(from.y / stepY) - 1);
    const lastRow = Math.min(rows - 1, Math.ceil(to.y / stepY) + 1);
    const firstCol = Math.max(0, Math.floor(from.x / stepX) - 1);
    const lastCol = Math.min(cols - 1, Math.ceil(to.x / stepX) + 1);
    target.lineJoin = "round";
    for (let row = firstRow; row <= lastRow; row++) {
      for (let col = firstCol; col <= lastCol; col++) {
        const h = row * cols + col;
        target.beginPath();
        hexPath(target, h, 1.02);
        target.fillStyle = hexColors[h];
        target.fill();
      }
    }
    // A faint grid, then what stands on the land once the hexes are large enough to show it.
    target.beginPath();
    for (let row = firstRow; row <= lastRow; row++) {
      for (let col = firstCol; col <= lastCol; col++) hexPath(target, row * cols + col, 1);
    }
    target.strokeStyle = "rgba(8,18,24,.13)";
    target.lineWidth = px;
    target.stroke();
    if (detail && lens === "terrain") {
      for (let row = firstRow; row <= lastRow; row++) {
        for (let col = firstCol; col <= lastCol; col++) paintDetail(target, row * cols + col);
      }
    }
    const tint = lens === "terrain";
    if (lens !== "provinces") strokeLines(target, townLines, tint ? "rgba(20,32,24,.22)" : "rgba(8,16,22,.3)", px);
    strokeLines(target, coast, tint ? "rgba(246,232,180,.5)" : "rgba(150,190,210,.35)", px * 1.4);
    strokeLines(target, frontier, tint ? "rgba(30,22,16,.75)" : "rgba(220,230,235,.5)", px * 1.8);
    if (lens === "provinces") strokeLines(target, provinceLines, "#182635", px * 2.8);
    else strokeLines(target, provinceLines, tint ? "rgba(44,26,18,.8)" : "rgba(235,240,240,.6)", px * 1.6, [px * 5, px * 3.5]);
  }
  function paintDetail(target: CanvasRenderingContext2D, h: number): void {
    const code = terrain[h];
    if (code === "x") return;
    const sprite = terrainTile(code, Math.floor((jitter(h) + 0.5) * 3));
    target.drawImage(sprite, cx[h] - radius, cy[h] - radius, 2 * radius, 2 * radius);
  }
  const backdrop = () => lens === "terrain" ? "#0f2233" : "#0c1822";
  /** Lets the edge of the data dissolve into the backdrop instead of ending in a straight line. */
  function fadeEdges(target: CanvasRenderingContext2D): void {
    const east = (cols - 0.5) * stepX;
    const south = (rows - 1) * stepY;
    const reach = 22;
    const solid = backdrop();
    const clear = lens === "terrain" ? "rgba(15,34,51,0)" : "rgba(12,24,34,0)";
    for (const [x0, y0, x1, y1, w, h] of [
      [reach, 0, 0, 0, reach, south], [east - reach, 0, east, 0, reach, south],
      [0, reach, 0, 0, east, reach], [0, south - reach, 0, south, east, reach],
    ]) {
      const gradient = target.createLinearGradient(x0, y0, x1, y1);
      gradient.addColorStop(0, clear);
      gradient.addColorStop(0.85, solid);
      target.fillStyle = gradient;
      target.fillRect(Math.min(x0, x1) - (x0 === x1 ? 0 : 2), Math.min(y0, y1) - (y0 === y1 ? 0 : 2), w + 4, h + 4);
    }
  }
  function paintCache(): void {
    cacheCtx.setTransform(1, 0, 0, 1, 0, 0);
    cacheCtx.fillStyle = backdrop();
    cacheCtx.fillRect(0, 0, cache.width, cache.height);
    cacheCtx.setTransform(CACHE_SCALE, 0, 0, CACHE_SCALE, radius * CACHE_SCALE, radius * CACHE_SCALE);
    paintWorld(cacheCtx, 1 / CACHE_SCALE, { x: -radius, y: -radius }, { x: cols * stepX, y: rows * stepY }, false);
    fadeEdges(cacheCtx);
    paintMinimap();
    render();
  }

  function label(text: string, x: number, y: number, font: string, fill: string, strokeStyle: string, spacing = "0px"): void {
    ctx.font = font;
    ctx.letterSpacing = spacing;
    ctx.lineJoin = "round";
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = strokeStyle;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
    ctx.letterSpacing = "0px";
  }

  // Keep the text attached to its province on narrow screens. Draw the
  // leader back to the original anchor when the name has to move.
  const regionLabels: (Box & { index: number })[] = [];
  function drawRegions() {
    const size = Math.min(19, Math.max(12, scale() * 7.5));
    const font = `700 ${size}px "Overpass Variable", sans-serif`;
    const h = size + 8;
    // In landscape, move labels into the margins instead of stacking
    // them on a narrow strip of land. Keep each side in north-south order.
    const columns = width > 480 && height - inset.top - inset.bottom < 325 && zoom <= 1.1;
    const west = [1, 7, 6, 8, 10, 9];
    const east = [0, 2, 4, 3, 5, 11];
    for (const [index, province] of world.provinces.entries()) {
      const anchor = project(...province.at);
      if (anchor.x < 0 || anchor.x > width || anchor.y < inset.top || anchor.y > height - inset.bottom) continue;
      ctx.font = font;
      const w = Math.ceil(ctx.measureText(province.name).width) + 10;
      let box: Box | undefined;
      if (columns) {
        const left = west.includes(index);
        const row = (left ? west : east).indexOf(index);
        const y = inset.top + (row + .5) * (height - inset.top - inset.bottom) / 6;
        const margin = span.x * scale() / 2 + 12;
        box = { x: width / 2 + (left ? -margin - w : margin), y: y - h / 2, w, h };
      }
      for (const dy of [0, -1, 1, -2, 2, -3, 3]) {
        if (box) break;
        const y = anchor.y + dy * (h + 2) - h / 2;
        if (y < inset.top || y + h > height - inset.bottom) continue;
        const x = Math.max(5, Math.min(width - w - 5, anchor.x - w / 2));
        if (regionLabels.some(b => x < b.x + b.w + 3 && x + w + 3 > b.x && y < b.y + b.h + 1 && y + h + 1 > b.y)) continue;
        box = { x, y, w, h };
        break;
      }
      if (!box) continue;
      regionLabels.push({ ...box, index });
      const { x, y } = box;
      if (columns || Math.abs(y + h / 2 - anchor.y) > h / 2) {
        ctx.beginPath();
        ctx.moveTo(anchor.x, anchor.y);
        ctx.lineTo(x + w / 2, y + h / 2);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = columns ? "#fcf4da" : "#132736";
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(anchor.x, anchor.y, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = "#132736";
        ctx.fill();
      }
      ctx.fillStyle = "rgba(10,25,36,.87)";
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 5);
      ctx.fill();
      ctx.fillStyle = "#fff8e4";
      ctx.fillText(province.name, x + w / 2, y + h / 2 + 1);
    }
  }

  function draw(): void {
    pending = 0;
    const s = scale();
    const from = unproject({ x: 0, y: 0 });
    const to = unproject({ x: width, y: height });
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.fillStyle = backdrop();
    ctx.fillRect(0, 0, width, height);
    const sharp = s * pixelRatio > CACHE_SCALE * 1.3;
    if (sharp) {
      ctx.setTransform(pixelRatio * s, 0, 0, pixelRatio * s, pixelRatio * (width / 2 - camera.x * s), pixelRatio * (height / 2 - camera.y * s));
      paintWorld(ctx, 1 / s, from, to, s * radius > 11);
      fadeEdges(ctx);
    } else {
      const origin = project(-radius, -radius);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(cache, origin.x, origin.y, cache.width / CACHE_SCALE * s, cache.height / CACHE_SCALE * s);
    }
    if (outline.length) {
      ctx.setTransform(pixelRatio * s, 0, 0, pixelRatio * s, pixelRatio * (width / 2 - camera.x * s), pixelRatio * (height / 2 - camera.y * s));
      ctx.lineCap = "round";
      strokeLines(ctx, outline, "rgba(20,14,6,.7)", 5 / s);
      strokeLines(ctx, outline, "#ffe9a3", 2.4 / s);
    }
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    regionLabels.length = 0;
    if (lens === "provinces") {
      banners = [];
      drawRegions();
      paintMinimapView();
      if (width > 1 && height > 1) status.hidden = true;
      return;
    }
    // Province names fade out as the cities take over.
    const fade = Math.max(0, Math.min(1, (3.4 - zoom) / 1.4));
    const placed: Box[] = [];
    if (fade > 0) {
      const size = Math.max(10, Math.min(24, 6.5 * s));
      for (const province of world.provinces) {
        const at = project(province.at[0], province.at[1]);
        if (at.y < inset.top + size || at.y > height - inset.bottom - size) continue;
        const name = province.name.toUpperCase();
        const half = name.length * size * 0.47;
        if (at.x < half || at.x + half > width) continue;
        if (placed.some((other) => Math.abs(other.y - at.y) < size * 1.1 && Math.abs(other.x - at.x) < half + other.w)) continue;
        placed.push({ x: at.x, y: at.y, w: half, h: size });
        label(name, at.x, at.y, `600 ${size}px Georgia, "Times New Roman", serif`,
          `rgba(250,240,210,${0.84 * fade})`, `rgba(18,26,22,${0.78 * fade})`, `${size * 0.25}px`);
      }
    }

    for (const marker of markers) {
      const at = project(cx[marker.hex], cy[marker.hex]);
      if (at.x < -20 || at.x > width + 20 || at.y < -20 || at.y > height + 20) continue;
      const route = marker.kind === "route";
      if (!route && zoom < 1.5) continue;
      const size = route ? 7.5 : 5.5;
      ctx.beginPath();
      if (route) ctx.arc(at.x, at.y, size, 0, Math.PI * 2);
      else { ctx.moveTo(at.x, at.y - size); ctx.lineTo(at.x + size, at.y); ctx.lineTo(at.x, at.y + size); ctx.lineTo(at.x - size, at.y); ctx.closePath(); }
      ctx.fillStyle = route ? "#93e6cc" : "#f4d47a";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#13202a";
      ctx.stroke();
      if (route) {
        ctx.beginPath();
        ctx.moveTo(at.x - 2.4, at.y - 3.6); ctx.lineTo(at.x + 3.8, at.y); ctx.lineTo(at.x - 2.4, at.y + 3.6);
        ctx.fillStyle = "#13202a";
        ctx.fill();
      }
    }

    // City banners, largest first; smaller places appear as there is room for them.
    banners = [];
    const phone = width < 560;
    const limit = Math.round((phone ? 7 : 20) * zoom ** 1.7);
    const fontSize = phone ? 11 : 12;
    const tall = fontSize + 9;
    ctx.textBaseline = "middle";
    const queue = selected ? [selected, ...sortedCities.filter((city) => city !== selected)] : sortedCities;
    for (const city of queue) {
      const active = city === selected;
      if (!active && rank.get(city)! >= limit) break;
      const at = project(cx[city.hex], cy[city.hex]);
      // Nothing is drawn behind the bars at the top.
      if (at.x < -60 || at.x > width + 60 || at.y < inset.top + tall + 12 || at.y > height - inset.bottom + 4) continue;
      ctx.font = `700 ${fontSize - 1}px "Overpass Variable", sans-serif`;
      const chip = short(city.people);
      const chipWidth = ctx.measureText(chip).width + 12;
      ctx.font = `small-caps 700 ${fontSize + 1}px Georgia, "Times New Roman", serif`;
      const nameWidth = ctx.measureText(city.name).width + 16;
      const box = { x: at.x - (chipWidth + nameWidth) / 2, y: at.y - tall - 9, w: chipWidth + nameWidth, h: tall };
      if (!active && (box.x < 3 || box.x + box.w > width - 3)) continue;
      if (!active && placed.some(p => box.x < p.x + p.w && box.x + box.w > p.x - p.w
        && box.y < p.y + p.h && box.y + box.h > p.y - p.h)) continue;
      if (!active && banners.some((other) => box.x < other.x + other.w + 4 && other.x < box.x + box.w + 4
        && box.y < other.y + other.h + 3 && other.y < box.y + box.h + 3)) continue;
      banners.push({ ...box, city });
      ctx.beginPath();
      ctx.arc(at.x, at.y, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = active ? "#ffe9a3" : "#f6edd2";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#1a242a";
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(box.x, box.y, box.w, box.h, 5);
      ctx.fillStyle = "rgba(15,24,30,.9)";
      ctx.fill();
      ctx.lineWidth = active ? 2 : 1.2;
      ctx.strokeStyle = active ? "#ffe9a3" : "rgba(201,164,92,.85)";
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(box.x + 1.5, box.y + 1.5, chipWidth - 1, box.h - 3, [4, 0, 0, 4]);
      ctx.fillStyle = PROVINCE_COLORS[city.province];
      ctx.fill();
      ctx.textAlign = "center";
      ctx.font = `700 ${fontSize - 1}px "Overpass Variable", sans-serif`;
      ctx.fillStyle = "#101a20";
      ctx.fillText(chip, box.x + chipWidth / 2 + 0.5, box.y + box.h / 2 + 0.5);
      ctx.font = `small-caps 700 ${fontSize + 1}px Georgia, "Times New Roman", serif`;
      ctx.fillStyle = "#fbf4de";
      ctx.fillText(city.name, box.x + chipWidth + nameWidth / 2, box.y + box.h / 2);
    }
    if (zoom >= 3.4) {
      ctx.textAlign = "center";
      for (const marker of markers) {
        const at = project(cx[marker.hex], cy[marker.hex]);
        const route = marker.kind === "route";
        ctx.font = '600 11.5px "Overpass Variable", sans-serif';
        const half = ctx.measureText(marker.name).width / 2 + 4;
        const y = at.y + (route ? 19 : 17);
        if (at.x < -half || at.x > width + half || y < inset.top + 10 || y > height + 10) continue;
        if (banners.some((box) => at.x + half > box.x && at.x - half < box.x + box.w && y + 9 > box.y - 12 && y - 9 < box.y + box.h + 14)) continue;
        label(marker.name, at.x, y, ctx.font, route ? "#b9f3df" : "#fbe7ad", "rgba(12,20,26,.85)");
      }
    }
    paintMinimapView();
    if (!status.hidden && width > 1 && height > 1) status.hidden = true;
  }
  function render(): void {
    if (!pending) pending = requestAnimationFrame(draw);
  }

  // ---- minimap
  const minimap = query<HTMLCanvasElement>("[data-minimap]");
  const miniCtx = minimap.getContext("2d")!;
  const miniBase = document.createElement("canvas");
  const miniScale = () => minimap.width / (span.x + 16);
  const miniOrigin = () => ({ x: middle.x - minimap.width / 2 / miniScale(), y: middle.y - minimap.height / 2 / miniScale() });
  function paintMinimap(): void {
    minimap.width = 148 * 2;
    minimap.height = Math.round(148 * 2 * (span.y + 16) / (span.x + 16));
    miniBase.width = minimap.width;
    miniBase.height = minimap.height;
    const k = miniScale();
    const o = miniOrigin();
    miniBase.getContext("2d")!.drawImage(cache, (-radius - o.x) * k, (-radius - o.y) * k,
      cache.width / CACHE_SCALE * k, cache.height / CACHE_SCALE * k);
  }
  function paintMinimapView(): void {
    if (!minimap.offsetParent) return;
    const k = miniScale();
    const o = miniOrigin();
    const from = unproject({ x: 0, y: 0 });
    const to = unproject({ x: width, y: height });
    miniCtx.drawImage(miniBase, 0, 0);
    miniCtx.strokeStyle = "#fff3bd";
    miniCtx.lineWidth = 3;
    miniCtx.strokeRect((from.x - o.x) * k, (from.y - o.y) * k, (to.x - from.x) * k, (to.y - from.y) * k);
  }
  minimap.addEventListener("pointerdown", (event) => {
    const rect = minimap.getBoundingClientRect();
    const k = miniScale() * rect.width / minimap.width;
    const o = miniOrigin();
    setView({ x: o.x + (event.clientX - rect.left) / k, y: o.y + (event.clientY - rect.top) / k }, zoom);
  });

  // ---- camera
  let atHome = true;
  function setView(point: Point, nextZoom: number): void {
    atHome = false;
    camera = {
      x: Math.max(bounds.west - 20, Math.min(bounds.east + 20, point.x)),
      y: Math.max(bounds.north - 20, Math.min(bounds.south + 20, point.y)),
    };
    zoom = Math.max(0.8, Math.min(16, nextZoom));
    render();
  }
  function zoomAt(from: Point, to: Point, ratio: number): void {
    const worldPoint = unproject(from);
    const nextZoom = Math.max(0.8, Math.min(16, zoom * ratio));
    const factor = fit * nextZoom;
    setView({ x: worldPoint.x - (to.x - width / 2) / factor, y: worldPoint.y - (to.y - height / 2) / factor }, nextZoom);
  }
  /** Centres a hex in the part of the map the panel does not cover. */
  function flyTo(h: number, minZoom: number): void {
    const nextZoom = Math.max(zoom, minZoom);
    const rect = panel.getBoundingClientRect();
    const below = width <= 760 && height > 520;
    const right = panel.hidden || below ? width : rect.left;
    const bottom = !panel.hidden && below ? rect.top : height - inset.bottom;
    const x = (width - right) / 2;
    const y = (height - bottom - inset.top) / 2;
    setView({ x: cx[h] + x / (fit * nextZoom), y: cy[h] + y / (fit * nextZoom) }, nextZoom);
  }

  // ---- the panel
  const panel = query("[data-panel]");
  const drive = query<HTMLAnchorElement>("[data-panel-drive]");
  const yieldMax = Object.fromEntries(YIELDS.map(({ key }) => [key, Math.max(...cities.map((city) => city[key] ?? 0))]));
  const regionLink = query<HTMLAnchorElement>("[data-panel-region]");
  function regionAction(index: number) {
    regionLink.hidden = false;
    regionLink.textContent = `Explore ${world.provinces[index].name} in 3D →`;
    regionLink.href = `/map/?province=${grid.provinces[index].code}`;
  }
  function showRegion(index: number) {
    const province = world.provinces[index];
    closePanel();
    openPanel("Province", province.name,
      `${cities.filter(city => city.province === index).length} municipalities · ${num.format(province.people)} residents (${meta.vintage.people})`);
    query("[data-panel-city]").hidden = true;
    drive.hidden = true;
    regionAction(index);
  }
  function updateUrl(): void {
    const url = new URL(location.href);
    if (selected) url.searchParams.set("municipality", selected.code);
    else url.searchParams.delete("municipality");
    if (lens === "terrain") url.searchParams.delete("lens");
    else url.searchParams.set("lens", lens);
    history.replaceState(null, "", url);
  }
  function openPanel(kicker: string, name: string, lead: string): void {
    query("[data-panel-kicker]").textContent = kicker;
    query("[data-panel-name]").textContent = name;
    query("[data-panel-lead]").textContent = lead;
    regionLink.hidden = true;
    panel.hidden = false;
    panel.scrollTop = 0;
  }
  function showCity(city: City, fly = false): void {
    selected = city;
    outline = [];
    const index = cities.indexOf(city);
    for (let h = 0; h < count; h++) {
      if (owner[h] !== index) continue;
      for (let e = 0; e < 6; e++) {
        const n = neighbour(h, e);
        if (n >= 0 && owner[n] === index) continue;
        outline.push(cx[h] + corners[e].x, cy[h] + corners[e].y, cx[h] + corners[e + 1].x, cy[h] + corners[e + 1].y);
      }
    }
    openPanel(world.provinces[city.province].name, city.name,
      `${num.format(city.people)} people, ${num.format(city.density)} per km²`);
    query("[data-panel-city]").hidden = false;
    for (const { key } of YIELDS) {
      const row = query(`[data-yield="${key}"]`);
      const value = city[key];
      row.querySelector("[data-value]")!.textContent = value === null ? "–" : key === "wealth" ? money(value) : num.format(value);
      row.querySelector<HTMLElement>("[data-bar]")!.style.width = `${Math.sqrt((value ?? 0) / yieldMax[key]) * 100}%`;
    }
    query("[data-fact-home]").textContent = city.home === null ? "–" : `€${num.format(city.home * 1000)}`;
    query("[data-fact-income]").textContent = city.income === null ? "–" : `€${num.format(Math.round(city.income * 1000))}`;
    const route = world.routes.find(({ hex }) => owner[hex] === index);
    drive.hidden = !route;
    if (route) {
      drive.href = routePath(route.id);
      drive.textContent = `Drive ${route.name} in 3D →`;
    }
    regionAction(city.province);
    if (fly) flyTo(city.hex, 3);
    updateUrl();
    render();
  }
  function showLandmark(marker: typeof markers[number]): void {
    if (marker.kind === "route") {
      showCity(cities[owner[marker.hex]], true);
      return;
    }
    selected = null;
    outline = [];
    openPanel("Landmark", marker.name, marker.note);
    query("[data-panel-city]").hidden = true;
    drive.hidden = true;
    updateUrl();
    render();
  }
  function closePanel(): void {
    selected = null;
    outline = [];
    panel.hidden = true;
    updateUrl();
    render();
  }
  query("[data-panel-close]").addEventListener("click", closePanel);

  // ---- lenses
  const lensButtons = [...root.querySelectorAll<HTMLButtonElement>("[data-lens]")];
  const legend = query("[data-legend]");
  function showLens(next: Lens): void {
    lens = next;
    const scaleOf = LENSES[lens];
    legend.hidden = !scaleOf;
    if (scaleOf) {
      const { breaks, colors, format, unit } = scaleOf;
      query("[data-legend-title]").textContent = unit;
      query("[data-legend-scale]").replaceChildren(...colors.map((color, i) => {
        const item = document.createElement("li");
        item.style.setProperty("--swatch", color);
        item.textContent = i === 0 ? `<${format(breaks[0])}` : i === breaks.length ? `${format(breaks[i - 1])}+` : format(breaks[i - 1]);
        return item;
      }));
    }
    for (const button of lensButtons) button.setAttribute("aria-pressed", String(button.dataset.lens === lens));
    recolor();
  }
  for (const button of lensButtons) {
    button.addEventListener("click", () => {
      if (button.dataset.lens === lens) return;
      pulse("tap");
      if (lens === "provinces" || button.dataset.lens === "provinces") zoomButton("reset");
      showLens(button.dataset.lens as Lens);
      measure();
      updateUrl();
    });
  }

  // ---- pointing at the map
  const tip = query("[data-tip]");
  const pointers = new Map<number, Point>();
  let start: Point = { x: 0, y: 0 };
  let dragged = false;
  const pointer = ({ clientX, clientY }: MouseEvent) => {
    const rect = canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  };
  const bannerAt = (point: Point) => banners.findLast((box) =>
    point.x >= box.x && point.x <= box.x + box.w && point.y >= box.y && point.y <= box.y + box.h)?.city;
  const markerAt = (point: Point, reach: number) => markers.find((marker) => {
    if (lens === "provinces" || (marker.kind === "landmark" && zoom < 1.5)) return false;
    const at = project(cx[marker.hex], cy[marker.hex]);
    return Math.hypot(at.x - point.x, at.y - point.y) <= reach;
  });
  function regionAt(point: Point) {
    const label = regionLabels.find(b => point.x >= b.x && point.x <= b.x + b.w && point.y >= b.y && point.y <= b.y + b.h);
    if (label) return label.index;
    const worldPoint = unproject(point);
    const h = hexAt(worldPoint.x, worldPoint.y);
    return h >= 0 && isLand(h) ? provinceOf(h) - 1 : -1;
  }
  function pick(point: Point, touch: boolean): void {
    if (lens === "provinces") {
      const index = regionAt(point);
      if (index < 0) return closePanel();
      if (touch) pulse("select");
      return showRegion(index);
    }
    const banner = bannerAt(point);
    if (banner) { if (touch) pulse("select"); return showCity(banner); }
    const marker = markerAt(point, touch ? 18 : 10);
    if (marker) { if (touch) pulse("select"); return showLandmark(marker); }
    const worldPoint = unproject(point);
    const h = hexAt(worldPoint.x, worldPoint.y);
    if (h >= 0 && owner[h] >= 0) {
      if (touch) pulse("select");
      showCity(cities[owner[h]]);
    }
    else closePanel();
  }
  function describe(point: Point): string {
    if (lens === "provinces") return world.provinces[regionAt(point)]?.name ?? "";
    const marker = markerAt(point, 10);
    if (marker) return marker.kind === "route" ? `${marker.name} · drive it in 3D` : marker.name;
    const worldPoint = unproject(point);
    const h = hexAt(worldPoint.x, worldPoint.y);
    if (h < 0 || !isLand(h)) return "";
    const parts = [owner[h] >= 0 ? cities[owner[h]].name : "", TERRAIN[terrain[h]].name];
    const metres = world.height[h] / 10;
    parts.push(`${metres > 0 ? "+" : ""}${metres.toFixed(1)} m`);
    if (world.people[h]) parts.push(`${num.format(Math.round(world.people[h] / 10) * 10)} people`);
    return parts.filter(Boolean).join(" · ");
  }
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const point = pointer(event);
    if (!pointers.size) {
      start = point;
      dragged = false;
    } else dragged = true;
    pointers.set(event.pointerId, point);
    canvas.setPointerCapture(event.pointerId);
    tip.hidden = true;
  });
  canvas.addEventListener("pointermove", (event) => {
    const previous = pointers.get(event.pointerId);
    const next = pointer(event);
    if (!previous) {
      if (event.pointerType !== "mouse") return;
      const text = describe(next);
      tip.hidden = !text;
      tip.textContent = text;
      tip.style.transform = `translate(${Math.min(next.x + 14, width - tip.offsetWidth - 8)}px, ${Math.min(next.y + 16, height - tip.offsetHeight - 8)}px)`;
      const over = text || bannerAt(next) ? 1 : 0;
      if (over !== hovered) canvas.style.cursor = (hovered = over) ? "pointer" : "";
      return;
    }
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    pointers.set(event.pointerId, next);
    if (!dragged && Math.hypot(next.x - start.x, next.y - start.y) < 6) return;
    canvas.dataset.dragging = "";
    if (other) {
      const a = { x: (previous.x + other.x) / 2, y: (previous.y + other.y) / 2 };
      const b = { x: (next.x + other.x) / 2, y: (next.y + other.y) / 2 };
      zoomAt(a, b, Math.hypot(next.x - other.x, next.y - other.y) / Math.max(1, Math.hypot(previous.x - other.x, previous.y - other.y)));
    } else zoomAt(dragged ? previous : start, next, 1);
    dragged = true;
  });
  function stopPointer(event: PointerEvent): void {
    if (!pointers.delete(event.pointerId) || pointers.size) return;
    delete canvas.dataset.dragging;
    if (event.type === "pointerup" && !dragged) pick(pointer(event), event.pointerType !== "mouse");
  }
  canvas.addEventListener("pointerup", stopPointer);
  canvas.addEventListener("pointercancel", stopPointer);
  canvas.addEventListener("pointerleave", () => { tip.hidden = true; });
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    const at = pointer(event);
    zoomAt(at, at, Math.exp(-event.deltaY * (event.ctrlKey ? 0.012 : 0.0022)));
  }, { passive: false });
  canvas.addEventListener("dblclick", (event) => {
    const at = pointer(event);
    zoomAt(at, at, 1.8);
  });
  function zoomButton(value: string): void {
    if (value === "reset") {
      closePanel();
      setView(home(), 1);
      atHome = true;
    }
    else setView(camera, zoom * (value === "in" ? 1.5 : 1 / 1.5));
  }
  canvas.addEventListener("keydown", (event) => {
    const moves: Record<string, Point> = {
      ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
    };
    const step = moves[event.key];
    if (step) setView({ x: camera.x + step.x * 36 / zoom, y: camera.y + step.y * 36 / zoom }, zoom);
    else if (event.key === "+" || event.key === "=") zoomButton("in");
    else if (event.key === "-") zoomButton("out");
    else if (event.key === "Home") zoomButton("reset");
    else if (event.key === "Escape") closePanel();
    else return;
    event.preventDefault();
  });
  for (const button of root.querySelectorAll<HTMLButtonElement>("[data-zoom]")) {
    button.addEventListener("click", () => zoomButton(button.dataset.zoom!));
  }

  // ---- search
  const form = query<HTMLFormElement>("[data-atlas-search]");
  const input = query<HTMLInputElement>("#atlas-search");
  const suggestions = query("[data-atlas-suggestions]");
  const matches = () => {
    const name = searchKey(input.value);
    if (!name) return [];
    // A well-known name that is not a municipality leads to the one it belongs to.
    const known = Object.entries(aliases).filter(([alias]) => name.length > 2 && alias.startsWith(name)).map(([, target]) => target);
    const starts = sortedCities.filter((city) => searchKey(city.name).startsWith(name) || known.includes(searchKey(city.name)));
    return [...starts, ...sortedCities.filter((city) => !starts.includes(city) && searchKey(city.name).includes(name))];
  };
  function choose(city: City): void {
    input.value = "";
    suggestions.hidden = true;
    input.blur();
    if (lens === "provinces") {
      showLens("terrain");
      measure();
    }
    showCity(city, true);
  }
  input.addEventListener("input", () => {
    const found = matches().slice(0, 6);
    suggestions.replaceChildren(...found.map((city) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = city.name;
      const where = document.createElement("small");
      where.textContent = world.provinces[city.province].name;
      button.append(where);
      button.addEventListener("click", () => choose(city));
      item.append(button);
      return item;
    }));
    suggestions.hidden = !found.length;
  });
  form.addEventListener("focusout", (event) => {
    if (!(event.relatedTarget instanceof Node) || !form.contains(event.relatedTarget)) suggestions.hidden = true;
  });
  form.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    suggestions.hidden = true;
    input.blur();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const [first] = matches();
    if (first) choose(first);
  });

  function measure() {
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    pixelRatio = Math.min(2, devicePixelRatio);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    const top = canvas.getBoundingClientRect().top;
    inset = {
      top: query(".atlas-bar").getBoundingClientRect().bottom - top,
      bottom: height - (query(".atlas-lenses").getBoundingClientRect().top - top),
    };
    if (width <= 760 && height > 520) {
      inset.top = query(".atlas-zoom").getBoundingClientRect().bottom - top;
      if (!legend.hidden) inset.bottom = height - (legend.getBoundingClientRect().top - top);
    }
    fit = Math.max(.2, Math.min((width - 20) / span.x,
      (height - inset.top - inset.bottom - 20) / span.y));
    if (atHome) camera = home();
    render();
  }

  if (selected && lens === "provinces") lens = "terrain";
  showLens(lens);
  measure();
  if (selected) showCity(selected, true);
  new ResizeObserver(() => {
    measure();
    if (selected && !atHome) flyTo(selected.hex, zoom);
  }).observe(canvas);
  void document.fonts?.ready.then(render);
}

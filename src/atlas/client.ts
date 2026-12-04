import { atlas, layers, municipalityRoute, type Layer, type Municipality } from "./data";

type Point = { x: number; y: number };
const num = new Intl.NumberFormat("en");
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const stepX = Math.sqrt(3) * atlas.radius;
const stepY = 1.5 * atlas.radius;
const tiles = atlas.cells.map(([column, row, city]) => ({
  x: (column + (row & 1) / 2) * stepX, y: row * stepY, city,
}));
const bounds = {
  west: Math.min(...tiles.map(({ x }) => x)) - atlas.radius,
  east: Math.max(...tiles.map(({ x }) => x)) + atlas.radius,
  north: Math.min(...tiles.map(({ y }) => y)) - atlas.radius,
  south: Math.max(...tiles.map(({ y }) => y)) + atlas.radius,
};
const centre = { x: (bounds.west + bounds.east) / 2, y: (bounds.north + bounds.south) / 2 };
const corners = Array.from({ length: 6 }, (_, index) => {
  const angle = (index * 60 - 30) * Math.PI / 180;
  return { x: Math.cos(angle) * atlas.radius, y: Math.sin(angle) * atlas.radius };
});
const citiesBySize = [...atlas.municipalities].sort((a, b) => b.people - a.people);
const aliases: Record<string, string> = {
  "the hague": "den haag", "'s-gravenhage": "den haag", scheveningen: "den haag", "amsterdam oost": "amsterdam",
};

function layerBand(city: Municipality, layer: Layer): number {
  const index = layers[layer].breaks.findIndex((limit) => city[layer] < limit);
  return index < 0 ? layers[layer].breaks.length : index;
}

function searchKey(value: string): string {
  return value.trim().toLocaleLowerCase("nl").normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

export function startAtlas(root: HTMLElement): void {
  const query = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const canvas = query<HTMLCanvasElement>("[data-atlas-map]");
  const ctx = canvas.getContext("2d");
  const form = query<HTMLFormElement>("[data-atlas-search]");
  const input = query<HTMLInputElement>("#municipality-search");
  const feedback = query("[data-atlas-feedback]");
  const suggestions = query("[data-atlas-suggestions]");
  const legend = query("[data-legend]");
  const layerButtons = [...root.querySelectorAll<HTMLButtonElement>("[data-layer]")];
  const drive = query<HTMLAnchorElement>("[data-municipality-drive]");
  const selection = query("[data-map-selection]");
  const params = new URLSearchParams(location.search);
  let selected = atlas.municipalities.find(({ code }) => code === params.get("municipality"))
    ?? atlas.municipalities.find(({ code }) => code === "GM0344")!;
  const requestedLayer = params.get("layer");
  let layer: Layer = requestedLayer && Object.hasOwn(layers, requestedLayer) ? requestedLayer as Layer : "people";
  let scale = 1;
  let zoom = 1;
  let camera = { ...centre };
  let width = 1;
  let height = 1;
  let pixelRatio = 1;
  let pending = 0;
  const pointers = new Map<number, Point>();
  let start: Point = { x: 0, y: 0 };
  let dragged = false;

  const project = (point: Point) => ({
    x: (point.x - camera.x) * scale * zoom + width / 2,
    y: (point.y - camera.y) * scale * zoom + height / 2,
  });
  const unproject = (point: Point) => ({
    x: camera.x + (point.x - width / 2) / (scale * zoom),
    y: camera.y + (point.y - height / 2) / (scale * zoom),
  });
  const pointer = ({ clientX, clientY }: MouseEvent) => {
    const rect = canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  function draw(): void {
    pending = 0;
    if (!ctx) return;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    const sea = ctx.createLinearGradient(0, 0, width, height);
    sea.addColorStop(0, "#102838");
    sea.addColorStop(1, "#173a49");
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, width, height);
    const layerColors = layers[layer].colors;
    const colors = atlas.municipalities.map((city) => layerColors[layerBand(city, layer)]);
    const selectedCity = atlas.municipalities.indexOf(selected);
    const size = scale * zoom;
    const max = atlas.radius * size;
    for (const tile of tiles) {
      const { x, y } = project(tile);
      if (x + max < 0 || x - max > width || y + max < 0 || y - max > height) continue;
      ctx.beginPath();
      corners.forEach((corner, index) => {
        const px = x + corner.x * size * 0.97;
        const py = y + corner.y * size * 0.97;
        if (index === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fillStyle = tile.city === selectedCity ? "#fff0bc" : colors[tile.city];
      ctx.fill();
      ctx.strokeStyle = "#102a3b8c";
      ctx.lineWidth = Math.min(1.05, 0.32 * size);
      ctx.stroke();
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const labels: [number, number, number][] = [];
    const threshold = zoom >= 2.4 ? 25_000 : width < 500 ? 170_000 : 115_000;
    for (const city of [selected, ...citiesBySize.filter((item) => item !== selected && item.people >= threshold)]) {
      const point = project({ x: city.center[0], y: city.center[1] });
      if (point.x < 18 || point.x > width - 18 || point.y < 17 || point.y > height - 14) continue;
      const active = city === selected;
      ctx.font = `${active ? 700 : 610} ${active ? 13 : 11}px "Overpass Variable", sans-serif`;
      const half = ctx.measureText(city.name).width / 2 + 5;
      const y = point.y - (active ? 12 : 7);
      if (!active && labels.some(([x, yy, hh]) => Math.abs(yy - y) < 14 && Math.abs(x - point.x) < half + hh)) continue;
      labels.push([point.x, y, half]);
      ctx.strokeStyle = "#102431";
      ctx.lineWidth = 3.5;
      ctx.lineJoin = "round";
      ctx.strokeText(city.name, point.x, y);
      ctx.fillStyle = active ? "#fff0bc" : "#f0f3e7";
      ctx.fillText(city.name, point.x, y);
    }
  }

  function render(): void {
    if (!pending) pending = requestAnimationFrame(draw);
  }

  function setView(point: Point, nextZoom: number): void {
    camera = {
      x: Math.max(bounds.west - 24, Math.min(bounds.east + 24, point.x)),
      y: Math.max(bounds.north - 24, Math.min(bounds.south + 24, point.y)),
    };
    zoom = Math.max(0.85, Math.min(12, nextZoom));
    render();
  }

  function zoomAt(from: Point, to: Point, ratio: number): void {
    const world = unproject(from);
    const nextZoom = Math.max(0.85, Math.min(12, zoom * ratio));
    const factor = scale * nextZoom;
    setView({ x: world.x - (to.x - width / 2) / factor, y: world.y - (to.y - height / 2) / factor }, nextZoom);
  }

  function updateUrl(): void {
    const url = new URL(location.href);
    url.searchParams.set("municipality", selected.code);
    url.searchParams.set("layer", layer);
    history.replaceState(null, "", url);
  }

  function showMunicipality(city: Municipality, focusMap = false): void {
    selected = city;
    query("[data-municipality-name]").textContent = city.name;
    query("[data-municipality-people]").textContent = num.format(city.people);
    query("[data-municipality-density]").textContent = num.format(city.density);
    query("[data-municipality-land]").textContent = num.format(city.land);
    selection.textContent = `${city.name} →`;
    const route = municipalityRoute(city.code);
    drive.hidden = !route;
    if (route) {
      drive.href = route.href;
      drive.textContent = `Drive & Ride · ${route.name} →`;
    }
    if (focusMap) setView({ x: city.center[0], y: city.center[1] }, Math.max(zoom, 2.6));
    render();
  }

  function showLayer(next: Layer): void {
    layer = next;
    const { label, colors, breaks } = layers[layer];
    query("[data-legend-title]").textContent = label;
    legend.replaceChildren(...colors.map((color, i) => {
      const item = document.createElement("li");
      item.style.setProperty("--swatch", color);
      item.textContent = i === 0 ? `<${compact.format(breaks[0])}`
        : i === breaks.length ? `${compact.format(breaks[i - 1])}+`
          : `${compact.format(breaks[i - 1])}–${compact.format(breaks[i])}`;
      return item;
    }));
    for (const button of layerButtons) button.setAttribute("aria-pressed", String(button.dataset.layer === layer));
    render();
  }

  function findTile(point: Point): void {
    const world = unproject(point);
    const { radius } = atlas;
    const tile = tiles.find(({ x, y }) => {
      const dx = Math.abs(x - world.x);
      const dy = Math.abs(y - world.y);
      return dx <= stepX / 2 && dy <= radius && dx + Math.sqrt(3) * dy <= Math.sqrt(3) * radius;
    });
    if (!tile) return;
    showMunicipality(atlas.municipalities[tile.city]);
    feedback.hidden = true;
    updateUrl();
  }

  new ResizeObserver(() => {
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    pixelRatio = Math.min(1.8, devicePixelRatio);
    canvas.width = width * pixelRatio;
    canvas.height = height * pixelRatio;
    scale = Math.min((width - 22) / (bounds.east - bounds.west), (height - 24) / (bounds.south - bounds.north));
    render();
  }).observe(canvas);

  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const point = pointer(event);
    if (!pointers.size) {
      start = point;
      dragged = false;
    } else {
      dragged = true;
    }
    pointers.set(event.pointerId, point);
    canvas.setPointerCapture(event.pointerId);
    canvas.focus({ preventScroll: true });
  });
  canvas.addEventListener("pointermove", (event) => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const next = pointer(event);
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    pointers.set(event.pointerId, next);
    if (!dragged && Math.hypot(next.x - start.x, next.y - start.y) < 5) return;
    canvas.dataset.dragging = "";
    if (other) {
      const a = { x: (previous.x + other.x) / 2, y: (previous.y + other.y) / 2 };
      const b = { x: (next.x + other.x) / 2, y: (next.y + other.y) / 2 };
      const before = Math.hypot(previous.x - other.x, previous.y - other.y);
      const after = Math.hypot(next.x - other.x, next.y - other.y);
      zoomAt(a, b, after / Math.max(1, before));
    } else {
      zoomAt(dragged ? previous : start, next, 1);
    }
    dragged = true;
  });
  function stopPointer(event: PointerEvent): void {
    if (!pointers.delete(event.pointerId) || pointers.size) return;
    delete canvas.dataset.dragging;
    if (event.type === "pointerup" && !dragged) findTile(pointer(event));
  }
  canvas.addEventListener("pointerup", stopPointer);
  canvas.addEventListener("pointercancel", stopPointer);
  canvas.addEventListener("lostpointercapture", stopPointer);
  canvas.addEventListener("wheel", (event) => {
    if (document.activeElement !== canvas && !event.ctrlKey) return;
    event.preventDefault();
    const at = pointer(event);
    zoomAt(at, at, Math.exp(-event.deltaY * 0.002));
  }, { passive: false });
  function zoomButton(value: string): void {
    if (value === "reset") setView(centre, 1);
    else setView(camera, zoom * (value === "in" ? 1.4 : 1 / 1.4));
  }

  canvas.addEventListener("keydown", (event) => {
    const moves: Record<string, Point> = {
      ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
    };
    const step = moves[event.key];
    if (step) setView({ x: camera.x + step.x * 32 / zoom, y: camera.y + step.y * 32 / zoom }, zoom);
    else if (event.key === "+" || event.key === "=") zoomButton("in");
    else if (event.key === "-") zoomButton("out");
    else if (event.key === "Home") zoomButton("reset");
    else return;
    event.preventDefault();
  });
  for (const button of root.querySelectorAll<HTMLButtonElement>("[data-zoom]")) {
    button.addEventListener("click", () => zoomButton(button.dataset.zoom!));
  }
  for (const button of layerButtons) {
    button.addEventListener("click", () => {
      showLayer(button.dataset.layer as Layer);
      updateUrl();
    });
  }
  const searchName = () => {
    const key = searchKey(input.value);
    return aliases[key] ?? key;
  };
  const matchingMunicipalities = (name: string) => name
    ? atlas.municipalities.filter((city) => searchKey(city.name).startsWith(name))
    : [];
  function choose(city: Municipality): void {
    input.value = city.name;
    feedback.hidden = true;
    suggestions.hidden = true;
    showMunicipality(city, true);
    updateUrl();
  }
  input.addEventListener("input", () => {
    feedback.hidden = true;
    const matches = matchingMunicipalities(searchName()).slice(0, 5);
    suggestions.replaceChildren(...matches.map((city) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = city.name;
      button.addEventListener("click", () => {
        choose(city);
        input.focus();
      });
      item.append(button);
      return item;
    }));
    suggestions.hidden = !matches.length;
  });
  form.addEventListener("focusout", (event) => {
    if (!(event.relatedTarget instanceof Node) || !form.contains(event.relatedTarget)) suggestions.hidden = true;
  });
  form.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !suggestions.hidden) {
      event.preventDefault();
      suggestions.hidden = true;
      input.focus();
    }
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = searchName();
    const matches = matchingMunicipalities(name);
    const exact = matches.find((city) => searchKey(city.name) === name);
    const city = exact ?? (matches.length === 1 ? matches[0] : undefined);
    if (!city) {
      feedback.textContent = matches.length > 1 ? "Choose a municipality from the suggestions." : "No municipality found. Try its Dutch name.";
      feedback.hidden = false;
      return;
    }
    choose(city);
  });
  showLayer(layer);
  showMunicipality(selected, params.has("municipality"));
}

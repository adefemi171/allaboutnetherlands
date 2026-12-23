// North-up fits use the actual Dutch cells, including outlying islands.
// The outer rows of the dataset include foreign land and open sea.
export const FOV = 32;

interface Bounds {
  west: number;
  east: number;
  north: number;
  south: number;
}

export function mapBounds(grid: {
  flags: Uint8Array;
  width: number;
  cell: number;
  x0: number;
  z0: number;
  meta: { provinces: { code: string }[] };
}): Map<string, Bounds> {
  const regions = ["", ...grid.meta.provinces.map(p => p.code)];
  const bounds = regions.map(() => ({
    west: Infinity, east: -Infinity, north: Infinity, south: -Infinity,
  }));
  function include(box: Bounds, x: number, z: number) {
    box.west = Math.min(box.west, x);
    box.east = Math.max(box.east, x + grid.cell);
    box.north = Math.min(box.north, z);
    box.south = Math.max(box.south, z + grid.cell);
  }
  for (let h = 0; h < grid.flags.length; h++) {
    const province = grid.flags[h] & 15;
    if (!province) continue;
    const x = grid.x0 + (h % grid.width) * grid.cell;
    const z = grid.z0 + Math.floor(h / grid.width) * grid.cell;
    include(bounds[province], x, z);
    include(bounds[0], x, z);
  }
  return new Map(regions.map((code, index) => [code, bounds[index]]));
}

export function frameRegion(box: Bounds, width: number, height: number,
  inset: { top: number; bottom: number; left: number; right: number }) {
  const usableWidth = Math.max(100, width - inset.left - inset.right);
  const usableHeight = Math.max(100, height - inset.top - inset.bottom);
  const tilt = 15;
  const angle = tilt * Math.PI / 180;
  const depth = box.south - box.north;
  // The near (southern) edge is closer than the map centre. Fit the full
  // width even there, leaving headroom for the raised terrain and labels.
  const kmPerPixel = Math.max((box.east - box.west) / usableWidth,
    depth * Math.cos(angle) / usableHeight);
  const focal = height / (2 * Math.tan(FOV * Math.PI / 360));
  return {
    x: (box.west + box.east) / 2, z: (box.north + box.south) / 2,
    dist: focal * kmPerPixel + depth * Math.sin(angle) / 2 + 3,
    az: 0, tilt,
    shiftX: (inset.left - inset.right) / (2 * width),
    shiftY: (inset.top - inset.bottom) / (2 * height),
  };
}

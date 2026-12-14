// Transparent, north-lit miniatures. Render each variant once, then stamp
// it into the visible hexes. The data lenses never use this decoration.
const tiles = new Map<string, HTMLCanvasElement>();
export function terrainTile(code: string, variant: number): HTMLCanvasElement {
  const id = code + variant;
  const cached = tiles.get(id);
  if (cached) return cached;
  const tile = document.createElement("canvas");
  tile.width = tile.height = 144;
  tiles.set(id, tile);
  const c = tile.getContext("2d")!;
  c.translate(72, 72);
  c.scale(1.44, 1.44);
  function polygon(fill: string, ...points: number[]) {
    c.fillStyle = fill;
    c.beginPath();
    for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
    c.closePath();
    c.fill();
  }
  function home(x: number, y: number, h: number, brick: string, roof: string) {
    c.save();
    c.translate(x, y);
    polygon("#201b283b", -8,0, 0,5, 23,-3, 14,-9);
    polygon(brick, -9,-h,-1,-h+4,-1,5,-9,1);
    polygon("#482e35", -1,5,10,0,10,-h,-1,-h+4);
    polygon(roof, -10,-h,1,-h-5,11,-h,-1,-h+5);
    polygon("#ffd89f", -10,-h,1,-h-5,1,-h-3,-8,-h+1);
    for (let j = 0; j < h-2; j += 5) {
      c.fillStyle = "#ffebbe";
      c.fillRect(-7,-h+4+j,1.9,2.4);
      c.fillRect(-4,-h+5+j,1.9,2.4);
      c.fillStyle = "#be9980";
      c.fillRect(1,-h+5+j,2,2);
      c.fillRect(5,-h+3+j,2,2);
    }
    c.restore();
  }
  function tree(x: number, y: number, k: number) {
    c.save();
    c.translate(x, y);
    c.scale(k, k);
    polygon("#0f292561", -6,0,1,3,14,0,8,-4);
    c.fillStyle = "#583f28";
    c.fillRect(-1,-9,2,10);
    polygon("#133d30", -8,-4,0,-28,9,-4,0,-1);
    polygon("#629551", -8,-4,0,-28,0,-1);
    polygon("#9fbd62", -6,-10,0,-28,-1,-13);
    c.restore();
  }
  if (code === "c" || code === "u") {
    const city = code === "c";
    if (city) home(1,-9,16+variant*3,"#d39463","#556c76");
    home(-13,5,city ? 19 : 10,"#f1ce96","#b34427");
    home(10,9,city ? 22-variant*4 : 9,"#d78550","#863a28");
    if (city) home(-3,19,10,"#edcb9c","#60352b");
    else tree(-1,15,.74);
  } else if (code === "f") {
    tree(-4,-3,.96);
    tree(-15,12,.92+variant*.1);
    tree(13,8,1.12-variant*.09);
    tree(1,21,.85);
  } else if (code === "a" || code === "g") {
    c.rotate([0,.17,-.22][variant]);
    polygon("#23392554",-34,-2,0,-17,34,-1,0,17);
    for (let i=0;i<6;i++) {
      const x = -32+i*5.25, y = -2-i*2.35;
      polygon(code === "g" ? "#d5f4ecad" : ["#eddb7273","#92b656b8","#d2bd5485"][(i+variant)%3],
        x,y, x+4.4,y-2, x+36.4,y+14, x+32,y+16);
    }
    if (variant === 1 && code === "a") {
      c.scale(.66,.66);
      home(-14,1,10,"#ffe3bd","#b65332");
    }
  } else if (code === "d" || code === "m") {
    polygon("#5e513538",-28,10,-10,-10,2,-13,28,8,8,4,-2,12);
    polygon("#fff2ac66",-28,10,-10,-10,2,-13,-6,2);
    if (code === "m") tree(7,14,.7);
  } else if (code === "s" || code === "w") {
    c.lineWidth = 1.5;
    c.strokeStyle = "#c8f1ff63";
    for (const y of [-9, 0, 9]) {
      const x = 5 * Math.sin(y + variant);
      c.beginPath();
      c.moveTo(x-17,y);
      c.bezierCurveTo(x-6,y-6,x+6,y+6,x+17,y);
      c.stroke();
    }
  }
  return tile;
}

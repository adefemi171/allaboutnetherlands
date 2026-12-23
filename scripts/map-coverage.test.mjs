// Run from the repository root with node --test scripts/map-coverage.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { PerspectiveCamera, Vector3 } from "three";
import { places } from "../src/data/places.ts";
import { FOV, frameRegion, mapBounds } from "../src/map/framing.ts";
import { ORIGIN, toRD } from "../src/map/rd.ts";

const meta = JSON.parse(readFileSync("src/data/grid-meta.json"));
const atlas = JSON.parse(readFileSync("public/data/atlas.json"));
const { width, height, provinces } = meta;
const cells = width * height;
const flags = gunzipSync(readFileSync("public/data/nl-grid.dat")).subarray(2 * cells, 3 * cells);
const cell = meta.cell / 1000;
const x0 = (meta.xMin - ORIGIN.x) / 1000;
const z0 = (ORIGIN.y - meta.yMax) / 1000;
const bounds = mapBounds({ flags, width, cell, x0, z0, meta });

test("all provincial capitals and label anchors land in the right province", () => {
  const capitals = ["groningen", "leeuwarden", "assen", "zwolle", "lelystad", "arnhem",
    "utrecht", "haarlem", "den-haag", "middelburg", "den-bosch", "maastricht"];
  const provinceAt = (x, y) => flags[Math.floor((meta.yMax - y) / meta.cell) * width +
    Math.floor((x - meta.xMin) / meta.cell)] & 15;
  for (const [index, id] of capitals.entries()) {
    const place = places.find(city => city.id === id);
    assert.equal(provinceAt(...toRD(place.lat, place.lon)), index + 1, id);
    const p = provinces[index];
    assert.equal(provinceAt(p.x, p.y), index + 1, p.name);
    assert.equal(atlas.provinces[index].name, p.name);
  }
});

test("municipal banners, province counts and population totals agree with the Atlas", () => {
  // CBS municipal classification, January 2026, ordered by provincial code PV20–PV31.
  const totals = [10, 18, 12, 25, 6, 51, 26, 44, 50, 13, 56, 31];
  assert.equal(new Set(atlas.cities.map(city => city.code)).size, 342);
  for (const [i, city] of atlas.cities.entries()) assert.equal(atlas.owner[city.hex], i, city.name);
  for (const [i, p] of atlas.provinces.entries()) {
    const cities = atlas.cities.filter(c => c.province === i);
    assert.equal(cities.length, totals[i], p.name);
    assert.equal(cities.reduce((n, c) => n + c.people, 0), p.people, p.name);
  }
});

test("national and provincial views fit the Dutch cell extents in portrait and landscape", () => {
  assert.equal(bounds.size, 13);
  for (const [code, box] of bounds) {
    for (const [w, h, top, bottom, right] of [
      [320, 568, 178, 169, 16], [390, 844, 178, 199, 16], [844, 390, 178, 76, 16],
      [768, 1024, 182, 68, 76], [1280, 720, 76, 68, 16], [1920, 1080, 76, 68, 16],
    ]) {
      const pose = frameRegion(box, w, h, { top, bottom, left: 16, right });
      const tilt = pose.tilt * Math.PI / 180;
      const camera = new PerspectiveCamera(FOV, w / h, .1, 6000);
      camera.position.set(pose.x, pose.dist * Math.cos(tilt), pose.z + pose.dist * Math.sin(tilt));
      camera.lookAt(pose.x, 0, pose.z);
      camera.setViewOffset(w, h, -w * pose.shiftX, -h * pose.shiftY, w, h);
      camera.updateMatrixWorld(true);
      for (const x of [box.west, box.east]) for (const z of [box.north, box.south]) {
        const point = new Vector3(x, 0, z).project(camera);
        const px = (point.x + 1) * w / 2;
        const py = (1 - point.y) * h / 2;
        assert.ok(px >= 16 && px <= w - right && py >= top && py <= h - bottom, `${code || "NL"} ${w}×${h}`);
      }
    }
  }
});

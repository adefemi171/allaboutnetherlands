// Run with Node 22.18+ from the project root using node --test scripts/game-feedback.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { addBlocks, batchRigid } from "../src/drive/batches.ts";
import { feedback } from "../src/scripts/feedback.ts";

test("street blocks preserve every triangle, including faces across cell boundaries", () => {
  const mesh = new T.BufferGeometry();
  const positions = new T.Float32BufferAttribute([
    0, 0, 0, 95, 4, 0, 0, 0, 20, 98, 0, 22,
  ], 3);
  mesh.setAttribute("position", positions);
  mesh.setIndex([0, 1, 2, 1, 3, 2]);
  const group = new T.Group();
  addBlocks(group, mesh, new T.MeshBasicMaterial());
  assert.equal(group.children.length, 2);
  assert.deepEqual(group.children.flatMap(m => [...m.geometry.index.array]), [...mesh.index.array]);
  for (const { geometry } of group.children) {
    assert.equal(geometry.attributes.position, positions);
    for (const i of geometry.index.array) {
      const v = new T.Vector3().fromBufferAttribute(positions, i);
      assert.ok(geometry.boundingBox.containsPoint(v));
      assert.ok(geometry.boundingSphere.distanceToPoint(v) < 1e-6);
    }
  }
});

test("batching preserves wheel pivots, paint references and world bounds", () => {
  const group = new T.Group();
  const paint = new T.MeshStandardMaterial();
  const box = new T.BoxGeometry();
  for (const x of [-1, 1]) {
    const part = new T.Mesh(box, paint);
    part.position.x = x;
    part.scale.y = 2;
    group.add(part);
  }
  const pivot = new T.Group();
  pivot.add(new T.Mesh(box, paint));
  group.add(pivot);
  const before = new T.Box3().setFromObject(group);
  batchRigid(group);
  assert.equal(group.children.length, 2);
  assert.equal(pivot.parent, group);
  assert.equal(group.children.find(child => child.isMesh).material, paint);
  assert.deepEqual(new T.Box3().setFromObject(group), before);
});

test("feedback respects the shared preference, rate limit, reduced motion and visibility", t => {
  const pulses = [];
  let time = 0;
  const reduced = Object.assign(new EventTarget(), { matches: false });
  const doc = Object.assign(new EventTarget(), { hidden: false });
  const prefs = new Map();
  const install = (name, value) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  };
  install("matchMedia", query => query.includes("reduced-motion") ? reduced : { matches: true });
  install("localStorage", { getItem: key => prefs.get(key), setItem: (key, value) => prefs.set(key, value) });
  install("navigator", { vibrate: pattern => { pulses.push(pattern); return true; } });
  install("document", doc);
  install("performance", { now: () => time });
  const toggle = Object.assign(new EventTarget(), { parentElement: {} });
  const pulse = feedback({ querySelector: () => toggle });
  pulse("tap");
  pulse("tap");
  time += 150;
  pulse("impact");
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  time += 150;
  pulse("brake");
  doc.hidden = false;
  reduced.matches = true;
  reduced.dispatchEvent(new Event("change"));
  assert.equal(toggle.parentElement.hidden, true);
  pulse("arrival");
  reduced.matches = false;
  reduced.dispatchEvent(new Event("change"));
  toggle.checked = false;
  toggle.dispatchEvent(new Event("change"));
  const next = Object.assign(new EventTarget(), { parentElement: {} });
  const onAtlas = feedback({ querySelector: () => next });
  assert.equal(next.checked, false);
  onAtlas("select");
  assert.deepEqual(pulses, [9, [32, 34, 20], 0]);
  delete navigator.vibrate;
  const unsupported = feedback({ querySelector: () => next });
  assert.equal(next.parentElement.hidden, true);
  unsupported("tap");
});

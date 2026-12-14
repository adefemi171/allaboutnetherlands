import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// A single 860 m BAG tile can contain over 200,000 triangles. Keep one copy of
// the attributes, with small index buffers and tight bounds for frustum culling.
// All parts belong to the same tile and are disposed together.
export function addBlocks(group: T.Group, mesh: T.BufferGeometry, material: T.Material): void {
  const pos = mesh.getAttribute("position");
  const index = mesh.getIndex()!.array;
  const cells = new Map<number, { indices: number[]; bounds: T.Box3 }>();
  const point = new T.Vector3();
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i];
    const key = Math.floor(pos.getX(a) / 88) + Math.floor(pos.getZ(a) / 88) * 1024;
    let cell = cells.get(key);
    if (!cell) {
      cell = { indices: [], bounds: new T.Box3() };
      cells.set(key, cell);
    }
    for (let j = i; j < i + 3; j++) {
      cell.indices.push(index[j]);
      cell.bounds.expandByPoint(point.fromBufferAttribute(pos, index[j]));
    }
  }
  for (const { indices, bounds } of cells.values()) {
    const part = new T.BufferGeometry();
    for (const [name, attribute] of Object.entries(mesh.attributes)) part.setAttribute(name, attribute);
    part.setIndex(indices);
    part.boundingBox = bounds;
    part.boundingSphere = bounds.getBoundingSphere(new T.Sphere());
    const block = new T.Mesh(part, material);
    block.castShadow = block.receiveShadow = true;
    group.add(block);
  }
}

// Bake rigid details in their parent's coordinate system. Moving children,
// glass, and materials such as the driver's hair stay independent.
export function batchRigid(group: T.Group): void {
  const parts = new Map<T.Material, T.Mesh[]>();
  for (const child of group.children) {
    if (!(child instanceof T.Mesh) || child.children.length || !child.visible ||
        Array.isArray(child.material) || child.material.transparent || !child.geometry.index) continue;
    const list = parts.get(child.material) ?? [];
    list.push(child);
    parts.set(child.material, list);
  }
  for (const [material, meshes] of parts) {
    if (meshes.length < 2) continue;
    const geometries = meshes.map((mesh) => {
      mesh.updateMatrix();
      return mesh.geometry.clone().applyMatrix4(mesh.matrix);
    });
    const combined = mergeGeometries(geometries);
    if (!combined) continue;
    group.remove(...meshes);
    group.add(new T.Mesh(combined, material));
  }
}

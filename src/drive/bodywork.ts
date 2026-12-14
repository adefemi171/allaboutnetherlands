import * as T from "three";
import { box } from "./geometry";
import { batchRigid } from "./batches";
import type { VehicleLamps } from "./road-lighting";

const trim = new T.MeshStandardMaterial({ color: "#18222b", roughness: .57 });
const alloy = new T.MeshStandardMaterial({ color: "#c5ced1", metalness: .32, roughness: .32 });
const glass = new T.MeshStandardMaterial({ color: "#304859", roughness: .16 });
const plate = new T.MeshBasicMaterial({ color: "#ffbe23" });
const strip = new T.MeshBasicMaterial({ color: "#164984" });

// Horizontal sections, from the sill to the belt line. Narrow the corners
// and rake the glass without adding a dense subdivided box per vehicle.
type Ring = [y: number, halfWidth: number, rear: number, front: number, bevel: number];
function shell(parent: T.Group, material: T.Material, ...rings: Ring[]) {
  const vertices: number[] = [];
  const faces: number[] = [];
  for (const [j, [y, w, a, b, r]] of rings.entries()) {
    const start = vertices.length / 3;
    vertices.push(-w+r,y,a, w-r,y,a, w,y,a+r, w,y,b-r, w-r,y,b, -w+r,y,b, -w,y,b-r, -w,y,a+r);
    if (!j) continue;
    for (let i = 0; i < 8; i++) {
      const first = start + i, next = start + (i + 1) % 8;
      faces.push(first-8, first, next, next, next-8, first-8);
    }
  }
  const last = vertices.length / 3 - 8;
  for (let i = 1; i < 7; i++) faces.push(0, i, i+1, last, last+i+1, last+i);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  // Match the UV layout of Three's indexed primitives when batching.
  geometry.setAttribute("uv", new T.BufferAttribute(new Float32Array(vertices.length / 3 * 2), 2));
  parent.add(new T.Mesh(geometry, material));
}

export function paintwork(color: string) {
  const paint = new T.MeshStandardMaterial({ color, roughness: .28, metalness: .12 });
  // A soft clear-coat reflection of the sky on edges facing the camera.
  paint.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `
      float rim = 1. - clamp(dot(normalize(vViewPosition), normal), 0., 1.);
      outgoingLight += vec3(.24,.38,.48) * pow(rim, 3.) * (.08 + length(outgoingLight));
      #include <opaque_fragment>`);
  };
  return paint;
}

export function coachwork(paint: T.Material, lamps: VehicleLamps, convertible: boolean) {
  const group = new T.Group();
  shell(group, paint, [.24,.76,-1.89,1.88,.18], [.42,.87,-2.01,2.01,.16],
    [.68,.88,-2.03,2.02,.16], [.76,.86,-2.02,1.98,.17]);
  if (convertible) {
    shell(group, paint, [.74,.86,-2.02,-.64,.13], [.9,.88,-2,-.66,.14], [.98,.79,-1.91,-.7,.12]);
    shell(group, paint, [.74,.86,.61,2.01,.12], [.9,.84,.64,1.95,.13], [1.01,.76,.71,1.62,.11]);
    box(group, trim, 0, .76, -.04, 1.58, .08, 1.43);
    for (const side of [-1,1]) {
      box(group, paint, side*.81, .836, 0, .13, .2, 1.53);
      box(group, trim, side*.811, .949, 0, .11, .036, 1.51);
      box(group, alloy, side*.883, .845, -.43, .025, .038, .17);
      box(group, paint, side*.933, 1.016, .58, .2, .098, .13);
      box(group, alloy, side*.94, 1.019, .508, .16, .069, .015);
    }
    box(group, trim, 0, .985, -.815, 1.41, .05, .22);
    box(group, lamps.rear, 0, 1.01, -.916, .49, .044, .035);
  } else {
    shell(group, paint, [.735,.86,-2.02,2,.15], [.94,.84,-1.96,1.84,.16], [1,.79,-1.81,1.27,.14]);
    shell(group, glass, [.98,.8,-1.61,1.15,.095], [1.41,.655,-1.07,.5,.13]);
    shell(group, paint, [1.39,.68,-1.11,.54,.12], [1.46,.63,-.99,.45,.12]);
    for (const side of [-1,1]) box(group, trim, side*.731, 1.185, -.31, .035, .47, .08).rotation.z = side*.32;
  }
  for (const end of [-1,1]) {
    const z = end * 2.025;
    box(group, trim, 0, .416, z, 1.49, .13, .06);
    box(group, alloy, 0, .469, z*1.009, 1.42, .023, .04);
    box(group, trim, 0, .639, z, .61, .19, .053);
    box(group, plate, 0, .641, z*1.016, .52, .121, .016);
    box(group, strip, end*.239, .641, z*1.022, .042, .12, .012);
    for (const side of [-1,1]) {
      box(group, trim, side*.566, .782, z*.993, .411, .162, .086);
      box(group, end < 0 ? lamps.rear : lamps.front, side*.567, .8, z*1.012, .355, .083, .034);
      box(group, alloy, side*.64, .737, z*1.012, .192, .021, .034);
    }
  }
  const frontWheels: T.Group[] = [];
  for (const x of [-.803,.803]) for (const z of [-1.23,1.23]) {
    const pivot = new T.Group();
    pivot.position.set(x, .325, z);
    for (const [r, width, material] of [[.325,.235,trim],[.214,.244,alloy],[.124,.25,trim]] as const) {
      const wheel = new T.Mesh(new T.CylinderGeometry(r,r,width,convertible ? 24 : 12), material);
      wheel.rotation.z = Math.PI/2;
      pivot.add(wheel);
    }
    if (convertible && z > 0) {
      frontWheels.push(pivot);
      group.add(pivot);
    } else {
      for (const wheel of [...pivot.children]) {
        wheel.position.add(pivot.position);
        group.add(wheel);
      }
    }
  }
  batchRigid(group);
  group.rotation.order = "YXZ";
  return { group, frontWheels };
}

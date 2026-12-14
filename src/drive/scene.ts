import * as T from "three";
import { CAR_PAINTS, fetchBinary, type Corridor, type DriveArea, type Point, type RoadMode } from "./data";
import { distance, mixAngle, type Roads, type Simulation } from "./simulation";
import { BuildingCollisions } from "./collisions";
import { addBlocks, batchRigid } from "./batches";
import { coachwork, paintwork } from "./bodywork";
import { box, rod } from "./geometry";
import { buildingMaterial, FACADE_FLAG } from "./facades";
import { LocalScenery } from "./local-scenery";
import { RoadArrows } from "./road-arrows";
import { WalkingPerson } from "./pedestrians";
import { RoadLighting, type VehicleLamps } from "./road-lighting";
import { trainCabin, type TrainSeat, type TrainView } from "./train-cabin";
import { AvatarLook, SeatedPassenger, savedLook, type TrainActivity } from "./avatar";
import type { Places } from "./places";
import type { TrafficSigns } from "./traffic-signs";
import type { RoadPose } from "./vehicle-contact";

const paint = (color: string) => new T.MeshStandardMaterial({ color, roughness: 0.8 });
const rubber = paint("#202833");
const glass = paint("#243c52");
const ivory = paint("#ffefcf");
const scarlet = paint("#bf362c");

function seatDriver(group: T.Group, you: AvatarLook): void {
  const seat = paint("#765f49");
  for (const x of [-0.43, 0.43]) {
    box(group, seat, x, 0.8, -0.09, 0.45, 0.14, 0.45);
    box(group, seat, x, 0.99, -0.34, 0.43, 0.33, 0.12).rotation.x = -0.13;
  }

  // Looking towards +z, +x is the left-hand seat.
  const { top: jacket, skin } = you;
  const point = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
  rod(group, jacket, 0.142, point(0.43, 0.88, -0.14), point(0.43, 1.15, -0.045));
  rod(group, skin, 0.057, point(0.43, 1.14, -0.05), point(0.43, 1.23, -0.015));

  const headGeometry = new T.SphereGeometry(1, 14, 10);
  const head = new T.Mesh(headGeometry, skin);
  head.position.set(0.43, 1.3, -0.015);
  head.scale.set(0.106, 0.125, 0.106);
  group.add(head);
  you.addHair(group, 0.43, 1.3, -0.015, 0.106);

  const wheel = new T.Mesh(new T.TorusGeometry(0.138, 0.019, 8, 24), rubber);
  wheel.position.set(0.43, 1.045, 0.43);
  wheel.rotation.x = -0.35;
  group.add(wheel);
  rod(group, rubber, 0.023, point(0.3, 1.045, 0.43), point(0.56, 1.045, 0.43));
  rod(group, rubber, 0.029, wheel.position, point(0.43, 0.92, 0.64));
  for (const side of [-1, 1]) {
    const shoulder = point(0.43 + 0.12 * side, 1.13, -0.04);
    const elbow = point(0.43 + 0.17 * side, 0.969, 0.15);
    const wrist = point(0.43 + 0.127 * side, 1.04, 0.405);
    rod(group, jacket, 0.052, shoulder, elbow);
    rod(group, jacket, 0.042, elbow, wrist);
    const hand = new T.Mesh(headGeometry, skin);
    hand.position.set(wrist.x, wrist.y, wrist.z + 0.027);
    hand.scale.setScalar(0.038);
    group.add(hand);
  }
}

function carModel(body: T.Material, lamps: VehicleLamps, you: AvatarLook): T.Group {
  const { group, frontWheels } = coachwork(body, lamps, true);
  seatDriver(group, you);

  const windshield = new T.MeshStandardMaterial({
    color: "#a2d4ed", roughness: 0.24, transparent: true, opacity: 0.24, depthWrite: false,
  });
  box(group, windshield, 0, 1.216, 0.66, 1.45, 0.416, 0.015).rotation.x = -0.54;
  for (const x of [-0.728, 0.728]) {
    rod(group, rubber, 0.021, new T.Vector3(x, 1.036, 0.767), new T.Vector3(x, 1.396, 0.553));
  }
  rod(group, rubber, 0.019, new T.Vector3(-0.728, 1.396, 0.553), new T.Vector3(0.728, 1.396, 0.553));

  group.userData.frontWheels = frontWheels;
  return group;
}

function bikeModel(you: AvatarLook) {
  const group = new T.Group();
  const frame = paint("#f48b3d");
  const { top: jacket, skin } = you;
  const trousers = you.trousers;
  const hubs: T.Group[] = [];
  const p = (y: number, z: number, x = 0) => new T.Vector3(x, y, z);
  for (const z of [-0.57, 0.64]) {
    const wheel = new T.Mesh(new T.TorusGeometry(0.34, 0.031, 6, 20), rubber);
    wheel.rotation.y = Math.PI / 2;
    const hub = new T.Group();
    hub.position.set(0, .36, z);
    hub.add(wheel);
    for (let i = 0; i < 9; i++) {
      const a = i * Math.PI / 9;
      rod(hub, ivory, .004, p(Math.cos(a) * .33, Math.sin(a) * .33),
        p(-Math.cos(a) * .33, -Math.sin(a) * .33));
    }
    batchRigid(hub);
    group.add(hub);
    hubs.push(hub);
  }
  const crank = p(0.42, -0.07);
  const saddle = p(0.92, -0.24);
  const fork = p(0.96, 0.42);
  for (const [a, b] of [
    [crank, p(0.36, -0.57)], [saddle, p(0.36, -0.57)], [crank, saddle],
    [crank, fork], [saddle, fork], [fork, p(0.36, 0.64)],
  ]) rod(group, frame, 0.023, a, b);
  rod(group, rubber, 0.025, p(1.03, 0.42, -0.28), p(1.03, 0.42, 0.28));
  box(group, rubber, 0, 0.94, -0.25, 0.16, 0.06, 0.24);
  rod(group, jacket, 0.14, p(1.03, -0.21), p(1.42, 0.07));
  const head = new T.Mesh(new T.SphereGeometry(0.105, 12, 8), skin);
  head.position.copy(p(1.58, 0.13));
  group.add(head);
  you.addHair(group, 0, 1.58, 0.13, 0.105);
  // Back rack, reflector, grips and the step-through frame.
  box(group, rubber, 0, .754, -.613, .16, .026, .43);
  box(group, scarlet, 0, .735, -.837, .093, .05, .02);
  const legs = [-.135, .135].map((x) => {
    rod(group, rubber, .012, p(.36, -.57, x/2), p(.75, -.77, x/2));
    rod(group, jacket, .049, p(1.38, .07, x), p(1.04, .42, x * 1.85));
    const thigh = new T.Mesh(new T.CylinderGeometry(.075, .057, 1, 10), trousers);
    const shin = new T.Mesh(new T.CylinderGeometry(.056, .038, 1, 10), trousers);
    const pedal = new T.Mesh(new T.CylinderGeometry(.015, .015, 1, 8), rubber);
    group.add(thigh, shin, pedal);
    const shoe = box(group, ivory, x, 0, 0, .112, .073, .23);
    return { x, thigh, shin, pedal, shoe, hip: p(1.01, -.21, x), knee: p(0,0,x), ankle: p(0,0,x), axle: p(crank.y,crank.z,x) };
  });
  const direction = new T.Vector3(), axis = new T.Vector3(0,1,0);
  function connect(mesh: T.Mesh, start: T.Vector3, end: T.Vector3) {
    direction.subVectors(start, end);
    mesh.position.copy(start).lerp(end, .5);
    mesh.scale.y = direction.length();
    mesh.quaternion.setFromUnitVectors(axis, direction.normalize());
  }
  let crankAngle = 0;
  function roll(metres: number) {
    for (const hub of hubs) hub.rotation.x += metres / .36;
    crankAngle += metres * 1.32;
    for (const { x, thigh, shin, pedal, shoe, hip, knee, ankle, axle } of legs) {
      const phase = crankAngle + (x < 0 ? Math.PI : 0);
      ankle.set(x, .456 + .163 * Math.cos(phase), -.07 + .163 * Math.sin(phase));
      // The forward intersection of two equal-length leg segments keeps
      // both feet planted on opposite pedals throughout the crank cycle.
      const dy = hip.y - ankle.y, dz = hip.z - ankle.z;
      const offset = Math.sqrt(Math.max(0, .392 ** 2 / (dy * dy + dz * dz) - .25));
      knee.copy(hip).lerp(ankle, .5);
      knee.y -= dz * offset;
      knee.z += dy * offset;
      shoe.position.copy(ankle);
      shoe.position.z += .035;
      connect(thigh, hip, knee);
      connect(shin, knee, ankle);
      connect(pedal, axle, ankle);
    }
  }
  roll(0);
  return { group, roll };
}

function trainModel(): T.Group {
  const group = new T.Group();
  const yellow = paint("#edbd30");
  const blue = paint("#244e9b");
  box(group, yellow, 0, 2.06, 0, 2.85, 2.83, 18.5);
  box(group, ivory, 0, 3.52, -0.1, 2.65, 0.20, 17.7);
  box(group, blue, 0, 2.57, 0, 2.88, 0.79, 18.55);
  box(group, rubber, 0, 0.53, 0, 2.57, 0.65, 17.8);
  for (const z of [-5, 5]) {
    box(group, ivory, 0, 3.71, z, 2.06, .23, 3.14);
    for (let n = -3; n <= 3; n++) box(group, rubber, 0, 3.83, z + n * .31, 1.32, .04, .12);
  }
  for (const x of [-1.452, 1.452]) {
    for (const z of [-7.3, -5.45, -3.6, -1.75, 0.1, 1.95, 3.8, 5.65, 7.5]) {
      box(group, glass, x, 2.63, z, 0.035, 0.61, 1.3);
    }
    for (const z of [-6.35, 6.55]) {
      box(group, blue, x, 1.53, z, 0.035, 1.64, 0.71);
      box(group, glass, x * 1.016, 2.06, z, 0.032, 0.51, 0.51);
    }
  }
  for (const z of [-9.3, 9.3]) {
    const end = Math.sign(z);
    box(group, rubber, 0, 2.55, z, 2.49, 1.32, .09);
    box(group, glass, 0, 2.53, z + end*.06, 2.24, .93, .085);
    box(group, rubber, 0, 2.52, z + end*.11, .069, .96, .03);
    box(group, rubber, 0, .82, z, 2.58, .24, .15);
    box(group, rubber, 0, .71, z + end*.13, .52, .31, .29);
    for (const x of [-0.95, 0.95]) box(group, z > 0 ? ivory : scarlet, x, 1.18, z, 0.28, 0.19, 0.12);
  }
  return group;
}

const colors = new Float32Array(256);
const sample = new T.Color();
for (let i = 0; i < colors.length; i++) colors[i] = sample.setRGB(i / 255, 0, 0, T.SRGBColorSpace).r;

function readMesh(buffer: ArrayBuffer, start: number, ground: boolean): [T.BufferGeometry | null, number] {
  const [header, indexCount] = new Uint32Array(buffer, start, 2);
  const withFacades = !ground && (header & FACADE_FLAG) !== 0;
  const count = header & 0x7fffffff;
  let offset = start + 8;
  if (!count) return [null, offset];
  const dimensions = ground ? 2 : 3;
  const coords = new Float32Array(buffer, offset, count * dimensions);
  offset += coords.byteLength;
  const bytes = new Uint8Array(buffer, offset, count * 4);
  offset += bytes.byteLength;
  const indices = new Uint32Array(buffer, offset, indexCount);
  offset += indices.byteLength;
  const positions = new Float32Array(count * 3);
  const tint = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const base = i * dimensions;
    positions[i * 3] = coords[base] * 1000;
    positions[i * 3 + 1] = ground ? (0.006 + 0.046 * i / count) : coords[base + 1] * 1000;
    positions[i * 3 + 2] = coords[base + dimensions - 1] * 1000;
    for (let c = 0; c < 3; c++) tint[i * 3 + c] = colors[bytes[i * 4 + c]];
  }
  const mesh = new T.BufferGeometry();
  mesh.setAttribute("position", new T.BufferAttribute(positions, 3));
  mesh.setAttribute("color", new T.BufferAttribute(tint, 3));
  mesh.setIndex(new T.BufferAttribute(indices, 1));
  if (ground) {
    mesh.computeVertexNormals();
  } else {
    const seeds = new Uint8Array(count);
    for (let i = 0; i < count; i++) seeds[i] = bytes[i * 4 + 3];
    mesh.setAttribute("facadeSeed", new T.BufferAttribute(seeds, 1, true));
    const normals = new Int8Array(buffer, offset, count * 3);
    mesh.setAttribute("normal", new T.BufferAttribute(normals, 3, true));
    offset += Math.ceil(normals.byteLength / 4) * 4;
    if (withFacades) {
      mesh.setAttribute("facadeInfo", new T.BufferAttribute(new Uint8Array(buffer, offset, count * 4), 4));
      offset += count * 4;
    }
  }
  return [mesh, offset];
}

export class DriveGraphicsError extends Error {}

export class DriveView {
  readonly renderer: T.WebGLRenderer;
  readonly camera = new T.PerspectiveCamera(62, 1, 0.28, 425);
  readonly scene = new T.Scene();
  readonly lighting: RoadLighting;
  private readonly ground: T.MeshLambertMaterial;
  private imagery = new T.TextureLoader();
  private treeTrunk = new T.CylinderGeometry(1, 1.45, 1, 6);
  private treeCrown = new T.IcosahedronGeometry(1, 1);
  private treeLight = new T.MeshLambertMaterial();
  readonly buildings = new BuildingCollisions();
  private loadedTiles = new Set<string>();
  private tileGroups = new Map<string, { group: T.Group; ready: Promise<void>; finished: boolean }>();
  private failedTiles = new Set<string>();
  private carPaint = paintwork(CAR_PAINTS[0].color);
  private readonly tail = new T.MeshStandardMaterial({ color: "#bf281f", emissive: "#ff2418" });
  braking = false;
  private readonly car: T.Group;
  /** How you look as driver, cyclist, walker and passenger. */
  readonly you = new AvatarLook(savedLook());
  private bike = bikeModel(this.you);
  private train = [trainModel(), trainModel()];
  private cabin: T.Group | null;
  trainSeat: TrainSeat = "left";
  trainView: TrainView = "window";
  private passenger = new SeatedPassenger(this.you);
  /** The music's beat position, for the passenger to nod along. */
  beat = 0;
  private seated = false;
  private arrows: RoadArrows;
  private walker = new WalkingPerson(0, this.you);
  private scenery: LocalScenery;
  private map: Corridor;
  private cameraAngle = 0;
  private lastPosition: Point | null = null;
  private lastTile = "";
  private streamingCell = "";
  private shadow = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `
      varying vec2 offset;
      void main() {
        offset = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 offset;
      void main() {
        vec2 p = abs(offset);
        float edge = length(p * p);
        gl_FragColor = vec4(.04, .08, .1, .6 * (1. - smoothstep(.16, 1., edge)));
      }`,
  }));
  private lookAt = new T.Vector3();
  private lastPace = 0;
  private maxRatio = 1;
  private sampleSeconds = 0;
  private sampleFrames = 0;
  private pitch = 0;
  private cameraTarget = new T.Vector3();
  nearCamera = false;

  constructor(private viewport: HTMLElement, world: Simulation, places: Places, roads: Record<RoadMode, Roads>,
    signs: TrafficSigns, area: DriveArea, private assetUrl: string) {
    const map = this.map = world.map;
    try {
      this.renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    } catch {
      try {
        this.renderer = new T.WebGLRenderer({ antialias: false });
      } catch (cause) {
        throw new DriveGraphicsError("WebGL could not start", { cause });
      }
    }
    // Phones have dense screens and small GPUs. A lower ratio there keeps the frame rate up.
    const maxRatio = matchMedia("(pointer: coarse)").matches ? 1.25 : 1.6;
    this.maxRatio = Math.min(maxRatio, window.devicePixelRatio);
    this.renderer.setPixelRatio(this.maxRatio);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.domElement.setAttribute("aria-hidden", "true");
    this.viewport.prepend(this.renderer.domElement);
    this.lighting = new RoadLighting(this.scene, area.center);
    this.ground = this.lighting.surface({ vertexColors: true, side: T.DoubleSide });
    this.car = carModel(this.carPaint, { ...this.lighting.lamps, rear: this.tail }, this.you);
    for (const unit of this.train) batchRigid(unit);
    this.scene.add(this.car, this.bike.group, this.walker.model);
    this.cabin = world.hasTrain ? trainCabin() : null;
    if (this.cabin) {
      this.cabin.add(this.passenger.model);
      this.scene.add(...this.train, this.cabin);
    }
    const fallback = new T.Mesh(new T.PlaneGeometry(this.map.bounds[0] + 1600, this.map.bounds[1] + 1600),
      this.lighting.surface({ color: "#9fb184" }));
    fallback.rotation.x = -Math.PI / 2;
    fallback.position.set(this.map.bounds[0] / 2, -0.17, this.map.bounds[1] / 2);
    this.scene.add(fallback, this.shadow);
    this.scenery = new LocalScenery(this.scene, world, places, roads, area.id, this.lighting);
    this.arrows = new RoadArrows(this.scene, map, roads, signs);
    new ResizeObserver(() => this.resize()).observe(viewport);
    this.resize();
  }

  // Only the WebGL buffer changes size. The HUD, buttons and map stay at
  // native resolution. Require sustained load and use a wide recovery band.
  private adaptResolution(dt: number): void {
    if (dt <= 0 || document.hidden) return;
    this.sampleSeconds += dt;
    this.sampleFrames++;
    if (this.sampleSeconds < 2 || this.sampleFrames < 24) return;
    const fps = this.sampleFrames / this.sampleSeconds;
    this.sampleSeconds = this.sampleFrames = 0;
    const current = this.renderer.getPixelRatio();
    const next = fps < 28 ? Math.max(Math.min(.8, this.maxRatio), current - .2)
      : fps > 54 ? Math.min(this.maxRatio, current + .1) : current;
    if (Math.abs(current - next) > .01) this.renderer.setPixelRatio(next);
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.viewport;
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / Math.max(1, clientHeight);
    this.camera.updateProjectionMatrix();
  }

  private addTrees(geometry: T.BufferGeometry, group: T.Group): void {
    // TOP10NL's tree mesh packs each trunk and crown as two 20-vertex
    // boxes. Reuse their surveyed locations and dimensions.
    const coords = geometry.getAttribute("position");
    const tint = geometry.getAttribute("color");
    if (coords.count % 40 !== 0) {
      group.add(new T.Mesh(geometry, this.ground));
      return;
    }
    const cells = new Map<number, number[]>();
    for (let stem = 0; stem < coords.count; stem += 40) {
      const key = Math.floor(coords.getX(stem) / 160) + 1024 * Math.floor(coords.getZ(stem) / 160);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key)!.push(stem);
    }
    const shape = new T.Object3D();
    const color = new T.Color();
    for (const stems of cells.values()) {
      const trunk = new T.InstancedMesh(this.treeTrunk, this.treeLight, stems.length);
      const crown = new T.InstancedMesh(this.treeCrown, this.treeLight, stems.length);
      for (const [i, stem] of stems.entries()) {
        const leaves = stem + 20;
        const x = (coords.getX(leaves) + coords.getX(leaves + 1)) / 2;
        const z = (coords.getZ(leaves) + coords.getZ(leaves + 5)) / 2;
        const height = coords.getY(stem + 2);
        shape.position.set(x, height / 2, z);
        shape.scale.set(0.15, height, 0.15);
        shape.updateMatrix();
        trunk.setMatrixAt(i, shape.matrix);
        trunk.setColorAt(i, color.setRGB(tint.getX(stem), tint.getY(stem), tint.getZ(stem)));
        const top = coords.getY(leaves + 2);
        const radius = (coords.getX(leaves + 1) - coords.getX(leaves)) / 2;
        shape.position.set(x, (height + top) / 2, z);
        shape.scale.set(radius, (top - height) * 0.58, radius);
        shape.rotation.y = (i * 2.39996) % (2 * Math.PI);
        shape.updateMatrix();
        crown.setMatrixAt(i, shape.matrix);
        crown.setColorAt(i, color.setRGB(tint.getX(leaves), tint.getY(leaves), tint.getZ(leaves)));
      }
      trunk.castShadow = crown.castShadow = true;
      group.add(trunk, crown);
    }
    geometry.dispose();
  }

  private async addAerial(geometry: T.BufferGeometry, mesh: T.Mesh, key: string): Promise<T.Texture | null> {
    try {
      const texture = await this.imagery.loadAsync(`${this.assetUrl}/aerial/${key}.jpg`);
      texture.colorSpace = T.SRGBColorSpace;
      texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      const coords = geometry.getAttribute("position");
      const uv = new Float32Array(coords.count * 2);
      for (let i = 0; i < coords.count; i++) {
        uv[i * 2] = coords.getX(i) / this.map.tileSize;
        uv[i * 2 + 1] = 1 - coords.getZ(i) / this.map.tileSize;
      }
      geometry.setAttribute("uv", new T.BufferAttribute(uv, 2));
      mesh.material = this.lighting.surface({ vertexColors: true, side: T.DoubleSide, map: texture }, true);
      return texture;
    } catch {
      // Keep the vector map available if an aerial tile is unavailable.
      return null;
    }
  }

  isTileLoaded([x, z]: Point): boolean {
    const size = this.map.tileSize;
    return this.loadedTiles.has(`${Math.floor(x / size)}-${Math.floor(z / size)}`);
  }

  private loadTile(col: number, row: number): Promise<void> {
    const key = `${col}-${row}`;
    const loaded = this.tileGroups.get(key);
    if (loaded) return loaded.ready;
    const group = new T.Group();
    group.position.set(col * this.map.tileSize, 0, row * this.map.tileSize);
    this.scene.add(group);
    const ready = fetchBinary(`${this.assetUrl}/${key}.bin`).then(async (buffer) => {
      const [flat, offset] = readMesh(buffer, 0, true);
      const [trees, end] = readMesh(buffer, offset, false);
      const [buildings, footprintStart] = readMesh(buffer, end, false);
      if (!this.loadedTiles.has(key)) {
        this.buildings.add(new Float32Array(buffer, footprintStart), group.position.x, group.position.z);
      }
      this.loadedTiles.add(key);
      this.failedTiles.delete(key);
      if (trees) this.addTrees(trees, group);
      const solids = buildings ? buildingMaterial(this.lighting.darkness, this.map.tileSize) : null;
      if (buildings && solids) addBlocks(group, buildings, solids.material);
      this.lighting.invalidateShadows();
      if (flat) {
        const surface = new T.Mesh(flat, this.ground);
        surface.receiveShadow = true;
        group.add(surface);
        const photo = await this.addAerial(flat, surface, key);
        if (photo) solids?.setRoofPhoto(photo);
      }
    }).catch((error) => {
      this.failedTiles.add(key);
      this.scene.remove(group);
      this.tileGroups.delete(key);
      throw error;
    });
    const entry = { group, ready, finished: false };
    this.tileGroups.set(key, entry);
    void ready.then(() => { entry.finished = true; }, () => {});
    return ready;
  }

  private cellAt(x: number, z: number): string {
    return `${Math.floor(x / 64)}:${Math.floor(z / 64)}`;
  }

  async loadAround([x, z]: Point): Promise<void> {
    const size = this.map.tileSize;
    const col = Math.floor(x / size);
    const row = Math.floor(z / size);
    const key = `${col}-${row}`;
    const cell = this.cellAt(x, z);
    if (key === this.lastTile && cell === this.streamingCell && this.tileGroups.has(key)) {
      return this.tileGroups.get(key)?.ready;
    }
    this.lastTile = key;
    this.streamingCell = cell;
    // Prefetch past the fog horizon before a cyclist, car or train crosses a
    // tile boundary. A wider retention band avoids churn at the threshold.
    const near = this.map.tiles.filter(([c, r]) => {
      const dx = Math.max(0, c * size - x, x - (c + 1) * size);
      const dz = Math.max(0, r * size - z, z - (r + 1) * size);
      const reach = this.tileGroups.has(`${c}-${r}`) ? 690 : 565;
      return dx * dx + dz * dz < reach * reach;
    });
    const adjacent = new Set(near.map(([c, r]) => `${c}-${r}`));
    for (const [id, entry] of this.tileGroups) {
      // A detached tile owns one facade material shared by all its blocks.
      let facade: T.Material | undefined;
      entry.group.visible = adjacent.has(id);
      if (entry.group.visible || !entry.finished) continue;
      for (const mesh of entry.group.children as T.Mesh<T.BufferGeometry, T.Material>[]) {
        if (mesh instanceof T.InstancedMesh) mesh.dispose();
        else mesh.geometry.dispose();
        if (mesh.material instanceof T.MeshLambertMaterial && mesh.material.map) {
          mesh.material.map.dispose();
          mesh.material.dispose();
        } else if (mesh.material.userData.perTile) {
          facade = mesh.material;
        }
      }
      facade?.dispose();
      this.scene.remove(entry.group);
      this.tileGroups.delete(id);
    }
    const center = adjacent.has(key) ? this.loadTile(col, row) : undefined;
    void Promise.allSettled(near.map(([c, r]) => this.loadTile(c, r)));
    await center;
  }

  get incomplete(): boolean {
    return this.failedTiles.size > 0;
  }

  set trainActivity(activity: TrainActivity) {
    this.passenger.setActivity(activity);
  }

  setCarPaint(color: string): void {
    this.carPaint.color.set(color);
  }

  private clearCamera(position: Point, eye: T.Vector3): number {
    const [x, z] = position;
    const dx = eye.x - x, dz = eye.z - z;
    const length = Math.hypot(dx, dz);
    if (length === 0) return 0;
    const steps = Math.ceil(length / 0.35);
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      if (!this.buildings.circle([x + dx * t, z + dz * t], 0.24)) continue;
      const clear = (step - 1) / steps;
      eye.x = x + dx * clear;
      eye.z = z + dz * clear;
      return length * clear;
    }
    return length;
  }

  frame(world: Simulation, dt: number, roadCars: readonly RoadPose[] = []): void {
    const [x, z] = world.position;
    if (this.cellAt(x, z) !== this.streamingCell) void this.loadAround(world.position).catch(() => {});
    const car = world.mode === "car";
    const bike = world.mode === "bike";
    const train = world.mode === "train";
    const walk = world.mode === "walk";
    this.adaptResolution(dt);
    this.lighting.update(world.position, dt);
    this.lighting.headlamps(car ? { point: world.position, angle: world.angle } : null, roadCars, world.position);
    this.car.visible = car;
    this.bike.group.visible = bike;
    if (bike) this.bike.roll(world.speed * dt);
    this.arrows.follow(world);
    if (car || bike) {
      const vehicle = car ? this.car : this.bike.group;
      vehicle.position.set(x, 0.07, z);
      vehicle.rotation.y = world.angle;
      // The body leans out of a corner, squats under power and dips under braking.
      const pace = Math.abs(world.speed);
      const push = dt > 0 ? Math.max(-1, Math.min(1, (pace - this.lastPace) / dt / 9)) : 0;
      this.lastPace = pace;
      this.pitch += (push - this.pitch) * (1 - Math.exp(-dt * 6));
      if (car) {
        this.tail.emissiveIntensity = this.braking ? 3 : this.lighting.state.headlights ? .85 : .07;
        vehicle.rotation.z = world.steer * Math.min(1, pace / 9) * 0.05;
        vehicle.rotation.x = -this.pitch * 0.028;
        for (const wheel of vehicle.userData.frontWheels as T.Group[]) wheel.rotation.y = world.steer * 0.5;
      } else {
        vehicle.rotation.order = "YXZ";
        vehicle.rotation.z = -world.steer * Math.min(1, pace / 5) * 0.24;
      }
    }
    if (walk) this.walker.place(world.position, world.angle, world.speed, dt);
    if (!train) {
      this.shadow.position.set(x, 0.085, z);
      this.shadow.rotation.set(-Math.PI / 2, world.angle, 0, "YXZ");
      this.shadow.scale.set(car ? 1.38 : walk ? 0.38 : 0.55, car ? 2.5 : walk ? 0.35 : 1.14, 1);
    }
    this.shadow.visible = !train;
    for (let i = 0; world.hasTrain && i < this.train.length; i++) {
      const unit = this.train[i];
      const at = world.train.distance - i * 19.2 * world.train.direction;
      const { x: tx, z: tz, height, heading } = this.scenery.pose(at);
      unit.position.set(tx, height + 0.24, tz);
      const slope = Math.atan2(this.scenery.height(at + 7) - this.scenery.height(at - 7), 14);
      unit.rotation.set(-slope * world.train.direction, heading + (world.train.direction < 0 ? Math.PI : 0), 0, "YXZ");
    }
    const seated = train && this.trainView !== "outside";
    // Preserve more of the street or cabin in a tall phone viewport.
    const portraitFov = T.MathUtils.radToDeg(2 * Math.atan(0.39 / this.camera.aspect));
    const fov = Math.max(seated ? 72 : 62, Math.min(87, portraitFov));
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    if (this.cabin) {
      this.cabin.visible = seated;
      this.train[0].visible = !seated;
      if (seated) {
        this.cabin.position.copy(this.train[0].position);
        this.cabin.rotation.copy(this.train[0].rotation);
        // +x is the left side of the carriage. You sit in the window seat of the middle bay.
        const side = this.trainSeat === "left" ? 1 : -1;
        this.passenger.model.position.set(side * 1.1, 1.47, -0.06);
        this.passenger.windowSide = side;
        this.passenger.update(dt, world.train.speed, this.beat);
        if (this.trainView === "you") {
          // From across the aisle, a seat ahead: you, your book or music, and the window.
          this.camera.position.copy(this.cabin.localToWorld(this.cameraTarget.set(-side * 0.2, 2.3, 1.42)));
          this.camera.lookAt(this.cabin.localToWorld(this.lookAt.set(side * 1.05, 1.86, -0.12)));
        } else {
          // Over your shoulder, looking out of the window.
          this.camera.position.copy(this.cabin.localToWorld(this.cameraTarget.set(side * 0.5, 2.66, -0.72)));
          this.camera.lookAt(this.cabin.localToWorld(this.lookAt.set(side * 2.9, 1.9, 1.25)));
        }
        this.walker.model.visible = false;
        this.renderer.render(this.scene, this.camera);
        this.lastPosition = world.position;
        this.seated = true;
        return;
      }
    }
    const warp = this.seated || !this.lastPosition || distance(this.lastPosition, world.position) > 18;
    this.seated = false;
    this.cameraAngle = warp ? world.angle : mixAngle(this.cameraAngle, world.angle, 1 - Math.exp(-dt * (car ? 3.6 : 5.4)));
    const dx = Math.sin(this.cameraAngle);
    const dz = Math.cos(this.cameraAngle);
    const closeCar = car && this.nearCamera;
    // Frame both coaches in portrait. The road camera preference stays on the road.
    const portrait = this.camera.aspect < 0.85;
    const tail = train ? (portrait ? 47 : 36) : walk ? (this.nearCamera ? 2.7 : 4.7)
      : this.nearCamera ? (car ? 5.3 : 2.5) : (car ? 8.3 : 6.2);
    const railHeight = train ? this.scenery.height(world.train.distance) : 0;
    const lift = train ? (portrait ? 15 : 13) : walk ? (this.nearCamera ? 1.94 : 2.75)
      : this.nearCamera ? (car ? 3.1 : 2.6) : (car ? 4.1 : 3.65);
    const side = train ? (portrait ? 7 : 13) : closeCar ? 1.4 : 0;
    const lookAhead = train ? (portrait ? -9 : 1) : walk ? 3.6 : closeCar ? 4.2 : car ? 7.2 : 9;
    const cameraX = x - dx * tail + dz * side;
    const cameraZ = z - dz * tail - dx * side;
    const viewHeight = train ? lift + railHeight : this.scenery.roadCameraHeight(cameraX, cameraZ, lift);
    this.cameraTarget.set(cameraX, viewHeight, cameraZ);
    if (!train) {
      const clearance = this.clearCamera(world.position, this.cameraTarget);
      if (clearance < 2) this.cameraTarget.y = Math.min(viewHeight, (walk ? 1.65 : 2.25) + clearance * 0.45);
    }
    this.camera.position.lerp(this.cameraTarget, warp ? 1 : 1 - Math.exp(-dt * 8));
    if (!train) {
      const eye = this.camera.position;
      const clearance = this.clearCamera(world.position, eye);
      if (clearance < 2) eye.y = Math.min(eye.y, this.cameraTarget.y);
      eye.y = this.scenery.roadCameraHeight(eye.x, eye.z, eye.y);
    }
    this.walker.model.visible = walk && Math.hypot(x - this.camera.position.x, z - this.camera.position.z) >= 0.8;
    this.lookAt.set(x + dx * lookAhead, train ? 2.8 + railHeight : 1.45, z + dz * lookAhead);
    this.camera.lookAt(this.lookAt);
    this.renderer.render(this.scene, this.camera);
    this.lastPosition = world.position;
  }
}

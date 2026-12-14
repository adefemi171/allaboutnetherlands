import * as T from "three";
import type { Point } from "./data";
import type { Peer } from "./rooms";
import { vehicleLamps, type VehicleLamps } from "./road-lighting";
import { mixAngle } from "./simulation";
import type { CarPose } from "./traffic";
import { vehiclesOverlap, type RoadPose } from "./vehicle-contact";

import { coachwork, paintwork } from "./bodywork";

const peerMarker = new T.MeshBasicMaterial({ color: "#95d8ff" });
const diamond = new T.OctahedronGeometry(0.32);

function trafficTemplate(lamps: VehicleLamps) {
  const paint = paintwork("#ffffff");
  return { group: coachwork(paint, lamps, false).group, paint };
}

function model(online: boolean, template: ReturnType<typeof trafficTemplate>) {
  const group = template.group.clone();
  const paint = paintwork("#ffffff");
  for (const part of group.children) {
    if (part instanceof T.Mesh && part.material === template.paint) part.material = paint;
  }
  if (online) {
    const marker = new T.Mesh(diamond, peerMarker);
    marker.position.y = 2.4;
    group.add(marker);
  }
  return { group, paint, color: "" };
}

type RoadCar = ReturnType<typeof model>;

export class RoadCars {
  readonly group = new T.Group();
  private traffic: RoadCar[] = [];
  private online = new Map<string, RoadCar>();
  private target = new T.Vector3();

  private readonly template: ReturnType<typeof trafficTemplate>;

  constructor(lamps = vehicleLamps()) {
    this.template = trafficTemplate(lamps);
  }

  private place(actor: RoadCar, { point, angle, color }: CarPose, blend: number,
    occupied?: (pose: RoadPose) => boolean): RoadPose | null {
    const [x, z] = point;
    const previous: RoadPose = { point: [actor.group.position.x, actor.group.position.z], angle: actor.group.rotation.y };
    if (!actor.group.visible || Math.hypot(x - previous.point[0], z - previous.point[1]) > 25) blend = 1;
    const next: RoadPose = {
      point: [previous.point[0] + (x - previous.point[0]) * blend, previous.point[1] + (z - previous.point[1]) * blend],
      angle: mixAngle(previous.angle, angle, blend),
    };
    if (occupied?.(next)) {
      if (actor.group.visible && !occupied(previous)) return previous;
      if (occupied({ point, angle })) {
        actor.group.visible = false;
        return null;
      }
      next.point = point;
      next.angle = angle;
    }
    actor.group.position.copy(this.target.set(next.point[0], 0.075, next.point[1]));
    actor.group.rotation.y = next.angle;
    actor.group.visible = true;
    if (actor.color !== color) {
      actor.paint.color.set(color);
      actor.color = color;
    }
    return next;
  }

  update(traffic: CarPose[], peers: Peer[], player: Point, dt: number,
    occupied: (pose: RoadPose) => boolean): Peer[] {
    for (let i = 0; i < traffic.length; i++) {
      if (!this.traffic[i]) {
        this.traffic[i] = model(false, this.template);
        this.group.add(this.traffic[i].group);
      }
      this.place(this.traffic[i], traffic[i], 1);
    }
    for (let i = traffic.length; i < this.traffic.length; i++) this.traffic[i].group.visible = false;

    const present = new Set<string>();
    const visible: Peer[] = [];
    for (const peer of peers) {
      if (Math.hypot(peer.point[0] - player[0], peer.point[1] - player[1]) > 700) continue;
      present.add(peer.id);
      let actor = this.online.get(peer.id);
      if (!actor) {
        actor = model(true, this.template);
        actor.group.visible = false;
        this.online.set(peer.id, actor);
        this.group.add(actor.group);
      }
      const pose = this.place(actor, peer, 1 - Math.exp(-dt * 12),
        (candidate) => occupied(candidate) || visible.some((other) => vehiclesOverlap(candidate, other)));
      if (pose) visible.push({ ...peer, point: pose.point, angle: pose.angle });
    }
    for (const [id, actor] of this.online) {
      if (present.has(id)) continue;
      this.group.remove(actor.group);
      actor.paint.dispose();
      this.online.delete(id);
    }
    return visible;
  }
}

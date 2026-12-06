import { clamp } from '../core/math.js';

const LOOK_AHEAD_BASE = 12.5;
const MIN_LANE_OFFSET = 1.20;

function wrapAngle(angle) {
  let wrapped = (angle + Math.PI) % (Math.PI * 2);
  if (wrapped < 0) wrapped += Math.PI * 2;
  return wrapped - Math.PI;
}

function createRandom(seed) {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * Route-following controller for one AI vehicle. It returns ordinary Car.update
 * controls; all tire forces, slope response, suspension and static collisions
 * continue to be solved by the existing player/vehicle physics implementation.
 */
export class TrafficAgent {
  constructor({ id, car, edgeId, distance = 0, seed = 1, laneOffset = MIN_LANE_OFFSET }) {
    if (!car) throw new TypeError('TrafficAgent requires a Car instance');
    this.id = String(id);
    this.car = car;
    this.edgeId = edgeId;
    this.distance = Math.max(0, distance);
    this.nextEdgeId = null;
    this.laneOffset = Math.max(0.9, Math.min(1.75, laneOffset));
    this.random = createRandom(seed);
    this.stuckTimer = 0;
    this.distanceTravelled = 0;
    this.lastX = car.x;
    this.lastZ = car.z;
    this.active = true;
    this.behavior = 'cruising';
    this.desiredSpeed = 0;
  }

  rebase(network, maxDistance = 34) {
    const nearest = network.findNearestEdge(this.car.x, this.car.z, this.car.yaw, maxDistance);
    if (!nearest) return false;
    this.edgeId = nearest.edgeId;
    this.distance = nearest.distance;
    this.nextEdgeId = null;
    return true;
  }

  _nextEdge(network) {
    if (this.nextEdgeId !== null && network.getEdge(this.nextEdgeId)) return network.getEdge(this.nextEdgeId);
    this.nextEdgeId = network.chooseNextEdge(this.edgeId, this.random);
    return network.getEdge(this.nextEdgeId);
  }

  update(dt, { network, leadDistance = Infinity } = {}) {
    const edge = network?.getEdge(this.edgeId);
    if (!edge) {
      this.behavior = 'recovery';
      return { throttle: 0, brake: 1, steer: 0, handbrake: false, boost: false };
    }

    const projectedSpeed = this.car.vx * edge.tx + this.car.vz * edge.tz;
    this.distance += Math.max(0, projectedSpeed) * dt;
    this.distanceTravelled += Math.max(0, projectedSpeed) * dt;

    let currentEdge = network.getEdge(this.edgeId);
    let transitionGuard = 0;
    while (currentEdge && this.distance >= currentEdge.length && transitionGuard++ < 4) {
      this.distance -= currentEdge.length;
      let next = this._nextEdge(network);
      if (!next) {
        this.edgeId = null;
        this.nextEdgeId = null;
        this.behavior = 'dead-end';
        return { throttle: 0, brake: 1, steer: 0, handbrake: false, boost: false };
      }
      this.edgeId = next.id;
      this.nextEdgeId = null;
      currentEdge = next;
    }
    if (!currentEdge) return { throttle: 0, brake: 1, steer: 0, handbrake: false, boost: false };

    const remaining = Math.max(0, currentEdge.length - this.distance);
    const speed = Math.max(0, this.car.forwardSpeed || 0);
    const lookAhead = clamp(LOOK_AHEAD_BASE + speed * 0.30, 12, 24);
    const nextEdge = remaining <= Math.max(lookAhead * 1.75, 22) ? this._nextEdge(network) : null;
    let target;
    if (remaining >= lookAhead || !nextEdge) {
      target = network.pointAt(currentEdge.id, Math.min(currentEdge.length, this.distance + lookAhead), this.laneOffset);
    } else {
      const intoNext = Math.min(nextEdge.length * 0.88, lookAhead - remaining);
      target = network.pointAt(nextEdge.id, intoNext, this.laneOffset);
    }
    if (!target) return { throttle: 0, brake: 1, steer: 0, handbrake: false, boost: false };

    const dx = target.x - this.car.x;
    const dz = target.z - this.car.z;
    const targetYaw = Math.atan2(dx, -dz);
    const headingError = wrapAngle(targetYaw - this.car.yaw);
    const steer = clamp(headingError / 0.48, -1, 1);

    let targetSpeed = Math.min(currentEdge.speedLimit, (this.car.spec.topSpeed || 180) / 3.6 * 0.76);
    if (nextEdge && remaining < Math.max(lookAhead * 1.4, 18)) {
      const dot = clamp(currentEdge.tx * nextEdge.tx + currentEdge.tz * nextEdge.tz, -1, 1);
      const turnAngle = Math.acos(dot);
      const turnSpeed = clamp(20.5 - turnAngle * 10.5, 7.5, 20.5);
      targetSpeed = Math.min(targetSpeed, turnSpeed);
    }

    if (Number.isFinite(leadDistance)) {
      const safeGap = Math.max(0, leadDistance - 5.5);
      const followingFactor = clamp(safeGap / 21, 0.12, 1);
      targetSpeed *= followingFactor;
    }
    this.desiredSpeed = targetSpeed;

    const speedError = targetSpeed - speed;
    const throttle = speedError > 1.15 ? clamp(0.42 + speedError * 0.23, 0.42, 1) : 0;
    const brake = speedError < -1.4 ? clamp((-speedError - 1.0) * 0.22, 0.12, 1) : 0;
    this.behavior = Number.isFinite(leadDistance) && leadDistance < 24
      ? 'following'
      : Math.abs(headingError) > 0.42 ? 'turning' : 'cruising';

    if (speed < 0.35 && throttle > 0.5) this.stuckTimer += dt;
    else this.stuckTimer = Math.max(0, this.stuckTimer - dt * 1.8);
    this.lastX = this.car.x;
    this.lastZ = this.car.z;

    return { throttle, brake, steer, handbrake: false, boost: false };
  }
}

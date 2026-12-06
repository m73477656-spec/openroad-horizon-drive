import { Car } from '../vehicles/car.js';
import { CARS } from '../vehicles/cars.js';
import { visualFor } from '../vehicles/vehicle-cache.js';
import { RoadNetwork } from './road-network.js';
import { TrafficAgent } from './traffic-agent.js';

function createRandom(seed) {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function distanceBetween(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/**
 * Owns active AI vehicles, their shared road graph, spawn/despawn policy and
 * rendering. It deliberately delegates all car physics to Car.update().
 */
export class TrafficManager {
  constructor(gl, { maxAgents = 14, networkRange = 540, rebuildDistance = null, spawnMinDistance = 100, spawnMaxDistance = 390, seed = 0x0a71c, carFactory = null } = {}) {
    this.gl = gl;
    this.carFactory = carFactory || ((spec, x, z) => new Car(spec, visualFor(this.gl, spec), x, z));
    this.maxAgents = Math.max(0, Math.min(24, Math.floor(maxAgents)));
    this.networkRange = networkRange;
    // Rebuilding the road graph is CPU-heavy and synchronous. Keep the 540 m
    // graph coverage, but refresh at roughly two thirds of its radius rather than
    // every 190 m. Agents remain inside the old graph until the replacement exists.
    this.rebuildDistance = Number.isFinite(rebuildDistance)&&rebuildDistance>0
      ? rebuildDistance : Math.min(360,Math.max(120,networkRange*.67));
    this.spawnMinDistance = spawnMinDistance;
    this.spawnMaxDistance = spawnMaxDistance;
    this.seed = seed >>> 0;
    this.random = createRandom(this.seed);
    this.network = new RoadNetwork();
    this.agents = [];
    this.mapSeed = null;
    this.networkCenter = [NaN, NaN];
    this.nextAgentId = 1;
    this.elapsed = 0;
    this.spawnCooldown = 0;
    this.lastStats = { roads: 0, sourceSegments: 0, intersections: 0, nodes: 0, edges: 0 };
    this.enabled = true;
  }

  invalidate() {
    this.network.ready = false;
    this.mapSeed = null;
    this.networkCenter = [NaN, NaN];
    this.spawnCooldown = 0;
    this.agents.length = 0;
  }

  _rebuild(world, player) {
    this.lastStats = this.network.rebuild(world, player.x, player.z, this.networkRange);
    this.mapSeed = world.mapSeed ?? null;
    this.networkCenter = [player.x, player.z];
    this.spawnCooldown = 0;
    const retained = [];
    for (const agent of this.agents) {
      if (distanceBetween(agent.car, player) > this.networkRange * 0.86) continue;
      if (agent.rebase(this.network, 42)) retained.push(agent);
    }
    this.agents = retained;
  }

  _needsRebuild(world, player) {
    if (!this.network.ready || this.mapSeed !== (world.mapSeed ?? null)) return true;
    return Math.hypot(player.x - this.networkCenter[0], player.z - this.networkCenter[1]) >= this.rebuildDistance;
  }

  _spawnOne(world, player) {
    const edge = this.network.findSpawnEdge(player.x, player.z, this.random, this.spawnMinDistance, this.spawnMaxDistance);
    if (!edge) return false;
    const distance = edge.length * (0.18 + this.random() * 0.64);
    const point = this.network.pointAt(edge.id, distance, 1.35);
    if (!point) return false;

    // Keep the initial traffic ring open around the player's car and existing agents.
    if (distanceBetween(point, player) < 58) return false;
    if (this.agents.some(agent => distanceBetween(point, agent.car) < 24)) return false;

    const specIndex = Math.floor(this.random() * CARS.length);
    const spec = CARS[specIndex];
    const car = this.carFactory(spec, point.x, point.z);
    car.yaw = point.yaw;
    car.y = world.surfaceHeightAt?.(car.x, car.z, car.yaw)
      ?? world.roadHeightAt?.(car.x, car.z)
      ?? world.heightAt?.(car.x, car.z)
      ?? 0;
    car.y -= 0.015;
    const agent = new TrafficAgent({
      id: `traffic-${String(this.nextAgentId++).padStart(3, '0')}`,
      car,
      edgeId: edge.id,
      distance,
      seed: Math.floor(this.random() * 0xffffffff),
      laneOffset: 1.35,
    });
    this.agents.push(agent);
    return true;
  }

  _leadDistance(agent, player) {
    const car = agent.car;
    const forwardX = Math.sin(car.yaw);
    const forwardZ = -Math.cos(car.yaw);
    const rightX = Math.cos(car.yaw);
    const rightZ = Math.sin(car.yaw);
    let nearest = Infinity;
    const check = other => {
      const dx = other.x - car.x;
      const dz = other.z - car.z;
      const forward = dx * forwardX + dz * forwardZ;
      if (forward <= 0 || forward >= nearest) return;
      const lateral = Math.abs(dx * rightX + dz * rightZ);
      const otherForwardX = Math.sin(other.yaw || 0);
      const otherForwardZ = -Math.cos(other.yaw || 0);
      const sameDirection = otherForwardX * forwardX + otherForwardZ * forwardZ > 0.50;
      if (lateral < 2.2 && sameDirection) nearest = forward;
    };
    check(player);
    for (const other of this.agents) if (other !== agent) check(other.car);
    return nearest;
  }

  update(dt, player, world, frameEnvironment = null) {
    if (!this.enabled || !player || !world) return;
    dt = Math.max(0, Math.min(0.04, dt || 0));
    this.elapsed += dt;
    if (this._needsRebuild(world, player)) this._rebuild(world, player);
    if (!this.network.ready) return;

    const survivors = [];
    for (const agent of this.agents) {
      const distance = distanceBetween(agent.car, player);
      if (distance > this.networkRange * 0.90 || !this.network.getEdge(agent.edgeId)) continue;
      if (agent.stuckTimer > 8) {
        if (!agent.rebase(this.network, 34)) continue;
        agent.stuckTimer = 0;
      }
      survivors.push(agent);
    }
    this.agents = survivors;

    this.spawnCooldown = Math.max(0, this.spawnCooldown - dt);
    if (this.agents.length < this.maxAgents && this.spawnCooldown <= 0) {
      const spawned = this._spawnOne(world, player);
      // Stagger visual vehicle creation across frames instead of sorting and
      // scanning the full road graph repeatedly in a single frame.
      this.spawnCooldown = spawned ? 0.10 : 0.65;
    }

    for (const agent of this.agents) {
      const leadDistance = this._leadDistance(agent, player);
      const controls = agent.update(dt, { network: this.network, leadDistance });
      agent.car.update(dt, controls, world, frameEnvironment);
    }
  }

  draw(renderer, time = 0) {
    for (const agent of this.agents) {
      if (!agent.active) continue;
      agent.car.draw(renderer, time, false);
    }
  }

  getStats() {
    return {
      ...this.lastStats,
      activeAgents: this.agents.length,
      maxAgents: this.maxAgents,
      mapSeed: this.mapSeed,
    };
  }

  dispose() {
    this.agents.length = 0;
    this.network.nodes.length = 0;
    this.network.edges.length = 0;
    this.network.outgoing.clear();
    this.network.ready = false;
  }
}

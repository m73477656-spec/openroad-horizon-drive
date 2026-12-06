import assert from 'node:assert/strict';
import { RoadNetwork } from '../../../src/traffic/road-network.js';
import { TrafficAgent } from '../../../src/traffic/traffic-agent.js';
import { TrafficManager } from '../../../src/traffic/traffic-manager.js';
import { Car } from '../../../src/vehicles/car.js';
import { CARS } from '../../../src/vehicles/cars.js';
import { World, MAPS } from '../../../src/world/world.js';
import { readFile } from 'node:fs/promises';

const mainSource = await readFile(new URL('../../../src/app/main.js', import.meta.url), 'utf8');
assert.ok(mainSource.includes('traffic.update(dt,car,world)'), 'main game loop must update AI traffic');
assert.ok(mainSource.includes('traffic.draw(renderer,now*.001)'), 'main game loop must render AI traffic');
assert.ok(mainSource.includes('traffic.invalidate()'), 'map/menu changes must invalidate stale traffic routes');

const world = {
  mapSeed: 42,
  mapRoadFeatures() {
    return [
      { type: 'primary', points: [[-100, 0], [100, 0]] },
      { type: 'secondary', points: [[0, 100], [0, -100]] },
    ];
  },
  roadInfoAt() { return { heightOffset: 0 }; },
};

const network = new RoadNetwork();
const stats = network.rebuild(world, 0, 0, 220);
assert.equal(stats.roads, 2, 'both source roads must be represented');
assert.equal(stats.intersections, 1, 'crossing roads must create one junction');
assert.equal(stats.nodes, 5, 'the crossing must split both road segments into four branches');
assert.equal(stats.edges, 8, 'each of four physical branches must be represented in both directions');

const junction = network.nodes.find(node => Math.hypot(node.x, node.z) < 0.01);
assert.ok(junction, 'intersection center node must exist');
assert.equal(network.outgoingEdges(junction.id).length, 4, 'junction must expose four valid outgoing directions');

const eastbound = network.edges.find(edge => edge.ax < -1 && Math.abs(edge.az) < 0.01 && Math.abs(edge.bz) < 0.01 && edge.bx > edge.ax);
assert.ok(eastbound, 'eastbound directed edge must exist');
const eastLane = network.pointAt(eastbound.id, eastbound.length * 0.5, 1.35);
const reverse = network.edges.find(edge => edge.from === eastbound.to && edge.to === eastbound.from);
assert.ok(reverse, 'opposite direction edge must exist');
const westLane = network.pointAt(reverse.id, reverse.length * 0.5, 1.35);
assert.ok(eastLane.z > 0, 'eastbound traffic must use its right-hand side of the road');
assert.ok(westLane.z < 0, 'westbound traffic must use the opposite lane');

const northbound = network.findNearestEdge(1.35, 30, 0, 4);
assert.ok(northbound, 'nearest-road lookup must find the northbound lane');
assert.ok(Math.abs(network.getEdge(northbound.edgeId).tx) < 0.01, 'northbound route must preserve its tangent');
assert.ok(network.getEdge(northbound.edgeId).tz < 0, 'northbound route must move toward decreasing Z');

const car = {
  x: 1.35,
  y: 0,
  z: 30,
  yaw: 0,
  vx: 0,
  vz: 0,
  forwardSpeed: 0,
  speedKmh: 0,
  spec: { topSpeed: 180 },
};
const agent = new TrafficAgent({ id: 'test-agent', car, edgeId: northbound.edgeId, distance: northbound.distance, seed: 9 });
const controls = agent.update(1 / 60, { network, leadDistance: Infinity });
assert.ok(controls.throttle > 0, 'AI should accelerate toward its route target');
assert.equal(controls.brake, 0, 'AI should not brake on a clear straight road');
assert.ok(Math.abs(controls.steer) < 0.05, 'AI should hold a straight route without steering oscillation');
assert.equal(controls.handbrake, false, 'ordinary traffic should not use the handbrake');
assert.equal(controls.boost, false, 'traffic must not consume player nitro');

const followingControls = agent.update(1 / 60, { network, leadDistance: 8 });
assert.ok(followingControls.throttle < controls.throttle, 'AI should reduce throttle when following a close vehicle');
assert.equal(agent.behavior, 'following', 'close lead vehicles should select the following behavior');

const deterministicA = new RoadNetwork();
const deterministicB = new RoadNetwork();
deterministicA.rebuild(world, 0, 0, 220);
deterministicB.rebuild(world, 0, 0, 220);
assert.deepEqual(deterministicA.edges, deterministicB.edges, 'same road inputs must produce the same directed graph');

// Run the exact road extraction and graph generation against every shipped map.
const realWorld = new World(null, { worker: false });
const realNetwork = new RoadNetwork();
const perMapStats = [];
for (const map of MAPS) {
  realWorld.setMap(map.id);
  const spawn = realWorld.spawnPoint();
  const mapStats = realNetwork.rebuild(realWorld, spawn.x, spawn.z, 540);
  assert.ok(mapStats.roads > 0, `${map.id} must expose road centerlines`);
  assert.ok(mapStats.edges > 100, `${map.id} must provide a useful AI graph`);
  assert.ok(mapStats.nodes > 20, `${map.id} must provide connected navigation nodes`);
  perMapStats.push({ id: map.id, roads: mapStats.roads, intersections: mapStats.intersections, edges: mapStats.edges });
}

// Exercise the manager and the real Car.update() physics with a lightweight,
// flat-road World adapter. No WebGL context is needed for this simulation test.
const flatWorld = {
  mapSeed: 77,
  mapRoadFeatures() {
    return [
      { type: 'primary', points: [[-260, 0], [260, 0]] },
      { type: 'secondary', points: [[0, 260], [0, -260]] },
    ];
  },
  roadInfoAt() { return { heightOffset: 0 }; },
  surfaceInfoAt() { return { type: 'asphalt', grip: 1, rolling: 0.018, speed: 1 }; },
  environment() { return { grip: 1 }; },
  surfaceHeightAt() { return 0; },
  heightAt() { return 0; },
  resolveVehicleCollision(x, z, vx, vz) { return { x, z, vx, vz, hit: false, impact: 0, type: '' }; },
};
const testCarFactory = (spec, x, z) => new Car(spec, { wheelRadius: 0.405 }, x, z);
const manager = new TrafficManager(null, {
  maxAgents: 4,
  networkRange: 300,
  spawnMinDistance: 45,
  spawnMaxDistance: 245,
  seed: 123,
  carFactory: testCarFactory,
});
const player = new Car(CARS[0], { wheelRadius: 0.405 }, 0, 0);
player.y = 0;
manager.update(1 / 60, player, flatWorld);
assert.ok(manager.agents.length > 0, 'traffic manager must spawn AI vehicles on available roads');
for (let frame = 0; frame < 360; frame++) manager.update(1 / 60, player, flatWorld);
assert.ok(manager.agents.length > 0, 'AI vehicles should remain active while they are inside the streaming radius');
assert.ok(manager.agents.some(agent => agent.car.speedKmh > 8), 'AI vehicles must use Car.update() to accelerate and move');
for (const agent of manager.agents) {
  assert.ok(Number.isFinite(agent.car.x) && Number.isFinite(agent.car.z), 'AI positions must remain finite');
  assert.ok(Number.isFinite(agent.car.yaw), 'AI headings must remain finite');
}
manager.dispose();

// Verify the complete manager on the actual Horizon Valley road sampler too.
realWorld.setMap('horizon-valley');
const realSpawn = realWorld.spawnPoint();
const realPlayer = new Car(CARS[0], { wheelRadius: 0.405 }, realSpawn.x, realSpawn.z);
realPlayer.y = realSpawn.y;
const realManager = new TrafficManager(null, {
  maxAgents: 6,
  networkRange: 540,
  spawnMinDistance: 80,
  spawnMaxDistance: 390,
  seed: 456,
  carFactory: testCarFactory,
});
for (let frame = 0; frame < 300; frame++) realManager.update(1 / 60, realPlayer, realWorld);
assert.ok(realManager.agents.length >= 3, 'real map should sustain several active traffic agents');
assert.ok(realManager.agents.some(agent => agent.car.speedKmh > 8), 'real-map AI vehicles must accelerate');
for (const agent of realManager.agents) {
  const roadInfo = realWorld.roadInfoAt(agent.car.x, agent.car.z, agent.car.yaw);
  assert.ok(roadInfo.distance <= roadInfo.asphaltHalfWidth + 0.6, 'real-map AI vehicles must remain within the asphalt envelope');
}
realManager.dispose();


// Road-network rebuilds are a synchronous CPU workload. The manager should
// reuse its existing graph until the configured refresh distance is reached.
let roadFeatureBuilds=0;
const cadenceWorld={
  mapSeed:91,
  mapRoadFeatures(x,z,range){
    roadFeatureBuilds++;
    return [{type:'primary',points:[[x-range,z],[x+range,z]]}];
  },
  roadInfoAt(){return {heightOffset:0};}
};
const cadenceManager=new TrafficManager(null,{maxAgents:0,networkRange:540});
const cadencePlayer={x:0,z:0};
cadenceManager.update(1/60,cadencePlayer,cadenceWorld);
assert.equal(roadFeatureBuilds,1,'traffic road graph must build on first update');
assert.equal(cadenceManager.rebuildDistance,360,'default road graph refresh distance must retain a 360 m safety margin');
cadencePlayer.x=200;cadenceManager.update(1/60,cadencePlayer,cadenceWorld);
cadencePlayer.x=359.9;cadenceManager.update(1/60,cadencePlayer,cadenceWorld);
assert.equal(roadFeatureBuilds,1,'road graph must not rebuild on every short movement interval');
cadencePlayer.x=360.1;cadenceManager.update(1/60,cadencePlayer,cadenceWorld);
assert.equal(roadFeatureBuilds,2,'road graph must refresh after the larger movement threshold');
cadenceManager.dispose();

console.log(`Traffic AI checks passed: synthetic graph ${stats.nodes} nodes/${stats.edges} edges; ${MAPS.length} maps verified; flat-road and generated-world AI simulations passed.`);


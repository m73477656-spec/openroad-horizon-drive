import assert from 'node:assert/strict';
import { World } from '../../../src/world/world.js';
import { ROAD_TYPES } from '../../../src/world/road-types.js';

const expected = ['primary', 'secondary', 'diagonal', 'loop', 'highway', 'mountain', 'coastal'];
assert.deepEqual(Object.keys(ROAD_TYPES), expected, 'all seven road families must be defined centrally');
for (const [name, road] of Object.entries(ROAD_TYPES)) {
  assert.ok(road.halfWidth > road.asphaltHalfWidth, `${name} needs an asphalt lane and shoulder`);
  assert.ok(road.asphaltHalfWidth > 0 && road.roadOffset > road.shoulderOffset, `${name} must have valid surface offsets`);
  assert.ok(road.lanes === 2 || road.lanes === 4, `${name} must have two or four lanes`);
}
assert.equal(ROAD_TYPES.highway.lanes, 4, 'highway must expose four lanes');

const world = new World({});
const targets = [
  { map: 'horizon-valley', type: 'highway' },
  { map: 'alpine-crown', type: 'mountain' },
  { map: 'azure-coast', type: 'coastal' }
];
for (const target of targets) {
  world.setMap(target.map);
  const spawn = world.spawnPoint();
  const roads = world.mapRoadFeatures(spawn.x, spawn.z, 1450);
  const road = roads.find(item => item.type === target.type);
  assert.ok(road, `${target.type} route must be generated and exposed to the minimap`);
  const index = Math.max(1, Math.min(road.points.length - 2, Math.floor(road.points.length * .48)));
  const point = road.points[index], before = road.points[index - 1], after = road.points[index + 1];
  const yaw = Math.atan2(after[0] - before[0], -(after[1] - before[1]));
  const info = world.roadInfoAt(point[0], point[1], yaw);
  assert.equal(info.axis, target.type, `${target.type} must resolve through roadInfoAt`);
  assert.ok(info.distance < .5, `${target.type} road query must project onto its generated centerline`);
  assert.equal(world.surfaceAt(point[0], point[1], yaw), 'asphalt', `${target.type} must be physically drivable`);
}
world.dispose();
console.log('Road types smoke test passed:', { roadTypes: expected.length, specializedRoutes: targets.map(item => item.type) });

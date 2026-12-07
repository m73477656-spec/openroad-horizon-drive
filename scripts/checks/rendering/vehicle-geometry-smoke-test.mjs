import assert from 'node:assert/strict';
import { buildCarVisual, CAR_DESIGNS } from '../../../src/vehicles/car.js';
import { CARS } from '../../../src/vehicles/cars.js';

function quadCornerKey(mesh, firstVertex) {
  const corners = new Set();
  for (let vertex = firstVertex; vertex < firstVertex + 6; vertex++) {
    const offset = vertex * 3;
    corners.add([
      mesh.position[offset], mesh.position[offset + 1], mesh.position[offset + 2]
    ].map(value => Number(value).toFixed(5)).join(','));
  }
  assert.equal(corners.size, 4, 'a quad surface must contain exactly four unique corner positions');
  return [...corners].sort().join('|');
}

function exactDuplicateTriangleCount(mesh) {
  const seen = new Set();
  let duplicates = 0;
  for (let vertex = 0; vertex < mesh.count; vertex += 3) {
    const points = [];
    for (let corner = 0; corner < 3; corner++) {
      const offset = (vertex + corner) * 3;
      points.push([
        mesh.position[offset], mesh.position[offset + 1], mesh.position[offset + 2]
      ].map(value => Number(value).toFixed(5)).join(','));
    }
    const key = points.sort().join('|');
    if (seen.has(key)) duplicates++;
    else seen.add(key);
  }
  return duplicates;
}

let checkedQuads = 0;
const seenDesigns = new Set();
let totalDetailVertices = 0;
const detailVertexCounts = [];
for (const spec of CARS) {
  const visual = buildCarVisual(null, spec);
  seenDesigns.add(visual.design);
  assert.ok(visual.details, `${spec.id}: every catalog vehicle must have supplementary exterior detail geometry`);
  assert.ok(visual.details.count >= 1400, `${spec.id}: exterior detail mesh must include the complete detail package`);
  totalDetailVertices += visual.details.count;
  detailVertexCounts.push(visual.details.count);
  for (const [part, mesh] of Object.entries(visual)) {
    if (!mesh || typeof mesh !== 'object' || !Number.isInteger(mesh.count)) continue;
    assert.ok(mesh.position?.length === mesh.count * 3, `${spec.id}/${part}: position array must match vertex count`);
    assert.ok(mesh.normal?.length === mesh.count * 3, `${spec.id}/${part}: normal array must match vertex count`);
    for (const value of mesh.position) assert.ok(Number.isFinite(value), `${spec.id}/${part}: position must be finite`);
    for (const value of mesh.normal) assert.ok(Number.isFinite(value), `${spec.id}/${part}: normal must be finite`);
    assert.equal(exactDuplicateTriangleCount(mesh), 0, `${spec.id}/${part}: exact duplicate coplanar triangles can cause z-fighting`);
  }

  const wheel = visual.wheels;
  // wheelMesh emits four separate quads per each of its 24 tread segments:
  // tread, left sidewall, right sidewall and inner rim barrel.
  for (let segment = 0; segment < 24; segment++) {
    const firstVertex = segment * 24;
    const keys = [0, 6, 12, 18].map(offset => quadCornerKey(wheel, firstVertex + offset));
    assert.equal(new Set(keys).size, 4, `${spec.id}: tread/sidewall/rim surfaces must not occupy the same geometric quad`);
    checkedQuads += 4;
  }
  assert.ok(visual.wheelRadius <= 0.38 && visual.wheelRadius >= 0.36, `${spec.id}: tyre radius must stay below the upper body silhouette`);
  assert.ok(wheel.count >= 5000, `${spec.id}: wheels must include tread blocks, wheel bolts and rotor details`);
}

assert.equal(CARS.length, 70, 'the complete 70-car catalog must remain available');
assert.equal(seenDesigns.size, CAR_DESIGNS.length, 'every designed body family must be represented by the catalog');
for (const design of CAR_DESIGNS) assert.ok(seenDesigns.has(design), `catalog must include the ${design} body family`);

console.log('Vehicle geometry smoke test passed:', {
  catalogCars: CARS.length,
  bodyFamilies: seenDesigns.size,
  detailVertexRangePerCar: [Math.min(...detailVertexCounts), Math.max(...detailVertexCounts)],
  totalDetailVertices,
  checkedWheelQuads: checkedQuads,
  duplicateTriangles: 0,
  coplanarTreadSidewallDuplicates: 0,
  finitePositionsAndNormals: true
});

const DEFAULT_SPEED_LIMITS = Object.freeze({
  highway: 30,
  primary: 22,
  coastal: 18,
  diagonal: 17,
  secondary: 16,
  loop: 13,
  mountain: 11,
});

const EPSILON = 1e-7;
const NODE_QUANTIZATION = 2;

function cross(ax, az, bx, bz) {
  return ax * bz - az * bx;
}

function distance2D(ax, az, bx, bz) {
  return Math.hypot(bx - ax, bz - az);
}

function segmentIntersection(a, b, c, d) {
  const rx = b[0] - a[0];
  const rz = b[1] - a[1];
  const sx = d[0] - c[0];
  const sz = d[1] - c[1];
  const denominator = cross(rx, rz, sx, sz);
  if (Math.abs(denominator) < EPSILON) return null;

  const qpx = c[0] - a[0];
  const qpz = c[1] - a[1];
  const t = cross(qpx, qpz, sx, sz) / denominator;
  const u = cross(qpx, qpz, rx, rz) / denominator;
  if (t < -EPSILON || t > 1 + EPSILON || u < -EPSILON || u > 1 + EPSILON) return null;
  return {
    t: Math.max(0, Math.min(1, t)),
    u: Math.max(0, Math.min(1, u)),
    x: a[0] + rx * t,
    z: a[1] + rz * t,
  };
}

function headingFromVector(dx, dz) {
  return Math.atan2(dx, -dz);
}

function wrapAngle(angle) {
  let wrapped = (angle + Math.PI) % (Math.PI * 2);
  if (wrapped < 0) wrapped += Math.PI * 2;
  return wrapped - Math.PI;
}

function edgeSpeedLimit(type) {
  return DEFAULT_SPEED_LIMITS[type] || 15;
}

/**
 * Deterministic, directed navigation graph built from the exact road centerlines
 * emitted by World.mapRoadFeatures(). Intersections split line segments into
 * junction nodes; each physical segment is represented in both travel directions.
 */
export class RoadNetwork {
  constructor({ intersectionCellSize = 64, maxSegments = 12000 } = {}) {
    this.intersectionCellSize = intersectionCellSize;
    this.maxSegments = maxSegments;
    this.nodes = [];
    this.edges = [];
    this.outgoing = new Map();
    this.mapSeed = null;
    this.center = [NaN, NaN];
    this.range = 0;
    this.ready = false;
    this.stats = { roads: 0, sourceSegments: 0, intersections: 0, nodes: 0, edges: 0 };
  }

  rebuild(world, centerX, centerZ, range = 520) {
    if (!world || typeof world.mapRoadFeatures !== 'function') {
      throw new TypeError('RoadNetwork.rebuild requires World.mapRoadFeatures()');
    }
    if (!Number.isFinite(centerX) || !Number.isFinite(centerZ) || !(range > 0)) {
      throw new TypeError('RoadNetwork center and range must be finite');
    }

    const roads = world.mapRoadFeatures(centerX, centerZ, range);
    const segments = [];
    for (let roadIndex = 0; roadIndex < roads.length; roadIndex++) {
      const road = roads[roadIndex];
      if (!Array.isArray(road.points) || road.points.length < 2) continue;
      for (let pointIndex = 1; pointIndex < road.points.length; pointIndex++) {
        const a = road.points[pointIndex - 1];
        const b = road.points[pointIndex];
        if (!Array.isArray(a) || !Array.isArray(b) || a.length < 2 || b.length < 2) continue;
        const length = distance2D(a[0], a[1], b[0], b[1]);
        if (!(length > 1.25) || !Number.isFinite(length)) continue;
        segments.push({
          a: [a[0], a[1]],
          b: [b[0], b[1]],
          roadIndex,
          pointIndex: pointIndex - 1,
          type: road.type || 'secondary',
          length,
          split: [0, 1],
        });
        if (segments.length >= this.maxSegments) break;
      }
      if (segments.length >= this.maxSegments) break;
    }

    this._splitAtIntersections(segments, world);
    this._buildDirectedGraph(segments);
    this.mapSeed = world.mapSeed ?? null;
    this.center = [centerX, centerZ];
    this.range = range;
    this.ready = this.edges.length > 0;
    this.stats = {
      roads: roads.length,
      sourceSegments: segments.length,
      intersections: this._intersectionCount || 0,
      nodes: this.nodes.length,
      edges: this.edges.length,
    };
    this._intersectionCount = 0;
    return this.stats;
  }

  _splitAtIntersections(segments, world) {
    const cellSize = this.intersectionCellSize;
    const buckets = new Map();
    const processedPairs = new Set();
    let intersections = 0;

    const insert = (segmentId, segment) => {
      const minCellX = Math.floor(Math.min(segment.a[0], segment.b[0]) / cellSize);
      const maxCellX = Math.floor(Math.max(segment.a[0], segment.b[0]) / cellSize);
      const minCellZ = Math.floor(Math.min(segment.a[1], segment.b[1]) / cellSize);
      const maxCellZ = Math.floor(Math.max(segment.a[1], segment.b[1]) / cellSize);
      for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
        for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
          const key = `${cellX},${cellZ}`;
          let bucket = buckets.get(key);
          if (!bucket) buckets.set(key, bucket = []);
          bucket.push(segmentId);
        }
      }
    };

    segments.forEach((segment, index) => insert(index, segment));
    for (const bucket of buckets.values()) {
      for (let i = 0; i < bucket.length; i++) {
        for (let j = i + 1; j < bucket.length; j++) {
          const firstId = Math.min(bucket[i], bucket[j]);
          const secondId = Math.max(bucket[i], bucket[j]);
          const pairKey = `${firstId}:${secondId}`;
          if (processedPairs.has(pairKey)) continue;
          processedPairs.add(pairKey);

          const first = segments[firstId];
          const second = segments[secondId];
          if (first.roadIndex === second.roadIndex && Math.abs(first.pointIndex - second.pointIndex) <= 1) continue;

          const firstMinX = Math.min(first.a[0], first.b[0]);
          const firstMaxX = Math.max(first.a[0], first.b[0]);
          const firstMinZ = Math.min(first.a[1], first.b[1]);
          const firstMaxZ = Math.max(first.a[1], first.b[1]);
          if (firstMaxX < Math.min(second.a[0], second.b[0]) - 0.01
            || Math.min(first.a[0], first.b[0]) > Math.max(second.a[0], second.b[0]) + 0.01
            || firstMaxZ < Math.min(second.a[1], second.b[1]) - 0.01
            || firstMinZ > Math.max(second.a[1], second.b[1]) + 0.01) continue;

          const hit = segmentIntersection(first.a, first.b, second.a, second.b);
          if (!hit) continue;

          // Elevated highway decks must not become at-grade junctions with the
          // local road below. World.roadInfoAt exposes the same bridge offset used
          // by the road mesh and vehicle surface sampler.
          const involvesHighway = first.type === 'highway' || second.type === 'highway';
          if (involvesHighway && typeof world.roadInfoAt === 'function') {
            const roadInfo = world.roadInfoAt(hit.x, hit.z);
            if (Math.abs(roadInfo?.heightOffset || 0) > 1.0) continue;
          }

          const endpointEpsilon = 0.0005;
          if (hit.t > endpointEpsilon && hit.t < 1 - endpointEpsilon) first.split.push(hit.t);
          if (hit.u > endpointEpsilon && hit.u < 1 - endpointEpsilon) second.split.push(hit.u);
          if (hit.t > endpointEpsilon && hit.t < 1 - endpointEpsilon
            || hit.u > endpointEpsilon && hit.u < 1 - endpointEpsilon) intersections++;
        }
      }
    }
    this._intersectionCount = intersections;
  }

  _buildDirectedGraph(segments) {
    const nodes = [];
    const edges = [];
    const outgoing = new Map();
    const nodeByKey = new Map();

    const getNode = (x, z) => {
      const key = `${Math.round(x * NODE_QUANTIZATION)},${Math.round(z * NODE_QUANTIZATION)}`;
      let nodeId = nodeByKey.get(key);
      if (nodeId !== undefined) return nodes[nodeId];
      nodeId = nodes.length;
      const node = { id: nodeId, x, z };
      nodes.push(node);
      nodeByKey.set(key, nodeId);
      outgoing.set(nodeId, []);
      return node;
    };

    const addEdge = (from, to, type) => {
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const length = Math.hypot(dx, dz);
      if (!(length > 1.0)) return;
      const edge = {
        id: edges.length,
        from: from.id,
        to: to.id,
        ax: from.x,
        az: from.z,
        bx: to.x,
        bz: to.z,
        dx,
        dz,
        tx: dx / length,
        tz: dz / length,
        length,
        type,
        speedLimit: edgeSpeedLimit(type),
      };
      edges.push(edge);
      outgoing.get(from.id).push(edge.id);
    };

    for (const segment of segments) {
      const dx = segment.b[0] - segment.a[0];
      const dz = segment.b[1] - segment.a[1];
      const parameters = [...new Set(segment.split.map(value => Math.max(0, Math.min(1, value)).toFixed(7)))].map(Number).sort((a, b) => a - b);
      let previous = getNode(segment.a[0], segment.a[1]);
      for (let index = 1; index < parameters.length; index++) {
        const t = parameters[index];
        const next = getNode(segment.a[0] + dx * t, segment.a[1] + dz * t);
        if (previous.id !== next.id) {
          addEdge(previous, next, segment.type);
          addEdge(next, previous, segment.type);
        }
        previous = next;
      }
    }

    this.nodes = nodes;
    this.edges = edges;
    this.outgoing = outgoing;
  }

  getEdge(edgeId) {
    return Number.isInteger(edgeId) ? this.edges[edgeId] || null : null;
  }

  outgoingEdges(nodeId) {
    const ids = this.outgoing.get(nodeId) || [];
    return ids.map(id => this.edges[id]).filter(Boolean);
  }

  pointAt(edgeId, distanceAlong, laneOffset = 1.35) {
    const edge = this.getEdge(edgeId);
    if (!edge) return null;
    const t = Math.max(0, Math.min(1, distanceAlong / edge.length));
    const rightX = -edge.tz;
    const rightZ = edge.tx;
    return {
      x: edge.ax + edge.dx * t + rightX * laneOffset,
      z: edge.az + edge.dz * t + rightZ * laneOffset,
      yaw: headingFromVector(edge.dx, edge.dz),
      edgeId: edge.id,
      distance: distanceAlong,
    };
  }

  projectToEdge(edgeId, x, z) {
    const edge = this.getEdge(edgeId);
    if (!edge) return null;
    const t = Math.max(0, Math.min(1, ((x - edge.ax) * edge.dx + (z - edge.az) * edge.dz) / (edge.length * edge.length)));
    const px = edge.ax + edge.dx * t;
    const pz = edge.az + edge.dz * t;
    return {
      distance: t * edge.length,
      x: px,
      z: pz,
      lateral: (x - px) * -edge.tz + (z - pz) * edge.tx,
      distanceToCenter: distance2D(x, z, px, pz),
    };
  }

  findNearestEdge(x, z, heading = null, maxDistance = Infinity) {
    let best = null;
    let bestScore = Infinity;
    const headingX = heading === null ? null : Math.sin(heading);
    const headingZ = heading === null ? null : -Math.cos(heading);
    for (const edge of this.edges) {
      const projection = this.projectToEdge(edge.id, x, z);
      if (!projection || projection.distanceToCenter > maxDistance) continue;
      let score = projection.distanceToCenter;
      if (headingX !== null) {
        const alignment = edge.tx * headingX + edge.tz * headingZ;
        score += (1 - alignment) * 4.5;
      }
      if (score < bestScore) {
        bestScore = score;
        best = { edgeId: edge.id, ...projection, score: bestScore };
      }
    }
    return best;
  }

  chooseNextEdge(edgeId, random = Math.random) {
    const edge = this.getEdge(edgeId);
    if (!edge) return null;
    const candidates = this.outgoingEdges(edge.to);
    if (!candidates.length) return null;
    const nonReverse = candidates.filter(candidate => candidate.to !== edge.from);
    const options = nonReverse.length ? nonReverse : candidates;
    if (options.length === 1) return options[0].id;

    const weighted = options.map(candidate => {
      const dot = edge.tx * candidate.tx + edge.tz * candidate.tz;
      const weight = Math.exp(1.8 * Math.max(-1, Math.min(1, dot)));
      return { id: candidate.id, weight };
    });
    const total = weighted.reduce((sum, item) => sum + item.weight, 0);
    let roll = Math.max(0, Math.min(0.999999999, random())) * total;
    for (const item of weighted) {
      roll -= item.weight;
      if (roll <= 0) return item.id;
    }
    return weighted[weighted.length - 1].id;
  }

  findSpawnEdge(x, z, random = Math.random, minDistance = 85, maxDistance = 390) {
    const candidates = [];
    for (const edge of this.edges) {
      const mx = (edge.ax + edge.bx) * 0.5;
      const mz = (edge.az + edge.bz) * 0.5;
      const distance = distance2D(x, z, mx, mz);
      if (distance >= minDistance && distance <= maxDistance) candidates.push({ edge, distance });
    }
    if (!candidates.length) {
      for (const edge of this.edges) {
        const mx = (edge.ax + edge.bx) * 0.5;
        const mz = (edge.az + edge.bz) * 0.5;
        candidates.push({ edge, distance: distance2D(x, z, mx, mz) });
      }
    }
    if (!candidates.length) return null;
    candidates.sort((a, b) => Math.abs(a.distance - 220) - Math.abs(b.distance - 220));
    const pool = candidates.slice(0, Math.min(48, candidates.length));
    return pool[Math.floor(Math.max(0, Math.min(0.999999, random())) * pool.length)].edge;
  }

  getHeadingError(edgeId, x, z, heading) {
    const projection = this.projectToEdge(edgeId, x, z);
    if (!projection) return Infinity;
    const edge = this.getEdge(edgeId);
    return wrapAngle(headingFromVector(edge.dx, edge.dz) - heading);
  }
}

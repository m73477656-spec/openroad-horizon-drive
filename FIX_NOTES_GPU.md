# OPENROAD Horizon Drive v0.13.8 — stable building silhouettes, terrain-grid foundations and Tab orbit correction

This patch builds on the previously supplied v0.13.3 GPU hardening work. It addresses an additional texture failure path and adds measurable geometry-memory controls.

## Texture upload transaction

The prior loader uploaded the photo directly into the existing fallback texture. A WebGL error could therefore damage the fallback before the code switched its state back to `procedural`. The current loader allocates a temporary texture, uploads the downscaled image, generates mipmaps, configures sampler parameters and checks WebGL errors before swapping the texture reference. The fallback is deleted only after a successful swap; a failed candidate is deleted while the fallback remains active.

Photo images are constrained to at most 512 pixels per side before GPU upload. The prior `UNPACK_FLIP_Y_WEBGL` state is restored after each attempt.

## Chunk geometry budget and LOD

The world uses four distance bands: LOD 0 through 1.5 chunks, LOD 1 through 2.8 chunks, LOD 2 through 3.8 chunks, and LOD 3 beyond that. Farther sectors use fewer non-building props, omit expensive facade and street details, and use fewer road samples. Building and POI count, placement and collision records are identical across all four LOD levels; only the mesh silhouette is simplified at distance. Farm silos also remain present at every LOD. This prevents entire structures from popping out when a sector changes detail level.

The world accounts for the typed-array byte lengths uploaded as streamed chunk geometry and enforces a 144 MiB budget for those buffers. Stale sectors are reclaimed first. If a sector still cannot be uploaded, its partial buffers are deleted and generation is retried at a lower LOD; a partially uploaded sector is never committed. This is specifically a chunk-geometry budget, not a complete measurement of total GPU memory (textures, shadow maps, vehicles, effects and driver overhead are separate).

## Mouse axes

In chase and free-look camera modes, positive horizontal mouse motion now increases camera yaw, while negative vertical DOM motion (mouse moved upward) decreases chase-camera elevation (so the view tilts upward) and increases first-person look pitch. The mouse steering wheel remains right-positive.

## Validation

The release includes tests for:
- identical building/POI/silo placement across 13 maps, 52 sectors and all four LOD levels;
- worker de-duplication, chunk retention across seven simulated sector transitions, and synchronous worker-failure fallback;

- failure of a photo `texImage2D` upload without losing the procedural fallback;
- successful retry and texture swap;
- corrected horizontal and vertical mouse-look directions;
- 81-chunk geometry totals on HORIZON VALLEY, METROPLEX, GREEN COUNTRY and BIOME EXPEDITION;
- existing world, road, collision, texture, rendering, worker and packaging regressions.

The four-map measurement is below the 144 MiB geometry-buffer budget in the test environment. A real-browser/real-GPU endurance test is still required to validate vendor driver behavior and total memory pressure.


## v0.13.8 follow-up fixes

- Tab chase-camera orbit follows normal look semantics: rightward mouse drag rotates the view direction right. The camera position travels around the car's left side, and cockpit/hood use the same right-positive view convention.
- LOD 1–3 now use the same house/landmark/urban building generator as LOD 0, with a size/area filtered silhouette builder that retains broad structural surfaces and discards small facade details. The old independent low-LOD body generator is no longer used by the placement path.
- Foundation height and slope eligibility now include actual 36×36 terrain-mesh vertices for every intersecting cell; this prevents grid-aligned ridges between the legacy 5×5 probes from cutting through building walls.
- Chunk publication remains atomic across all nine layers.


## v0.13.8 follow-up

- Tab chase free-look now uses the same rightward-look convention as cockpit and hood modes.
- Coastal foundation skirts are clamped above the sea plane to prevent underwater building geometry from being hidden by water.
- Building base geometry is shared across LOD; far LOD filters only small facade accents.


## v0.14.2 rendering regression audit

- A wheel tread quad and a same-footprint reversed quad were both emitted for each tire segment. The second quad was treated as a sidewall, but it occupied the exact same surface and produced depth-buffer competition. It is now a true annular sidewall; an automated geometry test covers all 70 catalogue cars.
- The car previously had a small alpha ground decal at a fixed `car.y + 0.026`, which could intersect varying road/terrain heights. It has been removed. The moving vehicle is excluded from the time-sliced directional shadow map and does not receive its stale self-shadow.
- Opaque mesh draws now explicitly disable blending and enable depth writes. Transparent effects explicitly enable blending and disable depth writes for their draw.
- Buildings now use the same building body/facade buffers at all four LODs. Farm silos are stored in the building batch at every LOD, rather than switching from the street-furniture batch to the building batch at distance.
- Automated WebGL state/mesh tests pass. A full visual browser run was not possible in this environment because headless Chromium could not initialize its WebGL/ANGLE context.

# OPENROAD Horizon Drive v0.14.2 — rendering regression audit

## Findings and fixes

### Vehicle flicker
- Wheel generation emitted a tread quad and a second reversed quad on the same footprint. The second surface is now a separate annular sidewall, not a coplanar duplicate.
- Removed the fixed-height translucent vehicle ground decal. Its constant offset could intersect road or terrain surfaces as the vehicle crossed uneven ground.
- The moving car no longer receives the time-sliced directional shadow map, preventing stale self-shadow from a previous shadow refresh from flickering over the chassis.
- Removed a decorative wall-clock body bob that was independent of the physical suspension transform.
- Every mesh draw now explicitly sets depth testing, `LEQUAL`, depth-write state and blending. Opaque meshes disable blending and write depth; transparent effects use blending with depth writes disabled.

### Building outline / solid-model transition
- Building wall and facade-detail geometry is generated consistently at LOD 0–3. The renderer no longer swaps to a different building body when a sector changes distance band.
- Farm silos are emitted into the same building layer at every LOD. Previously they moved between street furniture and building meshes and changed geometry at the transition.
- Chunk publication remains atomic: a sector is committed only after all nine GPU layers have uploaded successfully. Partial building buffers are not exposed to the renderer.

## Automated validation

- Static module and release checks: passed.
- World / building checks: passed; 13 maps, 1,053 chunks, 2,917 building anchors, zero off-chunk buildings; 2,402 buildings checked for road clearance with zero violations.
- Building LOD continuity: passed; 13 maps, 52 sectors, 4 LODs; building and facade buffers byte-identical across LODs.
- Streaming: passed; 30-second simulation at 200 km/h, seven chunk-boundary crossings, near 3×3 ring ready; renderer/retention parity checked across 27,561 chunk-camera combinations.
- Input and Tab camera checks: passed across chase, cockpit and hood views.
- Vehicle geometry: passed for 70 catalogue vehicles and 6,720 wheel quads; zero duplicate triangles and zero coplanar tread/sidewall duplicates.
- Render pipeline: passed; 645 draw calls, 2,332 geometry buffers, six player-car draws confirmed opaque with depth writes enabled.
- Texture upload transaction and GPU upload failure recovery: passed.
- Integration physics smoke: passed; 70 vehicles, 13 maps, suspension contact error about 0.00009 cm in the tested cases.
- Worker generation: passed; all eight worker mesh layers transferred.
- Standalone HTML: passed; generated file is 1,021,586 bytes, with 18 inline modules and no external module imports.
- Release audit: passed.
- Geometry budget: passed on four reference maps; maximum 118.14 MiB of the 144 MiB chunk-geometry budget (Metroplex).

## Validation limitations

- A visual browser run with WebGL was not completed: headless Chromium in this environment failed to initialize its ANGLE/EGL WebGL context. Automated renderer and mesh tests do not replace a real-browser visual check.
- The long 100-cycle memory/leak test exceeded the execution time limit. This is not recorded as a pass.
- Some combined test commands exceeded the environment's wall-clock limit; their component suites were run independently. The report records the independent results rather than claiming that one monolithic `npm run check` completed.

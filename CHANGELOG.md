## v0.18.1 — progressive tyres and sharper vehicle response
- Replaced the steep hyperbolic-tangent lateral-force response with a smooth Pacejka-style curve. Its initial cornering stiffness is load-scaled to 8–12 × normal load per radian while preserving the combined-slip friction ellipse.
- Added 0.4 m tyre relaxation length and a 45 ms filter on the load presented to the tyre model. Suspension spring/damper forces and rigid-body weight transfer remain physical and unfiltered.
- Kept 9.81 m/s² gravity, zero tyre force for airborne wheels, neutral clear-weather grip and the existing 0.12 traction-control threshold; these were already correct.
- Increased engine torque by 18%, reduced engine-braking torque and asphalt rolling resistance, and shortened automatic shift interruption.
- Allowed throttle with the rear handbrake and prevented traction control from suppressing deliberate handbrake turns. Nitro now adds 35.7–48.3% torque for about 3.6 seconds.
- Added speed-aware steering response plus acceleration lag, subtle high-speed camera vibration and stronger speed/boost FOV feedback.
- Added dedicated regressions for tyre stiffness and peak shape, combined grip, asphalt friction, steering response, powertrain calibration and handbrake turns.
- Scaled wheel rotational inertia with tyre radius squared so larger rally tyres spin at the correct angular speed per metre travelled.
- Bumped the Service Worker cache namespace to v0.18.1.

## v0.18.0 — rebuilt vehicle physics from first principles
- Replaced the previous split dynamics pipeline with one fixed 120 Hz rigid-body simulation. The accumulator decouples physical time from browser rendering cadence.
- Rebuilt four independent suspension contacts. Spring and damper forces create wheel normal loads; braking/acceleration and cornering load transfer emerge from force and moment integration rather than a separate load distributor.
- Added a dedicated combined-slip tyre model and a separate powertrain model for engine torque, automatic gears, reverse, brakes, ABS and traction control.
- Integrated gravity on the sampled road plane, aerodynamic drag/downforce, underbody contacts and swept static-prop collision into each fixed physics step.
- Removed the previous grounded yaw-rate clamp, synthetic coast-braking force and post-movement suspension integration.
- Replaced standalone dynamics tests with coupled-physics, contact, airborne, slope and frame-rate invariance regressions.
- Bumped the Service Worker cache namespace to v0.18.0.

## v0.17.0 — rebuilt four-wheel vehicle dynamics
- Replaced the previous axle-level tyre/steering calculation with a four-contact rigid-body model. Each wheel now has its own angular velocity, slip ratio, slip angle, normal load, longitudinal force, lateral force, steering angle and brake torque.
- Added a nonlinear Pacejka-shaped tyre response with a combined-slip friction ellipse. Engine drive and braking therefore consume the same tyre grip that is needed to corner.
- Added longitudinal and lateral load transfer, four-wheel contact/road-plane sampling, Ackermann front steering, engine torque curves, automatic gear shifts, wheel inertia, reverse, ABS and traction control.
- Added power-calibrated aerodynamic drag and downforce, surface rolling resistance, slope gravity and weather-dependent grip without the former artificial yaw-rate and sideways-velocity controls.
- Preserved the existing four-corner spring/damper suspension, terrain contact solver, prop collisions, vehicle catalogue, traffic interface, controls and rendering contract.
- Replaced the old slope/traction regression with dynamics tests for wheel loads, tyre curves, steering geometry, launches, electric drive, cornering, braking, reverse, handbrake, slopes, weather grip and airborne behaviour.
- Bumped the Service Worker cache namespace to v0.17.0.

## v0.16.4 — responsive steering and dependable road grip
- Increased available front-wheel lock at parking and urban speeds; the steering angle now tapers progressively with speed instead of being capped too early.
- Replaced the arbitrary low-speed yaw-rate restriction with a speed- and tyre-grip-aware limit. Cars can turn naturally at low speeds while high-speed rotation remains bounded by the available friction.
- Raised the asphalt/shoulder grip baseline and softened the extreme weather grip penalty so rain, snow and blizzards remain different conditions without making paved roads feel like ice.
- Added regression checks for low-speed cornering and minimum controllable grip in severe weather.
- Bumped the Service Worker cache namespace to v0.16.4.

## v0.16.2 — no-drift handling and hard uphill ceiling
- Removed drift score accumulation, drift timer and the drift HUD indicator. The handbrake no longer reduces rear tyre grip or injects sideways velocity; it now behaves as a stable brake.
- Increased grounded lateral-velocity scrub so the car settles into its direction of travel more quickly.
- Enforced the drivetrain-specific maximum climb angle as a hard boundary: drive torque is disabled above the limit, and uphill momentum is capped at zero. A vehicle may roll back under gravity.
- Added regression checks for the hard RWD/AWD climb thresholds, momentum bypass, drift-state removal, and handbrake braking.

# CHANGELOG

## v0.16.1 — throttle/cornering grip allocation hotfix
- Fixed the 0.16.0 combined-slip regression where a digital full-throttle input could consume almost all rear-axle friction on RWD cars, leaving insufficient lateral force for a normal corner and causing persistent power oversteer.
- The steering/speed lateral-force demand now reserves the corresponding share of each axle's friction budget before the engine's available longitudinal drive force is calculated. FWD, RWD and AWD use the appropriate driven axle budgets.
- Added a four-second full-throttle RWD corner regression requiring bounded sideslip and non-zero rear lateral force. The full regression suite and standalone build pass.
- Bumped the Service Worker cache namespace to v0.16.1.


## v0.16.0 — combined-slip tyres and terrain-normal vehicle contact
- Reworked steering demand around target lateral acceleration. Yaw now follows integrated front/rear tyre moments; removed the separate kinematic yaw-rate assist that could rotate the body independently from its velocity vector.
- Front tyre forces are resolved in the steered wheel plane. Added first-order tyre-slip relaxation so lateral force builds over a finite distance rather than stepping instantly with steering input.
- Added a combined-slip friction-circle approximation: longitudinal drive/braking force consumes part of each axle's lateral force budget. Removed artificial exponential lateral-velocity braking; normal tyre forces now recover sideslip.
- Driven-axle traction now follows FWD/RWD/AWD axle normal load. Removed the hidden grade speed governors so climbability and downhill deceleration arise from tyre force, contact normal load and gravity.
- Corrected wheel support on inclined planes by resolving the tyre radius against the local terrain normal. This prevents false loss of wheel contact on steep slopes.
- Added regression coverage for tyre combined slip, downhill braking, 42-degree suspension contact, high-grade traction limits, symmetric steering and curved off-road travel. Full `npm run check` passed on the release candidate.


## v0.14.2 — стабильный рендеринг зданий и автомобиля
- Колёса: боковины шин больше не дублируют копланарный tread mesh. Каждая боковина формируется отдельной кольцевой поверхностью; добавлен тест всех 70 моделей, 6 720 quad-поверхностей и точных дублирующихся треугольников.
- Автомобиль: удалено визуальное wall-clock покачивание, не совпадавшее с физическим трансформом подвески. Убран отдельный полупрозрачный ground decal под машиной; он размещался на фиксированном `car.y + 0.026` и мог пересекать дорогу/рельеф. Автомобиль исключён из карты динамических теней и не принимает stale self-shadow.
- Рендерер: каждый меш явно настраивает `DEPTH_TEST`, `LEQUAL`, `depthMask` и `BLEND`. Непрозрачные меши рисуются с включённой записью глубины и выключенным blending; alpha-эффекты используют отдельный прозрачный режим.
- Здания: корпус и детали закреплены на одном генераторном LOD для всех дистанций. Строгий тест сравнивает буферы стен и фасадов побайтно на LOD 0–3 для 13 карт и 52 секторов.
- Силосы: исправлено переключение между `streetFurniture` на LOD 0 и `buildings` на дальних уровнях; теперь это один и тот же меш в строительном слое на всех дистанциях.
- Обновлены render smoke, интеграционный тест подвески и release audit. Бюджет 9×9 чанков остаётся в пределах 144 MiB: максимум 118.14 MiB на Metroplex.
- Обновлён Service Worker cache namespace до `openroad-horizon-v0.14.2`.

## v0.14.1 — Организация проекта по функциональным разделам
- Перенесена точка входа в `src/app/main.js`; ввод, графика и модели автомобилей выделены в `src/input/`, `src/rendering/` и `src/vehicles/`.
- Исходные стили и локальные текстуры разложены в `styles/` и `assets/textures/`.
- Тестовые сценарии распределены по тематическим папкам `scripts/checks/`; сборка и адаптеры изолированы в `scripts/build/` и `scripts/adapters/`.
- Обновлены импорты модулей, пути проверок, сборщик standalone HTML, Service Worker и номер кеша. Поведение игровых систем не менялось.
- Уточнено интеграционное ожидание для чанков вне render-frustum: невидимые ушедшие сектора освобождаются немедленно, а видимые удерживаются общей проверкой рендерера и менеджера мира.

## v0.14.0 — camera-view streaming, stable building LOD and Tab orbit

- Fixed an integration regression: the live camera was not passed to `World.update()`, so the shared renderer/retention frustum existed but was not used by the gameplay loop. `main.js` now supplies the current camera and viewport aspect before chunk uploads and stale-sector eviction.
- Renderer and world retention use the same 3D frustum predicate for terrain and measured building bounds. A deterministic parity test covers 27,561 chunk-camera combinations across different pitches and aspect ratios.
- Removed the unnecessary +700m retention/render envelope beyond `fogFar`. The fragment shader has already fully blended geometry into fog at that distance; keeping farther chunks consumed GPU memory without adding visible pixels.
- Separated building visual LOD from foliage LOD. Building body and broad facade meshes are now byte-identical on LOD 1, 2 and 3, while trees, rocks and grass retain their independent four-level density reduction. A 13-map regression test checks 104 far-LOD mesh comparisons.
- Removed automatic counter-rotation of the chase orbit after leaving Tab free-look. The camera keeps the chosen look direction instead of swinging back against the mouse movement; explicit camera switching still resets the orbit.
- Removed a temporary debug getter from the game entry point before release.
- Updated memory budget and continuity tests. 9×9 chunk geometry uses 67.57 MiB on Horizon Valley, 94.00 MiB on Metroplex, 104.33 MiB on Green Country, and 67.77 MiB on Biome Expedition (144 MiB chunk-geometry cap).
- Re-ran streaming (200 km/h, seven chunk crossings), visibility/retention parity, chunk ownership, road clearance, building foundations, Worker generation, rendering, camera, mouse, textures, GPU upload recovery, benchmark and memory-budget checks.

## v0.13.9 — stable building LOD and terrain-aware bounds

- Reverted the v0.13.8 per-triangle silhouette filter. Far LODs again use purpose-built solid low-poly building bodies and roofs, preserving the full form without the CPU/GPU cost of running the near generator at every distance.
- Restored the dedicated low-LOD urban-building path with the correct district-radius and site-profile arguments. This fixes a parameter shift that detached some distant city buildings from their terrain foundation profile.
- Reworked foundation sampling against the exact 2-triangle terrain mesh. The footprint is clipped to each intersecting terrain triangle; the maximum ground height is calculated only inside the footprint, avoiding both buried facades and buildings lifted by an unrelated neighbouring grid corner.
- Expanded building culling bounds using both generated mesh extents and deterministic building collision anchors, so sparse LOD geometry cannot shrink the visible bounds around tall buildings.
- Reduced only redundant near-LOD urban facade micro-meshes (duplicate window frames/sills and dense side-window boxes); solid wall bodies, roofs, broad windows, natural scatter density and building counts remain intact.
- Added a transition-headroom budget test that accounts for the full 9×9 active grid plus the outgoing 9-sector LOD3 column. Metroplex now uses 110.05 MiB active + 7.33 MiB retained = 117.37 MiB of the 144 MiB chunk-geometry budget, leaving 26.63 MiB during handoff.
- Preserved the working v0.13.8 Tab mouse-look direction and the shared sensitivity setting.
- Added regression checks for solid LOD geometry, accurate clipped terrain footprints, building-anchor bounds, and all-map chunk ownership.

## v0.13.7 — terrain-aware buildings and mouse controls

- Building footprints now sample the full site height profile. Small grade changes are closed with perimeter foundations; steep or partially wet sites are skipped to prevent the terrain from cutting through building walls.
- Added a persistent mouse sensitivity slider to the pause menu. It controls both mouse steering and camera look (25%–250%).
- Normalized horizontal and vertical mouse-look direction across chase, cockpit and hood cameras while Tab free-look is active.
- Added regression coverage for building site profiles, foundations and mouse-look direction/sensitivity.

# Changelog

## v0.13.6 — world-space building ownership and bounds-aware culling

- Fixed the live building-pop cause missed by the previous LOD patch: normal buildings were placed beside a road lane selected relative to the source chunk centre, but the chosen lane could be hundreds of metres away. The building mesh and collision record were then stored in the wrong chunk and disappeared when that unrelated source chunk left the streaming/frustum window.
- Each normal building is now emitted only by the chunk containing its actual world-space anchor. Empty sectors get a deterministic local fallback placement that checks dry ground and road clearance.
- Building frustum culling now uses an AABB-derived bounding sphere measured from the actual building and building-detail vertex buffers, carried through worker generation and GPU upload. The old fixed chunk-centre approximation remains only as a compatibility fallback for chunks without bounds metadata.
- Added a 13-map / 1,053-chunk ownership audit (3,516 building anchors, zero off-chunk records), a displaced-geometry visibility regression, and a 1,000-chunk road-clearance audit.
- Bumped package and Service Worker cache versions to v0.13.6 so an already-open hosted build does not retain the previous cache namespace.

## v0.13.5 — persistent buildings and rebuilt chunk streaming

- Fixed the main cause of buildings popping out while driving: building count and placement no longer depend on chunk LOD. Every LOD now produces the same deterministic building/POI/silo collision records; distant sectors use low-poly building silhouettes instead of deleting structures.
- Kept far-LOD building meshes present while removing only expensive facade micro-detail. Farm silos now remain represented at every LOD, including their collision volume.
- Added LOD hysteresis at distance boundaries so a sector does not repeatedly switch geometry versions when the car hovers near a threshold.
- Rebuilt the per-chunk scheduling guard: a chunk key can have only one active worker job and one best staged result. Better-detail results replace worse staged candidates without allowing duplicate uploads to race each other.
- Worker `postMessage` failures now release the slot and requeue the sector into the progressive fallback instead of leaving the chunk marked in-flight forever.
- Kept chunk publication atomic across all nine render layers and retained departed sectors until replacement commits. Reduced only non-building foliage density slightly to keep the 81-sector Metroplex geometry total below the 144 MiB chunk-buffer budget.
- Added a 13-map / 52-sector / 4-LOD building continuity regression and expanded streaming tests for duplicate dispatch and synchronous worker failure.

## v0.13.4 — texture upload transactions, bounded chunk geometry and mouse-look correction

- Photograph textures are uploaded into temporary WebGL textures. The active procedural fallback is replaced only after image upload, mipmap generation and sampler setup all pass WebGL error checks; a failed candidate is deleted without touching the visible fallback.
- Photo maps are downscaled to at most 512 px per side before upload, and the previous pixel-store flip state is restored after the transaction.
- Chunk generation now has four distance-based geometry LOD levels (0–1.5, 1.5–2.8, 2.8–3.8 and beyond 3.8 chunks). Far sectors omit high-cost facade details, reduce non-building prop density and use fewer road samples; building count and placement remain stable across all LODs.
- Added per-chunk GPU geometry byte accounting with a 144 MiB geometry-buffer budget. On pressure, stale sectors are evicted first; failed/over-budget sectors are retried at a lower LOD and are never published partially. This budget covers streamed chunk geometry buffers, not all GPU resources.
- Added WebGL buffer allocation/error checks and a visible stop/restart path for WebGL context loss.
- Corrected camera mouse-look axes in chase and free-look modes: moving right looks right and moving upward looks upward. Mouse steering remains right-positive.
- Added regression tests for transactional texture failure/retry and 81-chunk memory totals on four demanding maps.

## v0.13.2 — extended view distance and adaptive chunk streaming

- Extended the custom WebGL projection far plane from 2.4 km to 3 km. This project does not use Three.js `PerspectiveCamera`; both resize and per-camera projection updates now share the same near/far constants.
- Expanded the active chunk grid from 7×7 (49 sectors) to 9×9 (81 sectors), with a one-sector retention buffer outside it. Old sectors are still evicted only after replacement chunks are fully committed.
- Increased clear-weather fog distance to 1 km so the extended world edge fades into atmosphere instead of reaching a hard visibility boundary. Fog, dust, rain and storm retain their shorter weather-specific ranges.
- Re-score queued worker jobs every frame using the latest player position, heading and speed. Turns made inside the same chunk now reprioritize generation toward the newly selected direction.
- Kept chunk generation in the background worker and GPU uploads time-sliced; the worker remains a geometry generator while the main thread owns queue priority and presentation.
- Added regression checks for 81 active sectors, 100-sector upper hysteresis bound, same-chunk direction changes, and the 3 km projection range. Rebuilt the standalone HTML and updated the Service Worker cache namespace.

## v0.13.1 — building visibility and tall-structure culling

- Fixed buildings disappearing at view-angle boundaries. Building meshes now use a dedicated 3D frustum pass with a conservative world-space volume that includes facade height, rather than relying on the terrain sector's flat XZ visibility test.
- Kept terrain, roads and foliage on the existing inexpensive sector-culling path; only building walls and building details use the 3D-aware pass, avoiding a broad increase in scene draw cost.
- Added a render regression test for a tall building sector that must remain visible even when its ground-level chunk centre is outside the terrain-only view cone, plus an off-screen rejection check.
- Bumped the Service Worker cache namespace and rebuilt the standalone HTML as v0.13.1.

## v0.13.0 — stable shadows, persistent mouse steering and procedural texture fallbacks

- Fixed shadow shimmer: the light view-projection matrix now remains unchanged between depth-map refreshes, and the first shadow pass runs immediately. Receiver coordinates and the sampled depth map therefore use the same transform.
- Replaced flat 2×2 material placeholders with seamless 128×128 procedural tiles for asphalt, grass, forest ground, bark, sand, rock, coast and brick. Remote Poly Haven photos still replace these local fallbacks when successfully decoded and uploaded.
- Made mouse steering persistent and smoothly interpolated. Stopping mouse movement no longer recentres the wheel after roughly half a second; moving in the opposite direction returns it toward neutral. The fallback derives deltas from absolute client coordinates when Pointer Lock is unavailable.
- Versioned mouse sensitivity storage under `openroad.mouseSensitivity.v2`, so a legacy low sensitivity value cannot silently keep steering weak after the input model change.
- Prioritized streamed sectors in front of the car and increased the worker pool to three. The start control now waits for all nine sectors in the near 3×3 ring rather than an arbitrary count of five.
- Texture uploads explicitly select texture unit 0 before binding, preventing inherited active-texture state from affecting upload destinations.
- Added regression coverage for persistent mouse angle, patterned procedural fallbacks, forward-sector priority, near-ring readiness and shadow-matrix stability.




## v0.12.3 — GLSL terrain material varying fix

- Fixed the fragment shader interface: `vMaterial` is now declared as `in vec4`, matching the vertex shader's `out vec4`. The mismatched scalar declaration caused GLSL compilation to fail when the fragment shader assigned the varying to a `vec4` material-weight variable.
- Added a render smoke regression assertion for matching vertex/fragment varying types and the `vec4` weight clamp.
- Bumped the Service Worker cache namespace to `openroad-horizon-v0.12.3` and rebuilt the standalone HTML so browsers discard the broken v0.12.2 app shell.

Latest release: **v0.13.7 — terrain-aware buildings and mouse controls**

## v0.12.2 — texture continuity, atomic streaming and mouse steering fixes

- Chunk upload is now atomic across all nine streamed layers. A sector is inserted into the active world only after terrain, road, props, trunks, rocks, buildings, building details, structures and water have completed upload; stale visible geometry remains until replacement is ready.
- Gameplay mouse steering activates immediately at Start and does not depend on Pointer Lock being granted. Relative mouse movement is used when available, with absolute-position fallback for browsers that reject or silently ignore pointer capture. Tab free look remains isolated from steering input.
- Terrain UVs use continuous world-space X/Z coordinates. Each terrain vertex carries a biome material index; the terrain shader blends adjacent photographic biome maps instead of applying one centre-biome texture to an entire chunk.
- The per-vertex material attribute is allocated and transferred only for terrain meshes, avoiding extra buffers on road, foliage, building, vehicle and effect geometry.
- Added regression coverage for atomic 9-layer chunk publication, mouse steering/fallback and continuous biome terrain UV/material sampling.
- Full `npm run check` completed with exit code 0. Real-GPU visual QA remains a separate manual check.

Latest release: **v0.12.2 — texture continuity, atomic streaming and mouse steering fixes**

## v0.12.0 — detailed world, cursor rework, terrain contrast

- **T-01:** Wheel angular motion now uses each vehicle's visual wheel radius, including the 0.43 m rally wheel variant.
- **T-02:** Vehicle selection transfers the complete dynamic state, including velocity, speed, gear, drift/collision state and four-wheel suspension samples.
- **T-03:** The standalone builder escapes case-insensitive `</script>` sequences before embedding runtime code; the output test requires exactly one real closing script tag.
- **T-04:** The streaming smoke test uses the actual `CHUNK_SIZE` of 240 m instead of a placeholder distance.
- **T-05:** Minimap road features and streamed landmarks use separate cache keys, so chunk-count changes do not rebuild procedural road centerlines.
- **T-06:** Spawn positioning uses a bounded convergence loop of up to eight iterations.
- **T-07:** Garage close handling is simplified while preserving the pause/menu behavior.
- **T-08:** Shadow-map resolution can be selected with `?shadow=512`, `1024`, `1536` or `2048`; invalid values fall back to 1536.
- **T-09:** Chase camera now auto-follows; `Tab` activates free look with Pointer Lock and an absolute-pointer fallback, while `Esc` releases capture and pauses.
- **T-10:** Cockpit camera position is attached directly to the driver's eye point, avoiding speed-dependent positional lag; only the look target is damped.
- **T-11:** Added camera smoke coverage for high-speed cockpit lag and cursor smoke coverage for Tab, action consumption and right-mouse-button neutrality.
- **T-12:** Centralized road widths and offsets in `ROAD_TYPES`; added drivable highway, mountain-pass and coastal road families and minimap styling.
- **T-13:** Added river and lake terrain/water features, coastal cliffs, alpine plateaus and bridge spans, with road-clearance checks for water geometry.
- **T-14:** Expanded biome elevation contrast to the −10…+80 m target, added smoother biome transitions and road corridors, and surfaced altitude/biome changes in the HUD and minimap.
- **T-15:** Added five steep-road drive tests covering wheel contact, suspension travel, pitch, roll and road grade.
- **T-16:** Expanded the procedural catalogue to 48 building silhouettes, 30 roadside prop variants and eight POI categories while keeping measured vertex growth below 25%.
- **T-17:** Added minimap legend entries for water, peaks and road classes; HUD includes `ALT` and biome-entry elevation delta, and the garage retains the 0–100 acceleration stat.
- **T-18:** Added a standalone Content Security Policy, including the `blob:` worker source required by the inline worker path.
- **T-19:** Reused the Effects mesh builder and environment result/color arrays to reduce per-frame allocations.
- **T-20:** Added a 100-cycle leak test for visual-cache bounds, the 25-sector streaming ring, collision-index consistency, texture-resource stability and memory plateau.
- **T-21:** Minimap route visibility now clips line segments against its bounds using Liang–Barsky, preventing missed crossings between sampled points.
- **T-22:** Synchronized the 0.12.0 release metadata, Service Worker cache namespace, documentation and standalone bundle; all 14 test scripts in the final `npm run check` passed.

Previous release: **v0.12.0 — detailed world, cursor rework, terrain contrast**


## 0.10.0 — Atmosphere, City, Water & Real Minimap

- Reworked chase-camera input: RMB Pointer Lock hides the cursor while orbiting; mouse wheel zooms; pointer-capture fallback retains no-cursor orbit when Pointer Lock is rejected.
- Increased city/suburban building density and facade variation, adding more shopfronts, recessed entrances, canopies, balconies, rooftop equipment and street-level details.
- Rebuilt water generation using a per-cell local road-clearance mask and shoreline triangle clipping. The road safety margin includes the cell half-diagonal, preventing water triangles from crossing road ribbons without expensive per-vertex road-network searches.
- Rebuilt the minimap from actual world queries: biome and height sampling for terrain, generated route centerlines for roads, and streamed collision objects for buildings/landmarks. No synthetic road grid or decorative route shapes are used.
- Separated the sky into its own atmospheric pass after opaque world geometry. Added world-anchored cumulus and cirrus layers, horizon haze, sun scattering, weather-driven cloud cover and depth-tested compositing.
- Preserved terrain grid and object density. Optimized water generation by caching terrain samples per cell and optimized loop-road distance queries by selecting one candidate before precise projection.
- Added smoke tests for route/minimap agreement, water-to-road clearance, independent sky compositing, Pointer Lock fallback, and standalone HTML output.
- Versioned the Service Worker cache and rebuilt the self-contained `index.html`.


## 0.2.0 — World & vehicle quality pass

- Fixed road shimmer by removing frame-varying screen-space grain from the surface shader.
- Rebuilt road ribbons so cross-sections are elevated above sampled terrain; added a small height separation at road intersections.
- Increased terrain detail and blended biome relief continuously to reduce visible height steps at biome borders.
- Increased foliage and rock density; added varied roadside buildings, service stops, workshop fronts, billboards and street lamps.
- Added collision volumes for trees, rocks, buildings, billboards and lamps, plus car push-out, velocity response and camera impact shake.
- Reworked car geometry into eight visual families with unique body proportions, glass profiles, aero parts, vents, lights and more detailed wheels.
- Expanded automated checks for road-to-terrain clearance, collision response, building density and vehicle design families.

## 0.3.0 — Horizon expansion

- Expanded the collection from 24 to 70 original vehicles with 15 distinct body families and more individual paint, wheel, brake and trim variants.
- Reworked all 70 cockpit interiors with per-car leather/trim colors, six dashboard and display layouts, varied steering wheels, seats, center stacks and individual first-person camera positions.
- Added 10 seeded procedural map presets and 10 weather/lighting states, including snow, blizzards, dust storms, fog, night and golden hour. Thunderstorms now have brief lightning exposure pulses.
- Improved first-person cockpit and third-person chase cameras; retained a hood camera as a third view.
- Added the player car to the directional shadow-depth pass; retained 3x3 PCF filtering.
- Reduced loading and title overlays so the live 3D showcase drive remains visible behind menus.
- Unified garage silhouettes with the exact same 15-family design resolver used by in-game vehicle meshes.
- Refined road stability assistance; long automated steering run remains on the road with no off-road frames.


## v0.4.0 — ускоренная загрузка и фотоматериалы

- Генерация чанков вынесена в пул из двух модульных Web Workers; основной поток больше не строит весь стартовый мир синхронно.
- Приоритетная загрузка центральных секторов и постепенная GPU-загрузка по одному чанку за кадр. 5×5 кольцо остаётся полностью детализированным; LOD-упрощение геометрии не применялось.
- Передача геометрии между worker и main thread выполняется через transferable `Float32Array` буферы.
- Добавлены UV-координаты на мешах и фотоматериалы CC0 Poly Haven: Asphalt 01, Forest Ground 01, Dense Sand, Dark Rock, Coast Sand Rocks 02 и Brick Wall 001.
- Фототекстуры загружаются асинхронно, используют mipmaps и anisotropic filtering до 8×; повторяющиеся источники разделяют GPU-ресурс.
- Дорога, ландшафт и архитектура получают отдельные фотоматериалы; постройки вынесены в отдельный меш, чтобы не накладывать кирпичную текстуру на деревья и кусты.
- Добавлены worker smoke test и проверки UV/texture shader в render smoke test.
- Сохранены все 70 машин, 10 карт, 10 погод и полная плотность геометрии прошлой версии.

Ограничение: текстурные файлы загружаются из интернета при первом запуске; точные возможности кэширования зависят от HTTP-заголовков CDN и браузера. При недоступности внешних источников используется fallback. Проверка шейдеров и загрузки изображений на реальном GPU требует запуска в браузере с WebGL 2 и доступом к сети.


## 0.4.1 — faster startup and surface-specific photos

- Added cache-first Service Worker storage for the app shell, JavaScript modules and successfully fetched Poly Haven textures.
- Added preconnect hints for both Poly Haven texture endpoints; image decoding requests use low fetch priority and do not block the first playable sectors.
- GPU photo uploads are queued and limited to one texture per frame, avoiding a burst of texture uploads on a single render frame.
- Expanded the CC0 photo set with Leafy Grass and Bark Brown 01; duplicate Leafy Grass URLs share one GPU texture with different UV scale/blend settings.
- Split foliage, tree trunks, rocks, building walls, architectural details and street furniture into separate meshes. Bark is limited to trunks, stone to rocks and brick to wall surfaces; roofs/windows/signs/lamps retain their own material colors.
- Added deterministic tests for asynchronous image loading, URL de-duplication, per-frame uploads, separate mesh transfer and service-worker syntax.
- Preserved terrain resolution, road geometry, prop density, 70 cars, ten maps and ten weather profiles.

Performance sample (Node CPU test, 25 sectors): synchronous generation 1.73 s; two worker threads 1.15 s total; first five worker results 0.45 s (about 1.5× faster for the full ring). These are generator timings, not an end-to-end browser/GPU benchmark.


## v0.4.2 — standalone index launch

- Bundled the complete HTML, CSS, and application JavaScript directly into `index.html`.
- Removed required external stylesheet and ES module script requests from the browser entry page.
- Added a `file://`-safe progressive chunk-generation fallback: nearest sectors are generated and uploaded over successive frames because browser module Workers are unavailable on local file URLs.
- Kept the two-worker streaming path for HTTP(S) hosting and preserved Service Worker caching where supported.
- Added a visible `INDEX.HTML` launch-mode marker, README instructions, and standalone-index smoke validation.


## v0.4.3 — исправлен запуск в браузере

- Исправлена компиляция GLSL WebGL 2: добавлены явные precision qualifiers для `sampler2D` и `sampler2DShadow`.
- Причина прежнего отказа воспроизведена в Chromium на `file://`: WebGL 2 создавался, но shader compiler выдавал `sampler2DShadow: No precision specified`, после чего игровой цикл не запускался.
- Добавлена диагностика старта с понятным сообщением и перезапуском вместо бесконечного экрана загрузки при ошибке WebGL/рендера.
- Проверен запуск локального HTML без сервера, выбор 10 карт и 10 погод, открытие гаража и отображение 70 машин, выбор последней машины и разгон клавишей W.


## v0.5.0 — terrain, maps and vehicle dynamics

- Added METROPLEX, a flatter urban map with a two-times denser grid of streets, high-rise blocks, repeated facade windows, roof equipment and building collision hulls.
- Added GREEN COUNTRY with rolling rural elevation, farmhouses, barns, field furrows, crop rows and farm silos.
- Added BIOME EXPEDITION with six guaranteed biome districts (plains, desert, forest, alpine, coast and canyon) within the initial playable region. Total map presets: 13.
- Enriched procedural terrain with additional ridges, gullies and multi-scale height variation while keeping the 36×36 terrain grid unchanged.
- Optimized terrain generation by sampling a shared height grid with a border and reusing samples for vertex normals. Median single-sector CPU generation improved from 66.75 ms to 32.72 ms in the local Node benchmark (~51%); this is a CPU generator test, not an end-to-end GPU/browser benchmark.
- Removed artificial road-centering assistance. The car can now leave asphalt freely; per-surface tire grip, rolling resistance and speed limits distinguish asphalt, shoulder, grass, forest floor, sand and gravel.
- Reworked vehicle dynamics with a speed-dependent bicycle steering model, world-space velocity projection during yaw, friction-limited lateral tire force, rear-grip loss under handbrake and retained drift control.
- Added four-corner suspension sampling, chassis pitch/roll, wheel compression and longitudinal/lateral acceleration feedback.
- Added tests for off-road travel, map-specific terrain profiles, denser urban road mesh, rural structures and complete six-biome coverage.
- Preserved 70 cars, 15 body design families, ten weather states, photographic texture materials, 25 streamed sectors and standalone `index.html`.


## v0.6.0 — Camera, Clouds & Living World
- Added mouse-drag orbit control for the chase camera and wheel zoom with bounded camera distance/pitch.
- Added a return-to-main-menu action in the pause screen; the 3D showcase resumes behind the title screen.
- Rebuilt the sky with layered, domain-warped cloud masses, high cirrus, low cloud banks, soft volumetric shading, silver edges and weather-dependent coverage.
- Added slow world-space cloud shadows to the direct-light pass, synchronized with the cloud field and weather presets.
- Increased natural-map road variety with secondary curved routes and updated road-distance/heading queries so those routes remain drivable.
- Added meadow grass clumps and four broadleaf tree silhouettes alongside existing conifers, palms and desert forms.


## v0.6.1 — Architectural variety
- Expanded procedural rural/roadside buildings to seven distinct silhouettes: cottage, roadside diner, workshop, timber barn, alpine chalet, contemporary glass house and farmhouse veranda.
- Added pitched roof planes, gable caps, barn double doors, chalet balconies, glass facade bands, rooftop solar panels and porch railings.
- Increased deterministic style selection in village and natural-map architecture placement while preserving collision hulls.
- Rebuilt the standalone index and reran syntax, world, worker, render-pipeline, texture and standalone-entry checks.


## v0.7.0 — surface contact, steering and release audit
- Added `roadHeightAt()` and `surfaceHeightAt()` so road, shoulder and terrain contact heights share the same coordinate reference as the generated road ribbons. The four suspension samples and reset/spawn position now use the visible surface height, matching wheel-centre offset and tire radius.
- Matched surface classification to primary/secondary road asphalt and shoulder half-widths. Horizontal and vertical ribbon offsets are both accounted for, including their deliberate intersection separation.
- Corrected wheel steering to the front axle (`axle < 0`, local `-Z`) and rotate steering around local vertical `Y`; tire spin remains around axle `X`.
- Updated Service Worker cache namespace to v0.7.0, navigation to network-first, script update checks to `updateViaCache: none`, and app-shell installation to tolerate individual missing optional files.
- Fixed off-road dust checks to use existing surface labels and added alpha blending for particles.
- Added post-integration surface-state refresh, disabled start until the world is ready, swept collision substeps, and complete vehicle wheel/body/light shadow silhouettes.
- Composited the sky after opaque geometry using depth testing, reduced cloud-shadow FBM to two octaves, corrected the menu map count to 13, styled the HUD dimming state and made minimap road spacing map-aware.
- Kept standalone HTML and `styles.css` synchronized and added a release-audit test for source/bundle parity and all fixes. Removed the stale v0.4.3 backup from the release folder.


## 0.9.0 — 2026-11-14
- Added 16 architectural house styles and 10 roadside sprite variants.
- Replaced regular natural-map grid lanes with sparse axis-aware winding route families; retained the dense urban grid for METROPLEX.
- Added/reinforced reverse gear behavior and R gear display.
- Corrected suspension travel sign and individual wheel-radius mounting; all wheels remain attached to the chassis.
- Unified road sample resolution with generated ribbon tangents and aligned horizontal/vertical road elevations to reduce seam and texture artifacts.
- Rebuilt standalone `index.html` from current sources; removed obsolete menu demo driving so the selected car remains stationary before Start.


## 0.9.1 — environment, routes and controls
- Expanded the building catalogue from 16 to 22 silhouettes and roadside props from 10 to 14 variants, including kiosk, pergola, stone entry arch and EV charger.
- Added irregular closed-loop scenic roads to natural maps. Loop roads use real midpoint chunk ownership, continuous world-space UVs and shared physical surface queries; METROPLEX keeps its dense city grid.
- Confirmed reverse-gear input behavior and HUD state: S brakes and then reverses; W brakes reverse motion and accelerates forward.
- Pointer Lock third-person mouse orbit hides the cursor while captured; mouse wheel zoom remains available. Escape releases the pointer and opens pause.
- Parked menu showcase now resets translation, wheel spin, steering, pitch, roll, vertical velocity and suspension compression. The environmental scene continues animating.
- Fixed pitch/roll-aware tire radial support and added dynamic road-to-gravel wheel contact validation over 161 frames. Contact error is <0.0001 cm with the cosmetic body bob factored out; maximum suspension travel in the test is 15.12 cm.
- Updated README, source/bundle release audit and Service Worker cache version.


## v0.11.0 — performance, dry props and stable sky
- Fixed the missing GLSL `hash21()` definition used by night stars and explicitly declared high-precision `sampler2D` in the sky program.
- Kept sky rendering as a separate far-depth atmospheric pass; it now samples one packed, lossless WebP cloud atlas for cumulus/cirrus per fragment, while cloud shadows reuse the same atlas.
- Cached the 60×60 real biome/elevation minimap raster in a larger offscreen canvas and refresh it only after 72m of travel or a map change. Cached streamed building landmarks and road-feature polylines between sector changes.
- Added a 24m spatial hash for active vehicle colliders. The smoke test finds 7 local collision candidates at the start position instead of scanning all 2,604 active objects. The index is updated on chunk add/evict/map change and cleared on dispose.
- Culls shadow-only sectors outside the directional light projection and removes water from the shadow pass. Removed per-fragment hash/sine material grain; photographic albedo retains microcontrast without additional noise functions.
- Audited 49 coastal sectors: 21 had water, with 3,544 collision-backed objects and 2,535,687 visible decoration vertices. No audited object footprint or visible decoration mesh entered the sea plane.
- Added/verified house-adjacent pedestrian paths, only where a generated building is within 48m of a road and the path footprint is dry.
- Preserved 36×36 terrain tessellation, prop density, photographic materials, 70 cars, 13 maps and ten weather types. No quality reduction was used for optimization.

# Solara model workshop

Each building has one recognizable silhouette that develops through a working industrial history. Every ten levels another system comes online. At the cap it becomes a complete facility.

| Facility | Progression in level order | Motion |
|---|---|---|
| Titanium mine | rotary drill rig → pit and service cab → overhead gantry → twin drills → terraced pit with a service entrance and pressure tanks | cycling augers and cooling fans |
| Silicate mine | exposed turquoise geode and pick → operator cabin → twin picks and ore conveyor → overhead bridge → sorting works around a crystal canyon | hydraulic picks, chipped crystals and moving ore belts |
| Isotope collector | green pressure vessel → paired separator → triple cascade → reclamation plumbing → cryogenic distillery | rising gas and valve indicators |
| Storage | open crane and cargo stacks → enclosed depot → warehouse with control tower → silo annex → automated freight terminal | two freight lifts and a crane that returns empty |
| Shipyard | repair cradle → outfitting bay → dry dock → capital ship assembly yard | welding bots |
| Trading hub | roadside exchange → round trading floor → docking ring → arrivals hall → stacked orbital terminal | rooftop cargo lift and one-way courier flights |
| Government | assembly hall → administrative wing → terraced offices → council tower → stepped ivory capitol | rotating communications |
| Housing | prefab bunkhouse → courtyard → walkups → apartments → skybridge → towers → connected skyline | elevators, lit windows |
| Planetary defense | rotating gun → twin cannon emplacement → fortified heavy battery | training the guns |
| Shield generator | single emitter → ring of capacitors → field pylons → synchronized coil array at 25 | pulsing local field |

The nine ship hulls use the same material library and lighting. Each silhouette is designed around the cargo, weapons, engines and equipment its crew needs.

## Rendering the sprites

The game serves checked-in transparent WebP files. Only artists regenerating them need a compiler or Sharp. The workshop uses Node 22, g++ with C++17 and Sharp 0.34.5. Run from this directory on a little-endian Linux machine.

```sh
tools=$(mktemp -d)
npm install --prefix "$tools" sharp@0.34.5
export NODE_PATH="$tools/node_modules"

# Print a temporary directory with still previews
node build.mjs titanium_mine miner

# Generate just the selected WebP pairs or rebuild everything
node build.mjs --publish titanium_mine miner
node build.mjs --publish

# Decode every loop and check its edges, timing and motion
node check.mjs
npm --prefix ../.. test
```

Here `--publish` writes local files under `frontend/public` and refreshes the measured widths in `frontend/src/lib/buildingModels.json`. Deployment is separate. Check in both files for each model and the manifest together. When an asset changes shape, also check foundations, muzzle positions, the shield dome and launch clearance in the colony.

## Modelling conventions

Each building module exports a function of the zero-based stage and loop time. The stage list comes from the game's building caps. Level zero previews the first model on the build screen. Ships use their config identifier and loop time. Most loops have 24 poses over three seconds. Storage and the trading hub use 64 poses, with extra time at the stops. Set the frame counts and holds in `timing.mjs`. Time runs from zero inclusive to one exclusive. Match the first pose at one for seamless motion. The renderer sets the framing from the first pose, so leave margin for moving parts.

Use the primitives in `kit.mjs` and the industrial parts in `works.mjs`. Coordinates use Z up, X right and Y towards the back. The ground is at Z zero. Buildings face the orthographic camera at (7, −16, 9). Ships point along negative Y, towards the lower left, with the camera at (11, −13, 10). Group transforms are relative to the parent. Angles use radians. Materials take RGB hex numbers and `glow` marks emissive surfaces.

`render.cpp` reads one triangle stream per pose from the model functions, projects the geometry into the camera and light buffers, then shades it with sunlight, ambient occlusion, edge wear and emissive spill. `animation.mjs` packs changed regions into looping WebP frames. The first pose also serves as a separate still for paused and reduced-motion views.

# CPC354 Robotic Arm Digital Twin

A WebGL 2.0 pick-and-place simulator with a hierarchical arm, a two-finger gripper and a time-based cubic Bézier transport path.

## Run locally

From this directory, start an HTTP server.

```sh
python -m http.server 8000
```

Open <http://localhost:8000> in a browser with WebGL 2.0 support. On systems where Python is named `python3`, use `python3` in the command. The page loads shaders and images over HTTP, so opening `index.html` directly will fail.

## Use the simulator

| Input | Action |
|---|---|
| Joint sliders | Move the base, lower arm, upper arm, wrist, wrist roll and gripper |
| `A/D`, `S/W`, `G/T`, `H/Y`, `Q/E` | Hold to move the corresponding joints |
| `Z/X` | Close or open the gripper |
| Mouse drag / wheel | Orbit / zoom |
| Click an object | Select the rock or crate |
| Pick and place sliders | Set the selected object's pick position and the target position |
| Start / Stop or `Space` | Start, pause or resume the cycle |
| Reset or `R` | Restore the arm, objects and camera |
| `B` | Toggle the Bézier overlay |

The panel also toggles fog and shadows. The cycle moves through approach, descend, grip, lift, transport, lower, release, retract and return. Joint and position sliders are locked during a cycle, including when paused. Manual joint moves that would put the arm below the floor are rejected.

## Project files

| Path | Purpose |
|---|---|
| `index.html`, `src/style.css` | Control panel and canvas |
| `src/main.js` | Scene state, render loop and object attachment |
| `src/arm.js` | Hierarchy, joint limits, end effector and inverse kinematics |
| `src/bezier.js`, `src/sequence.js` | Transport curve and timed state machine |
| `src/input.js` | Sliders, keyboard and camera controls |
| `src/renderer.js`, `src/textures.js` | WebGL rendering, textures, picking, fog and planar shadows |
| `src/geometry.js` | Cube, floor and rock meshes |
| `shaders/`, `textures/` | GLSL ES 3.00 shaders and image maps |
| `Common/MVnew.js` | Matrix and vector helpers |
| `tests/selfcheck.mjs` | Browser-independent maths checks |

## Maths checks

With Node.js 24 installed, run this from `Code`.

```sh
node tests/selfcheck.mjs
```

The checks cover inverse kinematics, Bézier endpoints, cycle timing at two frame rates, wrist alignment and floor clearance. They do not exercise the GPU or browser controls.

## Credits and limitations

- `Common/MVnew.js` comes from Angel and Shreiner's *Interactive Computer Graphics*, 8th edition, sample code.
- The renderer and shader work originated in the project’s shader contribution. See `docs/method-notes.md` in the repository for the recorded AI assistance and external code disclosures.
- The source and licence of the images in `textures/` still need to be confirmed and recorded before submission.
- Shadows project onto the floor only. The simulator uses a vertical gripper for automatic picking and placing.

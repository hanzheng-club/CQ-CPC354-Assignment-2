# CPC354 Robotic Arm "Pick & Place" Digital Twin

WebGL 2.0 / GLSL ES 3.00 digital twin of a small robot arm: a hierarchical model with a two-finger
gripper, manual control, and an automated pick-and-place cycle whose transport follows a cubic Bézier path.

## Run

Shaders and textures are loaded with `fetch`, so the page must be served over HTTP (it will not work from `file://`).
From this `Code` directory:

```sh
python3 -m http.server 8000
```

Open <http://localhost:8000> in Chrome, Edge or Firefox.

## Controls

| Input | Action |
|---|---|
| Sliders | Base θ1, lower arm θ2, upper arm θ3, wrist θ4, wrist roll θ5, gripper opening; pick and place angle/distance |
| `A`/`D`, `S`/`W`, `G`/`T`, `H`/`Y`, `Q`/`E` | Base, lower arm, upper arm, wrist, wrist roll (hold) |
| `Z`/`X` | Close / open gripper |
| `Space` | Start / stop (pause) the cycle |
| `R` | Reset arm, objects and camera |
| `B` | Toggle the Bézier overlay |
| Mouse drag / wheel | Orbit / zoom the camera |
| Click an object | Select which object to pick (colour-ID picking) |

Start runs: APPROACH → DESCEND → GRIP → LIFT → TRANSPORT (Bézier) → LOWER → RELEASE → RETRACT → RETURN.
Joint and pick/place sliders are locked while a cycle is in progress; Reset aborts it.
Manual moves that would push the arm into the floor are refused. Checkboxes toggle the Bézier overlay, fog and shadows.

## Structure

| File | Contents |
|---|---|
| `index.html`, `src/style.css` | Control panel and canvas |
| `src/main.js` | Scene state, render loop, wiring, object attach/detach |
| `src/arm.js` | Hierarchy traversal with a matrix stack, joint limits, wrist roll, end effector, inverse kinematics, floor check |
| `src/bezier.js` | Cubic Bézier evaluation and transport control points |
| `src/sequence.js` | Time-based pick-and-place state machine |
| `src/input.js` | Sliders, keyboard, mouse orbit/zoom/click |
| `src/renderer.js`, `src/textures.js` | WebGL 2.0 renderer: Blinn–Phong, textures + mipmaps, blending, fog, planar shadows (stencil), overlay lines, colour-ID picking |
| `src/geometry.js` | Unit cube, floor quad and rock meshes (CCW winding) |
| `shaders/` | GLSL ES 3.00 shaders |
| `tests/selfcheck.mjs` | Maths self-check |

## Self-check

```sh
node tests/selfcheck.mjs
```

Checks that IK reaches 2000 random targets exactly with the gripper vertical, that the Bézier path starts
and ends above the pick and place points, that a cycle takes the same time at 30 Hz and 144 Hz, that wrist
roll squares the fingers with a box at any yaw, and that no gripping pose goes below the floor.

## External code and assets

- `Common/MVnew.js`: Angel & Shreiner, *Interactive Computer Graphics*, 8th ed., sample code (`Common/`).
- Renderer, shaders and textures: teammate JiaHong531 (PR #1). AI-assisted code: the app modules, picking, shadows and tests (to be declared in the report).
- `textures/*.jpg`: source and licence to be recorded here and in the report.

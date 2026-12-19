# Method notes for the report

Facts for the report's **Proposed method** section (12 marks), with every value taken from the code.
Write the report in your own words; these notes make sure the numbers, equations and diagrams match the program.
The sample marking says: *"Every number in the report is a value from the program, every choice has a reason."*

Section numbers below suggest where each part goes in the report.

---

## 4.1 Hierarchy tree (`src/arm.js`, `traverseArm`)

```
Base  Ry(θ1)
 └─ T(0, 0.5, 0) · Rz(−θ2)            Lower arm
     └─ T(0, 2.2, 0) · Rz(−θ3)        Upper arm
         └─ T(0, 1.8, 0) · Rz(−θ4) · Ry(θ5)   Wrist (pitch θ4, roll θ5)
             ├─ T(−d, 0.65, 0)        Left finger
             ├─ T(+d, 0.65, 0)        Right finger
             └─ T(0, 0.75, 0)         Grip frame ── object (while held)
```

Every part is an instance of **one unit cube** (−0.5 to 0.5), placed with M = (node transform) · T(centre) · S(size).

| Node | Joint transform | Instance T·S | Joint | Limits |
|---|---|---|---|---|
| Base | Ry(θ1) | T(0, 0.25, 0) · S(1.2, 0.5, 1.2) | θ1 about y | −180° to 180° |
| Lower arm | T(0, 0.5, 0) · Rz(−θ2) | T(0, 1.1, 0) · S(0.42, 2.2, 0.42) | θ2 about z | −75° to 75° |
| Upper arm | T(0, 2.2, 0) · Rz(−θ3) | T(0, 0.9, 0) · S(0.34, 1.8, 0.34) | θ3 about z | −140° to 140° |
| Wrist | T(0, 1.8, 0) · Rz(−θ4) · Ry(θ5) | T(0, 0.2, 0) · S(0.92, 0.4, 0.32) | θ4 about z, θ5 about y | θ4 −60° to 90°, θ5 −90° to 90° |
| Fingers ×2 | (wrist frame) | T(±d, 0.65, 0) · S(0.08, 0.5, 0.26) | opening g | g from 0 to 100% |

Finger offset **d = 0.05 + 0.37·g**, from 0.05 when closed to 0.42 when open.

**Why Rz(−θ)?** A positive angle then leans a link *forward*, towards +x of the base frame, so the base angle θ1 equals
the target's angle around the base (see 4.3). This is a deliberate convention: say so in the report.

**Matrix stack.** `traverseArm` pushes the current matrix before each child, multiplies in the child's joint
transform, draws it, and pops back afterwards (each finger is pushed and popped on its own). The same traversal
is reused for drawing, shadows, the colour-ID picking pass and the end-effector calculation. It takes a "draw" callback
for each pass, so the hierarchy is written only once.

## 4.2 End effector

M_grip = Ry(θ1) · T(0,0.5,0) · Rz(−θ2) · T(0,2.2,0) · Rz(−θ3) · T(0,1.8,0) · Rz(−θ4) · Ry(θ5) · T(0,0.75,0)

The grip point is the translation column of M_grip. It sits 0.75 above the wrist joint, which is 0.15 above the
finger tips.

**Carrying the object (attach/detach, `main.js` hooks):**
- On attach: `local = inverse(M_grip) · M_object`, i.e. the object's pose expressed in the gripper frame.
- Every frame while held: `M_object = M_grip · local`, so it moves with the hierarchy automatically.
- On release: the position (x, z) and yaw (atan2(−m20, m00)) are read back from M_object and the object stays there.

## 4.3 Inverse kinematics (`solveIK`), gripper pointing down

For a target (x, y, z):
- θ1 = atan2(−z, x)  (polar angle of the target)
- s = √(x² + z²) is the horizontal reach; h = y + 0.75 − 0.5 is the wrist-joint height above the shoulder
- Two-link law of cosines, with L1 = 2.2 and L2 = 1.8:
  cos θ3 = (s² + h² − L1² − L2²) / (2·L1·L2), taking the elbow-up solution θ3 = +acos(…)
- θ2 = atan2(s, h) − atan2(L2·sin θ3, L1 + L2·cos θ3)  (angles measured from the vertical)
- θ4 = 180° − θ2 − θ3  (the wrist's total angle is then 180°: pointing straight down)
- Out-of-reach targets are clamped to L1 + L2, and every result goes through the joint limits.

**Reachability by design:** the pick and place sliders take an angle and a distance from 1.6 to 3.0, a range the IK
always reaches within the joint limits. Verified by the self-check (below).

**Wrist roll for boxes (`rollFor`):** with the gripper pointing down, the finger axis points at horizontal
angle θ1 + 180° − θ5. A box looks the same every 90°, so θ5 = θ1 − yaw, wrapped into [−45°, 45°]. The rock gets θ5 = 0.

## 4.4 Pick-and-place state machine (`src/sequence.js`)

Each state has a fixed duration T. The progress u = t / T comes from real elapsed time (`requestAnimationFrame`
timestamps; each frame's step is capped at 0.1 s so a hidden tab cannot jump ahead). Time left over at the end of a
state carries into the next one. Inside a state, e = 3u² − 2u³ (smoothstep), so motion starts and ends at zero speed.

| State | What happens | T (s) |
|---|---|---|
| APPROACH | Joints ease from their current values to IK(P0) (above the object), gripper opens to 100% | 1.8 |
| DESCEND | Grip point moves in a straight line from P0 down to the object's centre | 1.0 |
| GRIP | Fingers close from 100% to the object's width; the object is attached at the end | 0.7 |
| LIFT | Straight line back up to P0 | 1.0 |
| TRANSPORT | Grip point follows the cubic Bézier p(e) from P0 to P3; joints = IK(p(e)) every frame | 3.0 |
| LOWER | Straight line from P3 down to the place point | 1.0 |
| RELEASE | Fingers open to 100%; the object is detached at the end | 0.7 |
| RETRACT | Straight line back up to P3 | 0.8 |
| RETURN | Joints ease back to the home pose | 1.8 |

A full cycle takes about 11.8 s.
- **Start:** begins a cycle from IDLE, or resumes one after Stop.
- **Stop:** pauses in the current state, because the clock stops advancing.
- **Reset:** returns to IDLE and restores the arm, objects and camera.
- Manual controls are locked while a cycle is in progress.

Path states move the grip point in Cartesian space, so the descent is a straight vertical line. Pose states
interpolate joint angles, which is simpler where no exact path is needed.

## 4.5 Bézier transport path (`src/bezier.js`)

p(u) = (1−u)³P0 + 3u(1−u)²P1 + 3u²(1−u)P2 + u³P3

| Point | Value | Reason |
|---|---|---|
| P0 | (x_pick, 1.2, z_pick) | Straight above the pick point, so the lift is vertical |
| P3 | (x_place, 1.2, z_place) | Straight above the place point |
| P1 | P0 + k·r0·t(a0), raised to y = 1.6 | Leaves P0 along the tangent of the circle around the base |
| P2 | P3 − k·r3·t(a3), raised to y = 1.6 | Arrives at P3 along that tangent |

- t(a) = (−sin a, 0, −cos a) is the direction of travel around the base.
- k = (4/3)·tan(Δ/4), where Δ is the signed shortest angle from pick to place (at most 180°).
- k is the standard factor for approximating a circular arc with a cubic Bézier. With it, the gripper **swings around
  the base like a real arm** instead of cutting across it. Cutting across would pass over the base axis, where θ1
  would spin suddenly.
- The 0.4 rise of P1 and P2 arches the path upwards. It is kept small because the wrist stops at 90° (so it cannot fold into the upper arm), and the IK needs θ4 ≤ 90° along the whole path; the carry height of 1.2 still clears the 0.5-tall objects.
- The curve is recomputed whenever the pick or place sliders change, and is drawn before Start as a preview.
- The overlay draws the control polygon in orange and 48 samples of the curve in cyan. It is drawn without the
  depth test so it stays visible behind the arm.

## 4.6 Rendering

**Textures** (`textures.js`, JiaHong):
- Wrapping is `REPEAT`, minification `LINEAR_MIPMAP_LINEAR` (trilinear) and magnification `LINEAR`.
- The floor is 40 × 40 units with texture coordinates scaled by 40/3 ≈ 13.3, so the asphalt repeats about 13 times per side.
- Mipmapping matters most on the floor, which is seen at grazing angles where plain sampling shimmers.
- Gloss maps (road and rock) vary the specular strength and shininess per pixel.

**Lighting** (`main.frag.glsl`, JiaHong):
- Blinn–Phong, computed per fragment in world space: H = normalize(L + V), spec = (N·H)^shininess.
- The program sets the light at (−5, 10, 6), with ambient 0.3, diffuse 0.7 and specular 0.45.
- Shininess per material: arm parts 40, rock 16 (modulated by its gloss map), crate 60, floor 32.
- Normals use the inverse-transpose of the model matrix, which matters because parts are non-uniformly scaled.

**Depth test and culling:**
- `DEPTH_TEST` and `CULL_FACE` (back faces) are enabled.
- Every face is wound counter-clockwise when seen from outside. You can verify this by turning culling on and
  checking that no face disappears.
- Culling is switched off only during the shadow pass, because projection flips some faces' winding.

**Extensions:**
- **Colour-ID picking:**
  - Clicking redraws the scene into an offscreen framebuffer (RGBA8 colour plus a 24-bit depth renderbuffer), with
    each object in a flat colour: red = its id (rock 1, crate 2), everything else 0.
  - `gl.readPixels` reads the one pixel under the mouse.
  - Using an offscreen framebuffer means the ID image never flashes on screen.
- **Translucent target zone:** blended with `SRC_ALPHA, ONE_MINUS_SRC_ALPHA`, drawn after all opaque objects with depth
  writes off (JiaHong's `drawTranslucentMesh`).
- **Fog:** linear distance fog from 10 to 26 units, matching the background colour (JiaHong's shader). It hides the
  floor's edge.
- **Planar shadows:**
  - Projection matrix S = T(L) · M · T(−L), where M sends (x, y, z) to (x, y, z, −y/Ly) (Angel & Shreiner, Ch. 5),
    so every vertex is flattened onto y = 0 along the line from the light.
  - The stencil buffer stops overlapping parts from darkening a pixel twice.
  - Polygon offset avoids z-fighting with the floor.
- **Floor guard:** a manual move is undone if any corner of any moving part would go below y = 0 (`lowestPoint`).

## 4.7 Interaction

- **Sliders** are built from the `JOINTS` table, and the on-screen key list from the `KEYMAP` table, so the panel, the
  keys and the list cannot disagree.
- **Held keys** move a joint at a fixed speed in degrees per second (time-based, like the animation).
- **Camera:** orbit by pointer drag (yaw, and pitch clamped to 5°–85°), zoom with the wheel (distance 4–22),
  `lookAt` view with a 45° `perspective` projection.
- **Click vs drag:** a press-and-release that moves less than 4 px counts as a click and runs colour-ID picking.
- **Resize:** a `ResizeObserver` resizes the canvas to its CSS size × devicePixelRatio and updates the viewport;
  the projection's aspect ratio is recalculated every frame.
- **Events used:** `keydown`, `keyup`, `blur` (releases held keys), `pointerdown`/`pointermove`/`pointerup`,
  `wheel`, and resize.

## Self-check (put this evidence in the Conclusion)

`node Code/tests/selfcheck.mjs` output:
- IK error at most 2.4 × 10⁻¹⁵ over 2000 random pick and place pairs, with the gripper vertical in every case.
- A full cycle takes 11.80 s at 30 Hz and 11.81 s at 144 Hz, so the animation is time-based.
- Wrist roll squares the fingers with a box to within 10⁻¹³°.
- The lowest part of the arm while gripping is at y = 0.03, above the floor.

**Bug found by the check, a good "what failed" story:** time left over at the end of each state was thrown away, so
the cycle took longer at low frame rates (11.97 s at 30 Hz against 11.84 s at 144 Hz). The fix was to carry the
leftover time into the next state.

## Known limits (honest Conclusion material)
- IK keeps the gripper vertical, so objects cannot be picked from the side.
- There is no collision check between the arm and the objects, or between the arm and itself; only the floor is checked.
- Rock grip width uses the rock's largest horizontal extent, so the fingers may stop just short of its surface.
- Shadows are flat projections onto the floor only; objects do not shadow each other.

## Sources to look up and cite (verify each one yourself)
Candidates that fit the literature review. Check each in your library before citing; don't cite anything you haven't read.
- Angel, E. & Shreiner, D. (2020). *Interactive Computer Graphics*, 8th ed. Pearson. (hierarchical models Ch. 9, shadows, textures)
- Craig, J. J. *Introduction to Robotics: Mechanics and Control*. Pearson. (kinematic chains, inverse kinematics)
- Grieves, M. & Vickers, J. (2017). "Digital Twin: Mitigating Unpredictable, Undesirable Emergent Behavior in Complex Systems". In *Transdisciplinary Perspectives on Complex Systems*, Springer.
- Tao, F., Zhang, H., Liu, A. & Nee, A. Y. C. (2019). "Digital Twin in Industry: State-of-the-Art". *IEEE Transactions on Industrial Informatics*, 15(4).
- Farin, G. *Curves and Surfaces for CAGD: A Practical Guide*. Morgan Kaufmann. (Bézier curves)
- Khronos Group. *WebGL 2.0 Specification*.

## AI and external code disclosure: facts to report
- **Generated with an AI coding assistant (Claude):**
  - `src/arm.js`, `src/bezier.js`, `src/sequence.js`, `src/input.js`, `src/main.js`, `src/style.css`,
    `index.html` and `tests/selfcheck.mjs`.
  - The additions to `src/renderer.js`: `pickAt`, `drawId`, the shadow functions and the rock gloss map.
  - The model-matrix input in `shaders/overlay.vert.glsl`.
  - Moving the mesh builders into `src/geometry.js`.
- **JiaHong's renderer work (PR #1):** `main.vert.glsl`, `main.frag.glsl`, `overlay.frag.glsl`, the core of
  `renderer.js`, `textures.js`, the mesh builders, and the textures.
- **External:** `Common/MVnew.js` (Angel & Shreiner sample code), plus the source and licence of the texture images (to be filled in).
- For the "critique and verification" part: describe how you checked the generated code, for example by running
  the self-check, testing each feature in the browser, and reading each function until you could explain it.
  **Each member must be able to explain the code listed under their name in their individual video.**

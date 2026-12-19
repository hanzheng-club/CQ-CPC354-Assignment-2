// Application entry: scene state, render loop, and wiring of UI, sequence and picking.
import { Renderer } from './renderer.js';
import { buildUnitCube, buildFloorQuad, buildRockMesh } from './geometry.js';
import { traverseArm, gripFrame, gripPoint, clampJoints, lowestPoint, HOME } from './arm.js';
import { bezier, transportControlPoints } from './bezier.js';
import { Sequence, LIFT_Y } from './sequence.js';
import { addSlider, buildJointControls, bindKeyboard, bindCamera, CAMERA_HOME } from './input.js';

const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const status = $('status');

const FLOOR_SIZE = 40;
const REACH = { min: 1.6, max: 3.0 }; // pick/place distance limits: always reachable by the IK

// Polar (angle in degrees counter-clockwise seen from above, distance) <-> floor [x, z]
const toXZ = (a, r) => [r * Math.cos(a * Math.PI / 180), -r * Math.sin(a * Math.PI / 180)];
const toPolar = ([x, z]) => ({ a: Math.atan2(-z, x) * 180 / Math.PI, r: Math.hypot(x, z) });

// Half extents of a mesh, used for resting height and gripper closing width.
function extents(positions, s) {
    let w = 0, bottom = 0;
    for (let i = 0; i < positions.length; i += 3) {
        w = Math.max(w, Math.abs(positions[i]), Math.abs(positions[i + 2]));
        bottom = Math.min(bottom, positions[i + 1]);
    }
    return { halfW: w * s, halfH: -bottom * s };
}

async function main() {
    const renderer = new Renderer(canvas);
    await renderer.init();
    const gl = renderer.gl;

    const cube = buildUnitCube(), rock = buildRockMesh();
    renderer.registerMesh('cube', cube);
    renderer.registerMesh('rock', rock);
    renderer.registerMesh('floor', buildFloorQuad(FLOOR_SIZE));

    // Our lighting set-up: one key light above and to the left of the default view.
    renderer.lightPos = [-5.0, 10.0, 6.0];
    renderer.ambientStrength = 0.3;
    renderer.diffuseStrength = 0.7;
    renderer.specularStrength = 0.45;
    const fog = { color: [0.24, 0.28, 0.33], near: 10, far: 26 };

    // ---- Scene state -------------------------------------------------------------------------
    const OBJECT_DEFS = [
        { id: 1, name: 'Rock',  mesh: 'rock', s: 0.5,  start: [190, 2.4],
          mat: { textureName: 'rock', glossName: 'rockGloss', shininess: 16 }, ...extents(rock.positions, 0.5) },
        { id: 2, name: 'Crate', mesh: 'cube', s: 0.36, start: [240, 2.2], square: true,
          mat: { color: [0.62, 0.36, 0.86, 1], shininess: 60 }, ...extents(cube.positions, 0.36) },
    ];
    const PLACE_START = [35, 2.6];

    let joints, objects, selected, place;
    const cam = { ...CAMERA_HOME };
    const seq = new Sequence();
    let showOverlay = true, showShadows = true;

    // Planar shadow projection onto y = 0 from the point light L (Angel & Shreiner, Ch. 5):
    // T(L) · M · T(−L), where M sends (x, y, z) to (x, y, z, −y / Ly).
    const L = renderer.lightPos;
    const flattenToFloor = mat4();
    flattenToFloor[3][3] = 0;
    flattenToFloor[3][1] = -1 / L[1];
    const SHADOW = mult(translate(L[0], L[1], L[2]), mult(flattenToFloor, translate(-L[0], -L[1], -L[2])));

    // Manual moves that would push any part of the arm into the floor are undone.
    function moveManually(change) {
        const before = { ...joints };
        change();
        clampJoints(joints);
        if (lowestPoint(joints) < 0) Object.assign(joints, before);
    }

    function resetScene() {
        seq.reset();
        joints = { ...HOME };
        objects = OBJECT_DEFS.map((d) => ({ ...d, pos: toXZ(...d.start), yaw: 0, held: false }));
        selected = objects[0];
        place = toXZ(...PLACE_START);
        Object.assign(cam, CAMERA_HOME);
        syncPanel();
    }

    const objectMatrix = (o) => o.held
        ? mult(gripFrame(joints), o.local)
        : mult(translate(o.pos[0], o.halfH, o.pos[1]), mult(rotateY(o.yaw), scale(o.s, o.s, o.s)));

    // Attach: store the object's pose in the gripper frame, so it then moves with the hierarchy.
    const hooks = {
        attach() {
            selected.local = mult(inverse(gripFrame(joints)), objectMatrix(selected));
            selected.held = true;
        },
        detach() {
            const m = objectMatrix(selected);
            selected.pos = [m[0][3], m[2][3]];
            selected.yaw = Math.atan2(-m[2][0], m[0][0]) * 180 / Math.PI;
            selected.held = false;
        },
    };

    // ---- Control panel -----------------------------------------------------------------------
    const jointSliders = buildJointControls($('joint-sliders'), $('keys'), (key, v) => {
        moveManually(() => { joints[key] = v; });
        jointSliders[key].set(joints[key]); // show the value actually kept
    });

    const polarSlider = (label, getXZ, setXZ, which) => addSlider($('pick-sliders'), {
        label, unit: which === 'a' ? '°' : '',
        min: which === 'a' ? -180 : REACH.min, max: which === 'a' ? 180 : REACH.max,
        step: which === 'a' ? 1 : 0.05, fmt: (v) => which === 'a' ? v.toFixed(0) : v.toFixed(2),
    }, (v) => {
        const p = toPolar(getXZ());
        p[which] = v;
        setXZ(toXZ(p.a, Math.min(REACH.max, Math.max(REACH.min, p.r))));
    });
    const pickSliders = {
        a: polarSlider('Pick angle', () => selected.pos, (xz) => { selected.pos = xz; }, 'a'),
        r: polarSlider('Pick distance', () => selected.pos, (xz) => { selected.pos = xz; }, 'r'),
        pa: polarSlider('Place angle', () => place, (xz) => { place = xz; }, 'a'),
        pr: polarSlider('Place distance', () => place, (xz) => { place = xz; }, 'r'),
    };

    function syncPanel() {
        for (const k in jointSliders) jointSliders[k].set(joints[k]);
        const p = toPolar(selected.pos), q = toPolar(place);
        pickSliders.a.set(p.a); pickSliders.r.set(p.r);
        pickSliders.pa.set(q.a); pickSliders.pr.set(q.r);
        $('selected').textContent = selected.name;
        // Manual control is locked while a cycle is in progress (paused or running).
        for (const s of [...Object.values(jointSliders), ...Object.values(pickSliders)]) s.input.disabled = seq.active;
    }

    const toggleRun = () => {
        if (seq.running) seq.stop();
        else seq.start(selected, place, joints, hooks);
    };
    $('start').onclick = () => seq.start(selected, place, joints, hooks);
    $('stop').onclick = () => seq.stop();
    $('reset').onclick = resetScene;
    $('overlay').onchange = (e) => { showOverlay = e.target.checked; };
    $('fog').onchange = (e) => renderer.setFog({ enabled: e.target.checked, ...fog });
    $('shadows').onchange = (e) => { showShadows = e.target.checked; };
    renderer.setFog({ enabled: true, ...fog });

    const applyKeys = bindKeyboard({
        toggleRun,
        reset: resetScene,
        toggleOverlay: () => { showOverlay = !showOverlay; $('overlay').checked = showOverlay; },
    });

    // Colour-ID picking: click an object (while idle) to choose what to pick up.
    bindCamera(canvas, cam, (x, y) => {
        if (seq.active) return;
        const id = renderer.pickAt(x, y, () => drawScene((mesh, m, mat, id = 0) => renderer.drawId(mesh, flatten(m), id)));
        const hit = objects.find((o) => o.id === id);
        if (hit) { selected = hit; syncPanel(); }
    });

    new ResizeObserver(() => renderer.resize(canvas.clientWidth, canvas.clientHeight)).observe(canvas);

    // ---- Rendering ---------------------------------------------------------------------------
    // Draws every opaque part through draw(mesh, model, material, id); used for both the lit pass
    // and the colour-ID picking pass.
    function drawScene(draw) {
        draw('floor', mat4(), { textureName: 'floor', glossName: 'floorGloss', uvScale: FLOOR_SIZE / 3, shininess: 32 });
        for (const o of objects) {
            // brighten the selected object while idle so the user sees what Start will pick
            const mat = o === selected && !seq.active
                ? { ...o.mat, color: (o.mat.color || [1, 1, 1, 1]).map((c, i) => (i < 3 ? c * 1.35 : c)) } : o.mat;
            draw(o.mesh, objectMatrix(o), mat, o.id);
        }
        traverseArm(joints, draw);
    }

    function currentPath() {
        if (seq.plan) return seq.plan.ctrl;
        return transportControlPoints([selected.pos[0], selected.halfH, selected.pos[1]],
            [place[0], selected.halfH, place[1]], LIFT_Y);
    }

    function render() {
        const aspect = canvas.width / canvas.height;
        const rad = Math.PI / 180;
        const t = cam.target;
        const eye = vec3(
            t[0] + cam.dist * Math.cos(cam.pitch * rad) * Math.cos(cam.yaw * rad),
            t[1] + cam.dist * Math.sin(cam.pitch * rad),
            t[2] + cam.dist * Math.cos(cam.pitch * rad) * Math.sin(cam.yaw * rad));
        renderer.beginFrame(flatten(lookAt(eye, vec3(...t), vec3(0, 1, 0))),
            flatten(perspective(45, aspect, 0.1, 100)), [eye[0], eye[1], eye[2]]);

        drawScene((mesh, m, mat) => renderer.drawMesh(mesh, flatten(m), mat));

        if (showShadows) {
            renderer.beginShadows();
            drawScene((mesh, m) => mesh !== 'floor' && renderer.drawShadow(mesh, flatten(mult(SHADOW, m))));
            renderer.endShadows();
        }

        // Translucent target zone after all opaque objects (blending, no depth writes)
        renderer.drawTranslucentMesh('cube', flatten(mult(translate(place[0], 0.011, place[1]), scale(1.0, 0.02, 1.0))),
            { color: [0.2, 0.65, 1.0, 0.38] });

        if (showOverlay) {
            const ctrl = currentPath();
            const curve = [];
            for (let i = 0; i <= 48; i++) curve.push(...bezier(ctrl, i / 48));
            gl.disable(gl.DEPTH_TEST); // keep the path readable when it passes behind the arm
            renderer.drawOverlayLines(ctrl, [1.0, 0.55, 0.15, 1.0], 'LINE_STRIP');
            renderer.drawOverlayLines(curve, [0.3, 0.95, 1.0, 1.0], 'LINE_STRIP');
            gl.enable(gl.DEPTH_TEST);
        }
    }

    // ---- Main loop: time-based updates -------------------------------------------------------
    let last = performance.now();
    function frame(now) {
        const dt = Math.min(0.1, (now - last) / 1000); // clamp so a background tab does not jump ahead
        last = now;

        const wasActive = seq.active;
        if (seq.active) seq.update(dt, joints);
        else moveManually(() => applyKeys(dt, joints));
        if (seq.active || wasActive) syncPanel();
        else for (const k in jointSliders) jointSliders[k].set(joints[k]);

        render();

        const p = gripPoint(joints);
        status.textContent = `state: ${seq.name}${seq.active && !seq.running ? ' (paused)' : ''}` +
            `${seq.state ? `\nu = ${seq.u.toFixed(2)}` : ''}` +
            `\ngrip: (${p.map((v) => v.toFixed(2)).join(', ')})`;
        requestAnimationFrame(frame);
    }

    resetScene();
    requestAnimationFrame(frame);
}

main().catch((err) => {
    status.textContent = `Failed to start: ${err.message}\nServe this folder over HTTP (see README).`;
    console.error(err);
});

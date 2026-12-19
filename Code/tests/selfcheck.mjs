// Self-check for the maths (no browser needed): node tests/selfcheck.mjs
// 1. IK is exact: the grip point from the hierarchy (FK) equals the IK target, everywhere the
//    pick/place sliders and the Bézier path can send it.
// 2. The Bézier path starts/ends above the pick/place points.
// 3. The sequence is time-based: a full cycle takes the same time at 30 Hz and 144 Hz.
// 4. Wrist roll squares the fingers with a box at any yaw, and no IK pose puts the arm in the floor.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

vm.runInThisContext(readFileSync(new URL('../Common/MVnew.js', import.meta.url), 'utf8')); // MV.js globals
const { solveIK, gripPoint, gripFrame, rollFor, lowestPoint, HOME } = await import('../src/arm.js');
const { bezier, transportControlPoints } = await import('../src/bezier.js');
const { Sequence, LIFT_Y } = await import('../src/sequence.js');

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const at = (a, r, y) => [r * Math.cos(a), y, -r * Math.sin(a)];
const pointsDown = (j) => Math.abs(gripFrame(j)[1][1] + 1) < 1e-6; // wrist y axis = -world y

let worst = 0;
for (let i = 0; i < 2000; i++) {
    const a1 = Math.random() * 2 * Math.PI, a2 = Math.random() * 2 * Math.PI;
    const pick = at(a1, 1.6 + Math.random() * 1.4, 0.18 + Math.random() * 0.1);
    const place = at(a2, 1.6 + Math.random() * 1.4, pick[1]);
    const ctrl = transportControlPoints(pick, place, LIFT_Y);
    assert.ok(dist(bezier(ctrl, 0), [pick[0], LIFT_Y, pick[2]]) < 1e-9);
    assert.ok(dist(bezier(ctrl, 1), [place[0], LIFT_Y, place[2]]) < 1e-9);
    for (const target of [pick, place, ...[0, 0.25, 0.5, 0.75, 1].map((u) => bezier(ctrl, u))]) {
        const j = solveIK(target, 0.5);
        worst = Math.max(worst, dist(gripPoint(j), target));
        assert.ok(pointsDown(j), `gripper not vertical for ${target}`);
    }
}
assert.ok(worst < 1e-6, `IK error ${worst}`);
console.log(`IK: 2000 random pick/place pairs, worst grip-point error ${worst.toExponential(1)}`);

function cycleTime(hz) {
    const seq = new Sequence();
    const joints = { ...HOME };
    const obj = { pos: [-2, 1], halfH: 0.18, halfW: 0.18 };
    let attached = 0;
    seq.start(obj, [2.2, -0.8], joints, { attach: () => attached++, detach: () => attached++ });
    let t = 0;
    while (seq.active) { seq.update(1 / hz, joints); t += 1 / hz; }
    assert.equal(attached, 2);
    return t;
}
const t30 = cycleTime(30), t144 = cycleTime(144);
assert.ok(Math.abs(t30 - t144) < 0.1, `${t30} vs ${t144}`);
console.log(`Sequence: full cycle ${t30.toFixed(2)} s at 30 Hz, ${t144.toFixed(2)} s at 144 Hz`);
let worstAngle = 0, lowest = Infinity;
for (let i = 0; i < 2000; i++) {
    const a = Math.random() * 2 * Math.PI, yaw = Math.random() * 360 - 180;
    const target = at(a, 1.6 + Math.random() * 1.4, 0.18);
    const base = Math.atan2(-target[2], target[0]) * 180 / Math.PI;
    const j = solveIK(target, 0.46, rollFor(base, yaw));
    const g = gripFrame(j);
    const fingerAxis = Math.atan2(-g[2][0], g[0][0]) * 180 / Math.PI; // wrist x axis, horizontal angle
    const off = ((((fingerAxis - yaw) % 90) + 135) % 90) - 45;         // 0 = parallel to a face
    worstAngle = Math.max(worstAngle, Math.abs(off));
    assert.ok(Math.abs(j.roll) <= 45 + 1e-9);
    lowest = Math.min(lowest, lowestPoint(j));
}
assert.ok(worstAngle < 1e-6, `fingers off square by ${worstAngle}°`);
assert.ok(lowest >= 0, `arm reaches y = ${lowest} while gripping`);
console.log(`Roll: fingers square to the box within ${worstAngle.toExponential(1)}°; lowest part while gripping y = ${lowest.toFixed(3)}`);
assert.ok(lowestPoint(HOME) >= 0);
console.log('All checks passed.');

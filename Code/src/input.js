// User input: control-panel sliders, keyboard, and mouse orbit/zoom/click.
import { JOINTS } from './arm.js';

// Held keys rotate a joint at a fixed speed (per second, so it is frame-rate independent).
export const KEYMAP = [
    { joint: 'base',    dec: 'a', inc: 'd' },
    { joint: 'lower',   dec: 's', inc: 'w' },
    { joint: 'upper',   dec: 'g', inc: 't' },
    { joint: 'wrist',   dec: 'h', inc: 'y' },
    { joint: 'roll',    dec: 'q', inc: 'e' },
    { joint: 'gripper', dec: 'z', inc: 'x' },
];
const SPEED = { base: 60, lower: 40, upper: 50, wrist: 60, roll: 60, gripper: 0.8 };

export const CAMERA_HOME = { yaw: 35, pitch: 28, dist: 10, target: [0, 1.2, 0] };

// Labelled slider row; returns set(value) to update it from code.

export function addSlider(parent, { label, min, max, step, unit = '', fmt = (v) => v.toFixed(0) }, onInput) {
    const row = document.createElement('label');
    row.className = 'slider';
    row.innerHTML = `<span>${label}</span><output></output><input type="range" min="${min}" max="${max}" step="${step}">`;
    const [, out, input] = row.children;
    parent.append(row);
    const show = (v) => { input.value = v; out.textContent = fmt(+v) + unit; };
    input.addEventListener('input', () => { show(input.value); onInput(+input.value); });
    return { set: show, input };
}

// Joint sliders plus the on-screen key list, generated from JOINTS and KEYMAP so they stay in sync.
export function buildJointControls(panel, keyList, onJoint) {
    const sliders = {};
    for (const j of JOINTS) {
        const isGrip = j.key === 'gripper';
        sliders[j.key] = addSlider(panel, {
            ...j, step: isGrip ? 0.01 : 1,
            fmt: isGrip ? (v) => Math.round(v * 100) + '%' : (v) => v.toFixed(0),
            unit: isGrip ? '' : '°',
        }, (v) => onJoint(j.key, v));
    }
    keyList.innerHTML = KEYMAP.map(({ joint, dec, inc }) =>
        `<li><kbd>${dec.toUpperCase()}</kbd>/<kbd>${inc.toUpperCase()}</kbd> ${JOINTS.find((j) => j.key === joint).label}</li>`
    ).join('') + `<li><kbd>Space</kbd> start / stop</li><li><kbd>R</kbd> reset · <kbd>B</kbd> Bézier overlay</li>
        <li>Drag: orbit · Wheel: zoom · Click object: select</li>`;
    return sliders;
}

// Tracks held keys; applyKeys(dt) moves the joints. Other keys trigger actions.
export function bindKeyboard(actions) {
    const held = new Set();
    window.addEventListener('keydown', (e) => {
        if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
        const k = e.key.toLowerCase();
        if (k === ' ') { e.preventDefault(); actions.toggleRun(); }
        else if (k === 'r') actions.reset();
        else if (k === 'b') actions.toggleOverlay();
        else held.add(k);
    });
    window.addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => held.clear()); // no stuck keys after alt-tab

    return function applyKeys(dt, joints) {
        let changed = false;
        for (const { joint, dec, inc } of KEYMAP) {
            const dir = (held.has(inc) ? 1 : 0) - (held.has(dec) ? 1 : 0);
            if (dir) { joints[joint] += dir * SPEED[joint] * dt; changed = true; }
        }
        return changed;
    };
}

// Mouse orbit (drag), zoom (wheel) and click (press + release without dragging).
export function bindCamera(canvas, cam, onClick) {
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => {
        drag = { x: e.clientX, y: e.clientY, moved: 0 };
        canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
        cam.yaw -= dx * 0.4;
        cam.pitch = Math.min(85, Math.max(5, cam.pitch + dy * 0.3));
    });
    canvas.addEventListener('pointerup', (e) => {
        if (drag && drag.moved < 4) {
            const r = canvas.getBoundingClientRect();
            onClick(e.clientX - r.left, e.clientY - r.top);
        }
        drag = null;
    });
    canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        cam.dist = Math.min(22, Math.max(4, cam.dist * Math.exp(e.deltaY * 0.001)));
    }, { passive: false });
}

// Robot arm hierarchy: base > lower arm > upper arm > wrist (pitch + roll) > two fingers. Uses MV.js globals.

export const BASE_H = 0.5;   // base block height; the shoulder sits on top of it
export const L1 = 2.2;       // lower arm
export const L2 = 1.8;       // upper arm
export const WRIST_H = 0.4;  // wrist block
export const FINGER_L = 0.5;
export const FINGER_T = 0.08; // finger thickness along the closing axis
export const GRIP_Y = WRIST_H + FINGER_L - 0.15; // grip point in the wrist frame, 0.15 above the finger tips
const D_MIN = 0.05, D_MAX = 0.42; // finger centre offset from the wrist axis when closed / open

// Joint table (degrees; gripper opening 0..1), also drives the UI.
export const JOINTS = [
    { key: 'base',    label: 'Base θ1',       min: -180, max: 180, unit: '°' },
    { key: 'lower',   label: 'Lower arm θ2',  min: -75,  max: 75,  unit: '°' },
    { key: 'upper',   label: 'Upper arm θ3',  min: -140, max: 140, unit: '°' },
    { key: 'wrist',   label: 'Wrist θ4',      min: -60,  max: 90,  unit: '°' },
    { key: 'roll',    label: 'Wrist roll θ5', min: -90,  max: 90,  unit: '°' },
    { key: 'gripper', label: 'Gripper open',  min: 0,    max: 1,   unit: '' },
];

export const HOME = { base: 0, lower: -10, upper: 55, wrist: 75, roll: 0, gripper: 0.6 };

const COLORS = {
    base:   [0.22, 0.24, 0.28, 1],
    lower:  [0.96, 0.70, 0.10, 1],
    upper:  [0.88, 0.62, 0.08, 1],
    wrist:  [0.30, 0.32, 0.36, 1],
    finger: [0.78, 0.80, 0.84, 1],
};

// Clamp every joint to its limit.
export function clampJoints(j) {
    for (const { key, min, max } of JOINTS) j[key] = Math.min(max, Math.max(min, j[key]));
    return j;
}

export function fingerOffset(g) {
    return D_MIN + g * (D_MAX - D_MIN);
}

// Opening at which the fingers touch an object of half-width halfW.
export function closedOpening(halfW) {
    return Math.min(1, Math.max(0, (halfW + FINGER_T / 2 - D_MIN) / (D_MAX - D_MIN)));
}

// Rz(-θ): positive angles lean forward (+x), so θ1 is the polar angle of the reach target.
const joint = (θ) => rotateZ(-θ);

// Matrix-stack traversal: calls draw(mesh, model, material) per part (unit cube, M = node · T · S); returns the grip frame.

export function traverseArm(j, draw) {
    const stack = [];
    const part = (m, cx, cy, sx, sy, sz, color) =>
        draw('cube', mult(m, mult(translate(cx, cy, 0), scale(sx, sy, sz))), { color, shininess: 40 });

    let m = rotateY(j.base);                                   // base: Ry(θ1)
    part(m, 0, BASE_H / 2, 1.2, BASE_H, 1.2, COLORS.base);

    stack.push(m);
    m = mult(m, mult(translate(0, BASE_H, 0), joint(j.lower))); // lower arm: T(0,BASE_H,0)·Rz(-θ2)
    part(m, 0, L1 / 2, 0.42, L1, 0.42, COLORS.lower);

    stack.push(m);
    m = mult(m, mult(translate(0, L1, 0), joint(j.upper)));     // upper arm: T(0,L1,0)·Rz(-θ3)
    part(m, 0, L2 / 2, 0.34, L2, 0.34, COLORS.upper);

    stack.push(m);
    m = mult(m, mult(translate(0, L2, 0), mult(joint(j.wrist), rotateY(j.roll)))); // wrist: T(0,L2,0)·Rz(-θ4)·Ry(θ5)
    part(m, 0, WRIST_H / 2, 2 * D_MAX + FINGER_T, WRIST_H, 0.32, COLORS.wrist);

    const d = fingerOffset(j.gripper);
    for (const side of [-1, 1]) {                               // fingers: T(±d, ..) children of the wrist
        stack.push(m);
        part(m, side * d, WRIST_H + FINGER_L / 2, FINGER_T, FINGER_L, 0.26, COLORS.finger);
        m = stack.pop();
    }
    const grip = mult(m, translate(0, GRIP_Y, 0));

    m = stack.pop(); m = stack.pop(); m = stack.pop();          // back to the root
    return grip;
}

export const gripFrame = (j) => traverseArm(j, () => {});

export function gripPoint(j) {
    const g = gripFrame(j);
    return [g[0][3], g[1][3], g[2][3]];
}

const deg = (r) => r * 180 / Math.PI;

// Roll θ5 = base − yaw (mod 90°) squares the fingers with a box of the given yaw.

export function rollFor(base, yaw) {
    return ((((base - yaw + 45) % 90) + 90) % 90) - 45;
}

// Lowest y of any moving part (not the base): stops manual control driving the arm into the floor.

export function lowestPoint(j) {
    let low = Infinity, first = true;
    traverseArm(j, (mesh, m) => {
        if (first) { first = false; return; } // skip the base block
        for (const cx of [-0.5, 0.5]) for (const cy of [-0.5, 0.5]) for (const cz of [-0.5, 0.5]) {
            low = Math.min(low, m[1][0] * cx + m[1][1] * cy + m[1][2] * cz + m[1][3]);
        }
    });
    return low;
}

// IK, gripper pointing down: θ1 = polar angle, θ2/θ3 from two-link law of cosines (elbow up), θ4 = 180° − θ2 − θ3. Clamped if out of reach.

export function solveIK([x, y, z], gripper, roll = 0) {
    const s = Math.hypot(x, z);                       // horizontal reach
    const h = y + GRIP_Y - BASE_H;                    // wrist joint height above the shoulder (gripper points down)
    const d = Math.min(Math.hypot(s, h), L1 + L2 - 1e-6);
    const c3 = Math.min(1, Math.max(-1, (d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2)));
    const t3 = Math.acos(c3);
    const t2 = Math.atan2(s, h) - Math.atan2(L2 * Math.sin(t3), L1 + L2 * c3);
    const j = {
        base: deg(Math.atan2(-z, x)),
        lower: deg(t2),
        upper: deg(t3),
        wrist: 180 - deg(t2) - deg(t3),
        roll,
        gripper,
    };
    return clampJoints(j);
}

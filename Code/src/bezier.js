// Cubic Bézier transport path for the end effector.

// p(u) = (1-u)^3 P0 + 3u(1-u)^2 P1 + 3u^2(1-u) P2 + u^3 P3
export function bezier([P0, P1, P2, P3], u) {
    const v = 1 - u;
    const b = [v * v * v, 3 * u * v * v, 3 * u * u * v, u * u * u];
    return [0, 1, 2].map((i) => b[0] * P0[i] + b[1] * P1[i] + b[2] * P2[i] + b[3] * P3[i]);
}

// P0/P3 above pick/place; P1/P2 on circle tangents at k = 4/3·tan(Δ/4)·r so the arm swings round the base, raised by `arch`.

export function transportControlPoints(pick, place, liftY, arch = 0.4) {
    const polar = ([x, , z]) => ({ r: Math.hypot(x, z), a: Math.atan2(-z, x) });
    const p = polar(pick), q = polar(place);
    let delta = q.a - p.a;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta)); // shortest way round
    const k = (4 / 3) * Math.tan(delta / 4);
    // d/da of (r cos a, -r sin a) is r·(-sin a, -cos a)
    const tangent = ({ r, a }, s) => [-Math.sin(a) * r * s, -Math.cos(a) * r * s];

    const P0 = [pick[0], liftY, pick[2]];
    const P3 = [place[0], liftY, place[2]];
    const t0 = tangent(p, k), t3 = tangent(q, k);
    const P1 = [P0[0] + t0[0], liftY + arch, P0[2] + t0[1]];
    const P2 = [P3[0] - t3[0], liftY + arch, P3[2] - t3[1]];
    return [P0, P1, P2, P3];
}

// Smooth-step easing: zero velocity at both ends of a motion.
export const ease = (u) => u * u * (3 - 2 * u);

// Pick-and-place state machine. Every state lasts a fixed time; progress u = elapsed / duration
// comes from real elapsed time, so the cycle takes the same time at any frame rate.
import { solveIK, closedOpening, rollFor, HOME } from './arm.js';
import { bezier, transportControlPoints, ease } from './bezier.js';

export const LIFT_Y = 1.2; // grip-point height for carrying

const lerp3 = (a, b, e) => a.map((v, i) => v + (b[i] - v) * e);

// One cycle: each state follows a grip-point path (IK every frame), a gripper ramp, or a joint pose; onExit attaches/detaches.

function buildPlan(obj, place, hooks) {
    const pick = [obj.pos[0], obj.halfH, obj.pos[1]];
    const drop = [place[0], obj.halfH, place[1]];
    const ctrl = transportControlPoints(pick, drop, LIFT_Y);
    const [P0, , , P3] = ctrl;
    const closed = closedOpening(obj.halfW);
    // square the fingers with a box; the roll is held for the whole carry
    const roll = obj.square ? rollFor(Math.atan2(-pick[2], pick[0]) * 180 / Math.PI, obj.yaw) : 0;
    const ik = (p, g) => solveIK(p, g, roll);

    return {
        ctrl,
        ik,
        states: [
            { name: 'APPROACH',  dur: 1.8, pose: () => ik(P0, 1) },
            { name: 'DESCEND',   dur: 1.0, path: (e) => lerp3(P0, pick, e), g: 1 },
            { name: 'GRIP',      dur: 0.7, grip: [1, closed], onExit: hooks.attach },
            { name: 'LIFT',      dur: 1.0, path: (e) => lerp3(pick, P0, e), g: closed },
            { name: 'TRANSPORT', dur: 3.0, path: (e) => bezier(ctrl, e), g: closed },
            { name: 'LOWER',     dur: 1.0, path: (e) => lerp3(P3, drop, e), g: closed },
            { name: 'RELEASE',   dur: 0.7, grip: [closed, 1], onExit: hooks.detach },
            { name: 'RETRACT',   dur: 0.8, path: (e) => lerp3(drop, P3, e), g: 1 },
            { name: 'RETURN',    dur: 1.8, pose: () => ({ ...HOME }) },
        ],
    };
}

export class Sequence {
    constructor() { this.reset(); }

    reset() {
        this.plan = null;     // null = IDLE
        this.index = 0;
        this.t = 0;           // seconds spent in the current state
        this.running = false;
    }

    get active() { return this.plan !== null; }
    get state() { return this.plan ? this.plan.states[this.index] : null; }
    get name() { return this.state ? this.state.name : 'IDLE'; }
    get u() { return this.state ? Math.min(1, this.t / this.state.dur) : 0; }

    start(obj, place, joints, hooks) {
        if (!this.plan) {
            this.plan = buildPlan(obj, place, hooks);
            this.index = 0;
            this.enter(joints);
        }
        this.running = true; // also resumes after Stop
    }

    stop() { this.running = false; }

    enter(joints) {
        this.t = 0;
        this.from = { ...joints };
        if (this.state.pose) this.to = this.state.pose();
    }

    // Advances by dt seconds and writes the new pose into joints.
    update(dt, joints) {
        if (!this.plan || !this.running) return;
        const s = this.state;
        this.t += dt;
        const e = ease(this.u);

        if (s.path) {
            Object.assign(joints, this.plan.ik(s.path(e), s.g));
        } else if (s.grip) {
            joints.gripper = s.grip[0] + (s.grip[1] - s.grip[0]) * e;
        } else {
            for (const k in this.to) joints[k] = this.from[k] + (this.to[k] - this.from[k]) * e;
        }

        if (this.u >= 1) {
            const overflow = this.t - s.dur; // carried over, so the cycle time is frame-rate independent
            if (s.onExit) s.onExit();
            if (++this.index === this.plan.states.length) this.reset();
            else { this.enter(joints); this.t = overflow; }
        }
    }
}

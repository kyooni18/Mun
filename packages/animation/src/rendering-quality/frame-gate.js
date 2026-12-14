/* SPDX-License-Identifier: MIT */

// Reduced-quality draw throttle that follows the cadence the browser actually
// delivers instead of assuming a 60 Hz display. A fixed `time - last >= 33.3`
// test aliases badly: on a 120 Hz panel it wastes the display, and when the OS
// already throttles rAF to 30 Hz (iOS Low Power Mode) frames arriving at
// 32.5 ms are skipped, which halves the rate again to 15 fps.
//
// Low Power Mode has no web API, so it is detected by behaviour: a steady
// delivered cadence slow enough that no extra gate is needed.

const policyKey = 'mun:frame-policy';
const policies = ['auto', 'max', 'efficient'];
const gates = new WeakMap();
const targetMs = 1000 / 30;
const samples = 9;

const isPolicy = value => policies.includes(value);

class FrameGate {
  constructor(owner) {
    this.owner = owner;
    this.deltas = [];
    this.previous = undefined;
    this.cadence = 1000 / 60;
    this.policy = 'auto';
    try {
      const stored = owner?.localStorage?.getItem(policyKey);
      if (isPolicy(stored)) this.policy = stored;
    } catch { /* storage is optional */ }
  }

  /** Feed from continuous rAF loops only; sparse invalidation-driven draws would skew it. */
  observe(time) {
    const previous = this.previous;
    this.previous = time;
    if (previous === undefined) return;
    const delta = time - previous;
    if (!Number.isFinite(delta) || delta < 2 || delta > 100) return;
    this.deltas.push(delta);
    if (this.deltas.length > samples) this.deltas.shift();
    if (this.deltas.length >= 4) {
      const sorted = [...this.deltas].sort((a, b) => a - b);
      this.cadence = sorted[sorted.length >> 1];
    }
  }

  /** Call when a loop was suspended so the next delta is not read as cadence. */
  reset() { this.previous = undefined; }

  get cadenceMs() { return this.cadence; }

  setPolicy(policy) {
    if (!isPolicy(policy)) throw new TypeError(`Unknown frame policy "${policy}".`);
    this.policy = policy;
    try { this.owner?.localStorage?.setItem(policyKey, policy); } catch { /* blocked or full storage */ }
  }

  /**
   * Minimum milliseconds between draws for a quality level. The threshold sits
   * half a frame below N delivered frames so jitter never skips a whole frame.
   */
  minInterval(quality) {
    if (this.policy === 'max') return 0;
    if (quality !== 'reduced' && this.policy !== 'efficient') return 0;
    // Already delivered at or below ~35 fps (OS throttle): add no gate of our own.
    if (this.cadence >= 28) return 0;
    const n = Math.max(1, Math.round(targetMs / this.cadence));
    return (n - 0.5) * this.cadence;
  }
}

export function getFrameGate(owner = typeof window === 'undefined' ? null : window) {
  if (!owner) return new FrameGate(null);
  let gate = gates.get(owner);
  if (!gate) { gate = new FrameGate(owner); gates.set(owner, gate); }
  return gate;
}

export function getFramePolicy(owner) { return getFrameGate(owner).policy; }
export function setFramePolicy(policy, owner) { getFrameGate(owner).setPolicy(policy); }

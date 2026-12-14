import assert from 'node:assert/strict';
import test from 'node:test';
import { getFrameGate } from '../src/rendering-quality/index.js';

const feed = (gate, interval, count = 12) => { for (let i = 0; i < count; i++) gate.observe(i * interval); };
const owner = () => ({ localStorage: { v: null, getItem() { return this.v; }, setItem(_, v) { this.v = v; } } });

test('reduced gate tracks delivered cadence instead of assuming 60 Hz', () => {
  const at60 = getFrameGate(owner()); feed(at60, 1000 / 60);
  assert.ok(Math.abs(at60.minInterval('reduced') - 25) < 0.01); // draws on every 2nd frame
  const at120 = getFrameGate(owner()); feed(at120, 1000 / 120);
  assert.ok(at120.minInterval('reduced') > 28 && at120.minInterval('reduced') < 33); // every 4th
  assert.equal(at120.minInterval('full'), 0);
});

test('an OS-throttled 30 Hz cadence adds no second gate', () => {
  const gate = getFrameGate(owner()); feed(gate, 33.3);
  assert.equal(gate.minInterval('reduced'), 0);
});

test('max never throttles and efficient always does', () => {
  const gate = getFrameGate(owner()); feed(gate, 1000 / 120);
  gate.setPolicy('max'); assert.equal(gate.minInterval('reduced'), 0);
  gate.setPolicy('efficient'); assert.ok(gate.minInterval('full') > 0);
  assert.throws(() => gate.setPolicy('fast'));
});

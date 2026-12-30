import test from 'node:test';
import assert from 'node:assert/strict';
import { AnalysisRequestGate } from '../lib/api/analysisRequestGate';

test('analysis request gate allows one in-flight request at a time', () => {
  const gate = new AnalysisRequestGate();
  const first = gate.begin();

  assert.notEqual(first, null);
  assert.equal(gate.begin(), null);
  assert.equal(gate.finish(first!), true);
  const second = gate.begin();
  assert.notEqual(second, null);
  assert.equal(gate.finish(second!), true);
});

test('editing marks the pending response stale without allowing an overlapping request', () => {
  const gate = new AnalysisRequestGate();
  const stale = gate.begin()!;
  gate.invalidate();

  assert.equal(gate.isCurrent(stale), false);
  assert.equal(gate.isBusy(), true);
  assert.equal(gate.begin(), null);
  assert.equal(gate.finish(stale), true);

  const current = gate.begin()!;
  assert.equal(gate.isCurrent(current), true);
  assert.equal(gate.finish(current), true);
});

test('reset cancels a stale in-flight request without letting its completion affect a new one', () => {
  const gate = new AnalysisRequestGate();
  const stale = gate.begin()!;
  gate.cancel();
  const current = gate.begin()!;

  assert.equal(gate.isCurrent(stale), false);
  assert.equal(gate.finish(stale), false);
  assert.equal(gate.begin(), null);
  assert.equal(gate.isCurrent(current), true);
  assert.equal(gate.finish(current), true);
});

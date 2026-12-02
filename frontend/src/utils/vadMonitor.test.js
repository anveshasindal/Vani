import test from 'node:test';
import assert from 'node:assert/strict';
import { computeRmsAmplitude, createSilenceTracker } from './vadMonitor.js';

test('computeRmsAmplitude returns 0 for silent PCM bytes (128) and > 0 for speech', () => {
  const silent = new Uint8Array(256).fill(128);
  assert.equal(computeRmsAmplitude(silent), 0);

  const loud = new Uint8Array([128, 192, 64, 192, 64]);
  assert.ok(computeRmsAmplitude(loud) > 0.3);
  assert.equal(computeRmsAmplitude([]), 0);
});

test('createSilenceTracker fires once after 3000ms of continuous silence and resets on speech', () => {
  let now = 1000;
  let triggerCount = 0;

  const tracker = createSilenceTracker({
    threshold: 0.015,
    silenceDurationMs: 3000,
    nowFn: () => now,
    onSilenceTimeout: () => {
      triggerCount += 1;
    },
  });

  // Silent for 2000ms — should not trigger
  now += 2000;
  assert.equal(tracker.sample(0.002), false);
  assert.equal(triggerCount, 0);

  // Speech detected — resets 3s silence timer
  now += 500;
  assert.equal(tracker.sample(0.08), false);
  assert.equal(triggerCount, 0);

  // Silent for 2900ms after speech — still below 3000ms
  now += 2900;
  assert.equal(tracker.sample(0.004), false);
  assert.equal(triggerCount, 0);

  // Silent crosses 3000ms threshold — triggers once
  now += 150;
  assert.equal(tracker.sample(0.004), true);
  assert.equal(triggerCount, 1);

  // Subsequent silent frames do not trigger again
  now += 5000;
  assert.equal(tracker.sample(0.001), false);
  assert.equal(triggerCount, 1);
});

test('createSilenceTracker never fires after stop()', () => {
  let now = 0;
  let triggerCount = 0;
  const tracker = createSilenceTracker({
    silenceDurationMs: 3000,
    nowFn: () => now,
    onSilenceTimeout: () => {
      triggerCount += 1;
    },
  });

  tracker.stop();
  now = 10000;
  assert.equal(tracker.sample(0), false);
  assert.equal(triggerCount, 0);
});

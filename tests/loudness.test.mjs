import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const window = {};
vm.runInNewContext(readFileSync(new URL("../app/js/loudness.js", import.meta.url), "utf8"), { window, Math });
const { MOST, gain, level } = window.CRYSTALFY_LOUDNESS;
const decibels = x => 20 * Math.log10(x);
const near = (a, b, by = 1e-9) => assert.ok(Math.abs(a - b) <= by, `${a} is not close to ${b}`);

test("the scale goes from silence to 200 percent", () => {
  assert.equal(MOST, 2);
  assert.equal(gain(0), 0);
  assert.equal(gain(2), 1);
});

test("100 percent leaves plenty of room above", () => {
  near(decibels(gain(1)), -24, 0.1);
});

test("what used to be 5 percent is now close to the middle", () => {
  assert.equal(Math.round(level(0.05) * 100), 95);
});

test("going there and back changes nothing", () => {
  for (let x = 0; x <= 2; x += 0.05) near(level(gain(x)), x);
  for (const x of [0, 0.05, 0.0625, 0.8, 1]) near(gain(level(x)), x);
});

test("one step is always heard but never jumps in the usual range", () => {
  for (let x = 0.5; x < 1.95; x += 0.05) {
    const step = decibels(gain(x + 0.05) / gain(x));
    assert.ok(step > 0.8 && step < 3.4, `${x}: ${step}`);
  }
});

test("wrong numbers stay inside the scale", () => {
  assert.equal(gain(9), 1);
  assert.equal(gain(-1), 0);
  assert.equal(level(5), 2);
  assert.equal(level(-1), 0);
});

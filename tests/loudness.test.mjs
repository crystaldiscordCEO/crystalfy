import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const window = {};
vm.runInNewContext(readFileSync(new URL("../app/js/loudness.js", import.meta.url), "utf8"), { window, Math });
const { MOST, gain, level, first } = window.CRYSTALFY_LOUDNESS;
const decibels = x => 20 * Math.log10(x);
const near = (a, b, by = 1e-9) => assert.ok(Math.abs(a - b) <= by, `${a} is not close to ${b}`);

test("the scale goes from silence to 200 percent", () => {
  assert.equal(MOST, 2);
  assert.equal(gain(0), 0);
  assert.equal(gain(2), 1);
});

test("100 percent leaves plenty of room above", () => {
  near(decibels(gain(1)), -20, 0.1);
});

test("30 percent is quiet but still heard, 5 percent is a whisper", () => {
  const under = x => decibels(gain(x) / gain(1));
  assert.ok(under(0.3) > -14 && under(0.3) < -10, String(under(0.3)));
  assert.ok(under(0.05) > -34 && under(0.05) < -26, String(under(0.05)));
});

test("a small number is never silent on YouTube, which knows only whole percents", () => {
  assert.deepEqual([0.3, 0.5, 1].map(x => Math.round(gain(x) * 100)), [2, 4, 10]);
});

test("going there and back changes nothing", () => {
  for (let x = 0; x <= 2; x += 0.05) near(level(gain(x)), x);
  for (const x of [0, 0.05, 0.1, 0.8, 1]) near(gain(level(x)), x);
});

test("one step is always heard but never jumps in the usual range", () => {
  for (let x = 0.3; x < 1.96; x += 0.05) {
    const step = decibels(gain(x + 0.05) / gain(x));
    assert.ok(step > 0.5 && step < 2, `${x}: ${step}`);
  }
});

test("wrong numbers stay inside the scale", () => {
  assert.equal(gain(9), 1);
  assert.equal(gain(-1), 0);
  assert.equal(level(5), 2);
  assert.equal(level(-1), 0);
});

test("a new player starts at 100 percent", () => {
  assert.equal(first(null, ""), gain(1));
});

test("who never touched the volume of an old player hears no change", () => {
  assert.equal(first(null, "1.1.2"), 0.8);
});

test("a volume chosen before the new scale sounds the same", () => {
  assert.equal(first(0.05, "1.1.2"), 0.05);
  assert.equal(first(0.05, "1.1.4"), 0.05);
  assert.equal(first(0.05, ""), 0.05);
});

test("a number chosen in 1.1.3 stays, only louder", () => {
  for (const x of [0.3, 0.95, 1, 1.2]) {
    const old = (x / 2) ** 4;
    near(level(first(old, "1.1.3")), x);
    assert.ok(first(old, "1.1.3") / old > 1.4, `${x}`);
  }
  near(first(1, "1.1.3"), 1);
  assert.equal(first(0, "1.1.3"), 0);
});

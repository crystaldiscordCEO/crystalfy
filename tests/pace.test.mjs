import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/pace.js", import.meta.url), "utf8");
const make = (state = {}, { native = false } = {}) => {
  const said = [];
  const on = new Map();
  let focused = true;
  let beat = null;
  let tell = null;
  let front = true;
  const hear = (name, fn) => on.set(name, fn);
  const marks = new Set();
  const body = { classList: { toggle: (name, on) => (on ? marks.add(name) : marks.delete(name)) } };
  const document = { hidden: false, body, hasFocus: () => focused, addEventListener: hear };
  const win = { isFocused: async () => front, onFocusChanged: fn => { tell = value => fn({ payload: value }); } };
  const window = native ? { __TAURI__: { window: { getCurrentWindow: () => win } } } : {};
  const Crystal = { state, events: { on: hear, emit: (name, value) => said.push([name, value]) } };
  vm.runInContext(code, vm.createContext({ Crystal, document, window, addEventListener: hear, setInterval: fn => { beat = fn; } }));
  return {
    pace: Crystal.pace,
    said,
    marks,
    lite: () => on.get("lite")(),
    hide: value => { document.hidden = value; on.get("visibilitychange")(); },
    focus: (value, { quietly = false } = {}) => { focused = value; if (!quietly) on.get(value ? "focus" : "blur")(); },
    tell: value => tell(value),
    second: async (now = front) => { front = now; beat(); await null; await null; }
  };
};
const run = (pace, hz, seconds, ask = now => pace.due(now)) => {
  let shown = 0;
  for (let i = 1; i <= hz * seconds; i++) if (ask(i * 1000 / hz)) shown++;
  return shown / seconds;
};
const settled = (state, hz) => {
  const { pace } = make(state);
  run(pace, hz, 2);
  return run(pace, hz, 4);
};

test("music visuals are drawn about thirty times a second on any screen", () => {
  for (const hz of [60, 75, 100, 120, 144, 165, 240, 360]) {
    const rate = settled({}, hz);
    assert.ok(rate >= 25 && rate <= 51, `${hz} Hz: ${rate}`);
  }
  assert.ok(Math.abs(settled({}, 60) - 30) < 1);
  assert.ok(Math.abs(settled({}, 240) - 30) < 1);
});

test("the smooth setting doubles it", () => {
  assert.ok(Math.abs(settled({ smooth: true }, 60) - 60) < 1);
  assert.ok(Math.abs(settled({ smooth: true }, 240) - 60) < 1);
});

test("everybody draws in the same frame, the slow ones too", () => {
  const { pace } = make();
  run(pace, 144, 3);
  let slow = 0;
  for (let i = 1; i <= 720; i++) {
    const now = 5000 + i * 1000 / 144;
    const [ring, wave, back] = [pace.due(now), pace.due(now), pace.due(now, 5)];
    assert.equal(ring, wave);
    if (back) assert.equal(ring, true);
    slow += back;
  }
  assert.ok(slow >= 25 && slow <= 40, String(slow));
});

test("a pause between songs does not spoil the pace", () => {
  const { pace } = make();
  run(pace, 144, 3);
  let shown = 0;
  for (let i = 1; i <= 1440; i++) if (pace.due(90000 + i * 1000 / 144)) shown++;
  assert.ok(shown / 10 > 30 && shown / 10 < 40, String(shown / 10));
});

test("a window in the background sleeps and wakes up", () => {
  const { pace, said, marks, focus, hide } = make();
  assert.equal(pace.away(), false);
  assert.equal(marks.has("unseen"), false);
  focus(false);
  assert.equal(pace.away(), true);
  assert.equal(marks.has("unseen"), true);
  hide(true);
  hide(false);
  assert.equal(pace.away(), true);
  focus(true);
  assert.equal(pace.away(), false);
  assert.equal(marks.has("unseen"), false);
  assert.deepEqual(said, [["seen", false], ["seen", true]]);
});

test("leaving from the video window is noticed too, though the page hears nothing", () => {
  const { pace, focus, second } = make();
  focus(false, { quietly: true });
  assert.equal(pace.away(), false);
  second();
  assert.equal(pace.away(), true);
  focus(true, { quietly: true });
  second();
  assert.equal(pace.away(), false);
});

test("the desktop window decides when the page does not know it is active", () => {
  const { pace, focus, tell } = make({}, { native: true });
  tell(true);
  focus(false);
  assert.equal(pace.away(), false);
  tell(false);
  assert.equal(pace.away(), true);
  tell(true);
  assert.equal(pace.away(), false);
});

test("a weak computer draws half as often", () => {
  const { pace, lite } = make();
  lite();
  assert.ok(Math.abs(run(pace, 60, 4) - 15) < 1);
});

test("a desktop window that lost its place silently is asked every second", async () => {
  const { pace, said, focus, second } = make({}, { native: true });
  await second();
  focus(false, { quietly: true });
  await second();
  assert.equal(pace.away(), false);
  await second(false);
  assert.equal(pace.away(), true);
  await second(true);
  assert.equal(pace.away(), false);
  assert.deepEqual(said, [["seen", false], ["seen", true]]);
});

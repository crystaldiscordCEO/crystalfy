import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/keyboard.js", import.meta.url), "utf8");

const phone = ({ tall = 852, inner = tall, small = true, talk = null } = {}) => {
  const style = {};
  const classes = new Set();
  const calls = [];
  let resized = () => {};
  const port = { height: tall, scale: 1, addEventListener: (name, fn) => { if (name === "resize") resized = fn; } };
  const world = {
    Math,
    innerHeight: inner,
    visualViewport: port,
    scrollTo: (x, y) => calls.push(`top ${x} ${y}`),
    Crystal: { phone: { small: () => small } },
    document: {
      documentElement: { clientHeight: tall, style: { setProperty: (name, value) => { style[name] = value; } } },
      body: { classList: { toggle: (name, on) => { on ? classes.add(name) : classes.delete(name); return on; } } },
      querySelector: name => (name === ".friend-history" ? talk : null),
      activeElement: { scrollIntoView: how => calls.push(`show ${how.block}`) }
    }
  };
  world.window = world;
  vm.runInContext(code, vm.createContext(world));
  return { style, classes, calls, set: (height, scale = 1) => { Object.assign(port, { height, scale }); resized(); } };
};

test("the keyboard lifts the page and the page comes back down", () => {
  const it = phone();
  it.set(516);
  assert.equal(it.style["--keys"], "336px");
  assert.ok(it.classes.has("typing"));
  assert.deepEqual(it.calls, ["top 0 0", "show nearest"]);
  it.set(852);
  assert.equal(it.style["--keys"], "0px");
  assert.ok(!it.classes.has("typing"));
  assert.equal(it.calls.length, 2);
});

test("a shorter inner height does not hide a part of the keyboard", () => {
  const it = phone({ tall: 793, inner: 852 });
  it.set(516);
  assert.equal(it.style["--keys"], "336px");
});

test("small changes and zoom are not a keyboard", () => {
  const it = phone();
  it.set(800);
  assert.ok(!it.classes.has("typing"));
  it.set(400, 2);
  assert.ok(!it.classes.has("typing"));
  assert.equal(it.style["--keys"], "0px");
});

test("a wide window is left alone", () => {
  const it = phone({ small: false });
  it.set(516);
  assert.deepEqual(it.calls, []);
});

test("an open chat stays at its last message", () => {
  const low = { scrollHeight: 1200, clientHeight: 600, scrollTop: 600 };
  phone({ talk: low }).set(516);
  assert.equal(low.scrollTop, 1200);
  const high = { scrollHeight: 1200, clientHeight: 600, scrollTop: 100 };
  phone({ talk: high }).set(516);
  assert.equal(high.scrollTop, 100);
});

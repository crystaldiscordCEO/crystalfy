import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const shown = [];
const device = {};
const page = { createElement: () => ({ setAttribute() {} }), addEventListener() {}, body: { appendChild: box => shown.push(box.innerHTML) } };
const Crystal = { ui: { esc: String }, plus: { active: () => true, tag: "" }, registry: { pages: new Map([["together", {}]]), tabs: new Map([["queue", {}]]) } };
vm.runInContext(fs.readFileSync(new URL("../app/js/news.js", import.meta.url), "utf8"), vm.createContext({ Crystal, document: page, window: device }));
const { since, show } = Crystal.news;
const titles = (from, to) => Array.from(since(from, to), ([, title]) => title);

test("one step shows only its own news", () => {
  const step = titles("1.0.0", "1.0.1");
  assert.ok(step.length >= 1 && step.length < titles("0.9.10", "1.0.1").length);
});

test("a skipped version is not lost and the newest goes first", () => {
  const jump = titles("0.9.10", "1.0.1");
  assert.deepEqual(jump, [...titles("1.0.0", "1.0.1"), ...titles("0.9.10", "1.0.0")].slice(0, 6));
});

test("0.9.10 is newer than 0.9.9", () => {
  assert.equal(titles("0.9.10", "0.9.10").length, 0);
  assert.ok(!titles("0.9.10", "1.0.0").some(title => titles("0.9.8", "0.9.9").includes(title)));
});

test("a small fix has nothing to tell", () => {
  assert.equal(titles("9.9.8", "9.9.9").length, 0);
});

test("a long break still gives a short list", () => {
  assert.equal(titles("0.1.0", "9.9.9").length, 6);
});

test("news about a page that is not on this device stay out", () => {
  assert.equal(show("1.2.0", "1.1.9"), true);
  assert.match(shown[0], /page:together/);
  assert.doesNotMatch(shown[0], /page:icon/);
});

test("news about a tab that is not on this device stay out", () => {
  shown.length = 0;
  assert.equal(show("1.2.4", "1.2.3"), false);
  assert.equal(show("1.1.0", "1.0.1"), true);
  assert.match(shown[0], /panel:queue/);
  assert.doesNotMatch(shown[0], /panel:lyrics/);
});

test("the equalizer is praised only where it reaches SoundCloud", () => {
  Crystal.registry.tabs.set("eq", {});
  const told = (platform, native) => {
    shown.length = 0;
    Crystal.phone = { platform };
    device.__TAURI__ = native ? {} : undefined;
    return show("1.2.4", "1.2.3");
  };
  assert.equal(told(null, true), true);
  assert.equal(told("android", true), true);
  assert.equal(told("ios", true), false);
  assert.equal(told("ios", false), false);
  assert.equal(told(null, false), false);
});

test("the island is praised only where windows can float", () => {
  const told = native => {
    shown.length = 0;
    device.__TAURI__ = native;
    return show("1.9.3", "1.9.2");
  };
  assert.equal(told({ core: {}, event: {} }), true);
  assert.equal(told({ core: {} }), false);
  assert.equal(told(undefined), false);
});

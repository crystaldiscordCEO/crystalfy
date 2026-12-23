import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const make = () => {
  const world = vm.createContext({});
  vm.runInContext(fs.readFileSync(new URL("../app/js/trail.js", import.meta.url), "utf8"), world);
  return vm.runInContext("CrystalTrail(['home', 'search', 'library'])", world);
};
const place = p => p && [p.view, p.param];

test("a page opened from a tab goes back to that tab", () => {
  const trail = make();
  assert.equal(trail.visit("library", null), "tab");
  assert.equal(trail.deep(), false);
  assert.equal(trail.visit("playlist", "liked"), "push");
  assert.equal(trail.deep(), true);
  assert.equal(trail.tab(), "library");
  assert.deepEqual(place(trail.back()), ["library", null]);
  assert.equal(trail.visit("library", null), "pop");
  assert.equal(trail.deep(), false);
  assert.equal(trail.back(), null);
});

test("every step back undoes one step forward", () => {
  const trail = make();
  trail.visit("search", null);
  trail.visit("explore", "artist:1");
  trail.visit("explore", "album:2");
  trail.visit("explore", "artist:1");
  const seen = [];
  for (let to = trail.back(); to; to = trail.back()) {
    seen.push(to.param);
    assert.equal(trail.visit(to.view, to.param), "pop");
  }
  assert.deepEqual(seen, ["album:2", "artist:1", null]);
});

test("the place where the page was scrolled to comes back", () => {
  const trail = make();
  trail.visit("library", null);
  trail.scrolled(640);
  trail.visit("playlist", "liked");
  trail.scrolled(120);
  const to = trail.back();
  assert.equal(to.top, 640);
  trail.visit(to.view, to.param);
  assert.equal(trail.here().top, 640);
});

test("drawing the same page again changes nothing", () => {
  const trail = make();
  trail.visit("home", null);
  trail.visit("album", "Горгород");
  trail.scrolled(80);
  assert.equal(trail.visit("album", "Горгород"), "stay");
  assert.equal(trail.here().top, 80);
  assert.deepEqual(place(trail.back()), ["home", null]);
});

test("a page from the menu goes back to the menu", () => {
  const trail = make();
  trail.visit("library", null);
  assert.equal(trail.visit("themes", null, true), "push");
  assert.equal(trail.tab(), "more");
  assert.equal(trail.visit("page", "stats"), "push");
  assert.equal(trail.tab(), "more");
  trail.visit(trail.back().view, null);
  const to = trail.back();
  assert.equal(to.menu, true);
  assert.deepEqual(place(to), ["library", null]);
  trail.visit(to.view, to.param);
  assert.equal(trail.tab(), "library");
});

test("a tab forgets the way that led to it", () => {
  const trail = make();
  trail.visit("home", null);
  trail.visit("playlist", "liked");
  assert.equal(trail.visit("search", null), "tab");
  assert.equal(trail.deep(), false);
  assert.equal(trail.back(), null);
});

test("another page opened instead of the way back is a step forward", () => {
  const trail = make();
  trail.visit("home", null);
  trail.visit("playlist", "liked");
  trail.back();
  assert.equal(trail.visit("playlist", "often"), "push");
  assert.deepEqual(place(trail.back()), ["playlist", "liked"]);
});

test("a very long way does not grow forever", () => {
  const trail = make();
  trail.visit("home", null);
  for (let i = 0; i < 500; i++) trail.visit("playlist", `p${i}`);
  let steps = 0;
  for (let to = trail.back(); to; to = trail.back()) { trail.visit(to.view, to.param); steps++; }
  assert.ok(steps <= 60, `${steps} steps`);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/gestures.js", import.meta.url), "utf8");

const open = ({ fingers }) => {
  const rules = [{ selectorText: ".card:hover .fab" }, { cssRules: [{ selectorText: "button:hover, a" }, { selectorText: "p" }] }];
  const box = () => ({ addEventListener() {} });
  const ready = [];
  const world = {
    Crystal: { ui: { $: box }, player: {}, events: { on() {} }, phone: { small: () => fingers, back() {} } },
    matchMedia: text => ({ matches: text === "(hover: none)" && fingers }),
    addEventListener() {},
    document: {
      ...box(),
      styleSheets: [{ cssRules: rules }],
      addEventListener: (name, fn) => { if (name === "DOMContentLoaded") ready.push(fn); }
    }
  };
  vm.runInContext(code, vm.createContext(world));
  ready.forEach(fn => fn());
  return [rules[0].selectorText, ...rules[1].cssRules.map(r => r.selectorText)];
};

test("a phone drops the look of a hovered button before the covers are loaded", () => {
  const seen = open({ fingers: true });
  assert.ok(seen.every(text => !text.includes(":hover")), seen.join(" | "));
  assert.match(seen[0], /^\.card:not\(.+\) \.fab$/);
  assert.equal(seen[2], "p");
});

test("a mouse keeps it", () => {
  assert.deepEqual(open({ fingers: false }), [".card:hover .fab", "button:hover, a", "p"]);
});

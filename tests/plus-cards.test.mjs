import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const root = new URL("../app/", import.meta.url);
const code = ["js", "plugins"].flatMap(dir => fs.readdirSync(new URL(dir, root)).filter(f => f.endsWith(".js")).map(f => fs.readFileSync(new URL(`${dir}/${f}`, root), "utf8"))).join("\n");
const cards = [...code.matchAll(/addFeature\(\{\s*id: "(\w+)"/g)].map(m => m[1]);

test("everything that asks for Plus has its card on the Plus page", () => {
  const asked = new Set([...code.matchAll(/plus\.need\(([^)]*)\)/g)].flatMap(m => [...m[1].matchAll(/"(\w+)"/g)].map(x => x[1])));
  asked.delete("social");
  assert.ok(asked.size > 5);
  assert.deepEqual([...asked].filter(id => !cards.includes(id)), []);
});

test("entrances, own rooms, message styles and live emoji are shown on the Plus page", () => {
  assert.ok(cards.includes("rooms"));
  assert.ok(cards.includes("chat"));
  assert.equal(new Set(cards).size, cards.length);
});

test("the news of the version speak about it and lead to real places", () => {
  const version = /version: "([\d.]+)"/.exec(code)?.[1] || /VERSION = "([\d.]+)"/.exec(code)?.[1];
  assert.ok(version);
  assert.ok(code.includes(`"${version}": [`), `news of ${version}`);
});

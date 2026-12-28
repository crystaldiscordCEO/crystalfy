import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = name => fs.readFileSync(new URL(`../app/js/${name}`, import.meta.url), "utf8");
const core = read("core.js");
const line = name => core.split("\n").find(x => x.startsWith(`const ${name} =`));

const Crystal = {
  ui: { esc: s => s },
  lib: { untwin: s => s, songNames: title => [title.toLowerCase().replace(/\s*\(.*/, "")] },
  state: { view: "library", param: null },
  events: { on() {} },
  lang: { code: "ru" },
  artists: { norm: s => s.toLowerCase(), lead: s => s.split(",")[0] },
  mixing: { nameOf: t => { const [performer, title] = t.title.split(" - "); return title ? { title, performer } : { title: t.title, performer: t.artist }; } }
};
const box = vm.createContext({ Crystal, document: { addEventListener() {} }, setTimeout, clearTimeout });
Crystal.lib.sameTake = vm.runInContext(`${line("REWORK")}\n${line("USUAL")}\n${line("sameTake")}\nsameTake`, box);
vm.runInContext(read("sift.js"), box);
const { pick, twinsOf } = Crystal.sift;

const song = (title, artist, duration = 100) => ({ title, artist, album: "", duration });
const LIST = [song("Песня 13", "Дора", 300), song("Ёлка", "Артист 1", 90), song("песня 2", "Артист 3", 0), song("Numb", "Linkin Park", 187), song("Linkin Park - Numb (Official Video)", "rockfan", 185), song("Numb (Remix)", "Linkin Park", 200)];
const names = list => [...list].map(t => t.title);
const by = more => names(pick(LIST, { words: "", order: "own", twins: false, ...more }));

test("a list is searched by the beginnings of words in the title and the artist", () => {
  assert.deepEqual(by({ words: "елка" }), ["Ёлка"]);
  assert.deepEqual(by({ words: "Артист 3" }), ["песня 2"]);
  assert.deepEqual(by({ words: "park num" }).length, 3);
  assert.deepEqual(by({ words: "нет такой" }), []);
  assert.deepEqual(by({ words: " ( " }).length, LIST.length);
});

test("a list can be put in another order without touching the list itself", () => {
  const before = names(LIST);
  assert.equal(by({ order: "fresh" })[0], "Numb (Remix)");
  assert.deepEqual(by({ order: "title" }).filter(x => /^[^A-Z]/.test(x)), ["Ёлка", "песня 2", "Песня 13"]);
  assert.equal(by({ order: "short" })[0], "Ёлка");
  assert.equal(by({ order: "short" }).at(-1), "песня 2");
  assert.equal(by({ order: "long" })[0], "Песня 13");
  assert.deepEqual(names(LIST), before);
});

test("two different songs with one name are not duplicates", () => {
  assert.deepEqual(names(twinsOf([song("Intro", "Каста", 60), song("Intro", "Каста", 140)])), []);
  assert.equal(twinsOf([song("Intro", "Каста", 60), song("Intro", "Каста", 0)]).length, 2);
});

test("the same song from two places is a duplicate, its remix is not", () => {
  assert.deepEqual(names(twinsOf(LIST)), ["Numb", "Linkin Park - Numb (Official Video)"]);
});

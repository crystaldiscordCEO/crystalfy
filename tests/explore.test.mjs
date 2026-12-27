import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/explore.js", import.meta.url), "utf8");
const settle = () => new Promise(done => setImmediate(done));

const world = () => {
  const clock = { now: 1e6 };
  const state = { view: "home", param: null, query: "" };
  const main = { scrollTop: 640 };
  const box = { innerHTML: "" };
  const opened = [];
  const played = [];
  const answers = [];
  let click = null;
  let Crystal = null;
  const render = () => { if (state.view === "explore") Crystal.explore.view(box); };
  const ui = {
    esc: String, $: () => main, setList() {}, trackTable: list => `songs:${list.length}`, toast() {}, render,
    navigate: async (view, param = null) => { Object.assign(state, { view, param }); main.scrollTop = 0; render(); }
  };
  Crystal = {
    store: { get: (k, d) => d, set() {} }, registry: { search: new Map() }, state, ui, icons: {},
    player: { playList: list => played.push(list.length) },
    lang: { locale: "ru", say: x => x }, artists: { norm: String },
    lib: { makeTrack: t => t, artCss: art => `url(${art})`, collage: arts => arts.join("|") }
  };
  const document = { addEventListener: (name, fn) => { click = fn; } };
  vm.runInContext(code, vm.createContext({ Crystal, document, console, Date: { now: () => clock.now } }));
  Crystal.explore.addPlace("mix", { name: "Микс", open: async id => { opened.push(id); const answer = answers.shift(); if (!answer) throw new Error("Тишина"); return { info: { about: "" }, tracks: answer, albums: [], artists: [] }; } });
  const press = async (names, dataset = {}) => { click({ target: { closest: sel => (names.some(n => sel === n) ? { dataset } : null) } }); await settle(); };
  return { clock, state, main, box, opened, played, answers, press, explore: Crystal.explore, render };
};

test("a page opened from home leads back home to the same height", async () => {
  const w = world();
  w.answers.push([{ id: 1 }]);
  await w.press(["[data-open]"], { open: "mix:a" });
  assert.equal(w.state.view, "explore");
  assert.match(w.box.innerHTML, /Главная<\/button>/);
  assert.match(w.box.innerHTML, /songs:1/);
  assert.equal(w.explore.from(), "home");
  await w.press(["[data-explore-back]"]);
  assert.deepEqual([w.state.view, w.main.scrollTop], ["home", 640]);
});

test("a page opened from the search leads back to the search", async () => {
  const w = world();
  w.state.view = "search";
  w.answers.push([{ id: 1 }]);
  await w.press(["[data-open]"], { open: "mix:a" });
  await w.press(["[data-explore-back]"]);
  assert.equal(w.state.view, "search");
});

test("a failed page is not asked in a circle and is asked again after a pause", async () => {
  const w = world();
  await w.press(["[data-open]"], { open: "mix:a" });
  await settle();
  w.render();
  await settle();
  assert.equal(w.opened.length, 1);
  assert.match(w.box.innerHTML, /Тишина/);
  w.clock.now += 6000;
  w.answers.push([{ id: 1 }, { id: 2 }]);
  w.render();
  await settle();
  assert.equal(w.opened.length, 2);
  assert.match(w.box.innerHTML, /songs:2/);
});

test("the button on a cover plays the page without opening it", async () => {
  const w = world();
  w.answers.push([{ id: 1 }, { id: 2 }, { id: 3 }]);
  await w.press(["[data-open]", ".fab"], { open: "mix:a" });
  await settle();
  assert.deepEqual(w.played, [3]);
  assert.equal(w.state.view, "home");
});

test("a card shows four covers as one picture and a mix with its label", () => {
  const { explore } = world();
  assert.match(explore.card({ type: "shared", id: "1", title: "Ночь", sub: "", arts: ["a", "b", "c", "d"] }), /background:a\|b\|c\|d, var\(--surface-2\)/);
  assert.match(explore.card({ type: "shared", id: "2", title: "Ночь", sub: "", arts: ["a", "b"] }), /background:url\(a\) no-repeat/);
  assert.match(explore.card({ type: "mix", id: "3", title: "Микс: Рок", label: "Рок", sub: "", art: "", tone: "red" }), /mix-cover[\s\S]*--tone:red[\s\S]*<em>Рок<\/em>/);
});

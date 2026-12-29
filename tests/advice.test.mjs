import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const FILE = JSON.parse(read("home.json"));
const FIRST = { ref: "11", title: "Первая", artist: "Кто-то", duration: 89.8, art: "https://i1.sndcdn.com/a.jpg", link: "https://soundcloud.com/a/first" };
const SECOND = { ref: "22", title: "Вторая", artist: "Другой", duration: 62.7, art: "https://i1.sndcdn.com/b.jpg", link: "https://soundcloud.com/b/second" };
const ONE = { song: FIRST };
const TWO = { song: FIRST, more: [SECOND] };
const later = () => new Promise(done => setTimeout(done, 5));

const element = () => {
  const classes = new Set();
  const it = {
    hidden: false, innerHTML: "", children: [], listeners: {}, classes,
    set className(names) { classes.clear(); names.split(" ").forEach(name => classes.add(name)); },
    classList: { toggle: (name, set) => { set ? classes.add(name) : classes.delete(name); } },
    addEventListener: (name, fn) => { it.listeners[name] = fn; },
    setAttribute: (name, value) => { it[name] = value; },
    replaceChildren: (...list) => { it.children = list; },
    remove() {}
  };
  return it;
};

const world = async ({ kept = null, file = ONE, away = false } = {}) => {
  const saved = { file: kept };
  const played = [];
  const on = {};
  const state = { current: null, paused: true };
  const made = [];
  let plugin = null;
  const places = new Map();
  const api = {
    ui: { $: name => places.get(name), css() {}, esc: x => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;"), fmt: s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` },
    lib: { byId: () => null, makeTrack: t => ({ ...t, cover: { tile: `url(${t.art})` } }) },
    storage: { get: (key, fallback) => saved[key] ?? fallback, set: (key, value) => { saved[key] = value; } },
    player: { current: () => state.current, playList: (list, at) => { played.push([list.map(t => t.id), at, list[at]]); }, toggle: () => played.push("toggle") },
    audio: { get paused() { return state.paused; } },
    on: (name, fn) => { on[name] = fn; },
    onDispose() {}
  };
  const asked = [];
  vm.runInNewContext(read("app/plugins/advice.js"), {
    Crystal: { plugin: p => { plugin = p; } },
    document: { createElement: () => { made.push(element()); return made.at(-1); } },
    fetch: async url => {
      asked.push(url);
      if (away) throw new Error("no internet");
      return { ok: true, json: async () => file };
    },
    console: { warn() {} }, Date
  });
  plugin.start(api);
  await later();
  const [box] = made;
  return { box, places, played, saved, asked, on, state, press: (n = 0) => box.children[n].listeners.click() };
};

test("the file in the repository puts all its songs on the home page", async () => {
  const w = await world({ file: FILE });
  const songs = [FILE.song, ...FILE.more];
  assert.match(w.asked[0], /^https:\/\/raw\.githubusercontent\.com\/crystaldiscordCEO\/crystalfy\/main\/home\.json$/);
  assert.equal(w.box.hidden, false);
  assert.equal(w.box.children.length, songs.length);
  songs.forEach((song, i) => assert.ok(w.box.children[i]["aria-label"].includes(song.title), song.title));
});

test("a card names the song, the artist and the length", async () => {
  const w = await world();
  ["Первая", "Кто-то", "1:29"].forEach(text => assert.ok(w.box.children[0].innerHTML.includes(text), text));
});

test("only the first song says who recommends it", async () => {
  const w = await world({ file: TWO });
  assert.deepEqual(w.box.children.map(x => x.innerHTML.includes("Crystalfy советует")), [true, false]);
});

test("a file of an older version still shows its one song", async () => {
  assert.equal((await world({ file: ONE })).box.children.length, 1);
});

test("a press plays the song, the next one pauses it", async () => {
  const w = await world();
  w.press();
  const [, , song] = w.played[0];
  assert.deepEqual([song.id, song.engine, song.ref], ["sc_11", "soundcloud", "11"]);
  Object.assign(w.state, { current: { id: "sc_11" }, paused: false });
  w.on.play();
  assert.equal(w.box.children[0].classes.has("on"), true);
  w.press();
  assert.equal(w.played[1], "toggle");
});

test("a press on the second song starts there and keeps the whole list in the queue", async () => {
  const w = await world({ file: TWO });
  w.press(1);
  assert.deepEqual([...w.played[0][0]], ["sc_11", "sc_22"]);
  assert.equal(w.played[0][1], 1);
});

test("only the song that sounds is lit, the button under the finger stays the same", async () => {
  const w = await world({ file: TWO });
  const before = [...w.box.children];
  Object.assign(w.state, { current: { id: "sc_22" }, paused: false });
  w.on.trackchange();
  assert.deepEqual(w.box.children.map(x => x.classes.has("on")), [false, true]);
  assert.deepEqual(w.box.children.map(x => x["aria-label"].split(":")[0]), ["Слушать", "Пауза"]);
  assert.ok(before.every((x, i) => x === w.box.children[i]));
});

test("without internet the last songs stay", async () => {
  const w = await world({ kept: TWO, away: true });
  assert.equal(w.box.hidden, false);
  assert.equal(w.box.children.length, 2);
});

test("nothing is shown until there is a song", async () => {
  assert.equal((await world({ away: true })).box.hidden, true);
});

test("an empty file takes the card away", async () => {
  assert.equal((await world({ kept: TWO, file: {} })).box.hidden, true);
});

test("a broken song is left out, the others stay", async () => {
  const w = await world({ file: { song: { ...FIRST, ref: "1&x=2" }, more: [SECOND, null, { title: "Без номера" }] } });
  assert.equal(w.box.children.length, 1);
  assert.ok(w.box.children[0].innerHTML.includes("Вторая"));
  assert.equal((await world({ file: { song: FIRST, more: "Вторая" } })).box.children.length, 1);
});

test("a strange file can not put its own code on the page", async () => {
  const bad = { ...SECOND, title: "<img src=x onerror=alert(1)>", link: "javascript:alert(1)", art: "http://bad.example/x.png" };
  const w = await world({ file: { song: FIRST, more: [bad] } });
  assert.doesNotMatch(w.box.children[1].innerHTML, /<img/);
  w.press(1);
  assert.equal(w.played[0][2].link, "");
  assert.equal(w.played[0][2].art, "");
});

test("the card stands at the top of the home page under the wave", async () => {
  const w = await world();
  const top = ["wave"];
  w.places.set("#homeTop", { append: x => top.push(x) });
  w.on.home();
  assert.deepEqual(top, ["wave", w.box]);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const FILE = JSON.parse(read("home.json"));
const later = () => new Promise(done => setTimeout(done, 5));

const world = async ({ kept = null, file = FILE, away = false } = {}) => {
  const saved = { file: kept };
  const played = [];
  const on = {};
  const state = { current: null, paused: true };
  const card = { hidden: true, innerHTML: "", classes: new Set(), listeners: {} };
  card.classList = { toggle: (name, set) => { set ? card.classes.add(name) : card.classes.delete(name); } };
  card.addEventListener = (name, fn) => { card.listeners[name] = fn; };
  card.setAttribute = (name, value) => { card[name] = value; };
  card.remove = () => {};
  let plugin = null;
  const api = {
    ui: { css() {}, esc: x => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;"), fmt: s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` },
    lib: { byId: () => null, makeTrack: t => ({ ...t, cover: { tile: `url(${t.art})` } }) },
    storage: { get: (key, fallback) => saved[key] ?? fallback, set: (key, value) => { saved[key] = value; } },
    player: { current: () => state.current, playList: (list, at) => { played.push(list[at]); }, toggle: () => played.push("toggle") },
    audio: { get paused() { return state.paused; } },
    on: (name, fn) => { on[name] = fn; },
    onDispose() {}
  };
  const asked = [];
  vm.runInNewContext(read("app/plugins/advice.js"), {
    Crystal: { plugin: p => { plugin = p; } },
    document: { createElement: () => card },
    fetch: async url => {
      asked.push(url);
      if (away) throw new Error("no internet");
      return { ok: true, json: async () => file };
    },
    console: { warn() {} }, queueMicrotask, Date
  });
  plugin.start(api);
  await later();
  return { card, played, saved, asked, on, state, press: () => card.listeners.click() };
};

test("the file in the repository puts the song on the home page", async () => {
  const w = await world();
  assert.match(w.asked[0], /^https:\/\/raw\.githubusercontent\.com\/crystaldiscordCEO\/crystalfy\/main\/home\.json$/);
  assert.equal(w.card.hidden, false);
  assert.match(w.card.innerHTML, /night, blooming wax/);
  assert.match(w.card.innerHTML, /rspls/);
  assert.match(w.card.innerHTML, /1:02/);
});

test("a press plays the song, the next one pauses it", async () => {
  const w = await world();
  w.press();
  assert.equal(w.played[0].id, "sc_2440771029");
  assert.equal(w.played[0].engine, "soundcloud");
  assert.equal(w.played[0].ref, "2440771029");
  Object.assign(w.state, { current: { id: "sc_2440771029" }, paused: false });
  w.on.play();
  assert.equal(w.card.classes.has("on"), true);
  w.press();
  assert.equal(w.played[1], "toggle");
});

test("without internet the last song stays", async () => {
  const w = await world({ kept: FILE, away: true });
  assert.equal(w.card.hidden, false);
  assert.match(w.card.innerHTML, /night, blooming wax/);
});

test("nothing is shown until there is a song", async () => {
  assert.equal((await world({ away: true })).card.hidden, true);
});

test("an empty file takes the card away", async () => {
  assert.equal((await world({ kept: FILE, file: {} })).card.hidden, true);
});

test("a strange file can not put its own code on the page", async () => {
  const song = { ...FILE.song, title: "<img src=x onerror=alert(1)>", link: "javascript:alert(1)", art: "http://bad.example/x.png" };
  const w = await world({ file: { song } });
  assert.doesNotMatch(w.card.innerHTML, /<img/);
  w.press();
  assert.equal(w.played[0].link, "");
  assert.equal(w.played[0].art, "");
  assert.equal((await world({ file: { song: { ...FILE.song, ref: "1&x=2" } } })).card.hidden, true);
});

test("the card stands above the song of the day and the recommendations", async () => {
  const w = await world();
  const order = [];
  const hero = { before: x => order.push(["hero", x]) };
  w.on.home({ parentNode: { querySelector: () => hero }, before: x => order.push(["list", x]) });
  await later();
  assert.equal(order[0][0], "hero");
  w.on.home({ parentNode: { querySelector: () => null }, before: x => order.push(["list", x]) });
  await later();
  assert.equal(order[1][0], "list");
  assert.equal(order[1][1], w.card);
});

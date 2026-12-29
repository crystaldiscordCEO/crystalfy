import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const CODE = fs.readFileSync(new URL("../app/plugins/island.js", import.meta.url), "utf8");
const settle = () => new Promise(done => setImmediate(done));

const world = ({ saved = {}, alive = false, refuse = false } = {}) => {
  const kept = new Map(Object.entries(saved));
  const ears = {};
  const heard = {};
  const calls = [];
  const news = [];
  const done = [];
  const toasts = [];
  const clock = { now: 1000 };
  const song = { id: "a", title: "Song", artist: "Artist", duration: 200, cover: { css: "red", tile: "blue" }, lyrics: [{ t: 1, text: "la" }] };
  const audio = { currentTime: 0, duration: 200, paused: true };
  const note = name => value => { done.push(value === undefined ? name : [name, value]); };
  let plugin = null;
  let press = null;
  let there = alive;
  const button = { classList: { toggle() {} }, setAttribute() {} };
  const window = {
    __TAURI__: {
      core: {
        invoke: async (name, args) => {
          calls.push([name, args]);
          if (name === "island_open") { if (refuse) throw new Error("no"); there = true; }
          if (name === "island_close") { const was = there; there = false; return was; }
        }
      },
      event: { emitTo: async (to, name, body) => { news.push(body); }, listen: async (name, fn) => { heard[name] = fn; return () => {}; } }
    }
  };
  class Clock extends Date { static now() { return clock.now; } }
  const Crystal = { audioElement: { playbackRate: 1 }, plugin: p => { plugin = p; } };
  vm.runInNewContext(CODE, { window, Crystal, console: { warn() {} }, Date: Clock, document: {}, getComputedStyle: () => ({ getPropertyValue: () => " #fff " }) });
  plugin.start({
    audio,
    state: { eco: false },
    storage: { get: (k, d) => kept.get(k) ?? d, set: (k, v) => kept.set(k, v) },
    player: { current: () => song, isLiked: () => false, toggle: note("toggle"), next: note("next"), prev: note("prev"), toggleLike: note("like"), seek: note("seek") },
    ui: { addPlayerButton: ({ onClick }) => { press = onClick; return button; }, addCommand() {}, toast: text => toasts.push(text) },
    on: (name, fn) => { ears[name] = fn; },
    onDispose() {}
  });
  const say = (what, value = null) => heard["island-do"]({ payload: { what, value } });
  const opened = () => calls.filter(([name]) => name === "island_open").length;
  return { audio, button, calls, clock, done, ears, heard, kept, news, opened, press: () => press(), say, song, toasts, there: () => there };
};

test("nothing opens until the person asks for the island", async () => {
  const w = world();
  await settle();
  w.ears.play();
  await settle();
  assert.equal(w.opened(), 0);
  w.press();
  await settle();
  assert.equal(w.opened(), 1);
  assert.equal(w.kept.get("on"), true);
});

test("after a restart it waits for the music and opens once", async () => {
  const w = world({ saved: { on: true, seat: { x: 5, y: 6, low: false } } });
  await settle();
  assert.equal(w.opened(), 0);
  w.ears.play();
  w.ears.play();
  await settle();
  assert.equal(w.opened(), 1);
  assert.deepEqual(w.calls.at(-1)[1].seat, { x: 5, y: 6, low: false });
});

test("an island left from before a reload opens again by itself", async () => {
  const w = world({ saved: { on: true }, alive: true });
  await settle();
  await settle();
  assert.equal(w.opened(), 1);
});

test("a ready island gets the song, the words, the clock and its look", async () => {
  const w = world({ saved: { on: true, shape: "big", scale: 1.2 } });
  assert.equal(w.news.length, 0);
  w.say("ready");
  const [{ song, words, clock, look }] = w.news;
  assert.equal(song.title, "Song");
  assert.equal(song.cover, "blue");
  assert.equal(words.lines.length, 1);
  assert.equal(clock.long, 200);
  assert.equal(look.shape, "big");
  assert.equal(look.scale, 1.2);
  assert.equal(look.accent, "#fff");
});

test("its buttons drive the player", () => {
  const w = world();
  w.say("ready");
  ["toggle", "next", "prev", "like"].forEach(what => w.say(what));
  w.say("seek", 42);
  w.say("nonsense");
  assert.deepEqual(w.done, ["toggle", "next", "prev", "like", ["seek", 42]]);
});

test("the clock is sent once a second, and at once after a jump or a pause", () => {
  const w = world();
  w.audio.paused = false;
  w.say("ready");
  const sent = () => w.news.splice(0).length;
  const pass = (ms, to) => { w.clock.now += ms; w.audio.currentTime = to; w.ears.time(); };
  sent();
  pass(250, 0.25);
  pass(250, 0.5);
  assert.equal(sent(), 0);
  pass(600, 1.1);
  assert.equal(sent(), 1);
  pass(250, 60);
  assert.equal(sent(), 1);
  w.audio.paused = true;
  pass(10, 60);
  assert.equal(sent(), 1);
});

test("a new song starts its words from the beginning, not from the second of the old one", () => {
  const w = world();
  w.audio.paused = false;
  w.audio.currentTime = 120;
  w.say("ready");
  w.ears.nowplaying(w.song);
  w.news.splice(0);
  Object.assign(w.song, { id: "b", duration: 90 });
  w.ears.nowplaying(w.song);
  const { clock } = w.news.pop();
  assert.equal(clock.at, 0);
  assert.equal(clock.paused, true);
  assert.equal(clock.long, 90);
});

test("the place and the size are remembered, the cross turns it off", async () => {
  const w = world();
  w.press();
  await settle();
  w.heard["island-seat"]({ payload: { x: 1, y: 2, low: true } });
  w.say("look", { shape: "small", scale: 1.3 });
  assert.deepEqual([w.kept.get("seat"), w.kept.get("shape"), w.kept.get("scale")], [{ x: 1, y: 2, low: true }, "small", 1.3]);
  w.say("close");
  await settle();
  assert.equal(w.there(), false);
  assert.equal(w.kept.get("on"), false);
});

test("it is always told how to turn the island off and how to bring it back", async () => {
  const w = world();
  assert.equal(w.button.title, "Включить островок поверх окон");
  w.press();
  await settle();
  assert.equal(w.button.title, "Выключить островок");
  assert.match(w.toasts.pop(), /Выключить его можно крестиком/);
  w.say("close");
  await settle();
  assert.equal(w.button.title, "Включить островок поверх окон");
  assert.match(w.toasts.pop(), /Вернуть его можно кнопкой/);
  assert.equal(w.toasts.length, 0);
});

test("the cross is there in every size", () => {
  const page = fs.readFileSync(new URL("../app/island.html", import.meta.url), "utf8");
  const [, keys] = /<div class="keys">([\s\S]*?)<\/div>/.exec(page);
  const [, tools] = /<div class="tools">([\s\S]*?)<\/div>/.exec(page);
  assert.match(keys, /data-do="close"/);
  assert.match(tools, /data-do="close"/);
});

test("turned off while it was opening, it does not stay on the screen", async () => {
  const w = world();
  w.press();
  w.press();
  await settle();
  await settle();
  assert.equal(w.there(), false);
});

test("a window that did not open is honestly off", async () => {
  const w = world({ refuse: true });
  w.press();
  await settle();
  assert.equal(w.kept.get("on"), false);
  assert.deepEqual(w.toasts, ["Островок не открылся"]);
});

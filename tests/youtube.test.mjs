import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const SONG = { id: "t1", ref: "M7lc1UVf-VE", title: "Song", artist: "Artist" };
const later = () => new Promise(done => setImmediate(done));

const anything = () => new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => "" : key === "then" ? undefined : anything()), apply: () => anything() });

const world = ({ slow = true } = {}) => {
  const said = [];
  const heard = [];
  let made = null;
  class Player {
    constructor(place, { events }) {
      made = this;
      this.events = events;
      this.state = -1;
      this.cueing = false;
      queueMicrotask(() => events.onReady());
    }
    become(state) {
      this.state = state;
      this.events.onStateChange({ data: state });
    }
    cueVideoById(id) {
      said.push(["cue", id]);
      this.cueing = slow;
      if (!slow) this.become(5);
    }
    playVideo() {
      said.push(["play"]);
      if (!this.cueing) this.become(1);
    }
    cued() {
      this.cueing = false;
      this.become(5);
    }
    pauseVideo() { said.push(["pause"]); }
    stopVideo() { said.push(["stop"]); }
    setVolume() {}
    getCurrentTime() { return 0; }
    getDuration() { return 200; }
    destroy() {}
  }
  let engine = null;
  let plugin = null;
  const classList = { toggle() {}, add() {}, remove() {}, contains: () => false };
  const button = () => ({ dataset: {}, classList, hidden: false, getBoundingClientRect: () => ({ width: 0 }), addEventListener() {}, setAttribute() {} });
  const card = { hidden: true, classList, dataset: {}, style: {}, querySelector: () => ({ ...button(), innerHTML: "" }), getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }), addEventListener() {}, animate: () => ({ cancel() {} }) };
  const api = {
    ui: { esc: String, element: () => card, addPlayerButton: button, syncLyrics() {}, toast() {}, slot: anything() },
    storage: { get: (_, fallback) => fallback, set() {}, watch() {} },
    audio: { volume: 1 },
    state: { eco: true },
    lib: anything(),
    on() {},
    onDispose() {},
    addSearchProvider() {},
    addUpgrader() {},
    addEngine(_, made) { engine = made; return name => heard.push(name); }
  };
  const Crystal = { plugin: p => { plugin = p; }, phone: { any: () => false, safari: false }, artists: anything(), store: { get: (_, fallback) => fallback, set() {} } };
  const body = { classList, append() {}, appendChild() {} };
  const window = { YT: { Player }, addEventListener() {} };
  vm.runInContext(read("app/plugins/youtube.js"), vm.createContext({
    Crystal, window, YT: window.YT, location: { protocol: "http:", origin: "http://tauri.localhost" },
    document: { body, head: body, documentElement: body, getElementById: () => null, querySelector: () => null, createElement: button, addEventListener() {} },
    matchMedia: () => ({ matches: true, addEventListener() {} }),
    setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); t.unref(); return t; }, clearTimeout,
    setInterval: (fn, ms) => { const t = setInterval(fn, ms); t.unref(); return t; }, clearInterval,
    console, URL, Map, Set, Promise, performance, queueMicrotask, localStorage: { getItem: () => null, setItem() {} }
  }));
  plugin.start.call(plugin, api);
  return { engine, said, heard, get player() { return made; } };
};

test("a song starts even when play is asked before the video is ready", async () => {
  const w = world();
  await w.engine.load(SONG);
  w.engine.play();
  assert.equal(w.engine.paused, true);
  w.player.cued();
  await later();
  assert.equal(w.engine.paused, false);
  assert.deepEqual(w.said, [["cue", SONG.ref], ["play"], ["play"]]);
  assert.deepEqual(w.heard.filter(x => x === "play"), ["play"]);
});

test("a ready video is asked to play only once", async () => {
  const w = world({ slow: false });
  await w.engine.load(SONG);
  w.engine.play();
  await later();
  assert.equal(w.engine.paused, false);
  assert.deepEqual(w.said, [["cue", SONG.ref], ["play"]]);
});

test("a video that is only prepared does not start by itself", async () => {
  const w = world();
  await w.engine.load(SONG);
  w.player.cued();
  await later();
  assert.equal(w.engine.paused, true);
  assert.deepEqual(w.said, [["cue", SONG.ref]]);
});

test("a pause or another song takes the wish to play back", async () => {
  const w = world();
  await w.engine.load(SONG);
  w.engine.play();
  w.engine.pause();
  w.player.cued();
  await later();
  assert.deepEqual(w.said, [["cue", SONG.ref], ["play"], ["pause"]]);
  w.engine.play();
  await w.engine.load({ ...SONG, ref: "jNQXAC9IVRw" });
  w.player.cued();
  await later();
  assert.deepEqual(w.said.slice(3), [["play"], ["cue", "jNQXAC9IVRw"]]);
});

test("a video that refuses to start is not asked again and again", async () => {
  const w = world();
  await w.engine.load(SONG);
  w.engine.play();
  w.player.playVideo = () => { w.said.push(["play"]); w.player.become(5); };
  w.player.cued();
  await later();
  assert.equal(w.said.filter(([x]) => x === "play").length, 2);
});

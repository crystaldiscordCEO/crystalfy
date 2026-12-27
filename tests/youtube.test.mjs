import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const SONG = { id: "t1", ref: "M7lc1UVf-VE", title: "Song", artist: "Artist" };
const later = () => new Promise(done => setImmediate(done));

const anything = () => new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => "" : key === "then" ? undefined : anything()), apply: () => anything() });

const world = ({ slow = true, safari = false, folded = safari, stuck = false, twin = async () => null } = {}) => {
  const said = [];
  const heard = [];
  const told = [];
  const events = {};
  let made = null;
  let tap = null;
  let broken = false;
  class Player {
    constructor(place, options) {
      const { events } = options;
      this.video = "videoId" in options ? String(options.videoId) : "";
      if (this.video && !/^[\w-]{11}$/.test(this.video)) {
        broken = true;
        throw new Error("Invalid video id");
      }
      if (broken) return;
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
      if (slow) return;
      this.video = id;
      this.become(5);
    }
    loadVideoById(id) {
      said.push(["load", id]);
      this.video = id;
      this.cueing = false;
      this.become(stuck ? 3 : 1);
    }
    playVideo() {
      said.push(["play"]);
      if (!this.video) this.events.onError({ data: 2 });
      else if (!this.cueing) this.become(stuck ? 3 : 1);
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
  const song = { ...SONG, engine: "youtube" };
  let engine = null;
  let plugin = null;
  const classList = { toggle() {}, add() {}, remove() {}, contains: () => false };
  const button = () => ({ dataset: {}, classList, hidden: false, getBoundingClientRect: () => ({ width: 0 }), addEventListener() {}, setAttribute() {} });
  const card = { hidden: true, classList, dataset: {}, style: {}, querySelector: () => ({ ...button(), innerHTML: "" }), getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }), addEventListener() {}, animate: () => ({ cancel() {} }) };
  const api = {
    ui: { esc: String, element: () => card, addPlayerButton: button, syncLyrics() {}, toast() {}, slot: anything() },
    storage: { get: (key, fallback) => (key === "folded" ? folded : fallback), set() {}, watch() {} },
    audio: { volume: 1, get paused() { return engine.paused; }, get currentTime() { return engine.currentTime; } },
    state: { eco: true },
    player: {
      queue: () => ({ ids: [SONG.id], index: 0 }),
      current: () => song,
      load: (...args) => told.push(["load", ...args]),
      park: at => told.push(["park", at]),
      passTo: async via => { told.push(["pass", via.ref]); return true; }
    },
    lib: anything(),
    on: (name, fn) => { events[name] = fn; },
    onDispose() {},
    addSearchProvider() {},
    addUpgrader() {},
    addEngine(_, made) { engine = made; return name => heard.push(name); }
  };
  const Crystal = { plugin: p => { plugin = p; }, phone: { any: () => safari, safari }, artists: anything(), services: { soundcloud: { twin } }, store: { get: (_, fallback) => fallback, set() {} } };
  const body = { classList, append() {}, appendChild() {} };
  const window = { YT: { Player }, addEventListener() {} };
  vm.runInContext(read("app/plugins/youtube.js"), vm.createContext({
    Crystal, window, YT: window.YT, location: { protocol: "http:", origin: "http://tauri.localhost" },
    document: { body, head: body, documentElement: body, getElementById: () => null, querySelector: () => null, createElement: button, addEventListener: (name, fn) => { if (name === "click") tap = fn; }, removeEventListener() {} },
    matchMedia: () => ({ matches: true, addEventListener() {} }),
    setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); t.unref(); return t; }, clearTimeout,
    setInterval: (fn, ms) => { const t = setInterval(fn, ms); t.unref(); return t; }, clearInterval,
    console, URL, Map, Set, Promise, performance, queueMicrotask, localStorage: { getItem: () => null, setItem() {} }
  }));
  plugin.start.call(plugin, api);
  return { engine, said, heard, told, song, tap: () => tap(), begin: () => events.trackchange(song), get player() { return made; } };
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

const soon = job => Promise.race([job.then(() => true), later().then(later).then(() => false)]);

test("a song left while YouTube was still loading does not spoil the next one", async () => {
  const w = world();
  const left = w.engine.load(SONG);
  w.engine.stop();
  assert.equal(await soon(left), true);
  assert.equal(await soon(w.engine.load({ ...SONG, ref: "jNQXAC9IVRw" })), true);
  w.engine.play();
  await later();
  assert.equal(w.engine.paused, false);
  assert.equal(w.heard.includes("error"), false);
});

test("on the iPhone YouTube gets ready with the first tap, and a song tapped later plays", async () => {
  const w = world({ safari: true });
  w.tap();
  await later();
  assert.equal(await soon(w.engine.load(SONG)), true);
  w.engine.play();
  await later();
  assert.equal(w.engine.paused, false);
  assert.deepEqual(w.said, [["cue", SONG.ref], ["load", SONG.ref]]);
  assert.equal(w.heard.includes("error"), false);
});

test("on the iPhone the songs after the first one are only asked to play", async () => {
  const w = world({ safari: true, slow: false });
  w.tap();
  await later();
  await soon(w.engine.load(SONG));
  w.engine.play();
  await later();
  w.said.length = 0;
  await w.engine.load({ ...SONG, ref: "jNQXAC9IVRw" });
  w.engine.play();
  await later();
  assert.deepEqual(w.said, [["cue", "jNQXAC9IVRw"], ["play"]]);
  assert.equal(w.engine.paused, false);
});

const COPY = { engine: "soundcloud", ref: "77" };
const lateCopy = () => {
  const box = {};
  box.twin = () => new Promise(done => { box.find = () => { done(COPY); return later().then(later); }; });
  return box;
};

test("a song that is found on SoundCloud before its video starts goes on there without a new tap", async () => {
  const copy = lateCopy();
  const w = world({ slow: false, folded: true, stuck: true, twin: copy.twin });
  await w.engine.load(w.song);
  w.begin();
  w.engine.play();
  await later();
  assert.equal(w.engine.paused, true);
  await copy.find();
  assert.deepEqual(w.told, [["load", true]]);
});

test("a song that was stopped before its copy is found stays silent", async () => {
  const copy = lateCopy();
  const w = world({ slow: false, folded: true, stuck: true, twin: copy.twin });
  await w.engine.load(w.song);
  w.begin();
  w.engine.play();
  w.engine.pause();
  await copy.find();
  assert.deepEqual(w.told, [["park", 0]]);
});

test("a video that already plays is handed over to its copy", async () => {
  const copy = lateCopy();
  const w = world({ slow: false, folded: true, twin: copy.twin });
  await w.engine.load(w.song);
  w.begin();
  w.engine.play();
  await later();
  assert.equal(w.engine.paused, false);
  await copy.find();
  assert.deepEqual(w.told, [["pass", "77"]]);
});

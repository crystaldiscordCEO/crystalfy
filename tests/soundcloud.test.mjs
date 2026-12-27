import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const SONG = { ref: "101", duration: 200 };
const BASS = [{ type: "lowshelf", frequency: 32, Q: 1.1, gain: 6 }];
const WIDGET = "https://w.soundcloud.com";

const anything = () => new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => "" : key === "then" ? undefined : anything()), apply: () => anything() });

const world = () => {
  const heard = [];
  const posted = [];
  const ears = new Set();
  const ends = [];
  let now = 1000;
  let bound = {};
  let engine = null;
  let plugin = null;
  const Events = { READY: "ready", PLAY: "play", PAUSE: "pause", FINISH: "finish", PLAY_PROGRESS: "progress", ERROR: "error" };
  const widget = {
    bind(name, fn) { bound[name] = fn; if (name === "ready") queueMicrotask(fn); },
    load(_, { callback }) { if (!hangs) queueMicrotask(callback); },
    getDuration: fn => fn(200000),
    play() {}, pause() {}, seekTo() {}, setVolume() {}
  };
  const SC = { Widget: Object.assign(() => widget, { Events }) };
  const frame = () => {
    const contentWindow = { postMessage: (data, to) => posted.push({ data: structuredClone(data), to }) };
    return { contentWindow, style: {}, remove() { this.contentWindow = null; } };
  };
  let iframe = null;
  let frames = 0;
  let hangs = false;
  const marks = new Set();
  const api = {
    ui: { css() {}, element: () => ({ appendChild: x => { iframe = x; frames++; }, classList: { add: x => marks.add(x), remove: x => marks.delete(x) } }), toast() {} },
    storage: { get: (_, fallback) => fallback, set() {}, watch() {} },
    audio: { volume: 1 },
    lib: anything(),
    on() {},
    onDispose: fn => ends.push(fn),
    addSearchProvider() {},
    addUpgrader() {},
    addEngine(_, made) { engine = made; return name => heard.push(name); }
  };
  const Crystal = { plugin: p => { plugin = p; }, artists: anything(), phone: { safari: false } };
  const window = {
    SC,
    addEventListener: (name, fn) => { if (name === "message") ears.add(fn); },
    removeEventListener: (_, fn) => ears.delete(fn)
  };
  const navigator = { onLine: true };
  vm.runInContext(read("app/plugins/soundcloud.js"), vm.createContext({
    navigator, Crystal, window, SC, localStorage: { removeItem() {} },
    document: { createElement: frame, head: { appendChild() {} }, body: { appendChild() {} }, addEventListener() {} },
    indexedDB: { open: () => ({}) }, Date: { now: () => now },
    setTimeout: (fn, ms) => { return setTimeout(fn, ms / 500); }, clearTimeout,
    console, URL, Map, Set, Promise, encodeURIComponent, performance:{now:()=>now}
  }));
  plugin.start.call(plugin, api);
  return {
    online: on => { navigator.onLine = on; },
    engine, heard, posted, ears,
    say: (data, source = iframe.contentWindow) => ears.forEach(fn => fn({ data, source, origin: WIDGET, stopImmediatePropagation() {} })),
    tell: (name, data) => bound[name](data),
    frames: () => frames, hang() { hangs = true; }, shown: () => marks.has("sc-manual"),
    pass(ms) { now += ms; },
    end: () => ends.forEach(fn => fn())
  };
};

test("the bands go into the frame as soon as it listens, and only to SoundCloud", async () => {
  const w = world();
  w.engine.tone(BASS);
  await w.engine.load(SONG);
  assert.deepEqual(w.posted, []);
  w.say({ crystalfy: "tone", caught: false });
  assert.deepEqual(w.posted, [{ data: { crystalfy: "tone", bands: BASS }, to: WIDGET }]);
});

test("a moved slider reaches the song that already plays", async () => {
  const w = world();
  await w.engine.load(SONG);
  w.say({ crystalfy: "tone", caught: true });
  w.engine.tone(BASS);
  assert.deepEqual(w.posted.at(-1).data.bands, BASS);
});

test("every new song gets the bands again, its frame starts from nothing", async () => {
  const w = world();
  w.engine.tone(BASS);
  await w.engine.load(SONG);
  w.say({ crystalfy: "tone", caught: false });
  await w.engine.load({ ...SONG, ref: "102" });
  w.say({ crystalfy: "tone", caught: false });
  assert.deepEqual(w.posted.map(x => x.data.bands), [BASS, BASS]);
});

test("other frames and the words of the widget itself are not taken for an answer", async () => {
  const w = world();
  w.engine.tone(BASS);
  await w.engine.load(SONG);
  w.say({ crystalfy: "tone", caught: true }, {});
  w.say(JSON.stringify({ method: "ready" }));
  w.say(null);
  assert.deepEqual(w.posted, []);
});

test("the engine says it is deaf only when the song plays past the bands", async () => {
  const w = world();
  await w.engine.load(SONG);
  assert.equal(w.engine.deaf, false);
  w.tell("play");
  w.tell("progress", { currentPosition: 100 });
  assert.equal(w.engine.deaf, false);
  w.pass(3000);
  w.tell("progress", { currentPosition: 3100 });
  assert.equal(w.engine.deaf, true);
  assert.equal(w.heard.filter(x => x === "tonechange").length, 1);
  w.say({ crystalfy: "tone", caught: true });
  assert.equal(w.engine.deaf, false);
  assert.equal(w.heard.filter(x => x === "tonechange").length, 2);
});

test("a song whose sound passes the bands is never called deaf", async () => {
  const w = world();
  await w.engine.load(SONG);
  w.say({ crystalfy: "tone", caught: false });
  w.say({ crystalfy: "tone", caught: true });
  w.tell("play");
  w.pass(60000);
  w.tell("progress", { currentPosition: 60000 });
  assert.equal(w.engine.deaf, false);
  assert.equal(w.heard.includes("tonechange"), false);
});

test("a closed frame is not spoken to, and the plugin leaves nothing behind", async () => {
  const w = world();
  await w.engine.load(SONG);
  w.say({ crystalfy: "tone", caught: true });
  const before = w.posted.length;
  w.engine.rest();
  w.engine.tone(BASS);
  assert.equal(w.posted.length, before);
  w.end();
  assert.equal(w.ears.size, 0);
});

test("the next song goes into the same frame, a frame that hangs is replaced", async () => {
  const w = world();
  await w.engine.load(SONG);
  await w.engine.load({ ...SONG, ref: "102" });
  assert.equal(w.frames(), 1);
  w.hang();
  await w.engine.load({ ...SONG, ref: "103" });
  assert.equal(w.frames(), 2);
});

test("without internet a song says so at once and plays when the internet is back", async () => {
  const w = world();
  await w.engine.load(SONG);
  w.online(false);
  await assert.rejects(w.engine.load({ ...SONG, ref: "102" }), e => e.kind === "network" || /интернет/.test(e.message));
  w.online(true);
  await w.engine.load({ ...SONG, ref: "102" });
  assert.equal(w.frames(), 1);
});

test("the window of SoundCloud goes away as soon as the song sounds", async () => {
  const w = world();
  await w.engine.load(SONG);
  assert.equal(await w.engine.play(), "manual");
  assert.equal(w.shown(), true);
  w.tell("play");
  assert.equal(w.shown(), false);
});

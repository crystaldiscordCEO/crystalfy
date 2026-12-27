import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const core = fs.readFileSync(new URL("../app/js/core.js", import.meta.url), "utf8");
const from = core.indexOf("const STALL =");
const code = core.slice(from < 0 ? core.indexOf("function startPlaybackWatch") : from, core.indexOf("async function load("));

const world = ({ phone = false } = {}) => {
  const failures = [];
  const media = { currentTime: 0, paused: false };
  const navigator = { onLine: true };
  let clock = 0;
  let tick = null;
  const box = vm.createContext({
    Crystal: { phone: { any: () => phone } }, media, navigator, performance: { now: () => clock }, loadToken: 1, playbackWatch: 0, lost: 0,
    stopPlaybackWatch: () => { tick = null; }, setInterval: fn => { tick = fn; return 1; },
    netFault: (kind, text) => Object.assign(new Error(text), { kind }),
    reportFailure: (token, e, stage) => { failures.push(`${stage} at ${clock}`); tick = null; }
  });
  vm.runInContext(`${code}\nstartPlaybackWatch(1);`, box);
  const live = (seconds, { moves = false, step = 250 } = {}) => {
    for (let gone = 0; gone < seconds * 1000 && tick; gone += step) {
      clock += step;
      if (moves) media.currentTime += step / 1000;
      tick();
    }
  };
  return { failures, media, navigator, live, patience: ms => vm.runInContext(`patience(${ms})`, box) };
};

test("a song that never starts is given up after ten seconds", () => {
  const w = world();
  w.live(9.5);
  assert.deepEqual(w.failures, []);
  w.live(2);
  assert.equal(w.failures.length, 1);
});

test("a phone gives the first sound more time, a computer does not", () => {
  const w = world({ phone: true });
  w.live(24);
  assert.deepEqual(w.failures, []);
  w.live(3);
  assert.equal(w.failures.length, 1);
  assert.equal(w.patience(12000), 30000);
  assert.equal(world().patience(12000), 12000);
});

test("a song that already sounded waits longer for a weak network", () => {
  const w = world();
  w.live(40, { moves: true });
  w.live(25);
  assert.deepEqual(w.failures, []);
  w.live(8);
  assert.equal(w.failures.length, 1);
});

test("a phone without a network keeps the song and waits", () => {
  const w = world();
  w.live(20, { moves: true });
  w.navigator.onLine = false;
  w.live(300);
  assert.deepEqual(w.failures, []);
  w.navigator.onLine = true;
  w.live(5);
  w.live(60, { moves: true });
  assert.deepEqual(w.failures, []);
});

test("a page that slept in the background does not blame the song", () => {
  const w = world();
  w.live(20, { moves: true });
  w.live(120, { step: 20000 });
  assert.deepEqual(w.failures, []);
  w.live(60, { moves: true });
  assert.deepEqual(w.failures, []);
});

test("a paused song is never given up", () => {
  const w = world();
  w.media.paused = true;
  w.live(120);
  assert.deepEqual(w.failures, []);
});

const failing = () => {
  const said = [], loads = [], waiting = [];
  const hears = {};
  const media = { currentTime: 0, pause() {} };
  const navigator = { onLine: true };
  const box = vm.createContext({
    media, navigator, state: { index: 0, queue: ["a", "b", "c", "d", "e", "f"], repeat: 0 },
    setTimeout: fn => waiting.push(fn), clearTimeout: () => { waiting.length = 0; }, clearInterval() {},
    addEventListener: (name, fn) => { hears[name] = fn; }, toast: text => said.push(text),
    load: (autoplay, at = 0) => { box.loadTokens(); loads.push(`${box.state.queue[box.state.index]} at ${at}`); },
    current: () => ({ title: "song", artist: "artist" }), playing: () => ({}), write() {}, setPlayIcon() {}, playbackDiagnostic() {},
    faultKind: e => e.kind, leaveVia: () => false, retryElsewhere: () => false, extendQueue: () => false, awaitMore() {}
  });
  const start = core.indexOf("let loadToken = 0;");
  vm.runInContext(`${core.slice(start, core.indexOf("const STALL ="))}\nthis.loadTokens = () => ++loadToken; this.fail = kind => reportFailure(loadToken, { kind }); this.sounds = () => { lost = 0; };`, box);
  const later = () => waiting.splice(0).forEach(fn => fn());
  return { box, media, navigator, said, loads, later, online: () => { navigator.onLine = true; hears.online?.(); later(); }, waits: () => waiting.length };
};

test("without a network the player keeps the song and starts it when the network is back", () => {
  const w = failing();
  w.navigator.onLine = false;
  w.media.currentTime = 42;
  w.box.fail("network");
  w.later();
  assert.deepEqual(w.loads, []);
  assert.equal(w.said.length, 1);
  w.online();
  assert.deepEqual(w.loads, ["a at 42"]);
});

test("a song chosen while the network was away is not replaced by the old one", () => {
  const w = failing();
  w.navigator.onLine = false;
  w.box.fail("network");
  w.box.loadTokens();
  w.online();
  assert.deepEqual(w.loads, []);
});

test("a dead connection does not run through the whole queue", () => {
  const w = failing();
  for (let i = 0; i < 6; i++) { w.box.fail("timeout"); w.later(); }
  assert.deepEqual(w.loads, ["b at 0", "c at 0"]);
});

test("songs without a source are still skipped one after another", () => {
  const w = failing();
  for (let i = 0; i < 5; i++) { w.box.fail("access"); w.later(); }
  assert.deepEqual(w.loads, ["b at 0", "c at 0", "d at 0", "e at 0", "f at 0"]);
});

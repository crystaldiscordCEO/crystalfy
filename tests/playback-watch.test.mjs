import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const core = fs.readFileSync(new URL("../app/js/core.js", import.meta.url), "utf8");
const from = core.indexOf("const STALL =");
const code = core.slice(from < 0 ? core.indexOf("function startPlaybackWatch") : from, core.indexOf("async function load("));

const world = () => {
  const failures = [];
  const media = { currentTime: 0, paused: false };
  const navigator = { onLine: true };
  let clock = 0;
  let tick = null;
  const box = vm.createContext({
    media, navigator, performance: { now: () => clock }, loadToken: 1, playbackWatch: 0,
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
  return { failures, media, navigator, live };
};

test("a song that never starts is given up after ten seconds", () => {
  const w = world();
  w.live(9.5);
  assert.deepEqual(w.failures, []);
  w.live(2);
  assert.equal(w.failures.length, 1);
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

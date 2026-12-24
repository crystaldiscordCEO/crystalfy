import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const SCRIPT = fs.readFileSync(new URL("../app/plugins/equalizer.js", import.meta.url), "utf8");
const plain = value => JSON.parse(JSON.stringify(value));

const world = ({ saved = {}, song = "", deaf = false, video = false, paused = false } = {}) => {
  const toned = [];
  const kept = {};
  const watched = {};
  const on = {};
  const made = [];
  const ends = [];
  let ready = null;
  let plugin = null;
  let tab = null;
  const note = { textContent: "?" };
  const button = { hidden: true, disabled: false, textContent: "?" };
  const classes = new Set();
  const page = { classList: { toggle: (name, set) => { set ? classes.add(name) : classes.delete(name); } }, querySelector: selector => (selector === ".eq-move" ? button : note) };
  const state = { song, deaf, missing: false };
  const asked = [];
  let answer = null;
  const youtube = { missing: () => state.missing, fold: on => { asked.push(`fold ${on}`); return new Promise(done => { answer = done; }); } };
  class BiquadFilterNode {
    constructor(context, options) {
      Object.assign(this, plain(options), { context, connect: x => x });
      this.gain = { value: options.gain, setTargetAtTime(to) { this.value = to; } };
      made.push(this);
    }
  }
  const api = {
    ui: { $$: selector => (selector === ".eq" ? [page] : []), css() {}, addTab: x => { tab = x; } },
    storage: { get: (key, fallback) => saved[key] ?? fallback, set: (key, value) => { kept[key] = plain(value); }, watch: (key, fn) => { watched[key] = fn; } },
    audioGraph: { ready: fn => { ready = fn; }, addFilter() {}, tone: bands => toned.push(plain(bands)) },
    player: { outside: () => state.song, deaf: () => state.deaf, current: () => ({ id: "t1" }), play: async () => { asked.push("play"); } },
    audio: { paused },
    on: (name, fn) => { on[name] = fn; },
    onDispose: fn => ends.push(fn)
  };
  vm.runInNewContext(SCRIPT, { Crystal: { plugin: p => { plugin = p; }, services: video ? { youtube } : {} }, BiquadFilterNode });
  plugin.start.call(plugin, api);
  const el = {};
  tab.render(el);
  return {
    plugin, toned, kept, watched, on, made, note, button, classes, state, el, asked,
    answer: moved => answer(moved),
    end: () => ends.forEach(fn => fn()),
    wake: () => ready({ currentTime: 0 }),
    press: preset => el.onclick({ target: { closest: selector => (selector === "[data-preset]" ? { dataset: { preset } } : null) } }),
    follow: () => el.onclick({ target: { closest: selector => (selector === ".eq-move" ? button : null) } }),
    move: (band, value) => el.oninput({ target: { dataset: { band }, value, closest: () => ({ firstElementChild: {} }) } })
  };
};

const gains = bands => bands.map(x => x.gain);

test("the saved curve goes to the players outside right from the start", () => {
  const w = world({ saved: { gains: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0] } });
  assert.equal(w.toned.length, 1);
  assert.deepEqual(gains(w.toned[0]), [6, 5, 4, 2, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(w.toned[0].map(x => x.type), ["lowshelf", ...Array(8).fill("peaking"), "highshelf"]);
  assert.deepEqual(w.toned[0].map(x => x.frequency), [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);
});

test("every song gets the same bands, no matter which player it plays in", () => {
  const w = world();
  w.wake();
  w.press("Басы");
  w.move(9, "-4");
  const own = w.made.map(({ type, frequency, Q, gain }) => ({ type, frequency, Q, gain: gain.value }));
  assert.deepEqual(own, w.toned.at(-1));
  assert.deepEqual(gains(own), [6, 5, 4, 2, 0, 0, 0, 0, 0, -4]);
  assert.deepEqual(w.kept, { gains: [6, 5, 4, 2, 0, 0, 0, 0, 0, -4], preset: "Свой" });
});

test("a curve that came from the account sounds at once", () => {
  const w = world();
  w.watched.gains([1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(gains(w.toned.at(-1)), Array(10).fill(1));
});

test("the flat preset stays flat after the sliders were moved", () => {
  const w = world();
  w.move(0, "12");
  w.press("Ровно");
  assert.deepEqual(gains(w.toned.at(-1)), Array(10).fill(0));
});

test("a switched off equalizer takes its bands back", () => {
  const w = world({ saved: { gains: Array(10).fill(3) } });
  w.end();
  assert.deepEqual(w.toned.at(-1), []);
});

test("a song from SoundCloud needs no excuses", () => {
  const w = world({ song: "SoundCloud" });
  assert.equal(w.note.textContent, "");
  assert.equal(w.classes.has("deaf"), false);
});

test("the note comes and goes when it turns out whether the bands reach the song", () => {
  const w = world({ song: "SoundCloud" });
  w.state.deaf = true;
  w.on.tonechange();
  assert.match(w.note.textContent, /последнюю версию/);
  assert.equal(w.classes.has("deaf"), true);
  w.state.deaf = false;
  w.on.tonechange();
  assert.equal(w.note.textContent, "");
  assert.equal(w.classes.has("deaf"), false);
});

test("a song from YouTube says why the bands are silent", () => {
  const w = world({ song: "YouTube", deaf: true });
  assert.match(w.note.textContent, /YouTube/);
  assert.match(w.note.textContent, /правила/);
  assert.equal(w.classes.has("deaf"), true);
});

test("a song from YouTube can move to SoundCloud, where the bands work", async () => {
  const w = world({ song: "YouTube", deaf: true, video: true });
  assert.equal(w.button.hidden, false);
  assert.match(w.button.textContent, /SoundCloud/);
  const moving = w.follow();
  assert.deepEqual(w.asked, ["fold true"]);
  assert.equal(w.button.disabled, true);
  Object.assign(w.state, { song: "SoundCloud", deaf: false });
  w.answer(true);
  await moving;
  assert.deepEqual(w.asked, ["fold true"]);
  assert.equal(w.note.textContent, "");
  assert.equal(w.button.hidden, true);
  assert.equal(w.button.disabled, false);
  assert.equal(w.classes.has("deaf"), false);
});

test("a paused song starts when it moves to SoundCloud", async () => {
  const w = world({ song: "YouTube", deaf: true, video: true, paused: true });
  const moving = w.follow();
  w.answer(true);
  await moving;
  assert.deepEqual(w.asked, ["fold true", "play"]);
});

test("a song that SoundCloud does not have is not offered again", async () => {
  const w = world({ song: "YouTube", deaf: true, video: true, paused: true });
  const moving = w.follow();
  w.state.missing = true;
  w.answer(false);
  await moving;
  assert.deepEqual(w.asked, ["fold true"]);
  assert.equal(w.button.hidden, true);
  assert.match(w.note.textContent, /не нашл/);
});

test("only a song from YouTube offers to move", () => {
  assert.equal(world({ song: "SoundCloud", deaf: true, video: true }).button.hidden, true);
  assert.equal(world({ song: "SoundCloud", video: true }).button.hidden, true);
  assert.equal(world({ song: "YouTube", deaf: true }).button.hidden, true);
});

test("any other player that keeps its sound to itself is named", () => {
  const w = world({ song: "Мой плеер", deaf: true });
  assert.match(w.note.textContent, /Мой плеер/);
});

test("the description no longer says that SoundCloud is out of reach", () => {
  const { description } = world().plugin;
  assert.match(description, /SoundCloud/);
  assert.doesNotMatch(description, /плееры SoundCloud и YouTube/);
});

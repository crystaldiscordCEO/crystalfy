import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/chime.js", import.meta.url), "utf8");
const KINDS = ["message", "call", "friend", "enter"];
const flush = async () => { for (let i = 0; i < 4; i++) await new Promise(done => setImmediate(done)); };

const world = ({ plus = true, kept = {}, stuck = false, music = 0.1 } = {}) => {
  const settings = new Map(Object.entries(kept));
  const played = [];
  const told = [];
  const waits = [];
  let now = 1e12;
  let made = 0;
  const param = () => ({ value: 0, setValueAtTime(v) { this.value = v; }, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = more => ({ connect(to) { return to; }, disconnect() {}, start() {}, stop() {}, gain: param(), frequency: param(), Q: param(), ...more });
  class AudioContext {
    constructor() { made++; this.state = "suspended"; this.currentTime = 0; this.sampleRate = 48000; this.destination = {}; }
    async resume() { if (stuck) return new Promise(() => {}); this.state = "running"; }
    async suspend() { this.state = "suspended"; }
    createGain() { const n = node(); played.push(n); return n; }
    createOscillator() { return node(); }
    createBiquadFilter() { return node(); }
    createBufferSource() { return node(); }
    createBuffer() { return { getChannelData: () => new Float32Array(8) }; }
  }
  const Crystal = {
    store: { get: (k, d) => (settings.has(k) ? settings.get(k) : d), set: (k, v) => { settings.set(k, v); return true; } },
    events: { on() {}, emit: name => told.push(name) },
    plus: { active: () => plus },
    audio: { volume: music }
  };
  const window = { AudioContext };
  vm.runInContext(code, vm.createContext({ Crystal, window, console, Date: { now: () => now }, Math, setTimeout: (fn, ms) => { waits.push({ fn, ms }); return waits.length; }, clearTimeout() {} }));
  return { chime: Crystal.chime, settings, told, played, waits, pass: ms => { now += ms; }, contexts: () => made };
};

test("every sound starts at once, is short and never clips", () => {
  const { chime } = world();
  for (const { id } of chime.voices) for (const kind of KINDS) {
    const notes = chime.score(id, kind);
    const what = `${id} ${kind}`;
    assert.ok(notes.length > 0, what);
    assert.ok(Math.min(...notes.map(n => n.at)) < 0.03, what);
    assert.ok(Math.max(...notes.map(n => n.at + n.long)) <= 1.6, `${what} is too long`);
    for (let t = 0; t < 1.6; t += 0.01) {
      const loud = notes.filter(n => t >= n.at && t < n.at + n.long).reduce((sum, n) => sum + n.loud * (1 - (t - n.at) / n.long), 0);
      assert.ok(loud <= 1, `${what} clips at ${t.toFixed(2)}: ${loud.toFixed(2)}`);
    }
    for (const n of notes) for (const hz of [n.hz, n.to].filter(Boolean)) assert.ok(hz >= 30 && hz <= 14000, `${what} ${hz}`);
  }
});

test("a message, a call and a friend sound different in every voice", () => {
  const { chime } = world();
  for (const { id } of chime.voices) assert.equal(new Set(KINDS.map(kind => JSON.stringify(chime.score(id, kind)))).size, KINDS.length, id);
});

test("there are free voices and more of them with Plus", () => {
  const { chime } = world({ plus: false, kept: { chime: { voice: "harp" } } });
  assert.ok(chime.voices.filter(v => !v.plus).length >= 2);
  assert.ok(chime.voices.filter(v => v.plus).length >= 10);
  assert.equal(chime.settings().voice, "crystal");
  assert.equal(world({ kept: { chime: { voice: "harp" } } }).chime.settings().voice, "harp");
  assert.equal(world({ kept: { chime: { voice: "нет такого" } } }).chime.settings().voice, "crystal");
});

test("the sound keeps up with the music but is never lost or loud", () => {
  const { chime } = world();
  assert.ok(chime.gain(1, 0) >= 0.05);
  assert.ok(chime.gain(1, 0.1) > chime.gain(1, 0.02));
  assert.ok(chime.gain(1, 1) <= 0.45);
  assert.ok(chime.gain(2, 1) <= 0.9);
  assert.equal(chime.gain(0, 1), 0);
});

test("the switch turns every sound off", async () => {
  const { chime, played } = world({ kept: { chime: { on: false } } });
  assert.equal(chime.ring("message"), false);
  await flush();
  assert.equal(played.length, 0);
});

test("moving the slider does not redraw the page under the finger", () => {
  const { chime, told } = world();
  chime.set({ level: 0.5 }, true);
  assert.equal(told.length, 0);
  assert.equal(chime.settings().level, 0.5);
  chime.set({ on: false });
  assert.deepEqual(told, ["chime"]);
});

test("many messages at once make one sound and a call still gets through", async () => {
  const { chime, pass } = world();
  assert.equal(chime.ring("message"), true);
  assert.equal(chime.ring("message"), false);
  assert.equal(chime.ring("call"), true);
  assert.equal(chime.ring("message"), false);
  pass(5000);
  assert.equal(chime.ring("message"), true);
});

test("a friend's own voice is heard unless it is turned off", () => {
  const loud = world();
  assert.equal(loud.chime.pick("bass"), "bass");
  assert.equal(loud.chime.pick("<b>"), "crystal");
  assert.equal(loud.chime.pick(""), "crystal");
  const quiet = world({ kept: { chime: { theirs: false } } });
  assert.equal(quiet.chime.pick("bass"), "crystal");
});

test("the audio engine sleeps between sounds and one is enough", async () => {
  const { chime, waits, pass, contexts } = world();
  chime.ring("message");
  await flush();
  assert.equal(waits.length > 0, true);
  waits.splice(0).forEach(w => w.fn());
  await flush();
  pass(5000);
  chime.ring("call");
  await flush();
  assert.equal(contexts(), 1);
});

test("a page that may not play yet does not save sounds for later", async () => {
  const { chime, played, waits } = world({ stuck: true });
  chime.ring("message");
  waits.splice(0).forEach(w => w.fn());
  await flush();
  assert.equal(played.length, 0);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/pulse.js", import.meta.url), "utf8");
const analyser = song => {
  const loud = (k, volume) => song(k) + 20 * Math.log10(volume);
  const node = { fftSize: 1024, frequencyBinCount: 512, minDecibels: -100, maxDecibels: -30, volume: 1 };
  node.getFloatFrequencyData = list => list.forEach((_, k) => { list[k] = loud(k, node.volume); });
  node.getByteFrequencyData = list => list.forEach((_, k) => { list[k] = Math.max(0, Math.min(255, (loud(k, node.volume) + 100) / 70 * 255)); });
  return node;
};
const make = ({ away = false, engine = "youtube", volume = 1, sound = null } = {}) => {
  const heard = new Map();
  const asked = [];
  let clock = 0;
  let channel = null;
  let gone = away;
  class Channel { constructor() { channel = this; } }
  const audio = { engine, volume, paused: false, currentTime: 0 };
  const Crystal = {
    audio,
    graph: sound ? { analyser: Object.assign(sound, { volume }), ctx: { sampleRate: 44100 } } : {},
    state: { eco: false },
    pace: { away: () => gone },
    events: { on: (name, fn) => heard.set(name, fn) }
  };
  const invoke = async name => { asked.push(name); };
  vm.runInContext(code, vm.createContext({ Crystal, console, performance: { now: () => clock }, window: { __TAURI__: { core: { Channel, invoke } } } }));
  return {
    pulse: Crystal.pulse,
    asked,
    audio,
    say: name => heard.get(name)(),
    away: value => { gone = value; heard.get("seen")(); },
    hear: (at, loud) => { clock = at; channel.onmessage(Array.from({ length: 12 }, () => loud)); },
    read: at => { clock = at; return [...Crystal.pulse.read(at).bands]; }
  };
};

test("a short hit between two drawn frames is not lost", () => {
  const it = make();
  it.say("play");
  it.hear(1000, 20);
  it.read(1001);
  it.hear(1010, 255);
  it.hear(1020, 20);
  const [hit] = it.read(1034);
  it.hear(1040, 20);
  const [rest] = it.read(1067);
  assert.ok(hit > 0.95, String(hit));
  assert.ok(rest < 0.5, String(rest));
});

test("the desktop side listens to the sound only while someone looks", () => {
  const it = make();
  it.say("play");
  it.away(true);
  it.away(false);
  it.audio.paused = true;
  it.say("pause");
  assert.deepEqual(it.asked, ["level_start", "level_stop", "level_start", "level_stop"]);
});

test("a song that starts in the background is not listened to until the window is back", () => {
  const it = make({ away: true });
  it.say("play");
  assert.deepEqual(it.asked, []);
  it.away(false);
  assert.deepEqual(it.asked, ["level_start"]);
});

test("the ring moves the same whatever the volume is", () => {
  const move = volume => {
    let beat = 0;
    const it = make({ engine: null, volume, sound: analyser(k => -34 - k / 12 - beat * 9) });
    return Array.from({ length: 60 }, (_, i) => {
      beat = i % 8;
      const { bass, high, level, drive, real } = it.pulse.read(1000 + i * 33);
      assert.equal(real, true);
      return [bass, high, level, drive];
    });
  };
  const loud = move(1);
  assert.ok(Math.max(...loud.map(x => x[2])) > 0.3);
  for (const volume of [0.4, 0.0625, 0.004]) {
    move(volume).forEach((now, i) => now.forEach((x, k) => assert.ok(Math.abs(x - loud[i][k]) < 1e-3, `${volume}: ${x} instead of ${loud[i][k]}`)));
  }
});

test("captured silence while a song plays does not freeze the bands and starts the capture again", async () => {
  const it = make();
  it.say("play");
  let at = 0;
  const seen = new Set();
  for (; at < 12000; at += 100) {
    await null;
    await null;
    it.audio.currentTime = at / 1000;
    it.hear(at, 0);
    const [first] = it.read(at + 1);
    if (at > 2000) seen.add(first.toFixed(2));
  }
  assert.ok(seen.size > 3, [...seen].join());
  assert.ok(it.asked.filter(x => x === "level_start").length > 1);
});

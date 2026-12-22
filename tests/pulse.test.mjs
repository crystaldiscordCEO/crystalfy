import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/pulse.js", import.meta.url), "utf8");
const make = ({ away = false } = {}) => {
  const heard = new Map();
  const asked = [];
  let clock = 0;
  let channel = null;
  let gone = away;
  class Channel { constructor() { channel = this; } }
  const audio = { engine: "youtube", paused: false, currentTime: 0 };
  const Crystal = {
    audio,
    graph: {},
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

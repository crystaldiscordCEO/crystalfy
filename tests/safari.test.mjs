import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/plugins/soundcloud.js", import.meta.url), "utf8");
const Events = { READY: "ready", PLAY: "play", PAUSE: "pause", FINISH: "finish", PLAY_PROGRESS: "progress", ERROR: "error" };
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(done => setImmediate(done)); };
const anything = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => "" : anything), apply: () => anything });

const make = (count, server = null, navigator = { onLine: true }) => {
  const windows = new Map();
  const heard = new Map();
  const silent = new Set();
  const cold = new Set();
  const said = [];
  const songs = Array.from({ length: count }, (_, i) => ({ id: `sc_${i + 1}`, ref: String(i + 1), engine: "soundcloud", duration: 200 }));
  const queue = { ids: songs.map(t => t.id), index: 0 };
  let engine = null;
  let ask = null;
  let tapping = false;
  let slow = [];
  let clock = 1000000;
  let speaker = null;
  const asked = [];

  class Speaker {
    constructor() { Object.assign(this, { on: {}, src: "", currentTime: 0, duration: NaN, paused: true, free: false, volume: 1 }); speaker = this; }
    addEventListener(name, fn) { this.on[name] = fn; }
    load() { this.free ||= tapping; }
    play() {
      this.free ||= tapping;
      if (!this.free) return Promise.reject(Object.assign(new Error("a tap is needed"), { name: "NotAllowedError" }));
      this.paused = false;
      setImmediate(() => this.on.play());
      return Promise.resolve();
    }
    pause() { if (!this.paused) { this.paused = true; setImmediate(() => this.on.pause()); } }
    go(seconds) { this.currentTime = seconds; this.on.timeupdate(); }
  }

  const netFetch = async (url, init) => {
    const { play } = JSON.parse(init.body);
    asked.push(play);
    const { status = 200, ...body } = await server(play);
    return { ok: status === 200, status, json: async () => body };
  };

  const Widget = frame => {
    const on = {};
    const ref = decodeURIComponent(frame.src).match(/tracks\/(\d+)/)[1];
    const reach = () => { if (windows.get(ref) !== w) throw new TypeError("the window is gone"); };
    const w = {
      frame, on, free: false, playing: false, stuck: false, warm: false,
      bind(name, fn) {
        on[name] = fn;
        if (name !== Events.READY || silent.has(ref)) return;
        setImmediate(() => { fn(); if (!cold.has(ref)) setImmediate(w.warmUp); });
      },
      warmUp() {
        w.warm = true;
        on.play();
        on.progress({ currentPosition: 0 });
      },
      play() {
        reach();
        w.free ||= tapping && w.warm;
        const allowed = w.free;
        setImmediate(() => {
          w.playing = allowed || w.stuck;
          on.play();
          if (w.stuck) return;
          if (!allowed) { w.playing = false; on.pause(); }
          else if (w.playing) on.progress({ currentPosition: 500 });
        });
      },
      pause() { reach(); if (w.playing) { w.playing = false; setImmediate(on.pause); } },
      seekTo: reach, setVolume: reach,
      getDuration: fn => fn(200000),
      isPaused: fn => fn(!w.playing)
    };
    windows.set(ref, w);
    return w;
  };
  Widget.Events = Events;

  const element = html => {
    const el = { hidden: / hidden/.test(html), append() {}, addEventListener: (name, fn) => { el.press = fn; } };
    if (html.includes("sc-ask")) ask = el;
    return el;
  };
  const document = {
    hidden: false, head: anything, body: anything,
    createElement: () => ({ style: {}, remove() { windows.delete(decodeURIComponent(this.src).match(/tracks\/(\d+)/)[1]); } }),
    addEventListener: (name, fn) => heard.set(name, fn),
    removeEventListener() {}
  };
  const api = {
    audio: { volume: 1 },
    player: { queue: () => queue, play: () => engine.play() },
    lib: { byId: id => songs.find(t => t.id === id), netFetch },
    storage: { get: (_, value) => value, set() {} },
    ui: { element, css() {}, toast() {}, navigate() {} },
    on: (name, fn) => heard.set(name, fn),
    onDispose() {}, addSearchProvider() {}, addUpgrader() {},
    addEngine: (_, given) => { engine = given; return name => said.push(name); }
  };
  const Crystal = { phone: { safari: true }, services: {}, artists: anything, plugin: def => def.start(api) };
  const window = { SC: { Widget }, CRYSTALFY_CONFIG: server ? { supabaseUrl: "https://db.test", supabaseKey: "key" } : {}, addEventListener() {} };
  const later = (fn, ms = 0) => { if (ms) slow.push(fn); else setImmediate(fn); };
  vm.runInContext(code, vm.createContext({ Crystal, window, navigator, SC: window.SC, document, localStorage: { removeItem() {} }, console, setTimeout: later, clearTimeout() {}, AbortSignal, URL, Audio: Speaker, Date: { now: () => clock } }));

  return {
    said, windows, silent, cold, songs, engine, ask, document, asked,
    get speaker() { return speaker; },
    pass: seconds => { clock += seconds * 1000; },
    song: async i => { queue.index = i; await engine.load(songs[i]); await engine.play(); await settle(); },
    tap: async (fn = () => {}) => { tapping = true; heard.get("click")(); await fn(); tapping = false; await settle(); },
    wait: async () => { const due = slow; slow = []; due.forEach(fn => fn()); await settle(); },
    playing: () => [...windows].filter(([, w]) => w.playing).map(([ref]) => +ref),
    free: () => [...windows].filter(([, w]) => w.free).map(([ref]) => +ref)
  };
};

test("in Safari a new song waits for a tap while the next six open", async () => {
  const world = make(10);
  await world.song(0);
  assert.deepEqual([...world.windows.keys()], ["1", "2", "3", "4", "5", "6", "7"]);
  assert.ok([...world.windows.values()].every(w => w.frame.src.includes("single_active=false")));
  assert.deepEqual(world.playing(), []);
  assert.equal(world.engine.paused, true);
  assert.equal(world.ask.hidden, false);
});

test("one tap starts the song and lets the next six play later", async () => {
  const world = make(10);
  await world.song(0);
  await world.tap(() => world.ask.press());
  assert.deepEqual(world.playing(), [1]);
  assert.deepEqual(world.free(), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(world.engine.paused, false);
  assert.equal(world.ask.hidden, true);
});

test("songs go one after another without taps until the open ones run out", async () => {
  const world = make(10);
  await world.song(0);
  await world.tap(() => world.ask.press());
  for (let i = 1; i <= 6; i++) {
    await world.song(i);
    assert.deepEqual(world.playing(), [i + 1]);
    assert.equal(world.ask.hidden, true);
  }
  await world.song(7);
  assert.deepEqual(world.playing(), []);
  assert.equal(world.ask.hidden, false);
});

test("any later tap lets more songs play", async () => {
  const world = make(12);
  await world.song(0);
  await world.tap(() => world.ask.press());
  await world.song(1);
  await world.song(2);
  await world.tap();
  assert.deepEqual(world.playing(), [3]);
  assert.deepEqual(world.free(), [2, 3, 4, 5, 6, 7, 8, 9]);
});

test("windows of songs that are gone from the queue are closed", async () => {
  const world = make(20);
  await world.song(0);
  await world.tap(() => world.ask.press());
  await world.song(12);
  assert.deepEqual([...world.windows.keys()], ["13", "14", "15", "16", "17", "18", "19"]);
});

test("going back to the previous song needs no new tap", async () => {
  const world = make(12);
  await world.song(0);
  await world.tap(() => world.ask.press());
  await world.song(1);
  await world.song(2);
  assert.deepEqual([...world.windows.keys()], ["2", "3", "4", "5", "6", "7", "8", "9"]);
  await world.song(1);
  assert.deepEqual(world.playing(), [2]);
  assert.equal(world.ask.hidden, true);
});

test("when Safari refuses anyway, the player asks for a tap again", async () => {
  const world = make(3);
  await world.song(0);
  await world.tap(() => world.ask.press());
  world.windows.get("2").free = false;
  await world.song(1);
  assert.equal(world.engine.paused, true);
  assert.equal(world.ask.hidden, false);
  await world.tap(() => world.ask.press());
  assert.deepEqual(world.playing(), [2]);
});

test("a start that the window only reports is not taken for music", async () => {
  const world = make(3);
  await world.song(0);
  assert.ok(world.windows.get("1").warm);
  assert.equal(world.engine.paused, true);
  assert.equal(world.said.includes("play"), false);
  assert.equal(world.ask.hidden, false);
});

test("a tap does not count for a window that is not ready for it yet", async () => {
  const world = make(3);
  world.cold.add("2");
  await world.song(0);
  await world.tap(() => world.engine.play());
  assert.deepEqual(world.playing(), [1]);
  assert.deepEqual(world.free(), [1, 3]);
  world.windows.get("2").warm = true;
  await world.wait();
  await world.tap();
  assert.deepEqual(world.free(), [1, 2, 3]);
  await world.song(1);
  assert.deepEqual(world.playing(), [2]);
});

test("when a started song stays silent, the player asks for a tap again", async () => {
  const world = make(3);
  await world.song(0);
  world.windows.get("1").stuck = true;
  await world.tap(() => world.ask.press());
  assert.equal(world.engine.paused, false);
  assert.equal(world.ask.hidden, true);
  await world.wait();
  assert.equal(world.engine.paused, true);
  assert.equal(world.ask.hidden, false);
  world.windows.get("1").stuck = false;
  await world.tap(() => world.ask.press());
  assert.deepEqual(world.playing(), [1]);
  assert.equal(world.engine.paused, false);
  assert.equal(world.ask.hidden, true);
  await world.wait();
  assert.equal(world.engine.paused, false);
});

test("on a locked phone a slow song is waited for until it can be tapped", async () => {
  const world = make(5);
  await world.song(0);
  await world.tap(() => world.ask.press());
  world.document.hidden = true;
  world.windows.get("2").stuck = true;
  await world.song(1);
  await world.wait();
  await world.wait();
  assert.equal(world.engine.paused, false);
  assert.equal(world.ask.hidden, true);
  world.windows.get("2").on.progress({ currentPosition: 500 });
  await world.wait();
  assert.equal(world.engine.paused, false);
  world.windows.get("3").stuck = true;
  await world.song(2);
  await world.wait();
  world.document.hidden = false;
  await world.wait();
  assert.equal(world.engine.paused, true);
  assert.equal(world.ask.hidden, false);
});

test("when SoundCloud does not answer, the next song still plays", async () => {
  const world = make(3);
  world.silent.add("1");
  const failed = assert.rejects(world.engine.load(world.songs[0]), /не отвечает/);
  await settle();
  await world.wait();
  await failed;
  world.engine.volume = 0.5;
  world.engine.stop();
  await world.song(1);
  await world.tap(() => world.ask.press());
  assert.deepEqual(world.playing(), [2]);
});

test("a song tapped after its window opened starts at once", async () => {
  const world = make(5);
  await world.song(0);
  await world.tap(() => world.song(1));
  assert.deepEqual(world.playing(), [2]);
  assert.equal(world.ask.hidden, true);
});

test("the player hears only the current song", async () => {
  const world = make(5);
  await world.song(0);
  await world.tap(() => world.ask.press());
  world.said.length = 0;
  world.windows.get("3").on.pause();
  world.windows.get("3").on.finish();
  assert.deepEqual(world.said, []);
  world.windows.get("1").on.finish();
  assert.deepEqual(world.said, ["ended"]);
});

const address = play => ({ url: `https://cf-hls-media.sndcdn.com/${play}.m3u8` });

test("a tapped song plays at once when the server knows its address", async () => {
  const world = make(10, address);
  await world.tap();
  await world.song(0);
  assert.equal(world.speaker.src, "https://cf-hls-media.sndcdn.com/1.m3u8");
  assert.equal(world.speaker.paused, false);
  assert.equal(world.engine.paused, false);
  assert.equal(world.ask.hidden, true);
  assert.equal(world.windows.size, 0);
});

test("with addresses the songs after it never need a tap", async () => {
  const world = make(10, address);
  await world.tap();
  for (let i = 0; i < 10; i++) {
    await world.song(i);
    assert.equal(world.speaker.src, `https://cf-hls-media.sndcdn.com/${i + 1}.m3u8`);
    assert.equal(world.engine.paused, false);
  }
  assert.deepEqual(world.asked, ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
  assert.equal(world.windows.size, 0);
});

test("the player follows a song it plays itself", async () => {
  const world = make(3, address);
  await world.tap();
  await world.song(0);
  world.speaker.duration = 201;
  world.speaker.on.loadedmetadata();
  world.speaker.go(12);
  assert.equal(world.engine.duration, 201);
  assert.equal(world.engine.currentTime, 12);
  world.engine.currentTime = 90;
  assert.equal(world.speaker.currentTime, 90);
  world.engine.pause();
  await settle();
  assert.equal(world.engine.paused, true);
  await world.engine.play();
  await settle();
  assert.equal(world.engine.paused, false);
  world.speaker.on.ended();
  assert.deepEqual(world.said, ["play", "loadedmetadata", "timeupdate", "pause", "play", "ended"]);
});

test("when the server is out of addresses, songs play in their windows as before", async () => {
  const world = make(10, () => ({ status: 429, error: "busy", wait: 90 }));
  await world.tap();
  await world.song(0);
  assert.equal(world.speaker.src, "");
  assert.deepEqual([...world.windows.keys()], ["1", "2", "3", "4", "5", "6", "7"]);
  assert.equal(world.ask.hidden, false);
  await world.tap(() => world.ask.press());
  assert.deepEqual(world.playing(), [1]);
  await world.song(1);
  assert.deepEqual(world.playing(), [2]);
  assert.deepEqual(world.asked, ["1"]);
  world.pass(91);
  await world.song(8);
  assert.deepEqual(world.asked, ["1", "9"]);
});

test("a server that does not give addresses yet is asked only once", async () => {
  const world = make(10, () => ({ status: 400, error: "question" }));
  await world.tap();
  await world.song(0);
  assert.equal(world.ask.hidden, false);
  await world.tap(() => world.ask.press());
  assert.deepEqual(world.playing(), [1]);
  world.pass(3600);
  await world.song(8);
  assert.deepEqual(world.asked, ["1"]);
});

test("a short break of the network does not stop the songs", async () => {
  let breaks = 1;
  const world = make(5, play => {
    if (breaks-- > 0) throw new TypeError("no network");
    return address(play);
  });
  await world.tap();
  const song = world.song(0);
  await settle();
  await world.wait();
  await song;
  assert.deepEqual(world.asked, ["1", "1"]);
  assert.equal(world.speaker.src, "https://cf-hls-media.sndcdn.com/1.m3u8");
  assert.equal(world.engine.paused, false);
  assert.equal(world.windows.size, 0);
});

test("when the network does not come back, the song goes to its window", async () => {
  const world = make(5, () => { throw new TypeError("no network"); });
  await world.tap();
  const song = world.song(0);
  await settle();
  await world.wait();
  await song;
  assert.deepEqual(world.asked, ["1", "1"]);
  assert.deepEqual([...world.windows.keys()], ["1", "2", "3", "4", "5"]);
  assert.equal(world.ask.hidden, false);
});

test("a window that may already play is not traded for an address", async () => {
  let open = false;
  const world = make(5, play => (open ? address(play) : { status: 429, wait: 5 }));
  await world.song(0);
  await world.tap(() => world.ask.press());
  open = true;
  world.pass(6);
  await world.song(1);
  assert.deepEqual(world.playing(), [2]);
  assert.deepEqual(world.asked, ["1"]);
});

test("a song without an address plays in its window and does not stop the others", async () => {
  const world = make(5, play => (play === "1" ? { url: null } : address(play)));
  await world.tap();
  await world.song(0);
  assert.equal(world.ask.hidden, false);
  await world.tap(() => world.ask.press());
  assert.deepEqual(world.playing(), [1]);
  await world.song(4);
  assert.deepEqual(world.playing(), []);
  assert.equal(world.speaker.src, "https://cf-hls-media.sndcdn.com/5.m3u8");
  assert.equal(world.engine.paused, false);
});

test("the song tapped last wins over a slow answer about the one before", async () => {
  const late = [];
  const world = make(3, play => (play === "1" ? new Promise(done => late.push(() => done(address(play)))) : address(play)));
  await world.tap();
  const first = world.engine.load(world.songs[0]);
  await settle();
  await world.song(1);
  late.forEach(fn => fn());
  await first;
  await settle();
  assert.equal(world.speaker.src, "https://cf-hls-media.sndcdn.com/2.m3u8");
  assert.equal(world.engine.paused, false);
});

test("an address that ran out is renewed and the song goes on from the same place", async () => {
  let n = 0;
  const world = make(3, play => ({ url: `https://cf-hls-media.sndcdn.com/${play}-${++n}.m3u8` }));
  await world.tap();
  await world.song(0);
  world.speaker.go(150);
  world.pass(150);
  world.speaker.on.error();
  await settle();
  assert.equal(world.speaker.src, "https://cf-hls-media.sndcdn.com/1-2.m3u8");
  assert.equal(world.speaker.currentTime, 150);
  assert.equal(world.engine.paused, false);
  assert.equal(world.said.includes("error"), false);
});

test("a new address that does not work gives the song to its window", async () => {
  const world = make(3, address);
  await world.tap();
  await world.song(0);
  world.speaker.on.error();
  await settle();
  assert.deepEqual(world.asked, ["1"]);
  assert.deepEqual([...world.windows.keys()], ["1", "2", "3"]);
  assert.equal(world.ask.hidden, false);
  await world.tap(() => world.ask.press());
  assert.deepEqual(world.playing(), [1]);
  await world.song(1);
  assert.deepEqual(world.playing(), [2]);
  assert.deepEqual(world.asked, ["1"]);
});

test("a paused song whose address ran out stays paused", async () => {
  const world = make(3, address);
  await world.tap();
  await world.song(0);
  world.speaker.go(70);
  world.engine.pause();
  await settle();
  world.pass(120);
  world.speaker.on.error();
  await settle();
  assert.equal(world.engine.paused, true);
  assert.deepEqual(world.asked, ["1"]);
  await world.engine.play();
  await settle();
  assert.deepEqual(world.asked, ["1", "1"]);
  assert.equal(world.speaker.currentTime, 70);
  assert.equal(world.engine.paused, false);
});

test("after a long pause the address is asked for again", async () => {
  let n = 0;
  const world = make(3, play => ({ url: `https://cf-hls-media.sndcdn.com/${play}-${++n}.m3u8` }));
  await world.tap();
  await world.song(0);
  world.speaker.go(40);
  world.engine.pause();
  world.pass(30);
  await world.engine.play();
  await settle();
  assert.equal(n, 1);
  world.engine.pause();
  await settle();
  world.pass(3600);
  await world.engine.play();
  await settle();
  assert.equal(n, 2);
  assert.equal(world.speaker.currentTime, 40);
  assert.equal(world.engine.paused, false);
});

test("when Safari does not let the player itself sound, it asks for a tap", async () => {
  const world = make(3, address);
  await world.song(0);
  assert.equal(world.engine.paused, true);
  await world.wait();
  assert.equal(world.ask.hidden, false);
  await world.tap(() => world.ask.press());
  assert.equal(world.speaker.paused, false);
  assert.equal(world.engine.paused, false);
  assert.equal(world.ask.hidden, true);
});

test("another player taking over stops the song", async () => {
  const world = make(3, address);
  await world.tap();
  await world.song(0);
  world.engine.stop();
  await settle();
  assert.equal(world.speaker.paused, true);
  assert.equal(world.engine.paused, true);
  world.said.length = 0;
  world.speaker.on.timeupdate();
  assert.deepEqual(world.said, []);
});

test("when the network is back, the server is asked at once and no tap is needed", async () => {
  const net = { onLine: true };
  const world = make(5, async play => {
    if (!net.onLine) throw new Error("no network");
    return { url: `https://songs.test/${play}` };
  }, net);
  await world.tap(() => world.song(0));
  net.onLine = false;
  let failed = false;
  const job = world.engine.load(world.songs[1]).catch(() => { failed = true; });
  await settle();
  await world.wait();
  await job;
  assert.equal(failed, true);
  assert.equal(world.windows.size, 0);
  net.onLine = true;
  await world.song(1);
  assert.equal(world.speaker.src, "https://songs.test/2");
  assert.equal(world.engine.paused, false);
  assert.equal(world.ask.hidden, true);
});

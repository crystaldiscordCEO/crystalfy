import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const file = new URL("../app/js/lock-screen.js", import.meta.url);

const make = ({ safari = true, engine = "soundcloud" } = {}) => {
  const heard = new Map();
  const buttons = new Map();
  const world = { sounds: [], places: [], sought: [], now: 0, timers: [], tap: null };
  const song = { id: "1", engine };
  const media = { engine: engine === "audius" ? null : {}, paused: true, currentTime: 0, duration: 200, playbackRate: 1 };

  class Audio {
    constructor(src) {
      Object.assign(this, { src, loop: false, paused: true, readyState: 0, starts: 0, on: {} });
      world.sounds.push(this);
    }
    addEventListener(name, fn) { this.on[name] = fn; }
    load() { this.readyState = 4; }
    async play() {
      this.starts++;
      if (!this.readyState) throw new Error("no tap yet");
      this.paused = false;
    }
    pause() { this.paused = true; }
  }

  const mediaSession = {
    playbackState: "none",
    setActionHandler: (name, fn) => buttons.set(name, fn),
    setPositionState: state => world.places.push({ ...state })
  };
  const Crystal = {
    phone: { safari }, audio: media,
    events: { on: (name, fn) => heard.set(name, fn) },
    player: { playing: () => song, play() {}, pause() {}, next() {}, prev() {}, seek: at => { world.sought.push(at); media.currentTime = at; } }
  };
  vm.runInContext(fs.readFileSync(file, "utf8"), vm.createContext({
    Crystal, Audio, Blob,
    window: { Crystal },
    navigator: { mediaSession },
    document: { addEventListener: (name, fn) => { world.tap = fn; } },
    URL: { createObjectURL: blob => { world.blob = blob; return "blob:silence"; } },
    Date: { now: () => world.now },
    setTimeout: (fn, ms = 0) => world.timers.push({ fn, at: world.now + ms }),
    clearTimeout: id => { if (id) world.timers[id - 1].fn = () => {}; }
  }));

  const tell = (name, data) => heard.get(name)?.(data);
  return Object.assign(world, {
    media, song, buttons, mediaSession, hush: world.sounds[0],
    play() { media.paused = false; tell("play"); },
    pause() { media.paused = true; tell("pause"); },
    end() { media.paused = true; tell("pause"); tell("ended"); },
    time(at) { media.currentTime = at; tell("time", at); },
    pass(ms) {
      world.now += ms;
      world.timers.forEach(t => { if (t.at <= world.now) { t.fn(); t.fn = () => {}; } });
      const { hush } = this;
      if (hush && !hush.paused) hush.on.timeupdate();
    }
  });
};

test("the lock screen keeps a silent sound only while a song plays", () => {
  const world = make();
  world.tap();
  assert.equal(world.hush.paused, true);
  world.play();
  assert.equal(world.hush.paused, false);
  assert.equal(world.hush.loop, true);
  world.pause();
  world.pass(400);
  assert.equal(world.hush.paused, true);
});

test("the silent sound is a valid file longer than a second", async () => {
  const world = make();
  const bytes = Buffer.from(await world.blob.arrayBuffer());
  assert.equal(bytes.toString("latin1", 0, 4) + bytes.toString("latin1", 8, 16) + bytes.toString("latin1", 36, 40), "RIFFWAVEfmt data");
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8);
  assert.equal(bytes.readUInt32LE(40), bytes.length - 44);
  assert.equal(bytes.readUInt16LE(20), 1);
  assert.equal(bytes.readUInt16LE(22), 1);
  assert.equal(bytes.readUInt16LE(34), 8);
  assert.ok((bytes.length - 44) / bytes.readUInt32LE(28) > 1);
  assert.ok(bytes.subarray(44).every(x => x === 128));
});

test("after every tap the lock screen goes back to the song that plays", () => {
  const world = make();
  world.tap();
  world.play();
  world.pass(1000);
  const before = world.hush.starts;
  world.tap();
  world.pass(950);
  assert.ok(world.hush.starts > before);
  assert.equal(world.hush.paused, false);
});

test("the silent sound lives through a change of songs", () => {
  const world = make({ engine: "audius" });
  world.tap();
  world.play();
  world.end();
  world.pass(5000);
  assert.equal(world.hush.paused, false);
  world.play();
  world.pass(30000);
  assert.equal(world.hush.paused, false);
});

test("the silent sound stops when the next song does not start", () => {
  const world = make();
  world.tap();
  world.play();
  world.media.paused = true;
  for (let i = 0; i < 30; i++) world.pass(1000);
  assert.equal(world.hush.paused, true);
});

test("the lock screen knows where the song is", () => {
  const world = make();
  world.tap();
  world.play();
  world.now += 10000;
  world.time(10);
  const calm = world.places.length;
  world.now += 1000;
  world.time(11);
  assert.equal(world.places.length, calm);
  world.time(90);
  assert.deepEqual(world.places.at(-1), { duration: 200, position: 90, playbackRate: 1 });
  assert.equal(world.mediaSession.playbackState, "playing");
  world.pause();
  assert.equal(world.mediaSession.playbackState, "paused");
});

test("the lock screen learns the length as soon as it is known", () => {
  const world = make({ engine: "audius" });
  world.media.duration = NaN;
  world.song.duration = 150;
  world.play();
  assert.equal(world.places.at(-1).duration, 150);
  world.media.duration = 187;
  world.time(0.5);
  assert.equal(world.places.at(-1).duration, 187);
});

test("the lock screen can move the song", () => {
  const world = make();
  world.play();
  world.buttons.get("seekto")({ seekTime: 42 });
  assert.deepEqual(world.sought, [42]);
  assert.equal(world.places.at(-1).position, 42);
});

test("the lock screen buttons belong to the player again after every tap", () => {
  const world = make();
  world.play();
  world.buttons.clear();
  world.buttons.set("seekforward", () => {});
  world.tap();
  world.pass(1000);
  assert.deepEqual([...world.buttons].filter(([, press]) => press).map(([name]) => name).sort(), ["nexttrack", "pause", "play", "previoustrack", "seekto"]);
});

test("a video keeps the sound to itself", () => {
  const world = make();
  world.tap();
  world.play();
  world.song.engine = "youtube";
  world.play();
  world.pass(1000);
  assert.equal(world.hush.paused, true);
});

test("outside Safari on a phone nothing changes", () => {
  const world = make({ safari: false });
  assert.deepEqual(world.sounds, []);
  assert.equal(world.buttons.size, 0);
});

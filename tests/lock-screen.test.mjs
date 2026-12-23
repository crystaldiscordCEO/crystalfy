import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const file = new URL("../app/js/lock-screen.js", import.meta.url);

const make = ({ safari = true, engine = "soundcloud" } = {}) => {
  const heard = new Map();
  const buttons = new Map();
  const world = { sounds: [], places: [], sought: [], now: 0, trusted: 0, order: 0, timers: [], tap: null };
  const song = { id: "1", engine };
  const media = { engine: engine === "audius" ? null : {}, paused: true, currentTime: 0, duration: 200, playbackRate: 1 };

  class Audio {
    constructor(src) {
      Object.assign(this, { src, loop: false, paused: true, readyState: 0, starts: 0, touched: 0, order: 0, duration: 10, currentTime: 0, error: null, on: {} });
      world.sounds.push(this);
    }
    addEventListener(name, fn) { this.on[name] = fn; }
    load() { Object.assign(this, { readyState: 4, error: null, paused: true, currentTime: 0 }); }
    fail() { Object.assign(this, { error: { code: 2 } }); this.on.error?.(); }
    async play() {
      this.starts++;
      if (!this.readyState || this.error) throw new Error("nothing to play");
      this.touch();
      this.paused = false;
    }
    pause() {
      this.touch();
      this.paused = true;
    }
    touch() { if (world.now < world.trusted) Object.assign(this, { touched: world.now, order: ++world.order }); }
    run(ms) {
      if (this.paused || this.error) return;
      this.currentTime += ms / 1000;
      if (this.currentTime >= this.duration) {
        this.currentTime = 0;
        if (!this.loop) {
          this.paused = true;
          world.trusted = world.now + 1000;
          this.on.ended?.();
          return;
        }
      }
      this.on.timeupdate?.();
    }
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
    Crystal, Audio,
    window: { Crystal },
    navigator: { mediaSession },
    document: { addEventListener: (name, fn) => { world.tap = () => { world.trusted = world.now + 1000; fn(); }; } },
    Date: { now: () => world.now },
    setTimeout: (fn, ms = 0) => world.timers.push({ fn, at: world.now + ms }),
    clearTimeout: id => { if (id) world.timers[id - 1].fn = () => {}; }
  }));

  const tell = (name, data) => heard.get(name)?.(data);
  return Object.assign(world, {
    media, song, buttons, mediaSession, hush: world.sounds[1],
    awake: () => world.sounds.some(x => !x.paused && !x.error),
    owner: () => world.sounds.filter(x => x.order).sort((a, b) => b.order - a.order)[0],
    play() { media.paused = false; tell("play"); },
    pause() { media.paused = true; tell("pause"); },
    end() { media.paused = true; tell("pause"); tell("ended"); },
    time(at) { media.currentTime = at; tell("time", at); },
    pass(ms) {
      for (let left = ms; left > 0; left -= 50) {
        world.now += Math.min(left, 50);
        world.timers.forEach(t => { if (t.at <= world.now) { t.fn(); t.fn = () => {}; } });
        this.sounds.forEach(x => x.run(Math.min(left, 50)));
      }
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
  world.pass(600);
  assert.equal(world.hush.paused, true);
});

test("the silent sound is a small file, because Safari stops a sound made in memory after one round", () => {
  const { hush } = make();
  assert.match(hush.src, /^assets\/[\w-]+\.mp3$/);
  const { size } = fs.statSync(new URL(`../app/${hush.src}`, import.meta.url));
  assert.ok(size > 10000 && size < 50000);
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

test("when a song starts without a tap, the silent sound becomes the newest one again", () => {
  const world = make();
  world.tap();
  world.play();
  world.pass(30000);
  world.end();
  const ended = world.now;
  world.pass(400);
  world.play();
  world.pass(1000);
  assert.ok(world.hush.touched > ended);
  assert.equal(world.hush.paused, false);
  assert.equal(world.hush.loop, true);
});

test("after a pause from the lock screen the card stays with the player", () => {
  const world = make();
  world.tap();
  world.play();
  world.pass(30000);
  world.pause();
  const paused = world.now;
  world.pass(1000);
  assert.ok(world.hush.touched > paused);
  assert.equal(world.hush.paused, true);
  assert.equal(world.hush.loop, true);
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

test("a silent sound that breaks at a change of songs is loaded again at once", () => {
  const world = make();
  world.tap();
  world.play();
  world.pass(30000);
  world.end();
  world.play();
  world.hush.fail();
  world.pass(1000);
  assert.equal(world.hush.error, null);
  assert.equal(world.hush.paused, false);
  assert.equal(world.hush.loop, true);
});

test("a silent sound that cannot be loaded waits for the next song", () => {
  const world = make();
  world.tap();
  world.play();
  world.pass(1000);
  const before = world.hush.starts;
  world.hush.fail();
  world.pass(30000);
  assert.equal(world.hush.starts, before);
  world.end();
  world.play();
  world.pass(1000);
  assert.equal(world.hush.error, null);
  assert.equal(world.hush.paused, false);
  assert.equal(world.hush.loop, true);
});

test("play on the lock screen answers for ten minutes after a pause", () => {
  const world = make();
  world.tap();
  world.play();
  world.pass(30000);
  world.pause();
  world.pass(1000);
  assert.equal(world.hush.paused, true);
  assert.equal(world.mediaSession.playbackState, "paused");
  world.pass(9 * 60000);
  assert.equal(world.awake(), true);
  world.play();
  world.pass(1000);
  assert.equal(world.hush.paused, false);
  world.pause();
  world.pass(11 * 60000);
  assert.equal(world.awake(), false);
});

test("the sound that keeps the player awake never takes the card", () => {
  const world = make();
  const mine = () => assert.equal(world.owner(), world.hush);
  world.tap();
  world.play();
  world.pass(1000);
  mine();
  world.pass(30000);
  world.end();
  world.pass(400);
  world.play();
  world.pass(1000);
  mine();
  world.pause();
  world.pass(1000);
  mine();
  world.tap();
  world.pass(1000);
  mine();
  world.play();
  world.pass(1000);
  mine();
});

test("nothing silent runs next to a YouTube song", () => {
  const world = make();
  world.tap();
  world.play();
  world.pass(1000);
  assert.equal(world.awake(), true);
  world.song.engine = "youtube";
  world.end();
  world.play();
  world.pass(1000);
  assert.equal(world.awake(), false);
});

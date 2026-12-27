import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const file = new URL("../app/js/lock-screen.js", import.meta.url);

const make = ({ platform = "ios", engine = "soundcloud", app = false } = {}) => {
  const heard = new Map();
  const buttons = new Map();
  const world = { sounds: [], places: [], sought: [], held: [], now: 0, trusted: 0, order: 0, timers: [], tap: null };
  const song = { id: "1", engine };
  const media = { engine: engine === "audius" ? null : {}, paused: true, currentTime: 0, duration: 200, playbackRate: 1 };

  class Audio {
    constructor(src) {
      Object.assign(this, { src, loop: false, paused: true, free: false, readyState: 0, starts: 0, touched: 0, order: 0, duration: 10, at: 0, turning: 0, seeks: 0, error: null, on: [] });
      world.sounds.push(this);
    }
    addEventListener(name, fn) { this.on.push({ name, fn }); }
    removeEventListener(name, fn) { this.on = this.on.filter(x => x.name !== name || x.fn !== fn); }
    tell(name) { this.on.filter(x => x.name === name).forEach(x => x.fn()); }
    get currentTime() { return this.at; }
    get seeking() { return this.seeks > 0; }
    set currentTime(at) { this.jump(at); }
    jump(at) {
      const turn = this.duration > 1 && this.at >= this.duration ? ++world.order : 0;
      if (this.duration < 1) this.duration = 10;
      this.turning = turn;
      this.at = Math.max(0, Math.min(at, this.duration));
      card.move(this.at);
      this.seeks++;
      world.timers.push({ fn: () => { this.seeks--; if (this.turning === turn) this.turning = 0; this.tell("seeked"); }, at: world.now + 50 });
    }
    load() {
      this.free ||= world.now < world.trusted;
      Object.assign(this, { readyState: 4, error: null, paused: true, at: 0, turning: 0, duration: 10 });
    }
    fail() { Object.assign(this, { error: { code: 2 } }); this.tell("error"); }
    lose() { Object.assign(this, { duration: 8e-6, at: 8e-6 }); }
    async play() {
      this.starts++;
      this.free ||= world.now < world.trusted;
      if (!this.free) throw new Error("not allowed");
      if (!this.readyState || this.error) throw new Error("nothing to play");
      this.touch();
      if (!this.paused) return;
      this.paused = false;
      card.turn("playing");
      this.tell("play");
      if (this.turning) this.lose();
      if (this.at >= this.duration && !this.loop) this.jump(0);
    }
    pause() {
      this.touch();
      if (this.paused) return;
      this.paused = true;
      card.turn("paused");
      this.tell("pause");
    }
    touch() { if (world.now < world.trusted) Object.assign(this, { touched: world.now, order: ++world.order }); }
    run(ms) {
      if (this.paused || this.error || this.at >= this.duration) return;
      this.at += ms / 1000;
      if (this.at >= this.duration) {
        card.move(this.duration);
        if (!this.loop) {
          this.paused = true;
          card.turn("paused");
          world.trusted = world.now + 1000;
          this.tell("ended");
          return;
        }
        card.turn("playing");
        this.jump(0);
      }
      this.tell("timeupdate");
    }
  }

  const card = {
    state: "none", place: null, since: 0,
    shows() {
      if (!this.place) return 0;
      const passed = this.state === "playing" ? (world.now - this.since) / 1000 * this.place.playbackRate : 0;
      return Math.max(0, Math.min(this.place.position + passed, this.place.duration));
    },
    move(position) { if (this.place) this.put({ ...this.place, position }); },
    put(place) { Object.assign(this, { place, since: world.now }); },
    turn(state) { this.move(this.shows()); this.state = state; }
  };
  const mediaSession = {
    get playbackState() { return card.state; },
    set playbackState(state) { card.turn(state); },
    setActionHandler: (name, fn) => buttons.set(name, fn),
    setPositionState: state => { card.put({ ...state }); world.places.push({ ...state }); }
  };
  const Crystal = {
    phone: { platform }, audio: media,
    events: { on: (name, fn) => heard.set(name, fn) },
    player: { playing: () => song, play() {}, pause() {}, next() {}, prev() {}, seek: at => { world.sought.push(at); media.currentTime = at; } }
  };
  const CrystalShell = { call: async (name, args) => world.held.push([name, args.playing]) };
  const every = (fn, ms) => world.timers.push({ fn: () => { fn(); every(fn, ms); }, at: world.now + ms });
  vm.runInContext(fs.readFileSync(file, "utf8"), vm.createContext({
    Crystal, Audio,
    window: app ? { Crystal, CrystalShell } : { Crystal },
    navigator: { mediaSession },
    document: { addEventListener: (name, fn) => { world.tap = () => { world.trusted = world.now + 1000; fn(); }; } },
    Date: { now: () => world.now },
    setTimeout: (fn, ms = 0) => world.timers.push({ fn, at: world.now + ms }),
    setInterval: every,
    clearTimeout: id => { if (id) world.timers[id - 1].fn = () => {}; }
  }));

  const tell = (name, data) => heard.get(name)?.(data);
  return Object.assign(world, {
    media, song, buttons, mediaSession, card, hush: world.sounds[1],
    awake: () => world.sounds.some(x => !x.paused && !x.error),
    owner: () => world.sounds.filter(x => x.order).sort((a, b) => b.order - a.order)[0],
    play() { media.paused = false; tell("play"); },
    pause() { media.paused = true; tell("pause"); },
    end() { media.paused = true; tell("pause"); tell("ended"); },
    time(at) { media.currentTime = at; tell("time", at); },
    pass(ms) {
      for (let left = ms; left > 0; left -= 50) {
        world.now += Math.min(left, 50);
        world.timers.forEach(t => { if (t.at <= world.now) { const { fn } = t; t.fn = () => {}; fn(); } });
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
  assert.match(hush.src, /^assets\/[\w-]+\.m4a$/);
  const { size } = fs.statSync(new URL(`../app/${hush.src}`, import.meta.url));
  assert.ok(size > 10000 && size < 50000);
});

test("the silent sound is longer than the wait after a pause", () => {
  const { hush } = make();
  const bytes = fs.readFileSync(new URL(`../app/${hush.src}`, import.meta.url));
  const head = bytes.indexOf("mvhd") + 4;
  const seconds = bytes.readUInt32BE(head + 16) / bytes.readUInt32BE(head + 12);
  const [, minutes] = fs.readFileSync(file, "utf8").match(/AWAKE = (\d+) \* 60000/);
  assert.ok(seconds > minutes * 60);
});

test("a song that starts long after the first tap gets its silent sound too", () => {
  const world = make();
  world.sounds.forEach(x => x.load());
  world.pass(5000);
  world.tap();
  world.pass(6000);
  world.play();
  world.pass(1000);
  assert.equal(world.hush.paused, false);
  world.pause();
  world.pass(9 * 60000);
  assert.equal(world.awake(), true);
});

test("a tap does not start the silent sounds over", () => {
  const world = make();
  world.tap();
  world.play();
  world.pass(4000);
  world.tap();
  world.pass(1000);
  assert.ok(world.hush.currentTime > 4);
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

test("on Android and on a computer nothing changes", () => {
  for (const platform of ["android", null]) {
    const world = make({ platform });
    assert.deepEqual(world.sounds, []);
    assert.equal(world.buttons.size, 0);
  }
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

const late = (world, seconds) => {
  let wrong = 0;
  for (let i = 0; i < seconds * 20; i++) {
    if (!world.media.paused) world.time(world.media.currentTime + .05);
    world.pass(50);
    if (Math.abs(world.card.shows() - world.media.currentTime) > 1) wrong++;
  }
  return wrong * 50;
};

test("the card shows the time of the song while the silent sounds start over", () => {
  const world = make();
  world.tap();
  world.play();
  late(world, 2);
  assert.ok(late(world, 60) <= 60 / 10 * 2 * 100);
  assert.equal(world.card.state, "playing");
});

test("the card stands still during a pause", () => {
  const world = make();
  world.tap();
  world.play();
  late(world, 34);
  world.pause();
  late(world, 2);
  assert.ok(late(world, 60) <= 60 / 10 * 100);
  assert.equal(world.card.state, "paused");
  assert.ok(Math.abs(world.card.shows() - 34) < 1);
});

test("the silent sound goes on from its start after a change of songs", () => {
  const world = make();
  world.tap();
  world.play();
  world.pass(1000);
  world.end();
  world.play();
  world.pass(4000);
  assert.ok(world.hush.currentTime > 3 && world.hush.currentTime < 4);
  world.pause();
  world.pass(1000);
  world.play();
  world.pass(4000);
  assert.ok(world.hush.currentTime > 3 && world.hush.currentTime < 5);
});

test("the silent sound does not start before it is back at its start, because Safari then loses its length", () => {
  const world = make();
  world.tap();
  world.play();
  world.pass(1000);
  world.end();
  world.play();
  world.play();
  world.tap();
  for (let i = 0; i < 60; i++) {
    world.pass(50);
    if (i % 7 === 0) world.play();
    assert.equal(world.hush.duration, 10);
  }
  world.pass(2000);
  assert.equal(world.hush.paused, false);
  assert.equal(world.hush.loop, true);
});

test("the card stops at a pause even when Safari has lost the length of the silent sound", () => {
  const world = make();
  world.tap();
  world.play();
  world.pass(30000);
  world.hush.lose();
  world.pause();
  world.pass(1000);
  assert.equal(world.hush.paused, true);
  assert.equal(world.card.state, "paused");
  world.play();
  world.pass(3000);
  assert.equal(world.hush.paused, false);
  assert.equal(world.hush.duration, 10);
});

test("the player stays awake after a pause even when Safari has lost the length of that sound", () => {
  const world = make();
  world.tap();
  world.play();
  world.pass(30000);
  const [awake] = world.sounds;
  awake.lose();
  world.pause();
  world.pass(5000);
  assert.equal(awake.paused, false);
  assert.equal(awake.duration, 10);
  assert.ok(awake.currentTime > 3);
});

test("only the way back to the start counts, not a move that began earlier", () => {
  const world = make();
  world.tap();
  world.play();
  world.pass(1000);
  world.end();
  world.play();
  world.pass(200);
  world.hush.tell("ended");
  world.hush.at = 10;
  world.hush.currentTime = 0;
  world.hush.tell("seeked");
  world.pass(3000);
  assert.equal(world.hush.duration, 10);
  assert.equal(world.hush.paused, false);
});

test("the iPhone app stays awake as long as its page does", () => {
  const world = make({ app: true });
  const last = () => world.held.at(-1);
  assert.deepEqual(world.held, [["playing", false]]);
  world.tap();
  world.play();
  world.pass(1000);
  assert.deepEqual(last(), ["playing", true]);
  world.pause();
  world.pass(9 * 60000);
  assert.deepEqual(last(), ["playing", true]);
  world.pass(2 * 60000);
  assert.deepEqual(last(), ["playing", false]);
  const calm = world.held.length;
  world.pass(60000);
  assert.equal(world.held.length, calm);
});

test("a phone call stops the sound of the app, so the page starts it again", () => {
  const world = make({ app: true });
  world.tap();
  world.play();
  world.pass(1000);
  const before = world.held.length;
  world.pass(6000);
  assert.ok(world.held.length > before);
  assert.deepEqual(world.held.at(-1), ["playing", true]);
});

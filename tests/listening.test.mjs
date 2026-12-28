import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(done => setImmediate(done)); };
const anything = () => new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => "" : key === "then" ? undefined : anything()), apply: () => anything() });

const world = (id, { api: more = {}, scope = {}, kept = {} } = {}) => {
  const ears = {};
  const saved = new Map(Object.entries(kept));
  const writes = [];
  const waits = new Map();
  const clock = { now: 1e12 };
  let plugin = null;
  let menu = [];
  let hook = null;
  let made = 0;
  const audio = { paused: false, volume: 1, currentTime: 0, duration: 200, pause() { this.paused = true; } };
  const button = { classList: { add() {}, remove() {} }, title: "" };
  const api = {
    audio,
    storage: { get: (k, d) => (saved.has(k) ? saved.get(k) : d), set: (k, v) => { writes.push(k); saved.set(k, structuredClone(v)); }, watch() {} },
    ui: { toast() {}, css() {}, refreshLyrics() {}, addPlayerButton: o => { button.press = o.onClick; return button; }, popover: (_, items) => { menu = items; } },
    on: (name, fn) => (ears[name] ||= []).push(fn),
    interval() {},
    onDispose() {},
    ...more
  };
  api.player = { setPauseHook: fn => { hook = fn; return () => {}; }, ...more.player };
  const Crystal = { plugin: p => { plugin = p; }, registry: {}, services: {}, artists: anything(), phone: { safari: false }, mixing: { nameOf: t => ({ title: t.title, performer: t.artist }) }, ...scope.Crystal };
  vm.runInContext(read(`app/plugins/${id}.js`), vm.createContext({
    console: { warn() {} }, URLSearchParams, AbortSignal, structuredClone,
    Date: { now: () => clock.now },
    setTimeout: (fn, ms) => { waits.set(++made, { fn, ms }); return made; },
    clearTimeout: key => waits.delete(key),
    ...scope,
    Crystal
  }));
  plugin.start(api);
  const emit = (name, ...args) => (ears[name] || []).forEach(fn => fn(...args));
  const ask = () => { let stopped = false; emit("beforeplay", { prevent: () => { stopped = true; } }); return stopped; };
  return { audio, button, saved, writes, waits, clock, emit, ask, Crystal, menu: () => { button.press(button); return menu; }, pause: () => hook(), ring: () => { const all = [...waits.values()]; waits.clear(); all.forEach(w => w.fn()); } };
};

const tillEnd = w => w.menu().find(x => x.label === "В конце трека").run();

test("the moon stops the music after the song and only once", () => {
  const w = world("sleep-timer");
  tillEnd(w);
  w.emit("ended");
  assert.equal(w.ask(), true);
  assert.equal(w.ask(), false);
});

test("the moon does not swallow the first press of the next morning", () => {
  const w = world("sleep-timer");
  tillEnd(w);
  w.emit("ended");
  w.clock.now += 8 * 3600000;
  assert.equal(w.ask(), false);
});

const soft = () => {
  const steps = [];
  const gain = { gain: { value: 1, setValueAtTime: v => steps.push(v), linearRampToValueAtTime: v => steps.push(v), cancelScheduledValues() {} }, context: { currentTime: 0 } };
  const w = world("soft-pause", { api: { audioGraph: { ready: fn => fn({ createGain: () => gain }), addFilter() {} } } });
  return { ...w, steps };
};

test("a pause fades and then stops", () => {
  const w = soft();
  w.pause();
  assert.equal(w.audio.paused, false);
  w.ring();
  assert.equal(w.audio.paused, true);
});

test("a new song chosen while the old one fades is not paused", () => {
  const w = soft();
  w.pause();
  w.ask();
  w.emit("nowplaying");
  w.ring();
  assert.equal(w.audio.paused, false);
  assert.equal(w.steps.at(-1), 1);
});

test("a second press while the song fades brings the sound back", () => {
  const w = soft();
  w.pause();
  w.pause();
  w.ring();
  assert.equal(w.audio.paused, false);
  assert.equal(w.steps.at(-1), 1);
});

const resume = (kept, count = 400, index = 10) => {
  const songs = Array.from({ length: count }, (_, i) => ({ id: "t" + i }));
  const at = { index };
  const restored = [];
  const empty = Boolean(kept);
  const w = world("resume", { kept, api: {
    player: { queue: () => ({ ids: empty ? [] : songs.map(t => t.id), index: at.index, source: "", mix: "", playlist: "" }), current: () => songs[at.index], restore: (...args) => restored.push(args), seek() {} },
    lib: { byId: id => songs.find(t => t.id === id), packTrack: t => ({ id: t.id }), makeTrack: t => t }
  } });
  return { ...w, at, restored };
};

test("a long queue is kept for the next start and is written only when it changes", () => {
  const w = resume();
  w.emit("trackchange", { id: "t10" });
  assert.equal(w.saved.get("last").queue.length, 205);
  for (let i = 0; i < 5; i++) {
    w.clock.now += 6000;
    w.audio.currentTime += 6;
    w.emit("time", w.audio.currentTime);
  }
  assert.equal(w.writes.filter(k => k === "last").length, 1);
  assert.equal(w.saved.get("spot").time, 30);
});

test("the next start continues from the last second, not from the last written queue", () => {
  const w = resume({ last: { id: "t1", time: 3, queue: [{ id: "t0" }, { id: "t1" }] }, spot: { id: "t1", time: 90 } });
  const [list, index, last] = w.restored[0];
  assert.equal(list.length, 2);
  assert.equal(index, 1);
  assert.equal(last.time, 90);
});

const words = answer => {
  const asked = [];
  const w = world("lyrics-online", {
    api: { lib: { trackKey: t => t.id, parseLrc: text => [{ t: 1, text }] }, player: { current: () => null } },
    scope: {
      Crystal: { mixing: { nameOf: t => { const [performer, title] = t.title.split(" - "); return title ? { performer, title } : { performer: t.artist, title: t.title }; } } },
      setTimeout: done => { done(); },
      fetch: async url => { asked.push(new URL(url).searchParams); return answer(new URL(url).searchParams, asked.length); }
    }
  });
  const song = more => ({ id: "s", title: "Song", artist: "Artist", lyrics: [], lyricsSource: "", ...more });
  return { asked, song, find: t => w.Crystal.registry.lyricsFinder(t) };
};
const found = { trackName: "Song", artistName: "Artist", syncedLyrics: "[00:01.00]words" };
const ok = body => ({ ok: true, status: 200, json: async () => body });

test("a break in the network does not leave the song without words forever", async () => {
  let up = false;
  const w = words(() => { if (!up) throw new Error("offline"); return ok([found]); });
  const first = w.song();
  await w.find(first);
  assert.equal(first.lyricsStatus, "none");
  up = true;
  const second = w.song();
  await w.find(second);
  assert.equal(second.lyricsStatus, "ok");
});

test("words are looked up by the real artist of an upload", async () => {
  const w = words(q => ok(q.get("artist_name") === "Artist" ? [found] : []));
  const t = w.song({ title: "Artist - Song", artist: "someone" });
  await w.find(t);
  assert.equal(t.lyricsStatus, "ok");
  assert.equal(w.asked[0].get("track_name"), "Song");
});

test("words of a slowed or sped up song move at its own speed", async () => {
  const list = [{ ...found, duration: 200 }, { ...found, duration: 201 }, { ...found, duration: 250 }];
  const at = async (title, duration) => {
    const w = words(q => ok(q.get("track_name") === "Song" ? list : []));
    const t = w.song({ title, duration });
    await w.find(t);
    assert.equal(t.lyricsStatus, "ok", title);
    return t.lyricsPlain ? "plain" : Math.round(t.lyrics[0].t * 100) / 100;
  };
  assert.equal(await at("Song (slowed + reverb)", 241.2), 1.2);
  assert.equal(await at("Song super slowed", 241.2), 1.2);
  assert.equal(await at("Song - sped up version", 160.8), 0.8);
  assert.equal(await at("Song (Slowed & Reverbed)", 241.2), 1.2);
  assert.equal(await at("Song slowed", 120), "plain");
  assert.equal(await at("Song", 241.2), 1);
  assert.equal(await at("Song sped up", 204), 1.01);
});

test("a song named after its speed keeps its name in the question", async () => {
  const w = words(() => ok([]));
  await w.find(w.song({ title: "Nightcore" }));
  assert.equal(w.asked[0].get("track_name"), "Nightcore");
});

test("a busy lyrics server is asked again a little later", async () => {
  const w = words((q, n) => (n === 1 ? { ok: false, status: 429, headers: new Map([["retry-after", "0.01"]]) } : ok([found])));
  const t = w.song();
  await w.find(t);
  assert.equal(t.lyricsStatus, "ok");
});

const server = answers => {
  const asked = [];
  const w = world("soundcloud", {
    api: {
      ui: anything(), addSearchProvider() {}, addUpgrader() {}, addEngine: () => () => {},
      lib: { netFetch: async () => { asked.push(1); const a = answers.shift() || "fail"; if (a === "fail") throw new Error("timeout"); return a; }, makeTrack: t => t, norm: s => s }
    },
    scope: { window: { CRYSTALFY_CONFIG: { supabaseUrl: "https://x", supabaseKey: "k" }, addEventListener() {}, removeEventListener() {} }, navigator: { onLine: true }, localStorage: { removeItem() {}, getItem: () => null }, document: anything(), indexedDB: { open: () => ({}) } }
  });
  return { ...w, asked };
};

test("one slow answer of the server is asked again, a dead server is left alone for a minute", async () => {
  const w = server([]);
  const go = async () => {
    const asking = w.Crystal.services.soundcloud.like("1").catch(() => {});
    await settle();
    w.ring();
    await asking;
  };
  await go();
  assert.equal(w.asked.length, 2);
  await go();
  assert.equal(w.asked.length, 4);
  await go();
  assert.equal(w.asked.length, 4);
  w.clock.now += 61000;
  await go();
  assert.ok(w.asked.length > 4);
});

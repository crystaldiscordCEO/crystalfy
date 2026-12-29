import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const node = () => ({ className: "", hidden: false, style: {}, dataset: {}, innerHTML: "", ears: {}, classList: { add() {}, toggle() {} }, addEventListener(name, fn) { this.ears[name] = fn; }, remove() {}, querySelector: () => null });

const world = (id, { songs = [], liked = songs } = {}) => {
  const ears = {};
  const saved = new Map();
  const toasts = [];
  const waits = new Map();
  const clock = { now: Date.UTC(2026, 11, 28, 6) };
  const line = { ids: [], index: 0, source: null };
  let plugin = null;
  let made = 0;
  let press = null;
  let menu = [];
  const emit = (name, ...args) => (ears[name] || []).forEach(fn => fn(...args));
  const byId = key => songs.find(t => t.id === key);
  const audio = { currentTime: 0, duration: 200, paused: false };
  const api = {
    audio,
    state: { tracks: songs, view: "library" },
    storage: { get: (k, d) => (saved.has(k) ? structuredClone(saved.get(k)) : d), set: (k, v) => saved.set(k, structuredClone(v)), watch() {} },
    ui: { esc: x => x, fmt: s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`, css() {}, $: () => null, element: node, toast: (text, _, action) => toasts.push({ text, action }), popover: (_, items) => { menu = items; }, addPlayerButton: o => { press = o.onClick; return node(); }, addCommand() {} },
    lib: { byId, trackKey: t => `${t.title}|${t.artist}`, tracksFor: () => [], playlists: () => [], searchIn: async () => [], makeTrack: t => t },
    player: {
      current: () => byId(line.ids[line.index]) || null,
      queue: () => ({ ...line, ids: [...line.ids] }),
      isLiked: t => liked.includes(t),
      playList: async (list, i, { source = null } = {}) => { Object.assign(line, { ids: list.map(t => t.id), index: i, source }); audio.currentTime = 0; audio.duration = list[i].duration; emit("trackchange", list[i]); },
      arrange: ids => { line.ids = [...line.ids.slice(0, line.index + 1), ...ids]; },
      enqueue: list => line.ids.push(...list.map(t => t.id)),
      seek: at => { audio.currentTime = at; }
    },
    on: (name, fn) => (ears[name] ||= []).push(fn),
    interval() {},
    onDispose() {}
  };
  const Crystal = { plugin: p => { plugin = p; }, services: {}, picks: { banned: () => false }, lang: { locale: "ru-RU" }, artists: { norm: s => s.toLowerCase(), lead: s => s } };
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [clock.now])); }
    static now() { return clock.now; }
  }
  vm.runInContext(read(`app/plugins/${id}.js`), vm.createContext({ Crystal, console, Date: Clock, document: { createElement: node }, setTimeout: fn => { waits.set(++made, fn); return made; }, clearTimeout: key => waits.delete(key) }));
  plugin.start(api);
  const ring = () => { const all = [...waits.values()]; waits.clear(); all.forEach(fn => fn()); };
  const live = seconds => { for (let i = 0; i < seconds * 4; i++) { clock.now += 250; audio.currentTime += .25; emit("time", audio.currentTime); } };
  const next = () => { line.index++; audio.currentTime = 0; audio.duration = api.player.current().duration; emit("trackchange", api.player.current()); };
  return { api, audio, clock, Crystal, emit, live, line, next, ring, saved, toasts, menu: () => { press(node()); return menu; } };
};

const shelf = (n, long = i => 130 + i * 37 % 170) => Array.from({ length: n }, (_, i) => ({ id: "t" + i, title: "Song " + i, artist: "Artist " + i % 9, duration: long(i), engine: "soundcloud", ref: "r" + i }));
const left = w => w.line.ids.slice(w.line.index + 1).reduce((sum, id) => sum + w.api.lib.byId(id).duration + 1, 0) + w.audio.duration - w.audio.currentTime;

test("the songs end when the time is over", async () => {
  for (const minutes of [5, 15, 30, 60, 90]) {
    const w = world("on-time", { songs: shelf(80) });
    await w.Crystal.services.onTime.begin(minutes * 60);
    assert.ok(Math.abs(left(w) - minutes * 60) <= 10, `${minutes} min: ${left(w)}`);
    assert.equal(new Set(w.line.ids).size, w.line.ids.length);
    assert.equal(w.line.source, "on-time");
  }
});

test("a skipped song and a pause do not move the end", async () => {
  const w = world("on-time", { songs: shelf(120) });
  await w.Crystal.services.onTime.begin(45 * 60);
  const end = w.clock.now + 45 * 60000;
  w.live(20);
  w.next();
  w.ring();
  assert.ok(Math.abs(w.clock.now + left(w) * 1000 - end) <= 11000, String(left(w)));
  w.live(30);
  w.clock.now += 6 * 60000;
  w.emit("play");
  w.ring();
  assert.ok(Math.abs(w.clock.now + left(w) * 1000 - end) <= 11000, String(left(w)));
  assert.equal(new Set(w.line.ids).size, w.line.ids.length);
});

test("a song that starts from its middle and a faster speed do not move the end", async () => {
  const w = world("on-time", { songs: shelf(120) });
  w.Crystal.services.edges = { length: t => t.duration - 30, end: () => 0 };
  await w.Crystal.services.onTime.begin(1800);
  const end = w.clock.now + 1800000;
  const ahead = () => w.line.ids.slice(w.line.index + 1).reduce((sum, id) => sum + w.api.lib.byId(id).duration - 29, 0);
  w.audio.currentTime = 30;
  w.line.ids.splice(w.line.index + 2, 1);
  w.ring();
  assert.ok(Math.abs(ahead() + w.audio.duration + 1 - w.audio.currentTime - (end - w.clock.now) / 1000) <= 10);
  w.audio.playbackRate = 1.25;
  w.emit("play");
  w.ring();
  assert.ok(Math.abs((ahead() + w.audio.duration + 1 - w.audio.currentTime) / 1.25 - (end - w.clock.now) / 1000) <= 10);
});

test("too few songs are told about and nothing starts", async () => {
  const w = world("on-time", { songs: shelf(3) });
  await w.Crystal.services.onTime.begin(3600);
  assert.equal(w.line.ids.length, 0);
  assert.match(w.toasts[0].text, /Не хватает песен/);
});

test("another list of songs is left alone", async () => {
  const w = world("on-time", { songs: shelf(80) });
  await w.Crystal.services.onTime.begin(1800);
  await w.api.player.playList(shelf(3), 0);
  w.ring();
  assert.equal(w.line.ids.length, 3);
});

const songs = shelf(4, () => 200);
const listen = async () => {
  const w = world("edges", { songs });
  await w.api.player.playList([songs[0], songs[1]], 0);
  return w;
};
const again = w => w.api.player.playList([songs[2], songs[3]], 0);

test("an intro skipped twice is offered to be skipped always", async () => {
  const w = await listen();
  for (let i = 0; i < 2; i++) {
    await again(w);
    w.live(4);
    w.api.player.seek(34 + i);
    w.live(8);
    assert.equal(w.toasts.length, i);
  }
  assert.equal(w.toasts[0].text, "Всегда начинать «Song 2» с 0:34?");
  w.toasts[0].action.run();
  await again(w);
  w.live(1);
  assert.ok(w.audio.currentTime >= 34);
  w.live(20);
  assert.equal(w.toasts.length, 2);
});

test("one skip, a skip in the middle and usual listening change nothing", async () => {
  const w = await listen();
  await again(w);
  w.live(3);
  w.api.player.seek(40);
  w.live(8);
  for (let i = 0; i < 2; i++) {
    await again(w);
    w.live(70);
    w.api.player.seek(120);
    w.live(8);
  }
  assert.equal(w.toasts.length, 0);
});

test("jumps the player makes by itself teach nothing and a saved start does not get in the way", async () => {
  const w = await listen();
  for (let i = 0; i < 3; i++) {
    await again(w);
    w.Crystal.services.edges.rest();
    w.live(4);
    w.api.player.seek(34);
    w.live(8);
    w.api.player.seek(150);
    w.live(12);
    w.next();
  }
  assert.equal(w.toasts.length, 0);
});

test("a song left twice at the same place ends there and the next one follows by itself", async () => {
  const w = await listen();
  for (let i = 0; i < 2; i++) {
    await again(w);
    w.live(2);
    w.api.player.seek(150);
    w.live(12);
    w.next();
  }
  assert.match(w.toasts.at(-1).text, /Всегда заканчивать «Song 2» на 2:42/);
  w.toasts.at(-1).action.run();
  await again(w);
  w.live(1);
  w.clock.now += 5000;
  w.api.player.seek(158);
  w.live(5);
  assert.ok(w.audio.currentTime > 199);
  assert.equal(w.Crystal.services.edges.length(songs[2]), 162);
});

test("a song can be set by hand and played in full again", async () => {
  const w = await listen();
  await again(w);
  w.live(30);
  w.menu()[0].run();
  assert.equal(w.Crystal.services.edges.length(songs[2]), 170);
  w.menu().at(-1).run();
  assert.equal(w.Crystal.services.edges.length(songs[2]), 200);
});

test("a guest of a room listens to what the room plays", async () => {
  const w = await listen();
  await again(w);
  w.live(30);
  w.menu()[0].run();
  w.Crystal.services.rooms = { guest: () => true };
  await again(w);
  w.live(1);
  assert.ok(w.audio.currentTime < 3);
});

const core = read("app/js/core.js");
const line = name => core.split("\n").find(x => x.startsWith(`const ${name} = `));
const sameTake = vm.runInNewContext(`${line("REWORK")}\n${line("USUAL")}\n${line("sameTake")}\nsameTake`);

test("a remix, a cover or a live take is not given for the song itself", () => {
  ["Dua Lipa - Levitating Feat. DaBaby (JEONGHYEON REMIX)", "Levitating ft. DaBaby (Lothief Edit)", "Song (piano cover)", "Song [Live]", "Song slowed + reverb", "Песня (кавер)", "7 rings orchestra"].forEach(x => assert.equal(sameTake(x, "Levitating"), false, x));
  ["Levitating (Official Video)", "Levitating (Radio Edit)", "Levitating feat. DaBaby", "Song (Original Mix)", "Liver", "Alive", "Undercover"].forEach(x => assert.equal(sameTake(x, "Levitating"), true, x));
  assert.equal(sameTake("Song (Remix)", "Song remix"), true);
});

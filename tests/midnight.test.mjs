import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const CODE = fs.readFileSync(new URL("../app/plugins/midnight.js", import.meta.url), "utf8");
const EVENING = new Date(2026, 11, 31, 23, 50, 0).getTime();
const MIDNIGHT = new Date(2027, 0, 1).getTime();
const flush = () => new Promise(done => setImmediate(done));

const world = ({ start = EVENING, off = 0, online = true, engine = true, lag = [50, 110], beat = [180, 420], saved = {}, guest = false } = {}) => {
  let time = 0;
  let made = 0;
  let seed = 7;
  let falls = 0;
  const chance = (a, b) => { seed = (seed * 16807) % 2147483647; return a + seed / 2147483647 * (b - a); };
  const timers = new Map();
  const setTimeout = (fn, ms = 0) => { timers.set(++made, { fn, at: time + Math.max(0, ms) }); return made; };
  const clearTimeout = id => timers.delete(id);
  const truth = () => start + time;
  const ears = {};
  const emit = (name, ...args) => (ears[name] || []).forEach(fn => fn(...args));
  const store = new Map(Object.entries(saved));
  const toasts = [];
  const songs = new Map();
  const line = { ids: [], index: 0, source: null };
  const sound = { base: 0, since: 0, playing: false, seen: 0, loud: 1, seeks: 0, rested: 0 };
  const real = () => (sound.playing && time > sound.since ? sound.base + (time - sound.since) / 1000 : sound.base);
  const node = () => ({ className: "", hidden: false, style: {}, dataset: {}, innerHTML: "", ears: {}, classList: { add() {}, toggle() {} }, addEventListener(name, fn) { this.ears[name] = fn; }, remove() {}, querySelector: () => null });
  const nodes = [];
  let card = null;
  const body = {
    get currentTime() { return engine ? sound.seen : real(); },
    set currentTime(to) {
      sound.seeks++;
      sound.seen = to;
      setTimeout(() => { Object.assign(sound, { base: to, since: time }); }, chance(...lag));
    },
    duration: 200,
    get paused() { return !sound.playing; }
  };
  if (engine) Object.defineProperty(body, "volume", { get: () => sound.loud, set: x => { sound.loud = x; } });
  else Object.defineProperty(body, "muted", { get: () => !sound.loud, set: x => { sound.loud = x ? 0 : 1; } });
  const report = () => {
    if (sound.playing && time > sound.since) { sound.seen = real(); emit("time", sound.seen); }
    setTimeout(report, chance(...beat));
  };
  setTimeout(report, 100);
  const audio = { get currentTime() { return body.currentTime; }, get duration() { return line.ids.length ? 200 : NaN; }, get paused() { return body.paused; }, el: body, engine: engine ? body : null, volume: 1, playbackRate: 1 };
  const player = {
    current: () => songs.get(line.ids[line.index]) || null,
    queue: () => ({ ...line, ids: [...line.ids] }),
    seek: to => { body.currentTime = to; },
    play: async () => { Object.assign(sound, { playing: true, since: time }); },
    playList: async (list, i) => {
      list.forEach(t => songs.set(t.id, t));
      Object.assign(line, { ids: list.map(t => t.id), index: i });
      Object.assign(sound, { playing: false, base: 0, seen: 0, loud: 1 });
      await new Promise(done => setTimeout(done, 700));
      if (falls-- > 0) { line.index++; emit("trackchange", player.current()); return; }
      emit("trackchange", list[i]);
      Object.assign(sound, { playing: true, since: time + chance(...lag) });
    }
  };
  let press = null;
  let menu = [];
  let plugin = null;
  const api = {
    audio, player,
    state: { view: "library" },
    storage: { get: (k, d) => (store.has(k) ? structuredClone(store.get(k)) : d), set: (k, v) => store.set(k, structuredClone(v)) },
    ui: { esc: x => x, fmt: s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`, css() {}, $: () => null, element: () => { const el = node(); nodes.push(el); return el; }, toast: (text, _, action) => toasts.push({ text, action }), popover: (_, items) => { menu = items; }, addPlayerButton: o => { press = o.onClick; return node(); }, addCommand() {} },
    lib: { byId: id => songs.get(id) || null, makeTrack: t => t, packTrack: t => ({ ...t }) },
    on: (name, fn) => (ears[name] ||= []).push(fn),
    timeout: setTimeout,
    onDispose() {}
  };
  const Crystal = { plugin: p => { plugin = p; }, lang: { locale: "ru-RU" }, services: { rooms: { guest: () => guest }, edges: { rest: () => { sound.rested++; } } } };
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [truth() + off])); }
    static now() { return truth() + off; }
  }
  const fetch = async () => {
    await new Promise(done => setTimeout(done, chance(8, 30)));
    if (!online) throw new Error("offline");
    const ts = Math.floor(truth() / 1000);
    await new Promise(done => setTimeout(done, chance(8, 30)));
    return { text: async () => `fl=1\nts=${ts}.000\ncolo=WAW` };
  };
  const window = { CRYSTALFY_CONFIG: { supabaseUrl: "https://a.b" } };
  vm.runInContext(CODE, vm.createContext({ Crystal, window, fetch, AbortSignal, navigator: {}, document: { createElement: () => (card = node()), hidden: false }, console: { warn() {}, error: console.error }, Date: Clock, performance: { now: () => time }, setTimeout, clearTimeout }));
  plugin.start(api);

  const until = async (end, watch = () => {}) => {
    for (;;) {
      await flush();
      const [id, next] = [...timers].reduce((best, x) => (!best || x[1].at < best[1].at ? x : best), null) || [];
      if (!next || start + next.at > end) break;
      timers.delete(id);
      time = Math.max(time, next.at);
      next.fn();
      watch();
    }
    time = Math.max(time, end - start);
    await flush();
  };
  const M = Crystal.services.midnight;
  const song = (id, more) => ({ id, title: `Song ${id}`, artist: "A", duration: 200, ...more });
  const play = async (...list) => { player.playList(list, 0); await until(truth() + 2500); };
  return { M, api, card, emit, fail: times => { falls = times; }, line, menu: () => { menu = []; press(node()); return menu; }, play, player, real, screen: nodes[0], song, sound, store, toasts, truth, until };
};

const miss = (w, at) => Math.abs(w.real() - at);

test("the drop of a song hits at midnight", async () => {
  const w = world();
  await w.play(w.song("other"), w.song("next"));
  w.M.set(w.song("a"), 70);
  await w.until(MIDNIGHT - 90000);
  assert.equal(w.player.current().id, "other");
  await w.until(MIDNIGHT - 300);
  assert.match(w.screen.innerHTML, />1</);
  await w.until(MIDNIGHT);
  assert.equal(w.player.current().id, "a");
  assert.ok(miss(w, 70) < .1, miss(w, 70));
  assert.equal(w.sound.loud, 1);
  assert.equal(w.line.ids.join(), "a,next");
  await w.until(MIDNIGHT + 500);
  assert.match(w.screen.innerHTML, /С Новым 2027 годом!/);
  assert.equal(w.M.plan(), null);
  assert.equal(w.store.get("plan"), null);
  await w.until(MIDNIGHT + 12000);
  assert.equal(w.screen.innerHTML, "");
});

test("it is just as exact with a slow player, with a plain file and with a song that starts late", async () => {
  for (const [name, options, at, before] of [["slow", { lag: [200, 600], beat: [250, 500] }, 60, 90], ["file", { engine: false, lag: [5, 40] }, 60, 90], ["in the middle", {}, 120, 25], ["a drop at once", {}, 0, 60]]) {
    const w = world(options);
    await w.play(w.song("other"));
    await w.until(MIDNIGHT - before * 1000);
    w.M.set(w.song("a"), at);
    await w.until(MIDNIGHT + 500);
    assert.ok(miss(w, at + .5) < (options.lag?.[1] > 500 ? .25 : .11), `${name} ${miss(w, at + .5)}`);
    assert.equal(w.sound.loud, 1, name);
  }
});

test("a wrong clock of the computer does not move the drop", async () => {
  for (const off of [-8300, 4700, 95000]) {
    const w = world({ off });
    await w.play(w.song("a"));
    w.M.set(w.song("a"), 40);
    await w.until(MIDNIGHT);
    assert.ok(miss(w, 40) < .13, `${off} ${miss(w, 40)}`);
  }
});

test("without the internet the clock of the computer is used", async () => {
  const w = world({ online: false });
  await w.play(w.song("a"));
  w.M.set(w.song("a"), 40);
  await w.until(MIDNIGHT);
  assert.equal(w.M.clock.sure, false);
  assert.ok(miss(w, 40) < .1);
});

test("the song is prepared in silence and is heard only from its start", async () => {
  const w = world();
  await w.play(w.song("other"));
  w.M.set(w.song("a"), 30);
  await w.until(MIDNIGHT - 45000);
  const heard = [];
  await w.until(MIDNIGHT - 1000, () => { if (w.player.current().id === "a" && w.sound.playing && w.sound.loud) heard.push([(MIDNIGHT - w.truth()) / 1000, w.real()]); });
  assert.ok(heard[0][0] < 30 && heard[0][0] > 29, heard[0]);
  assert.ok(heard.every(([left, at]) => Math.abs(30 - left - at) < .35));
});

test("another song chosen before the drop takes it off", async () => {
  const w = world();
  await w.play(w.song("other"));
  w.M.set(w.song("a"), 60);
  await w.until(MIDNIGHT - 30000);
  await w.play(w.song("b"));
  await w.until(MIDNIGHT + 2000);
  assert.equal(w.player.current().id, "b");
  assert.equal(w.M.plan(), null);
  assert.match(w.toasts.at(-1).text, /Дроп отменен/);
  assert.equal(w.screen.innerHTML, "");
  assert.equal(w.sound.loud, 1);
});

test("a song that did not open is tried once more", async () => {
  const w = world();
  await w.play(w.song("other"), w.song("next"));
  w.fail(1);
  w.M.set(w.song("a"), 60);
  await w.until(MIDNIGHT);
  assert.equal(w.player.current().id, "a");
  assert.ok(miss(w, 60) < .1);
});

test("a trial shows the drop right away and keeps the plan", async () => {
  const w = world();
  await w.play(w.song("a"));
  w.M.set(w.song("a"), 70);
  const began = w.truth();
  w.M.rehearse();
  let at = null;
  await w.until(began + 25000, () => { if (at === null && w.M.run()?.stage === "done") at = w.real() - (w.truth() - EVENING - w.M.run().goal) / 1000; });
  assert.ok(Math.abs(at - 70) < .1, at);
  assert.match(w.screen.innerHTML, /Дроп прозвучал/);
  assert.equal(w.M.plan().at, 70);
  assert.equal(w.M.plan().goal, MIDNIGHT);
});

test("the answers after a trial move the place, each turn back is a half of the step", async () => {
  const w = world();
  await w.play(w.song("a"));
  w.M.set(w.song("a"), 70);
  const answer = async name => {
    await w.until(w.truth() + 25000);
    w.screen.ears.click({ target: { closest: () => ({ dataset: { midnight: name } }) } });
    return Math.round(w.M.plan().at * 100) / 100;
  };
  w.M.rehearse();
  assert.equal(await answer("late"), 70.2);
  assert.equal(await answer("late"), 70.4);
  assert.equal(await answer("early"), 70.3);
  assert.equal(await answer("fine"), 70.3);
  assert.equal(w.M.run(), null);
});

test("the plan comes back after a restart, an old one is forgotten", async () => {
  const track = { id: "a", title: "Song a", duration: 200 };
  const w = world({ saved: { plan: { track, at: 50, goal: MIDNIGHT } } });
  await w.until(MIDNIGHT);
  assert.equal(w.player.current().id, "a");
  assert.ok(miss(w, 50) < .1);
  const late = world({ start: MIDNIGHT + 60000, saved: { plan: { track, at: 50, goal: MIDNIGHT } } });
  await late.until(MIDNIGHT + 90000);
  assert.equal(late.M.plan(), null);
  assert.equal(late.player.current(), null);
});

test("the button takes the place that sounds now and refuses what can not be started", async () => {
  const w = world();
  assert.equal(w.menu().length, 0);
  assert.match(w.toasts.at(-1).text, /Сначала включи песню/);
  await w.play(w.song("a", { preview: true }));
  assert.equal(w.menu().length, 0);
  assert.match(w.toasts.at(-1).text, /отрывок/);
  await w.play(w.song("b"));
  await w.until(w.truth() + 40000);
  const heard = w.real();
  w.menu()[0].run();
  assert.equal(w.M.plan().track.id, "b");
  assert.ok(heard - w.M.plan().at > 0 && heard - w.M.plan().at < .8);
  assert.equal(w.M.plan().goal, MIDNIGHT);
  assert.equal(w.menu().map(x => x.label).join(), "Проверить сейчас,Дроп теперь здесь,Отменить");
  w.menu().at(-1).run();
  assert.equal(w.M.plan(), null);
  const room = world({ guest: true });
  await room.play(room.song("a"));
  assert.equal(room.menu().length, 0);
  assert.match(room.toasts.at(-1).text, /хозяин/);
});

test("in the last days of December the drop is for New Year, tonight is one press away", async () => {
  const w = world({ start: new Date(2026, 11, 29, 19, 0).getTime() });
  await w.play(w.song("a"));
  w.M.set(w.song("a"), 70);
  assert.equal(w.M.plan().goal, MIDNIGHT);
  assert.match(w.toasts.at(-1).text, /в 00:00, 1 января$/);
  const press = name => w.card.ears.click({ target: { closest: () => ({ dataset: { midnight: name } }) } });
  press("tonight");
  assert.equal(w.M.plan().goal, new Date(2026, 11, 30).getTime());
  assert.match(w.toasts.at(-1).text, /в 00:00$/);
  press("party");
  assert.equal(w.M.plan().goal, MIDNIGHT);
  const summer = world({ start: new Date(2026, 5, 10, 19, 0).getTime() });
  await summer.play(summer.song("a"));
  summer.M.set(summer.song("a"), 70);
  assert.equal(summer.M.plan().goal, new Date(2026, 5, 11).getTime());
});

test("the starts and jumps of a trial do not teach the player where songs begin", async () => {
  const w = world();
  await w.play(w.song("a"));
  w.M.set(w.song("a"), 70);
  assert.equal(w.sound.rested, 0);
  w.M.rehearse();
  await w.until(w.truth() + 15000);
  assert.ok(w.sound.rested > 5);
});

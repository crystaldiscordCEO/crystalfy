import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const LINK = "https://music.yandex.ru/users/luna/playlists/3";
const plain = x => JSON.parse(JSON.stringify(x));

const world = ({ songs = ["1", "2", "3", "4"], count } = {}) => {
  const saved = {};
  const toasts = [];
  const pages = [];
  const on = {};
  const answer = { songs, count };
  let paste = null;
  let plugin = null;
  const registry = { playlists: new Map() };
  const lang = { say: x => x };
  const queue = { ids: [], index: -1, playlist: null };
  const Crystal = {
    services: {}, registry, lang, state: { eco: false },
    plugin: p => { plugin = p; },
    events: { on() {} },
    player: { queue: () => queue, relay() {} },
    ui: { countSongs: String, toast: (text, icon, action) => { toasts.push({ text, action }); return { open: true, say() {} }; } }
  };
  const document = { addEventListener: (name, fn) => { paste = fn; }, removeEventListener() {}, querySelectorAll: () => [] };
  const later = (fn, ms) => { on.later = fn; return ms; };
  const box = { Crystal, document, matchMedia: () => ({ matches: true }), URL, setTimeout: later, clearTimeout() {}, console };
  vm.createContext(box);
  vm.runInContext(read("app/js/drop.js"), box);
  vm.runInContext(read("app/plugins/playlist-import.js"), box);
  const makeTrack = t => ({ cover: {}, ...t });
  const api = {
    ui: {
      esc: String, css() {}, render() {}, toast: Crystal.ui.toast,
      navigate: (...to) => pages.push(to.join(":")),
      addPage() {}, addCommand() {},
      addPlaylist: entry => registry.playlists.set(entry.id, entry)
    },
    lib: {
      makeTrack,
      packTrack: ({ cover, importId, ...t }) => t,
      trackKey: t => `${t.artist} ${t.title}`,
      reuse: (list, old) => { const known = new Map(old.map(t => [t.id, t])); return list.map(t => known.has(t.id) ? Object.assign(known.get(t.id), t) : makeTrack(t)); },
      netFetch: async () => ({
        ok: true, status: 200,
        json: async () => ({ result: { title: "Дорога", kind: 3, owner: { uid: 7 }, trackCount: answer.count || answer.songs.length, tracks: answer.songs.map(id => ({ id, track: { id, title: `Песня ${id}`, artists: [{ name: "Луна" }] } })) } })
      })
    },
    storage: { get: (key, other) => plain(saved[key] ?? other), set: (key, value) => { saved[key] = plain(value); return true; }, watch: (key, fn) => { on.watch = fn; } },
    on: (name, fn) => { on[name] = fn; },
    onDispose() {}
  };
  plugin.start(api);
  const flush = () => on.flush();
  const list = () => [...registry.playlists.values()][0];
  return {
    toasts, pages, answer, flush, list,
    bring: async () => {
      paste({ target: {}, clipboardData: { getData: () => LINK } });
      await new Promise(done => setTimeout(done, 20));
    },
    names: () => plain(list().tracks().map(t => t.title.replace("Песня ", ""))),
    drop: title => { const songs = list().tracks(); const at = songs.findIndex(t => t.title === `Песня ${title}`); return list().remove(songs[at], at); },
    watch: next => on.watch(next),
    kept: () => { flush(); return saved.playlists[0]; }
  };
};

test("a song leaves an imported playlist and comes back", async () => {
  const w = world();
  await w.bring();
  assert.deepEqual(w.names(), ["1", "2", "3", "4"]);
  const back = w.drop("2");
  assert.deepEqual(w.names(), ["1", "3", "4"]);
  assert.deepEqual(w.kept().tracks.map(t => t.title), ["Песня 1", "Песня 3", "Песня 4"]);
  back();
  assert.deepEqual(w.names(), ["1", "2", "3", "4"]);
  assert.equal(w.kept().tracks.length, 4);
});

test("the same link brings new songs, not the removed ones", async () => {
  const w = world();
  await w.bring();
  w.drop("2");
  w.answer.songs = ["1", "2", "3", "4", "5"];
  await w.bring();
  assert.deepEqual(w.names(), ["1", "3", "4", "5"]);
  assert.equal(w.toasts.at(-1).text, "Обновлено: «Дорога», треков: 4");
  assert.equal(w.toasts.at(-1).action.label, "Вернуть убранные: 1");
  assert.equal(w.pages.at(-1), `playlist:${w.list().id}`);
});

test("one press brings the removed songs back, and they stay", async () => {
  const w = world();
  await w.bring();
  w.drop("2");
  w.drop("4");
  await w.bring();
  assert.deepEqual(w.names(), ["1", "3"]);
  w.toasts.at(-1).action.run();
  assert.deepEqual(w.names(), ["1", "2", "3", "4"]);
  assert.equal(w.toasts.at(-1).action, null);
  await w.bring();
  assert.deepEqual(w.names(), ["1", "2", "3", "4"]);
});

test("a song that was returned at once is not forgotten by the next link", async () => {
  const w = world();
  await w.bring();
  w.drop("2")();
  await w.bring();
  assert.deepEqual(w.names(), ["1", "2", "3", "4"]);
  assert.equal(w.toasts.at(-1).action, null);
});

test("an emptied playlist comes back whole", async () => {
  const w = world({ songs: ["1", "2"] });
  await w.bring();
  w.drop("1");
  w.drop("2");
  assert.deepEqual(w.names(), []);
  await w.bring();
  assert.deepEqual(w.names(), ["1", "2"]);
});

test("a playlist that the service shows only in part is still told about, a shortened one is not", async () => {
  const whole = world();
  await whole.bring();
  whole.drop("1");
  await whole.bring();
  assert.match(whole.pages.at(-1), /^playlist:/);
  const part = world({ count: 9 });
  await part.bring();
  part.drop("1");
  await part.bring();
  assert.equal(part.pages.at(-1), "page:import");
});

test("songs that the service no longer shows stay even after many were removed", async () => {
  const w = world({ songs: ["1", "2", "3", "4", "5", "6"] });
  await w.bring();
  ["1", "2", "6"].forEach(w.drop);
  Object.assign(w.answer, { songs: ["1", "2", "3", "4"], count: 6 });
  await w.bring();
  assert.deepEqual(w.names(), ["3", "4", "5"]);
  assert.equal(w.toasts.at(-1).action.label, "Вернуть убранные: 2");
  assert.match(w.pages.at(-1), /^playlist:/);
});

test("the way back does not touch other removed songs when the list came from another computer", async () => {
  const w = world();
  await w.bring();
  const back = w.drop("2");
  const other = w.kept();
  w.watch([{ ...other, gone: ["https://music.yandex.ru/track/4"], tracks: other.tracks.slice(0, 2) }]);
  back();
  assert.deepEqual(w.kept().gone, ["https://music.yandex.ru/track/4"]);
  assert.deepEqual(w.names(), ["1", "2", "3"]);
});

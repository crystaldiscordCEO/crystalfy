import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const LINK = "https://music.yandex.ru/users/luna/playlists/3";
const plain = x => JSON.parse(JSON.stringify(x));

const world = ({ songs = ["1", "2", "3", "4"], count, catalog } = {}) => {
  const saved = {};
  const toasts = [];
  const pages = [];
  const on = {};
  const answer = { songs, count };
  let paste = null, importPage = null;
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
  vm.runInContext(read("app/plugins/yandex.js"), box);
  const ym=plugin;
  ym.start({ui:{css(){}},addSearchProvider(){},onDispose(){},lib:{netFetch:async()=>typeof catalog==="number"?{ok:false,status:catalog}:{ok:true,status:200,json:async()=>({result:catalog})}}});
  vm.runInContext(read("app/plugins/playlist-import.js"), box);
  const makeTrack = t => ({ cover: {}, ...t });
  const api = {
    ui: {
      esc: String, css() {}, render() {}, toast: Crystal.ui.toast,
      navigate: (...to) => pages.push(to.join(":")),
      addPage(page) { importPage=page; }, addCommand() {},
      addPlaylist: entry => registry.playlists.set(entry.id, entry)
    },
    lib: {
      makeTrack,
      packTrack: ({ cover, importId, ...t }) => t,
      trackKey: t => `${t.artist} ${t.title}`,
      reuse: (list, old) => { const known = new Map(old.map(t => [t.id, t])); return list.map(t => known.has(t.id) ? Object.assign(known.get(t.id), t) : makeTrack(t)); },
      netFetch: async () => { throw Error("No remote catalog requests during local import"); }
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
    paste: async text => {
      const el=()=>({value:"",style:{},scrollHeight:52,classList:{toggle(){}},firstElementChild:{style:{}},addEventListener(){},focus(){},querySelector:()=>({})});
      const opts=new Map([["textarea",el()],["[data-go]",el()],["[data-name]",el()],[".imp-note",el()]]);
      importPage.render({querySelector(q){if(!opts.has(q))opts.set(q,el());return opts.get(q);}});
      opts.get("textarea").value=text;
      opts.get("textarea").oninput();
      await opts.get("[data-go]").onclick();
      return opts.get(".imp-note").textContent;
    },
    bring: async () => {
      const el=()=>({value:"",style:{},hidden:false,classList:{toggle(){}},firstElementChild:{style:{}},focus(){},scrollHeight:0,querySelector(){return {href:""};}});
      const area=el(),go=el(),name=el(),opts=new Map([["textarea",area],["[data-go]",go],["[data-name]",name]]);
      const view={querySelector(q){if(!opts.has(q))opts.set(q,el());return opts.get(q);}};
      importPage.render(view);
      area.value=[LINK,...answer.songs.map(id=>`Луна - Песня ${id} | https://music.yandex.ru/track/${id}`)].join("\n");
      name.value="Дорога";
      area.oninput(); await go.onclick();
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

test("a copied list is not presented as a count from the unavailable catalog", async () => {
  const w = world({count:9});
  await w.bring();
  assert.equal(w.kept().total,4);
  assert.match(w.pages.at(-1), /^playlist:/);
  assert(w.kept().tracks.every(t=>t.link.startsWith("https://music.yandex.ru/track/")&&!t.needsMatch));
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

const LIKED = "https://music.yandex.ru/playlists/lk.21e65c0f-163b-4c6a-b208-cab40b12d944?utm_source=desktop&utm_medium=copy_link";
const song = id => ({ id, title: `Песня ${id}`, artists: [{ name: "Луна" }], albums: [{ id: 7 }] });

test("a link to liked songs in Yandex Music brings the songs themselves", async () => {
  const w = world({ catalog: { title: "Мне нравится", trackCount: 2, tracks: [{ id: 1, track: song(1) }, { id: 2, track: song(2) }] } });
  await w.paste(LIKED);
  assert.deepEqual(w.names(), ["1", "2"]);
  const kept = w.kept();
  assert.equal(kept.name, "Мне нравится");
  assert.equal(kept.source, "yandex");
  assert(kept.tracks.every(t => t.needsMatch && t.link.startsWith("https://music.yandex.ru/album/7/track/")));
  w.drop("1");
  await w.paste(LIKED);
  assert.deepEqual(w.names(), ["2"]);
  assert.equal(w.toasts.at(-1).action.label, "Вернуть убранные: 1");
});

test("a closed country gets a reason instead of an empty playlist", async () => {
  const w = world({ catalog: 451 });
  assert.match(await w.paste(LIKED), /закрыта в твоей стране/);
  assert.equal(w.list(), undefined);
});

test("songs copied under the link do not need the catalog", async () => {
  const w = world({ catalog: 451 });
  await w.paste(`${LIKED}\nЛуна - Песня 1 | https://music.yandex.ru/album/7/track/1`);
  assert.deepEqual(w.names(), ["1"]);
});

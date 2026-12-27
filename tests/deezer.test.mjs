import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../app/${path}`, import.meta.url), "utf8");
const plain = v => JSON.parse(JSON.stringify(v));

const world = answer => {
  const asked = [];
  let plugin = null;
  const window = {};
  const Crystal = {
    lib: { untwin: s => s }, store: { get: (k, d) => d, set() {} }, lang: { own: x => x }, services: {},
    explore: { plural: (n, one, few, many) => `${n} ${many}` },
    plugin: p => { plugin = p; }
  };
  const document = {
    createElement: () => ({ remove() {} }),
    head: {
      appendChild: script => {
        const url = new URL(script.src);
        const path = url.pathname.slice(1);
        asked.push(path);
        const data = answer(path);
        queueMicrotask(() => (data ? window[url.searchParams.get("callback")](data) : script.onerror()));
      }
    }
  };
  const box = vm.createContext({ Crystal, window, document, URL, clearTimeout() {}, setTimeout: (fn, ms) => (ms > 5000 ? 0 : setTimeout(fn, 0)) });
  vm.runInContext(read("js/artists.js"), box);
  vm.runInContext(read("plugins/deezer.js"), box);
  plugin.start({ onDispose() {}, addSearchProvider() {}, addUpgrader() {}, lib: {} });
  return { asked, catalog: Crystal.services.catalog };
};
const people = list => path => (path === "search/artist" ? { data: list.map((a, i) => ({ id: i + 1, picture_big: "p", ...a })) } : null);

test("the same name wins over a more famous stranger", async () => {
  const { catalog } = world(people([{ name: "Pharaohs Club", nb_fan: 900000 }, { name: "PHARAOH", nb_fan: 5000 }]));
  assert.equal((await catalog.artist("Pharaoh")).title, "PHARAOH");
});

test("of two namesakes the more loved one is taken", async () => {
  const { catalog } = world(people([{ name: "Луна", nb_fan: 3 }, { name: "Луна", nb_fan: 7000 }]));
  assert.equal((await catalog.artist("Луна")).fans, 7000);
});

test("another alphabet and a full name are the same artist", async () => {
  assert.equal((await world(people([{ name: "Miyagi", nb_fan: 10 }])).catalog.artist("Мияги")).title, "Miyagi");
  assert.equal((await world(people([{ name: "Frédéric Chopin", nb_fan: 981497 }])).catalog.artist("Chopin")).title, "Frédéric Chopin");
});

test("a channel name does not turn into a stranger", async () => {
  const { catalog } = world(people([{ name: "Канал", nb_fan: 50000 }, { name: "Marie Kanal", nb_fan: 40 }]));
  assert.equal(await catalog.artist("Мой Канал"), null);
  assert.deepEqual(plain(await catalog.albumsBy("Мой Канал")), []);
});

test("an artist and their albums are asked once", async () => {
  const { catalog, asked } = world(path => people([{ name: "Drake", nb_fan: 9 }])(path) || { data: [{ id: 5, title: "Views", release_date: "2016-04-29", record_type: "album", fans: 70, cover_big: "c" }] });
  const [views] = await catalog.albumsBy("Drake");
  await Promise.all([catalog.albumsBy("Drake"), catalog.artist("Drake")]);
  assert.deepEqual([views.title, views.artist, views.date, views.fans], ["Views", "Drake", "2016-04-29", 70]);
  assert.equal(asked.length, 2);
});

test("a lost answer is asked again", async () => {
  let lost = true;
  const { catalog } = world(path => (lost ? null : people([{ name: "Drake", nb_fan: 9 }])(path)));
  await assert.rejects(catalog.artist("Drake"));
  lost = false;
  assert.equal((await catalog.artist("Drake")).title, "Drake");
});

test("popular playlists go by their fans, without tiny and endless ones", async () => {
  const info = { 1: [40, 10], 2: [40, 900], 3: [5, 99999], 4: [2000, 99999], 5: [50, 300] };
  const { catalog } = world(path => {
    const id = path.match(/^playlist\/(\d)$/)?.[1];
    if (id) return { id: +id, title: `P${id}`, nb_tracks: info[id][0], fans: info[id][1], picture_big: "x" };
    if (/playlists$/.test(path)) return { data: Object.keys(info).map(x => ({ id: +x })) };
    return people([{ name: "Drake", nb_fan: 9 }])(path);
  });
  assert.deepEqual(plain((await catalog.listsWith(["Drake"])).map(p => [p.title, p.sub])), [["P2", "900 поклонников"], ["P5", "300 поклонников"], ["P1", "10 поклонников"]]);
});

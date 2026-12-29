import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const API = "https://api.music.yandex.net/";
const LIKED = "https://music.yandex.ru/playlists/lk.21e65c0f-163b-4c6a-b208-cab40b12d944?utm_source=desktop&utm_medium=copy_link";
const plain = x => JSON.parse(JSON.stringify(x));
const song = (id, more = {}) => ({
  id, title: `Песня ${id}`, artists: [{ name: "Луна" }, { name: "Гость" }], durationMs: 181500,
  albums: [{ id: 70 + Number(id), title: "Альбом", genre: "pop" }], coverUri: `avatars.yandex.net/get-music-content/1/${id}/%%`, ...more
});

const world = answers => {
  const asked = [];
  const deezer = { id: "dz_5", title: "Из каталога" };
  let provider = null;
  const Crystal = {
    services: { similar: { tracks: async artist => [{ id: "dz_9", artist }] } },
    registry: { search: new Map([["deezer", { page: async (q, n) => [{ ...deezer, id: `dz_${n}` }] }]]) },
    plugin: def => def.start({
      ui: { css() {} }, onDispose() {}, addSearchProvider: p => { provider = p; },
      lib: {
        searchIn: async id => (id === "deezer" ? [deezer] : []),
        netFetch: async (url, opts = {}) => {
          assert.ok(url.startsWith(API));
          const path = decodeURIComponent(url.slice(API.length));
          asked.push(opts.body ? `${path} ${decodeURIComponent(opts.body)}` : path);
          const answer = answers(path, opts);
          if (answer instanceof Error) throw answer;
          return typeof answer === "number" ? { ok: false, status: answer } : { ok: true, status: 200, json: async () => ({ result: answer }) };
        }
      }
    })
  };
  vm.runInNewContext(read("app/plugins/yandex.js"), { Crystal, URL, console: { warn() {} } });
  return { asked, provider, yandex: Crystal.services.yandex, parse: Crystal.services.yandexPlayback.parse };
};

test("songs from Yandex come as a list and look for the full version elsewhere", async () => {
  const w = world(() => ({ results: [{ type: "track", track: song("1") }, { type: "track", track: song("2", { version: "Remix" }) }, { type: "wave", wave: {} }] }));
  const list = plain(await w.provider.search("луна & солнце"));
  assert.deepEqual(w.asked, ["search/instant/mixed?type=track&page=0&pageSize=36&nocorrect=false&withBestResults=false&text=луна & солнце"]);
  assert.deepEqual(list.map(t => t.title), ["Песня 1", "Песня 2 (Remix)"]);
  assert.deepEqual(list[0], {
    id: "ya_1", title: "Песня 1", artist: "Луна, Гость", album: "Альбом", art: "https://avatars.yandex.net/get-music-content/1/1/400x400",
    duration: 181.5, genre: "pop", link: "https://music.yandex.ru/album/71/track/1", ref: "1", source: "yandex", provider: "yandex", needsMatch: true
  });
  assert.equal(w.provider.note(list), "");
});

test("the list goes on page by page and stops at an empty page", async () => {
  const w = world(path => ({ results: path.includes("page=2&") ? [] : [{ track: song(path.includes("page=1&") ? "4" : "3") }] }));
  assert.equal((await w.provider.search("луна"))[0].id, "ya_3");
  assert.equal(w.provider.pages("луна"), 6);
  assert.equal((await w.provider.page("луна", 1))[0].id, "ya_4");
  assert.equal(await w.provider.page("луна", 2), null);
});

test("a country without Yandex gets the catalog of Deezer and an honest note", async () => {
  const w = world(() => 451);
  const list = await w.provider.search("луна");
  assert.deepEqual(plain(list).map(t => t.id), ["dz_5"]);
  assert.match(w.provider.note(list), /из твоей страны.*Deezer/);
  assert.equal((await w.provider.page("луна", 2))[0].id, "dz_2");
  assert.equal(w.asked.length, 1);
});

test("when one search of Yandex refuses or is empty, the other one answers, pages included", async () => {
  for (const first of [403, { results: [] }]) {
    const w = world(path => path.startsWith("search/instant") ? first : { tracks: { results: [song(path.includes("page=1&") ? "7" : "6")] } });
    assert.equal((await w.provider.search("луна"))[0].id, "ya_6");
    assert.equal((await w.provider.page("луна", 1))[0].id, "ya_7");
    assert.equal(w.asked.length, 3);
  }
});

test("a closed country that answers with an empty list is still recognised", async () => {
  const w = world(path => path.startsWith("search/instant") ? { results: [] } : 451);
  assert.match(w.provider.note(await w.provider.search("луна")), /из твоей страны/);
});

test("nothing found is nothing, without songs from another catalog", async () => {
  const w = world(() => ({ results: [] }));
  assert.equal((await w.provider.search("ъъъ")).length, 0);
  assert.equal(await w.provider.page("ъъъ", 1), null);
});

test("a refusal names its code", async () => {
  const w = world(() => 403);
  assert.match(w.provider.note(await w.provider.search("луна")), /сейчас не отвечает \(403\).*Deezer/);
  assert.equal(w.asked.length, 2);
});

test("a silent Yandex is not called a closed one", async () => {
  const w = world(() => Object.assign(new Error("Сервис не отвечает, проверь интернет"), { kind: "timeout" }));
  const list = await w.provider.search("луна");
  assert.match(w.provider.note(list), /сейчас не отвечает \(timeout\).*Deezer/);
  assert.equal(w.asked.length, 1);
});

test("the next search asks Yandex again", async () => {
  let open = false;
  const w = world(() => open ? { results: [{ track: song("1") }] } : 451);
  await w.provider.search("луна");
  open = true;
  assert.equal((await w.provider.search("луна"))[0].id, "ya_1");
  assert.equal((await w.provider.page("луна", 1))[0].id, "ya_1");
});

test("similar songs come from Yandex, and from others when it has none", async () => {
  const w = world(path => path === "tracks/1/similar" ? { similarTracks: [song("8")] } : { similarTracks: [] });
  assert.equal((await w.provider.more({ id: "ya_1", artist: "Луна" }))[0].id, "ya_8");
  assert.equal((await w.provider.more({ id: "ya_2", artist: "Луна" }))[0].id, "dz_9");
  assert.equal((await w.provider.more({ id: "sc_3", artist: "Луна" }))[0].id, "dz_9");
  assert.equal(w.asked.length, 2);
});

test("a link to liked songs is understood", () => {
  const link = world(() => 451).parse(LIKED);
  assert.equal(link.kind, "playlist");
  assert.equal(link.url, "https://music.yandex.ru/playlists/lk.21e65c0f-163b-4c6a-b208-cab40b12d944");
  assert.equal(link.path, "playlist/lk.21e65c0f-163b-4c6a-b208-cab40b12d944");
});

test("a playlist opens whole, songs without details are asked by number", async () => {
  const ids = Array.from({ length: 450 }, (_, i) => String(i + 1));
  const w = world((path, opts) => path === "tracks"
    ? decodeURIComponent(opts.body).replace("track-ids=", "").split(",").map(id => song(id))
    : { title: "Мне нравится", trackCount: 452, cover: { itemsUri: ["avatars.yandex.net/a/%%"] }, tracks: ids.map((id, i) => i < 10 ? { id: Number(id), track: song(id) } : { id: Number(id) }) });
  const parts = [];
  const found = await w.yandex.collection(w.parse(LIKED), (n, all) => parts.push([n, all]));
  assert.deepEqual(plain(found.tracks).map(t => t.ref), ids);
  assert.equal(found.title, "Мне нравится");
  assert.equal(found.art, "https://avatars.yandex.net/a/400x400");
  assert.equal(found.total, 452);
  assert.equal(w.asked.length, 4);
  assert.deepEqual(parts, [[200, 440], [400, 440], [440, 440]]);
});

test("an album and an old playlist link open too", async () => {
  const w = world(path => path.startsWith("albums") ? { title: "Альбом", trackCount: 3, volumes: [[song("1")], [song("2"), song("3")]] } : { title: "Дорога", tracks: [{ id: 1, track: song("1") }] });
  assert.equal((await w.yandex.collection(w.parse("https://music.yandex.ru/album/70"))).tracks.length, 3);
  assert.equal((await w.yandex.collection(w.parse("https://music.yandex.ru/users/luna/playlists/3"))).title, "Дорога");
  assert.deepEqual(w.asked, ["albums/70/with-tracks", "users/luna/playlists/3"]);
});

test("a link in the search shows its songs, and stays a link when Yandex is closed", async () => {
  const open = world(path => path === "tracks" ? [song("5")] : { tracks: [{ id: 1, track: song("1") }, { id: 2, track: song("2") }] });
  assert.equal((await open.provider.search("https://music.yandex.ru/album/75/track/5"))[0].title, "Песня 5");
  assert.equal((await open.provider.search(LIKED)).length, 2);
  assert.equal(open.provider.pages(LIKED), 0);
  const closed = world(() => 451);
  const [row] = await closed.provider.search(LIKED);
  assert.ok(row.id.startsWith("ya_link_"));
  assert.equal(row.needsMatch, false);
});

test("a wrong link asks nobody", async () => {
  const w = world(() => 451);
  assert.equal((await w.provider.search("https://music.yandex.ru/search?text=test")).length, 0);
  assert.equal(w.asked.length, 0);
});

test("a private playlist says how to open it", async () => {
  const w = world(() => 403);
  await assert.rejects(w.yandex.collection(w.parse(LIKED)), e => e.status === 403 && /включи доступ по ссылке/.test(e.message));
});

test("Yandex takes part in the search everywhere until it refuses", async () => {
  let open = true;
  const w = world(() => open ? { results: [{ track: song("1") }] } : 451);
  await w.provider.search("луна");
  assert.equal(w.provider.solo, false);
  open = false;
  await w.provider.search("солнце");
  assert.equal(w.provider.solo, true);
  open = true;
  await w.provider.search("звезда");
  assert.equal(w.provider.solo, false);
});

test("in the search everywhere a song that plays at once stands for the same song from Yandex", () => {
  const core = read("app/js/core.js");
  const from = core.indexOf("const waits =");
  const items = {
    yandex: [{ id: "ya_1", title: "Песня", artist: "Луна", needsMatch: true, duration: 180 }, { id: "ya_2", title: "Другая", artist: "Луна", needsMatch: true }],
    soundcloud: [{ id: "sc_1", title: "Песня", artist: "Луна" }]
  };
  const box = vm.createContext({
    online: { q: "луна", results: new Map(Object.entries(items).map(([id, list]) => [id, { items: list }])) },
    registry: { search: new Map([["yandex", { trust: 2 }], ["soundcloud", { trust: 0 }]]) },
    plain: x => x.toLowerCase(), aliasOf: () => null, VERSION: /remix/i,
    textOf: t => ({ artist: t.artist.toLowerCase(), title: t.title.toLowerCase(), key: t.title, altered: false })
  });
  vm.runInContext(core.slice(from, core.indexOf("function renderOnline", from)) + "\nthis.list = mergeResults('all');", box);
  assert.deepEqual(plain(box.list.map(t => t.id)).sort(), ["sc_1", "ya_2"]);
  assert.equal(box.list.find(t => t.id === "sc_1").duration, 180);
});

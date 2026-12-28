import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../app/js/${path}`, import.meta.url), "utf8");
const plain = v => JSON.parse(JSON.stringify(v));
const DAY = 24 * 3600 * 1000;
const NOON = new Date(2026, 11, 27, 12).getTime();
const ago = days => new Date(NOON - days * DAY).toISOString().slice(0, 10);

const GENRES = [
  { id: "rap", name: "Хип-хоп", color: "#f00", artists: ["Drake", "Future", "Metro", "Gunna", "Offset"] },
  { id: "rock", name: "Рок", color: "#0f0", artists: ["Muse", "Nirvana", "Killers", "Blur"] }
];
const album = (artist, title, fans, more) => ({ id: `${artist}-${title}`, title, artist, date: "2015-01-01", kind: "album", fans, art: "", ...more });

const world = ({ profile = { genres: { rap: 9, rock: 4 }, artists: { "Скриптонит": 20, "Drake": 10, "Канал": 5 } }, albums = {}, liked = 0, catalog = true } = {}) => {
  const saved = new Map();
  const asked = [];
  const places = new Map();
  const day = { now: NOON };
  const broken = new Set();
  const FakeDate = class extends Date {
    constructor(...a) { super(...(a.length ? a : [day.now])); }
    static now() { return day.now; }
  };
  const song = (artist, i) => ({ id: `${artist}_${i}`, title: `${artist} ${i}`, artist, duration: 180, source: "deezer" });
  const ask = async (what, name) => {
    asked.push(`${what} ${name}`);
    if (broken.has(name)) throw new Error("нет сети");
  };
  const deezer = {
    artist: async name => { await ask("artist", name); return name === "Канал" ? null : { title: name, art: `https://x/${name}.jpg` }; },
    albumsBy: async name => { await ask("albums", name); return albums[name] || []; },
    near: async name => { await ask("near", name); return [`Рядом с ${name}`, "Drake"]; },
    top: async (name, n) => { await ask("top", name); return [...Array(n)].map((_, i) => song(name, i)); },
    open: async (_, id) => ({ tracks: [...Array(5)].map((_, i) => ({ id: `${id}_${i}`, title: `${id} ${i}`, artist: "A", rank: i })) }),
    chart: async () => [album("Чарт", "Мир", 1)],
    listsWith: async names => { await ask("lists", names.join("+")); return [{ type: "playlist", id: "p", title: "Плейлист", sub: "", art: "" }]; }
  };
  const Crystal = {
    lib: { untwin: s => s, trackKey: t => `${t.title}|${t.artist}`, coverFor: () => ({ css: "linear-gradient(hsl(10 50% 50%), #000)" }) },
    store: { get: (k, d) => (saved.has(k) ? JSON.parse(saved.get(k)) : d), set: (k, v) => { saved.set(k, JSON.stringify(v)); return true; } },
    state: { liked: new Set([...Array(liked)].map((_, i) => `like${i}`)), tracks: [...Array(liked)].map((_, i) => ({ id: `like${i}`, title: `T${i}`, artist: "A" })) },
    lang: { code: "ru", own: x => x },
    explore: { plural: n => `${n} треков`, addPlace: (type, place) => places.set(type, place) },
    picks: { banned: t => t.title === "Drake 0", heard: t => t.title.endsWith(" 1") },
    shared: { ready: () => true, known: () => null, top: async () => [] },
    services: {
      ...(catalog ? { catalog: deezer } : {}),
      similar: { radio: async name => { await ask("radio", name); return [song(`Радио ${name}`, 1)]; } },
      taste: {
        profile: () => profile, genres: GENRES, byId: Object.fromEntries(GENRES.map(g => [g.id, g])),
        top: (o, n) => Object.entries(o).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, n),
        genreOf: t => GENRES.find(g => g.artists.includes(t.artist))?.id || null
      }
    }
  };
  const box = vm.createContext({ Crystal, Date: FakeDate });
  ["artists.js", "smart-mix.js", "shelves.js"].forEach(name => vm.runInContext(read(name), box));
  const { shelves } = Crystal;
  const row = id => shelves.rows().find(r => r.id === id);
  return { shelves, asked, day, broken, saved, row, cards: async id => plain(await row(id).load()), open: async id => plain(await places.get("mix").open(id)) };
};
const titles = list => list.map(x => x.title);

test("the page goes from mixes to people's playlists and then to albums", () => {
  const { shelves } = world();
  assert.deepEqual(plain(shelves.rows().map(r => r.id)), ["mixes", "shared", "albums", "lists", "new", "popular", "more", "chart"]);
});

test("without the catalog only mixes from likes and people's playlists are left", async () => {
  const { shelves, cards } = world({ catalog: false, liked: 12 });
  assert.deepEqual(plain(shelves.rows().map(r => r.id)), ["mixes", "shared"]);
  assert.deepEqual(titles(await cards("mixes")), ["Снова любимое"]);
});

test("mixes follow the genres and artists a person loves", async () => {
  const { cards } = world();
  const list = await cards("mixes");
  assert.deepEqual(titles(list).filter(t => !t.startsWith("В духе")), ["Кристалл дня", "Радар новинок", "Микс: Хип-хоп", "Микс: Рок", "Открытия"]);
  assert.deepEqual(titles(list).filter(t => t.startsWith("В духе")).sort(), ["В духе Drake", "В духе Скриптонит"]);
  assert.ok(list.every(x => x.type === "mix" && x.label && x.art));
});

test("the radar plays what loved artists released lately, the newest first", async () => {
  const w = world({ albums: {
    "Drake": [album("Drake", "Старый", 9), album("Drake", "Сингл", 1, { kind: "single", date: ago(3) }), album("Drake", "Скоро", 1, { date: ago(-5) })],
    "Скриптонит": [album("Скриптонит", "Альбом", 5, { date: ago(20) }), album("Скриптонит", "Сборник", 5, { kind: "compile", date: ago(2) })]
  } });
  const { tracks } = await w.open("radar~1~");
  assert.deepEqual(titles(tracks), ["Drake-Сингл 0", "Скриптонит-Альбом 4", "Скриптонит-Альбом 3", "Скриптонит-Альбом 2"]);
  await assert.rejects(world().open("radar~1~"), /ничего не вышло/);
  const cut = world();
  ["Drake", "Скриптонит", "Канал"].forEach(name => cut.broken.add(name));
  await assert.rejects(cut.open("radar~1~"), /не отвечает/);
});

test("a new day and the refresh button bring other mixes, the same day keeps them", async () => {
  const w = world();
  const [first] = await w.cards("mixes");
  assert.equal((await w.cards("mixes"))[0].id, first.id);
  assert.deepEqual(titles((await w.open(first.id)).tracks), titles((await w.open(first.id)).tracks));
  w.shelves.forget(1);
  const [renewed] = await w.cards("mixes");
  assert.notEqual(renewed.id, first.id);
  assert.notDeepEqual(titles((await w.open(renewed.id)).tracks), titles((await w.open(first.id)).tracks));
  w.day.now += 3 * DAY;
  assert.notEqual((await w.cards("mixes"))[0].id, renewed.id);
});

test("a mix has fifty songs, none of them banned", async () => {
  const w = world();
  const { tracks, info } = await w.open((await w.cards("mixes")).find(x => x.title === "Микс: Хип-хоп").id);
  assert.equal(tracks.length, 50);
  assert.equal(new Set(tracks.map(t => t.id)).size, 50);
  assert.ok(!titles(tracks).includes("Drake 0"));
  assert.equal(info.about, "50 треков · завтра будет новый");
});

test("the unknown mix has only artists and songs a person has not met", async () => {
  const w = world();
  const { tracks } = await w.open((await w.cards("mixes")).find(x => x.title === "Открытия").id);
  const names = new Set(tracks.map(t => t.artist));
  assert.ok(names.size > 2);
  ["Скриптонит", "Drake", "Канал"].forEach(name => assert.ok(!names.has(name), name));
  assert.ok(tracks.every(t => !t.title.endsWith(" 1")));
});

test("loved again needs ten likes and takes only them", async () => {
  assert.ok(!titles(await world({ liked: 9 }).cards("mixes")).includes("Снова любимое"));
  const w = world({ liked: 60 });
  const { tracks } = await w.open((await w.cards("mixes")).find(x => x.title === "Снова любимое").id);
  assert.equal(tracks.length, 50);
  assert.ok(tracks.every(t => t.id.startsWith("like")));
});

test("a mix lives on a part of the answers and says when there are none", async () => {
  const w = world();
  const list = await w.cards("mixes");
  const idOf = title => list.find(x => x.title === title).id;
  w.broken.add("Скриптонит");
  assert.equal((await w.open(idOf("Кристалл дня"))).tracks.length, 50);
  await assert.rejects(w.open(idOf("В духе Скриптонит")), /Каталог сейчас не отвечает/);
});

test("albums take turns between artists, the most loved first and each once", async () => {
  const { cards } = world({ albums: {
    "Скриптонит": [album("Скриптонит", "Малый", 5), album("Скриптонит", "Большой", 90), album("Скриптонит", "Большой (Deluxe)", 80), album("Скриптонит", "Сингл", 999, { kind: "single" })],
    "Drake": [album("Drake", "Views", 50)]
  } });
  const list = await cards("albums");
  assert.deepEqual(titles(list), ["Большой", "Views", "Малый"]);
  assert.equal(list[0].sub, "Скриптонит · 2015");
});

test("new releases are not older than half a year, the latest first", async () => {
  const { cards } = world({ albums: {
    "Скриптонит": [album("Скриптонит", "Старый", 9, { date: ago(400) }), album("Скриптонит", "Свежий", 1, { date: ago(90), kind: "single" })],
    "Drake": [album("Drake", "Вчера", 1, { date: ago(1) }), album("Drake", "Завтра", 1, { date: ago(-2) })]
  } });
  const list = await cards("new");
  assert.deepEqual(titles(list), ["Вчера", "Свежий"]);
  assert.match(list[1].sub, /Сингл$/);
});

test("a joint release stands on the shelf once", async () => {
  const both = { id: "joint", date: ago(5) };
  const { cards } = world({ albums: { "Скриптонит": [album("Скриптонит", "Вместе", 1, both)], "Drake": [album("Drake", "Вместе", 1, both)] } });
  assert.deepEqual(titles(await cards("new")), ["Вместе"]);
});

test("a filled shelf waits for half a day without asking the catalog", async () => {
  const w = world({ albums: { "Drake": [album("Drake", "Views", 50)] } });
  assert.equal(w.row("albums").cards, undefined);
  await w.cards("albums");
  assert.deepEqual(titles(plain(w.row("albums").cards)), ["Views"]);
  const before = w.asked.length;
  await w.cards("albums");
  assert.equal(w.asked.length, before);
  w.day.now += DAY / 2 + 1;
  await w.cards("albums");
  assert.ok(w.asked.length > before);
});

test("a shelf with a lost answer is shown but asked again next time", async () => {
  const w = world({ albums: { "Drake": [album("Drake", "Views", 50)] } });
  w.broken.add("Скриптонит");
  assert.deepEqual(titles(await w.cards("albums")), ["Views"]);
  const before = w.asked.length;
  w.broken.clear();
  await w.cards("albums");
  assert.ok(w.asked.length > before);
});

test("one shelf asked twice at once asks the catalog once", async () => {
  const w = world({ albums: { "Drake": [album("Drake", "Views", 50)] } });
  const shelf = w.row("albums");
  await Promise.all([shelf.load(), shelf.load()]);
  assert.equal(w.asked.filter(x => x === "albums Drake").length, 1);
});

test("another taste empties the shelves", async () => {
  const w = world();
  await w.cards("lists");
  assert.equal(w.asked.filter(x => x.startsWith("lists")).length, 1);
  w.shelves.forget();
  await w.cards("lists");
  assert.equal(w.asked.filter(x => x.startsWith("lists")).length, 2);
});

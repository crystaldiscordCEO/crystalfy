import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const world = vm.createContext({ Crystal: {}, structuredClone });
vm.runInContext(fs.readFileSync(new URL("../app/js/merge.js", import.meta.url), "utf8"), world);
const { merge, same } = world.Crystal.merge;
const plain = v => JSON.parse(JSON.stringify(v));
const go = (...args) => plain(merge(...args));
const T = (id, more) => ({ id, title: "t" + id, artist: "a", ...more });
const ids = list => list.map(t => t.id).join(" ");

test("nothing changes when both sides are equal", () => {
  const x = { saved: [T(1), T(2)], likedIds: [1], theme: "nord", "plugin.stats.data": { tracks: {}, artists: { a: 5 }, days: {} } };
  assert.deepEqual(go(x, x, x), x);
});

test("one side alone wins as a whole", () => {
  const base = { saved: [T(1), T(2)], likedIds: [1, 2], theme: "nord" };
  const next = { saved: [T(3), T(1)], likedIds: [1, 3], theme: "sakura" };
  assert.deepEqual(go(base, next, base), next);
  assert.deepEqual(go(base, base, next), next);
});

test("likes added here and removed there both count", () => {
  assert.deepEqual(go({ likedIds: [1, 2, 3] }, { likedIds: [1, 2, 3, 4] }, { likedIds: [1, 3] }).likedIds, [1, 3, 4]);
});

test("the first link joins both libraries and takes settings from the cloud", () => {
  const out = go(null, { saved: [T(1)], likedIds: [1], theme: "crystal", dynAccent: true }, { saved: [T(2)], likedIds: [2], theme: "nord" });
  assert.equal(ids(out.saved).split(" ").sort().join(""), "12");
  assert.deepEqual(out.likedIds.sort(), [1, 2]);
  assert.equal(out.theme, "nord");
  assert.equal(out.dynAccent, true);
});

test("a playlist changed on two computers keeps both changes", () => {
  const base = [{ id: "p", name: "Старое", art: "", tracks: [T(1), T(2), T(3)] }];
  const mine = [{ id: "p", name: "Новое", art: "", tracks: [T(9), T(1), T(2), T(3)] }];
  const theirs = [{ id: "p", name: "Старое", art: "x", tracks: [T(1), T(3), T(4)] }];
  const [p] = go({ playlists: base }, { playlists: mine }, { playlists: theirs }).playlists;
  assert.equal(p.name, "Новое");
  assert.equal(p.art, "x");
  assert.equal(ids(p.tracks), "9 1 3 4");
});

test("a deleted playlist stays deleted unless it was changed elsewhere", () => {
  const base = { playlists: [{ id: "p", name: "a", tracks: [T(1)] }, { id: "q", name: "b", tracks: [] }] };
  const without = { playlists: [base.playlists[1]] };
  assert.equal(ids(go(base, without, base).playlists), "q");
  const edited = { playlists: [{ id: "p", name: "a", tracks: [T(1), T(2)] }, base.playlists[1]] };
  assert.equal(ids(go(base, without, edited).playlists), "p q");
});

test("a removed song does not come back because its full version was found elsewhere", () => {
  const base = { saved: [T(1), T(2)], playlists: [{ id: "p", name: "a", tracks: [T(1), T(2)] }] };
  const mine = { saved: [T(2)], playlists: [{ id: "p", name: "a", tracks: [T(2)] }] };
  const theirs = { saved: [T(1, { videoId: "v" }), T(2, { videoId: "w" })], playlists: [{ id: "p", name: "a", tracks: [T(1, { videoId: "v" }), T(2, { videoId: "w" })] }] };
  for (const out of [go(base, mine, theirs), go(base, theirs, mine)]) {
    assert.equal(ids(out.saved), "2");
    assert.equal(ids(out.playlists[0].tracks), "2");
    assert.equal(out.saved[0].videoId, "w");
  }
});

test("songs removed from one imported playlist on two computers are remembered together", () => {
  const key = "plugin.playlist-import.playlists";
  const list = (gone, ...songs) => ({ [key]: [{ id: "p", name: "Дорога", art: "", ...(gone && { gone }), tracks: songs.map(id => T(id)) }] });
  const both = go(list(null, 1, 2, 3, 4), list(["l1"], 2, 3, 4), list(["l3"], 1, 2, 4))[key][0];
  assert.equal(ids(both.tracks), "2 4");
  assert.deepEqual(both.gone.sort(), ["l1", "l3"]);
  const returned = go(list(["l1", "l3"], 2, 4), list(["l3"], 1, 2, 4), list(["l1", "l3", "l4"], 2))[key][0];
  assert.equal(ids(returned.tracks), "1 2");
  assert.deepEqual(returned.gone.sort(), ["l3", "l4"]);
  assert.equal("gone" in go(list(null, 1, 2), list(null, 1), list(null, 2))[key][0], false);
  assert.equal(ids(go(list(null, 1, 2, 3), list(7, 1, 2), list({ a: 1 }, 2, 3))[key][0].tracks), "2");
});

test("a deleted playlist does not come back because its full versions were found elsewhere", () => {
  const box = (id, more) => ({ id, name: id, tracks: [T(1, more)] });
  const base = { playlists: [box("p"), box("q")] };
  const out = go(base, { playlists: [box("q")] }, { playlists: [box("p", { videoId: "v" }), box("q", { videoId: "v" })] });
  assert.equal(ids(out.playlists), "q");
});

test("cleared history does not come back because its full versions were found elsewhere", () => {
  const base = { "plugin.history.list": [T(1, { at: 5 }), T(2, { at: 4 })] };
  const out = go(base, { "plugin.history.list": [T(3, { at: 9 })] }, { "plugin.history.list": [T(2, { at: 8 }), T(1, { at: 5, videoId: "v" })] });
  assert.equal(ids(out["plugin.history.list"]), "3 2");
});

test("the new order survives a song added on the other side", () => {
  const base = { saved: [T(1), T(2), T(3)] };
  assert.equal(ids(go(base, { saved: [T(1), T(2), T(3), T(4)] }, { saved: [T(3), T(1), T(2)] }).saved), "3 4 1 2");
  assert.equal(ids(go(base, { saved: [T(0), T(1), T(2), T(3)] }, { saved: [T(1), T(2), T(3), T(5)] }).saved), "0 1 2 3 5");
});

test("a full version found on one computer reaches the other", () => {
  const base = { saved: [T(1, { preview: true })] };
  const mine = { saved: [T(1, { preview: true }), T(2)] };
  const theirs = { saved: [T(1, { engine: "youtube", ref: "abc" })] };
  assert.equal(go(base, mine, theirs).saved[0].ref, "abc");
});

const day = (sec, plays, at) => ({ tracks: { k: { title: "t", artist: "a", sec, plays, ...(at ? { at } : {}) } }, artists: { a: sec }, days: { "2026-12-22": sec }, months: { "2026-12": { sec, plays, tracks: { k: [sec, plays] }, artists: { a: sec }, hours: Array(24).fill(sec) } } });
test("minutes from two computers add up once", () => {
  const key = "plugin.stats.data";
  const out = go({ [key]: day(100, 2, 5) }, { [key]: day(160, 3, 9) }, { [key]: day(130, 4, 7) })[key];
  assert.deepEqual(out.tracks.k, { title: "t", artist: "a", sec: 190, plays: 5, at: 9 });
  assert.equal(out.artists.a, 190);
  assert.equal(out.days["2026-12-22"], 190);
  assert.deepEqual(out.months["2026-12"].tracks.k, [190, 5]);
  assert.equal(out.months["2026-12"].sec, 190);
  assert.equal(out.months["2026-12"].hours[7], 190);
});

test("a restored copy never doubles the minutes", () => {
  const key = "plugin.stats.data";
  const out = go(null, { [key]: day(160, 3) }, { [key]: day(100, 9) }, { copy: true })[key];
  assert.equal(out.tracks.k.sec, 160);
  assert.equal(out.tracks.k.plays, 9);
  assert.equal(out.months["2026-12"].hours[0], 160);
});

test("a restored copy brings back what was deleted and keeps what is new", () => {
  const now = { saved: [T(1), T(3)], likedIds: [3], playlists: [], theme: "nord" };
  const copy = { saved: [T(1), T(2)], likedIds: [1, 2], playlists: [{ id: "p", name: "a", tracks: [T(2)] }], theme: "sakura" };
  const out = go(null, now, copy, { copy: true });
  assert.equal(ids(out.saved).split(" ").sort().join(""), "123");
  assert.deepEqual(out.likedIds.sort(), [1, 2, 3]);
  assert.equal(out.playlists.length, 1);
  assert.equal(out.theme, "sakura");
});

test("history is sorted by time and has a limit", () => {
  const key = "plugin.history.list";
  const h = (id, at) => T(id, at ? { at } : {});
  const out = go({ [key]: [h(1, 10)] }, { [key]: [h(2, 30), h(1, 10)] }, { [key]: [h(1, 40), h(3, 20)] })[key];
  assert.equal(ids(out), "1 2 3");
  assert.equal(out[0].at, 40);
  const cleared = go({ [key]: [h(1, 10), h(2, 5)] }, { [key]: [] }, { [key]: [h(3, 50), h(1, 10), h(2, 5)] })[key];
  assert.equal(ids(cleared), "3");
  const many = Array.from({ length: 700 }, (_, i) => h("x" + i, 1000 - i));
  assert.equal(go(null, { [key]: many }, { [key]: [] })[key].length, 500);
  assert.equal(ids(go(null, { [key]: [h(1), h(2)] }, { [key]: [h(3)] })[key]), "1 2 3");
});

test("taste learned on two devices adds up, a reset and a broken value are respected", () => {
  const key = "plugin.taste.profile";
  const taste = (artists, genres = { rock: 10 }) => ({ done: true, created: 1, updated: 1, genres, artists });
  const base = { [key]: taste({ a: 5, b: 5, old: 2 }) };
  const out = go(base, { [key]: taste({ a: 9, b: 5 }) }, { [key]: taste({ a: 6, b: 1, old: 2, c: 3 }) })[key];
  assert.deepEqual(out.artists, { a: 10, b: 1, c: 3 });
  assert.equal(out.genres.rock, 10);
  assert.equal(go(base, { [key]: null }, { [key]: taste({ a: 6 }) })[key], null);
  assert.deepEqual(go(null, { [key]: "x" }, { [key]: taste({ a: 6 }) })[key].artists, { a: 6 });
  assert.deepEqual(go(null, { [key]: taste({ a: 6, b: -8 }) }, { [key]: taste({ a: 4, b: 2 }) }, { copy: true })[key].artists, { a: 6, b: -8 });
});

test("plugin switches and trash merge by name", () => {
  const out = go({ "plugins.enabled": { a: true, b: true }, "plugin.trash.data": { songs: { x: "X" }, artists: {} } },
    { "plugins.enabled": { a: false, b: true }, "plugin.trash.data": { songs: {}, artists: { z: "Z" } } },
    { "plugins.enabled": { a: true, b: true, c: false }, "plugin.trash.data": { songs: { x: "X", y: "Y" }, artists: {} } });
  assert.deepEqual(out["plugins.enabled"], { a: false, b: true, c: false });
  assert.deepEqual(out["plugin.trash.data"], { songs: { y: "Y" }, artists: { z: "Z" } });
});

test("badges from two computers add up and never disappear", () => {
  const base = { badges: { earned: { owl: 5 }, marks: { dj: 1 } } };
  const mine = { badges: { earned: { owl: 5, "tracks-1": 9, lark: 20 }, marks: { dj: 3 } } };
  const theirs = { badges: { earned: { lark: 12 }, marks: { dj: 2, friends: 1 } } };
  assert.deepEqual(go(base, mine, theirs).badges, { earned: { "tracks-1": 9, lark: 12, owl: 5 }, marks: { dj: 3, friends: 1 } });
  assert.deepEqual(go(null, mine, { badges: "x" }).badges, mine.badges);
});

test("unknown keys are never carried", () => {
  const out = go(null, { auth: "x", theme: "nord" }, { "plugin.youtube.key": "secret", "__proto__x": 1 });
  assert.deepEqual(Object.keys(out), ["theme"]);
});

test("broken data from the cloud does not break the library", () => {
  const mine = { saved: [T(1)], likedIds: [1], playlists: [{ id: "p", name: "a", tracks: [T(1)] }], "plugin.stats.data": day(5, 1) };
  for (const bad of [null, 5, "x", [], { saved: "x", likedIds: 7, playlists: [null, { id: 1 }], "plugin.stats.data": [] }]) {
    const out = go(null, mine, bad);
    assert.equal(ids(out.saved), "1");
    assert.equal(out.playlists.filter(p => p.id === "p").length, 1);
    assert.equal(out["plugin.stats.data"].artists.a, 5);
  }
});

test("spoiled entries are dropped even on a new computer", () => {
  const out = go(null, {}, { playlists: [null, { id: 1 }, { id: "p", name: "a", tracks: [null, T(1), "x"] }], saved: [7, T(2)], likedIds: [{}, "a"], "plugin.bookmarks.marks": [{}, { track: T(1), at: 5 }], "plugin.stats.data": { tracks: 5 } });
  assert.equal(ids(out.playlists), "p");
  assert.equal(ids(out.playlists[0].tracks), "1");
  assert.equal(ids(out.saved), "2");
  assert.deepEqual(out.likedIds, ["a"]);
  assert.equal(out["plugin.bookmarks.marks"].length, 1);
  assert.deepEqual(out["plugin.stats.data"], { tracks: {}, artists: {}, days: {} });
});

test("computers come to the same state after any changes", () => {
  let seed = 7;
  const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const act = s => {
    const kind = rnd(6);
    const id = rnd(30);
    if (kind === 0) s.saved = [T(id), ...s.saved.filter(t => t.id !== id)];
    if (kind === 1) s.saved = s.saved.filter(t => t.id !== id);
    if (kind === 2) s.likedIds = s.likedIds.includes(id) ? s.likedIds.filter(x => x !== id) : [...s.likedIds, id];
    if (kind === 3) s.playlists = s.playlists.map(p => p.id === "p" + id % 3 ? { ...p, tracks: [...p.tracks.filter(t => t.id !== id), T(id)] } : p);
    if (kind === 4) s.playlists = s.playlists.some(p => p.id === "p" + id % 3) ? s.playlists.filter(p => p.id !== "p" + id % 3) : [...s.playlists, { id: "p" + id % 3, name: "n" + id, tracks: [T(id)] }];
    if (kind === 5) s["plugin.stats.data"].artists["a" + id % 4] = (s["plugin.stats.data"].artists["a" + id % 4] || 0) + 1 + id;
    return s;
  };
  const start = () => ({ saved: [], likedIds: [], playlists: [], "plugin.stats.data": { tracks: {}, artists: {}, days: {}, months: {} } });
  let cloud = null;
  let played = 0;
  const pcs = [0, 1, 2].map(() => ({ now: start(), base: null }));
  const sync = pc => { pc.now = go(pc.base, pc.now, cloud); cloud = plain(pc.now); pc.base = plain(pc.now); };
  for (let step = 0; step < 400; step++) {
    const pc = pcs[rnd(3)];
    const before = Object.values(pc.now["plugin.stats.data"].artists).reduce((a, b) => a + b, 0);
    pc.now = act(plain(pc.now));
    played += Object.values(pc.now["plugin.stats.data"].artists).reduce((a, b) => a + b, 0) - before;
    if (rnd(4) === 0) sync(pcs[rnd(3)]);
  }
  for (let i = 0; i < 2; i++) pcs.forEach(sync);
  assert.ok(same(pcs[0].now, pcs[1].now) && same(pcs[1].now, pcs[2].now));
  assert.equal(Object.values(cloud["plugin.stats.data"].artists).reduce((a, b) => a + b, 0), played);
  assert.equal(new Set(cloud.saved.map(t => t.id)).size, cloud.saved.length);
});

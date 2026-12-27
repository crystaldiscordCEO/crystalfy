import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const Crystal = { lib: { untwin: s => s }, store: { get: (k, d) => d, set() {} }, events: { on() {} } };
const box = vm.createContext({ Crystal });
["artists.js", "smart-mix.js", "my-wave.js"].forEach(name => vm.runInContext(fs.readFileSync(new URL(`../app/js/${name}`, import.meta.url), "utf8"), box));
const { learn, session, seedsOf, choose, favorites, blend, spread } = Crystal.myWave;

const song = (artist, n, more) => ({ id: `${artist}${n}`, title: `${artist} song ${n}`, artist, duration: 200, source: "deezer", ...more });
const some = (artist, n) => Array.from({ length: n }, (_, i) => song(artist, i));
const half = () => .5;
const pickFrom = (lists, taste, more = {}) => choose(lists.map((tracks, i) => ({ weight: 1, why: `song|${i}`, tracks })), {
  taste, mood: "mix", now: session(), heard: new Set(), queued: new Set(), banned: () => false, chance: half, ...more
}).map(x => x.track.id).join(" ");

test("taste is built from everything the account knows", () => {
  const taste = learn({
    liked: some("Liked", 5), lists: [[...some("Listed", 3), song("Liked", 0)]],
    stats: { tracks: { k: { title: "Played song 1", artist: "Played", sec: 4000, plays: 2, at: Date.now() } } },
    profile: { genres: {}, artists: { Chosen: 8, Hated: -12 } }
  });
  assert.deepEqual([...taste.loved].map(a => a.name).sort(), ["Chosen", "Liked", "Listed", "Played"]);
  assert.equal(taste.loved[0].name, "Liked");
  assert.ok(taste.love(song("Hated", 1)) < -.35);
  assert.equal(taste.love(song("Nobody", 1)), 0);
  assert.equal(taste.songs[0].key, "liked|liked song 0");
  assert.ok(taste.songs.some(x => x.track.artist === "Played"));
});

test("one huge playlist does not drown the likes", () => {
  const taste = learn({ liked: some("Liked", 6), lists: [some("Dump", 200)] });
  assert.equal(taste.loved[0].name, "Liked");
});

test("an empty account still gets a wave", () => {
  const taste = learn();
  assert.equal(taste.loved.length, 0);
  const seeds = seedsOf(taste, "mix", session(), { idols: ["A", "B", "C", "D", "E"], chance: half });
  assert.equal(seeds.length, 4);
  assert.ok(seeds.every(s => s.kind === "genre"));
});

test("known, heard, banned, altered and disliked songs never come", () => {
  const taste = learn({ liked: [song("Liked", 0)], profile: { artists: { Hated: -12 } } });
  const list = [song("Liked", 0), song("Hated", 1), song("New", 1), song("New", 2), song("New", 3, { title: "Fresh (slowed + reverb)" }), song("New", 4), song("Cover", 1, { title: "Liked song 0" })];
  assert.equal(pickFrom([list], taste, { heard: new Set(["new|new song 1"]), banned: t => t.id === "New2" }), "New4");
});

test("songs of loved artists go before strangers and unknown mood keeps only strangers", () => {
  const taste = learn({ liked: some("Liked", 3) });
  const lists = [[song("New", 1), song("Liked", 9)]];
  assert.equal(pickFrom(lists, taste), "Liked9 New1");
  assert.equal(pickFrom(lists, taste, { mood: "discover" }), "New1");
});

test("two skips turn the wave away from the artist and the reason", () => {
  const now = session();
  now.skip(song("A", 1), "song|x");
  assert.ok(!now.unfit(song("A", 2), "song|y"));
  now.skip(song("A", 2), "song|x");
  assert.ok(now.unfit(song("A", 3), "song|y"));
  assert.ok(now.unfit(song("B", 1), "song|x"));
  assert.ok(!now.unfit(song("B", 1), "song|y"));
});

test("a liked song becomes the next starting point", () => {
  const now = session();
  now.good(song("New", 1), "song|x", true);
  const taste = learn({ liked: some("Liked", 9) });
  const seeds = seedsOf(taste, "mix", now, { chance: half });
  assert.equal(seeds[0].value.id, "New1");
  assert.equal(new Set(seeds.map(s => `${s.kind}${s.value.artist || s.value}`)).size, seeds.length);
});

test("favorites rest after playing and one artist never plays twice in a row", () => {
  const taste = learn({ liked: [...some("A", 5), ...some("B", 5), ...some("C", 5)] });
  const own = favorites(taste, { now: session(), recent: new Set(some("A", 5).map(t => `a|${t.title.toLowerCase()}`)), queued: new Set(), banned: () => false, chance: half });
  assert.deepEqual([...own].map(x => x.track.artist).sort(), ["B", "C"]);
  const fresh = [...some("X", 3), ...some("Y", 3), ...some("Z", 3)].map(track => ({ track, why: "" }));
  const line = spread(blend(fresh, own, "mix")).map(x => x.track.artist);
  assert.equal(line.length, 11);
  assert.ok(line.every((a, i) => a !== line[i + 1]));
});

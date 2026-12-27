import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const Crystal = { lib: { untwin: s => s }, store: { get: (k, d) => d, set() {} }, events: { on() {} } };
const box = vm.createContext({ Crystal, setTimeout, clearTimeout });
["artists.js", "smart-mix.js", "my-wave.js"].forEach(name => vm.runInContext(fs.readFileSync(new URL(`../app/js/${name}`, import.meta.url), "utf8"), box));
const { learn, session, seedsOf, choose, favorites, blend, spread, prepare, lineUp, narrow, speaks } = Crystal.myWave;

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

test("a song known only from the statistics has no address, so it is looked for by name", () => {
  const stats = { tracks: { k: { title: "Played song 1", artist: "Played", sec: 4000, plays: 2, at: Date.now() } } };
  const only = () => learn({ stats }).songs[0].track;
  assert.equal(only().needsMatch, true);
  assert.equal(only().id, "st_Played_Played_song_1");
  const both = learn({ stats, lists: [[song("Played", 1, { engine: "soundcloud", ref: "7" })]] }).songs[0].track;
  assert.equal(both.ref, "7");
  assert.ok(!both.needsMatch);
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

const waiting = () => some("New", 5).map(t => ({ track: { ...t, preview: true }, why: "" }));
const order = list => list.map(x => x.track.id).join(" ");

test("only songs found in full get into the wave and keep their order", async () => {
  const ready = [];
  const find = t => new Promise(done => setTimeout(done, t.id === "New0" ? 30 : 5, t.id !== "New2"));
  const whole = await prepare(waiting(), find, { ready: x => ready.push(x.track.id) });
  assert.equal(order(whole.list), "New0 New1 New3 New4");
  assert.equal(ready[0], "New1");
  assert.equal(whole.deaf, false);
});

test("the search stops when there are enough songs or the wave is over", async () => {
  let asked = 0;
  const whole = await prepare(waiting(), async () => { asked++; return true; }, { want: 2 });
  assert.equal(whole.list.length, 2);
  assert.ok(asked < 5);
  assert.equal((await prepare(waiting(), async () => true, { going: () => false })).list.length, 0);
});

test("a silent server is told apart from songs that are not there", async () => {
  assert.equal((await prepare(waiting(), async () => { throw new Error("down"); })).deaf, true);
  assert.equal((await prepare(waiting(), async () => false)).deaf, false);
  assert.equal(order((await prepare([], async () => true)).list), "");
});

test("the language of the wave is told by names and by what else the artist sings", () => {
  const taste = learn({ liked: [song("Макс", 1), { ...song("Zemfira", 1), title: "Искала" }, song("Muse", 1)], lists: [], stats: {}, profile: {} });
  assert.equal(speaks(taste, "ru", song("Макс", 2)), true);
  assert.equal(speaks(taste, "ru", { ...song("Zemfira", 2), title: "PMML" }), true);
  assert.equal(speaks(taste, "ru", song("Muse", 2)), false);
  assert.equal(speaks(taste, "foreign", song("Muse", 2)), true);
  assert.equal(speaks(taste, "any", song("Muse", 2)), true);
  assert.deepEqual([...narrow(taste, "ru").loved].map(a => a.name).sort(), ["Zemfira", "Макс"]);
  assert.equal(pickFrom([[song("Muse", 5), song("Макс", 5)]], taste, { tongue: "ru" }), "Макс5");
});

test("a wave from a song is built around that song and does not repeat it", () => {
  const home = song("Home", 1);
  const now = session({ home });
  const taste = learn({ liked: some("Liked", 9), lists: [], stats: {}, profile: {} });
  const seeds = seedsOf(taste, "mix", now, { chance: half });
  assert.ok(seeds.length >= 3);
  assert.ok(seeds.every(s => (s.value.artist || s.value) === "Home"));
  assert.equal(pickFrom([[home, song("Other", 1)]], taste, { now }), "Other1");
});

test("a full batch settles in its own order: heard songs do not come back, older ones stay in front or behind", () => {
  const batch = some("New", 4).map(track => ({ track, why: "song|A" }));
  const loved = some("Loved", 2);
  const names = list => [...list].map(t => t.id).join(" ");
  const heard = [loved[0].id, batch[0].track.id];
  const waiting = [batch[2].track, loved[1], batch[1].track];
  assert.equal(names(lineUp(batch, { after: waiting, heard })), "New1 New2 New3 Loved1");
  assert.equal(names(lineUp(batch, { before: waiting, heard })), "Loved1 New1 New2 New3");
  assert.equal(names(lineUp([], { before: loved })), "Loved0 Loved1");
});

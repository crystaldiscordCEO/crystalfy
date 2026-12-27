import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const world = vm.createContext({ Crystal: { lib: { untwin: s => s }, store: { get: (k, d) => d, set() {} } } });
["artists.js", "smart-mix.js"].forEach(name => vm.runInContext(fs.readFileSync(new URL("../app/js/" + name, import.meta.url), "utf8"), world));
const { weave, rank, seedsOf, nameOf } = world.Crystal.mixing;

const list = text => text.split(" ").filter(Boolean);
const go = (ahead, { mixed = "", fresh = "", ...more } = {}) => {
  const { ids, missing } = weave(list(ahead), { mixed: new Set(list(mixed)), fresh: list(fresh), ...more });
  return [ids.join(" "), missing];
};
const song = (artist, title, more) => ({ id: `${artist}|${title}`, artist, title, duration: 180, source: "soundcloud", ...more });
const order = (lists, more) => rank(lists, { chance: () => 0.5, ...more }).map(x => x.track.title).join(" ");
const plain = v => JSON.parse(JSON.stringify(v));

test("one close song stands after every three own songs", () => {
  assert.deepEqual(go("b c d e f g h i", { since: 1, fresh: "1 2 3" }), ["b c 1 d e f 2 g h i 3", 0]);
});

test("placed songs keep their places while the queue moves on", () => {
  assert.deepEqual(go("c 1 d e f 2 g h i", { since: 2, mixed: "1 2" })[0], "c 1 d e f 2 g h i");
  assert.deepEqual(go("d e f 2 g h i", { since: 0, mixed: "1 2" })[0], "d e f 2 g h i");
});

test("a long own list asks for songs only among the next dozen", () => {
  assert.deepEqual(go("b c d e f g h i j k l m n o p q r s t u v w x y z", { since: 1 }), ["b c d e f g h i j k l m n o p q r s t u v w x y z", 3]);
});

test("switched on in the middle of a list, the mix comes next", () => {
  assert.equal(go("b c d e", { since: 20, fresh: "1" })[0], "1 b c d e");
});

test("after a search the close songs come first and the other results wait behind", () => {
  assert.deepEqual(go("b c d", { lead: true, since: 1, fresh: "1 2 3 4 5 6 7 8" }), ["1 2 3 4 5 6 7 8 b c d", 0]);
  assert.deepEqual(go("1 2 3 b c d", { lead: true, mixed: "1 2 3" }), ["1 2 3 b c d", 5]);
  assert.equal(go("1 2 3 4 b c d", { lead: true, mixed: "1 2 3 4" })[1], 0);
});

test("the mix goes on when the own songs run out", () => {
  assert.deepEqual(go("", { since: 1 }), ["", 8]);
  assert.deepEqual(go("b c", { since: 1, fresh: "1 2 3 4 5" }), ["b c 1 2 3 4 5", 0]);
});

test("a repeated queue is not made longer at its end", () => {
  assert.deepEqual(go("b c", { since: 1, endless: false }), ["b c", 0]);
});

test("a shuffled queue gets its order back", () => {
  assert.equal(go("1 2 b c d e f g", { since: 1, mixed: "1 2" })[0], "b c 1 d e f 2 g");
});

test("a song named by several seeds goes first", () => {
  const a = song("A", "One"), b = song("B", "Two"), c = song("C", "Three");
  assert.equal(order([{ weight: 1, why: "x", tracks: [a, b] }, { weight: 1, why: "y", tracks: [b, c] }]), "Two One Three");
});

test("a heavier seed counts more", () => {
  assert.equal(order([{ weight: 1, why: "x", tracks: [song("A", "One")] }, { weight: 3, why: "y", tracks: [song("B", "Two")] }]), "Two One");
});

test("every seed gets its share by weight", () => {
  const many = name => Array.from({ length: 10 }, (_, i) => song(name + i, name + i));
  assert.equal(order([{ weight: 3, why: "x", tracks: many("a") }, { weight: 1.5, why: "y", tracks: many("b") }], { limit: 6 }), "a0 b0 a1 a2 b1 a3");
});

test("songs of one performer do not come in a row", () => {
  const tracks = [song("A", "One"), song("A", "Two"), song("B", "Three"), song("C", "Four")];
  assert.equal(order([{ weight: 1, why: "x", tracks }]), "One Three Four Two");
});

test("the performer is read from the title of a reupload", () => {
  assert.deepEqual(plain(nameOf(song("miraj", "Playboi Carti - Magnolia (Official Audio)"))), { who: "playboi carti", performer: "Playboi Carti", title: "Magnolia", plain: "magnolia", key: "playboi carti|magnolia", altered: false });
  assert.equal(nameOf(song("Playboi Carti", "Magnolia")).key, "playboi carti|magnolia");
  assert.equal(nameOf(song("Queen", "Killer Queen - Remastered 2011", { source: "deezer" })).key, "queen|killer queen");
  assert.equal(nameOf(song("PHARAOH", "Лаллипап (feat. Mnogoznaal)")).key, "pharaoh|лаллипап");
  assert.equal(nameOf(song("OG Buda", "Грусть 2 - OG Buda (feat. MAYOT)")).key, "og buda|грусть 2");
  assert.equal(nameOf(song("OG Buda", "Вливаю - uglystephan OG Buda")).key, "og buda|вливаю");
  assert.equal(nameOf(song("OG Buda", "OG Buda, MAYOT - Мокрый")).key, "og buda|мокрый");
});

test("the same song from two uploaders is one song and the full one is kept", () => {
  const short = song("Playboi Carti", "Magnolia", { preview: true, source: "deezer" });
  const full = song("miraj", "Playboi Carti - Magnolia");
  const got = rank([{ weight: 1, why: "x", tracks: [short] }, { weight: 1, why: "y", tracks: [full] }], { chance: () => 0.5 });
  assert.equal(got.length, 1);
  assert.equal(got[0].track.id, full.id);
});

test("songs with one name do not meet in one mix", () => {
  assert.equal(order([{ weight: 1, why: "x", tracks: [song("PHARAOH", "Black Siemens"), song("Fake", "Black Siemens"), song("B", "Two")] }]), "Black Siemens Two");
});

test("slowed, sped up, covers and type beats stay out", () => {
  const tracks = ["One (slowed + reverb)", "Two sped up", "Three type beat", "Four (кавер)", "Five"].map(t => song("A" + t, t));
  assert.equal(order([{ weight: 1, why: "x", tracks }]), "Five");
  assert.equal(order([{ weight: 1, why: "x", tracks: tracks.slice(0, 1) }], { altered: true }), "One (slowed + reverb)");
});

test("snippets and hour long sets stay out, a song of unknown length does not", () => {
  const tracks = [song("A", "Short", { duration: 31 }), song("B", "Set", { duration: 3600 }), song("C", "Song"), song("D", "Unknown", { duration: 0 })];
  assert.equal(order([{ weight: 1, why: "x", tracks }]), "Song Unknown");
});

test("a preview is measured by the length of its full version", () => {
  assert.equal(order([{ weight: 1, why: "x", tracks: [song("A", "One", { duration: 30, full: 200, preview: true })] }]), "One");
});

test("known songs are skipped", () => {
  assert.equal(order([{ weight: 1, why: "x", tracks: [song("A", "One"), song("B", "Two")] }], { skip: (t, key) => key === "a|one" }), "Two");
});

test("a loved performer rises", () => {
  assert.equal(order([{ weight: 1, why: "x", tracks: [song("A", "One"), song("B", "Two")] }], { love: t => (t.artist === "B" ? 0.8 : 0) }), "Two One");
});

test("the reason is the seed that gave the most", () => {
  const b = song("B", "Two");
  assert.equal(rank([{ weight: 1, why: "weak", tracks: [b] }, { weight: 3, why: "strong", tracks: [b] }], { chance: () => 0.5 })[0].why, "strong");
});

const first = (items, n) => items.slice(0, n);
const brief = seeds => plain(seeds.map(s => [s.track ? s.track.title : s.artist, s.weight]));

test("the song playing now leads, then the own list, likes and performers", () => {
  const seeds = seedsOf({ now: song("A", "Now"), own: [song("B", "Own"), song("C", "Next"), song("D", "Late")], liked: [song("E", "Liked")], artists: ["Loved"] }, first);
  assert.deepEqual(brief(seeds), [["Now", 3], ["Own", 2], ["Next", 2], ["Liked", 1.5], ["A", 2], ["Loved", 1.2]]);
});

test("a song put by the mix does not lead it away", () => {
  const seeds = seedsOf({ now: song("M", "Mixed"), anchor: song("A", "Chosen"), own: [], liked: [], artists: [] }, first);
  assert.deepEqual(brief(seeds), [["Chosen", 3], ["Mixed", 1.5], ["A", 2]]);
});

test("one song is asked about once", () => {
  const now = song("A", "Now");
  assert.deepEqual(brief(seedsOf({ now, own: [now], liked: [now], artists: ["A"] }, first)), [["Now", 3], ["A", 2]]);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../app/js/${path}`, import.meta.url), "utf8");
const plain = v => JSON.parse(JSON.stringify(v));
const Crystal = {
  lib: { untwin: s => s }, store: { get: (k, d) => d, set() {} }, events: { on() {} }, player: {},
  audio: { paused: true, volume: 1 }, registry: { upgraders: [] }
};
const box = vm.createContext({ Crystal });
["artists.js", "gems.js", "bridge.js", "games.js"].forEach(name => vm.runInContext(read(name), box));
const { gems, bridge, games } = Crystal;

const person = name => ({ id: name, name, art: "", fans: 1 });
const map = (near = {}, lists = {}) => ({
  near: async id => (near[id] || []).map(person),
  lists: async id => Object.keys(lists).filter(p => lists[p].includes(id)).map(p => ({ id: p, title: p })),
  songs: async id => lists[id].map(person)
});
const names = path => path.map(x => x.name).join(">");

test("a crystal is always the same for a song and grows with the minutes", () => {
  assert.deepEqual(plain(gems.grow("a\u0001b", 3)), plain(gems.grow("a\u0001b", 3)));
  const faces = [0, 1, 2, 3, 4].map(level => gems.grow("a\u0001b", level).faces.length);
  assert.deepEqual(faces, faces.toSorted((a, b) => a - b));
  assert.deepEqual([10, 30, 299, 300, 1200, 3600, 10800].map(gems.levelOf), [-1, 0, 0, 1, 2, 3, 4]);
  assert.equal(gems.nextOf(20000), null);
  assert.equal(gems.nextOf(300).left, 900);
});

test("minerals come as often as they should and opal is the rarest", () => {
  const count = {};
  for (let i = 0; i < 4000; i++) { const { id } = gems.kindOf(`song ${i}`); count[id] = (count[id] || 0) + 1; }
  for (const { id, share } of gems.KINDS) assert.ok(Math.abs(count[id] / 40 - share) < 3, `${id} ${count[id]}`);
});

test("the color comes from the bright part of the cover", () => {
  const black = Array(60).fill([5, 5, 5, 255]).flat();
  assert.equal(gems.colorOf([...black, 255, 0, 0, 255, 255, 0, 0, 255]).hue, 0);
  assert.ok(gems.colorOf(black).depth < 20);
});

test("a bridge goes through similar artists first", async () => {
  const path = await bridge.find(person("A"), person("B"), map({ A: ["x"], x: ["y"], B: ["y"] }, { p: ["A", "B"] }));
  assert.equal(names(path), "A>x>y>B");
  assert.ok(path.every(x => !x.via));
});

test("strangers meet in a playlist and the road says in which one", async () => {
  const path = await bridge.find(person("A"), person("B"), map({ A: ["x"], B: ["y"], y: ["z"] }, { hits: ["A", "z"] }));
  assert.equal(names(path), "A>z>y>B");
  assert.deepEqual(plain(path.map(x => x.via)), ["", "hits", "", ""]);
  const back = await bridge.find(person("B"), person("A"), map({ A: ["x"], B: ["y"], y: ["z"] }, { hits: ["A", "z"] }));
  assert.deepEqual(plain(back.map(x => [x.name, x.via])), [["B", ""], ["y", ""], ["z", ""], ["A", "hits"]]);
});

test("no road gives nothing, a dead catalog is an error", async () => {
  assert.equal(await bridge.find(person("A"), person("B"), map()), null);
  const dead = async () => { throw new Error("off"); };
  await assert.rejects(bridge.find(person("A"), person("B"), { near: dead, lists: dead, songs: dead }));
});

test("songs of a bridge go in the order of artists without repeats", async () => {
  const top = async id => ["same", 1, 2, 3, 4].map(n => ({ id: n === "same" ? n : `${id}${n}` }));
  const stops = await bridge.collect([person("A"), person("B")], top, { chance: () => 0 });
  assert.deepEqual(plain(stops.map(x => x.tracks.map(t => t.id))), [["same", "A1", "A2"], ["B1", "B2", "B3"]]);
});

const song = (artist, n) => ({ id: `${artist}${n}`, title: `${artist} ${n}`, artist, src: "x" });

test("every question has four different answers and the right one among them", () => {
  const tracks = ["A", "B", "C"].flatMap(a => [1, 2, 3, 4, 5].map(n => song(a, n)));
  const rounds = games.quiz([...tracks, { ...song("A", 1), id: "copy", title: "A 1 (Remix)" }]);
  assert.equal(rounds.length, 10);
  assert.equal(new Set(rounds.map(r => r.answer.id)).size, 10);
  for (const { answer, choices } of rounds) {
    assert.equal(new Set(choices.map(t => t.title)).size, 4);
    assert.ok(choices.includes(answer));
  }
  assert.equal(games.quiz(tracks.slice(0, 3)).length, 0);
  assert.ok(games.points(1, 0) > games.points(8, 0) && games.points(1, 3) > games.points(1, 0));
});

test("a battle leaves one winner and gives everyone a place", () => {
  const tracks = [...Array(19)].map((_, i) => song("A", i));
  const cup = games.cup(tracks, () => 0);
  assert.equal(cup.size, 16);
  let moves = 0;
  while (!cup.done()) { const [a, b] = cup.pair(); cup.pick(+b.id.slice(1) < +a.id.slice(1) ? 1 : 0); moves++; }
  assert.equal(moves, 15);
  const ranks = cup.ranks();
  assert.equal(ranks[0].id, "A0");
  assert.equal(new Set(ranks).size, 16);
  assert.equal(games.cup(tracks.slice(0, 3)), null);
});

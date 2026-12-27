import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../app/js/${path}`, import.meta.url), "utf8");
const Crystal = {
  lib: { untwin: s => s }, store: { get: (k, d) => d, set() {} }, events: { on() {} }, player: {},
  audio: { paused: true, volume: 1 }, registry: { upgraders: [] }
};
const box = vm.createContext({ Crystal });
["artists.js", "games.js"].forEach(name => vm.runInContext(read(name), box));
const { games } = Crystal;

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

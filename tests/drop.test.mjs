import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/drop.js", import.meta.url), "utf8");
const song = id => ({ id, title: `Песня ${id}` });
const plain = x => JSON.parse(JSON.stringify(x));

const world = ({ ids = ["a", "b", "c", "d"], line = {}, name = "Дорога", mine = true } = {}) => {
  const notes = [];
  const on = {};
  const queue = { ids: [], index: -1, playlist: null, ...line };
  const box = { songs: ids.map(song), saves: 0 };
  const Crystal = {
    state: { eco: false },
    lang: { say: text => `по-английски: ${text}` },
    events: { on: (event, fn) => { on[event] = fn; } },
    player: {
      queue: () => ({ ...queue, ids: [...queue.ids] }),
      relay: (next, index) => { Object.assign(queue, { ids: next, index }); }
    },
    ui: {
      countSongs: n => `${n} шт`,
      toast: (text, icon, action) => {
        const note = { text, action, open: true, say: next => { note.text = next; } };
        notes.push(note);
        return note;
      }
    },
    registry: { playlists: new Map() }
  };
  vm.runInNewContext(code, { Crystal, document: { querySelectorAll: () => [] }, matchMedia: () => ({ matches: false }) });
  Crystal.registry.playlists.set("my", {
    name, edit: mine ? () => {} : undefined,
    tracks: () => box.songs || [],
    remove: (t, at) => Crystal.drop.out(t, at, () => box.songs, next => { box.songs = next; box.saves++; })
  });
  return {
    Crystal, notes, box,
    list: () => plain(box.songs.map(t => t.id)),
    line: () => plain([queue.ids, queue.index]),
    press: at => Crystal.drop.song("my", box.songs[at], at),
    undo: (n = 0) => { notes[n].open = false; notes[n].action.run(); },
    play: index => { queue.index = index; on.trackchange(); }
  };
};

test("a song leaves the playlist and comes back to its own place", () => {
  const w = world();
  w.press(1);
  assert.deepEqual(w.list(), ["a", "c", "d"]);
  assert.equal(w.notes.length, 1);
  assert.equal(w.notes[0].text, "Убрано из «Дорога»");
  assert.equal(w.notes[0].action.label, "Вернуть");
  w.undo();
  assert.deepEqual(w.list(), ["a", "b", "c", "d"]);
});

test("of two equal songs only the pressed one leaves", () => {
  const w = world({ ids: ["a", "b", "a", "c"] });
  const [first] = w.box.songs;
  w.press(2);
  assert.deepEqual(w.list(), ["a", "b", "c"]);
  assert.equal(w.box.songs[0], first);
});

test("a song is found by itself when the list has moved under the pointer", () => {
  const w = world();
  w.Crystal.drop.song("my", song("c"), 0);
  assert.deepEqual(w.list(), ["a", "b", "d"]);
  w.Crystal.drop.song("my", song("a"));
  assert.deepEqual(w.list(), ["b", "d"]);
});

test("several songs share one note and all of them come back in order", () => {
  const w = world({ ids: ["a", "b", "c", "d", "e"] });
  w.press(3);
  w.press(0);
  w.press(1);
  assert.deepEqual(w.list(), ["b", "e"]);
  assert.equal(w.notes.length, 1);
  assert.equal(w.notes[0].text, "Убрано из «Дорога»: 3 шт");
  w.undo();
  assert.deepEqual(w.list(), ["a", "b", "c", "d", "e"]);
});

test("a new note starts when the old one is gone", () => {
  const w = world();
  w.press(0);
  w.notes[0].open = false;
  w.press(0);
  assert.equal(w.notes.length, 2);
  assert.equal(w.notes[1].text, "Убрано из «Дорога»");
  w.undo(1);
  assert.deepEqual(w.list(), ["b", "c", "d"]);
});

test("a removed song leaves the line and a returned one takes its place in it", () => {
  const w = world({ line: { ids: ["b", "d", "a", "c"], index: 1, playlist: "my" } });
  w.press(0);
  assert.deepEqual(w.line(), [["b", "d", "c"], 1]);
  w.undo();
  assert.deepEqual(w.line(), [["b", "d", "a", "c"], 1]);
  w.press(1);
  assert.deepEqual(w.line(), [["d", "a", "c"], 0]);
  w.undo(1);
  assert.deepEqual(w.line(), [["b", "d", "a", "c"], 1]);
});

test("the song that plays now plays to the end and does not come round again", () => {
  const w = world({ line: { ids: ["a", "b", "c"], index: 1, playlist: "my" } });
  w.press(1);
  assert.deepEqual(w.line(), [["a", "b", "c"], 1]);
  w.play(2);
  assert.deepEqual(w.line(), [["a", "c"], 1]);
});

test("a line from another place is left alone", () => {
  const w = world({ line: { ids: ["x", "a", "b"], index: 0, playlist: null } });
  w.press(0);
  w.undo();
  w.play(1);
  assert.deepEqual(w.line(), [["x", "a", "b"], 1]);
});

test("a song that is still in the playlist or is back in it stays in the line", () => {
  const twice = world({ ids: ["a", "b", "a"], line: { ids: ["b", "a"], index: 0, playlist: "my" } });
  twice.press(2);
  assert.deepEqual(twice.line(), [["b", "a"], 0]);
  const again = world({ line: { ids: ["a", "b", "c"], index: 1, playlist: "my" } });
  again.press(1);
  again.box.songs.push(song("b"));
  again.play(2);
  assert.deepEqual(again.line(), [["a", "b", "c"], 2]);
});

test("a song or a playlist that is not there changes nothing", () => {
  const w = world();
  w.Crystal.drop.song("my", song("z"), 0);
  w.Crystal.drop.song("gone", song("a"), 0);
  assert.equal(w.box.saves, 0);
  assert.equal(w.notes.length, 0);
});

test("the way back is quiet when the playlist itself is deleted", () => {
  const w = world();
  w.press(0);
  w.box.songs = undefined;
  assert.doesNotThrow(() => w.undo());
  assert.equal(w.box.saves, 1);
});

test("a list of the player is named in the language of the player", () => {
  const w = world({ name: "Недавно слушал", mine: false });
  w.press(0);
  assert.equal(w.notes[0].text, "Убрано из «по-английски: Недавно слушал»");
});

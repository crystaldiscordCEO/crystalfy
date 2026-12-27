import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/shared-lists.js", import.meta.url), "utf8");
const plain = v => JSON.parse(JSON.stringify(v));
const settle = () => new Promise(done => setImmediate(done));
const song = (n, more) => ({ id: `s${n}`, title: `Песня ${n}`, artist: "Луна", duration: 200, engine: "youtube", ref: `r${n}`, ...more });

const world = async ({ mine = [], tracks = [1, 2, 3].map(n => song(n)), answers = {}, session = true, signed = true, kept = {} } = {}) => {
  const calls = [];
  const toasts = [];
  const on = {};
  const pages = [];
  let click = null;
  let place = null;
  const list = { id: "my_a", name: "Дорога", edit() {}, tracks: () => tracks };
  const registry = { playlists: new Map([["my_a", list], ["smart", { id: "smart", smart: true, edit() {}, tracks: () => [] }], ["foreign", { id: "foreign", tracks: () => [] }]]) };
  const saved = { playlists: JSON.stringify([{ id: "my_a" }]) };
  const events = {
    on: (name, fn) => { (on[name] ||= new Set()).add(fn); return () => on[name].delete(fn); },
    emit: (name, data) => on[name]?.forEach(fn => fn(data))
  };
  const rpc = async (name, args) => {
    calls.push([name, plain(args || {})]);
    if (name in answers) return typeof answers[name] === "function" ? answers[name](args) : answers[name];
    return { data: name === "shared_mine" ? mine : [], error: null };
  };
  const state = { queue: [], view: "playlist" };
  const player = { now: null, current: () => player.now };
  const Crystal = {
    account: null, registry, events, player, state,
    store: { raw: k => (k === "auth" ? (session ? "{}" : null) : saved[k] ?? null), get: (k, d) => kept[k] ?? d, set: (k, v) => { kept[k] = plain(v); } },
    ui: { esc: String, render() {}, navigate: (...to) => pages.push(to.join(":")), toast: text => toasts.push(text), confirmInline: btn => btn.armed || ((btn.armed = true), false) },
    lang: { own: x => x },
    explore: { plural: (n, one, few, many) => `${n} ${n === 1 ? one : n > 1 && n < 5 ? few : many}`, addPlace: (type, x) => { place = x; } },
    people: {
      clip: (v, n) => String(v).slice(0, n), safeUrl: u => (/^https:/.test(u || "") ? u : ""),
      pack: t => ({ local: !t.engine && !t.needsMatch && !/^https:/.test(t.src || "") }),
      songOf: ({ id, preview, full, ...t }) => t,
      unpack: s => ({ id: `room_${s.title}`, ...s })
    }
  };
  const document = { addEventListener: (name, fn) => { click = fn; } };
  vm.runInContext(code, vm.createContext({ Crystal, document, console: { warn() {} }, setInterval() {}, setTimeout() {} }));
  const enter = async () => {
    Crystal.account = { id: "me", client: { rpc } };
    events.emit("account", Crystal.account);
    await settle();
  };
  if (signed) await enter();
  const btn = { dataset: { shareList: "my_a" } };
  const press = async () => { click({ target: { closest: () => btn } }); await settle(); };
  const listen = (seconds, from = 0) => { for (let at = from; at <= from + seconds; at++) events.emit("time", at); };
  return { Crystal, shared: Crystal.shared, kept, calls, toasts, pages, registry, saved, state, player, events, list, press, listen, enter, open: id => place.open(id), names: () => calls.map(c => c[0]) };
};

const shown = { data: [{ name: "Ночь", author: "luna", plays: 4, songs: [1, 2, 3].map(n => ({ title: `Песня ${n}`, artist: "Луна", art: `https://x/${n}.jpg` })) }], error: null };

test("only an own playlist gets the button", async () => {
  const { shared } = await world();
  assert.match(shared.button("my_a"), /Показать всем/);
  assert.equal(shared.button("smart"), "");
  assert.equal(shared.button("foreign"), "");
  assert.equal(shared.button("nothing"), "");
});

test("the first press asks, the second shows the playlist to everyone", async () => {
  const w = await world();
  await w.press();
  assert.ok(!w.names().includes("shared_save"));
  await w.press();
  const [, args] = w.calls.find(c => c[0] === "shared_save");
  assert.equal(args.place, "my_a");
  assert.equal(args.title, "Дорога");
  assert.equal(args.list.length, 3);
  assert.match(w.shared.button("my_a"), /Виден всем[\s\S]*0 прослушиваний/);
  assert.equal(w.toasts.at(-1), "Готово, плейлист видят все: 3 трека");
});

test("files from the computer stay home and short links are replaced by a search", async () => {
  const w = await world({ tracks: [song(1), song(2, { preview: true, src: "https://x/cut.mp3", engine: null, full: 215 }), song(3, { engine: null, src: "blob:1" }), song(4)] });
  await w.press();
  await w.press();
  const { list } = w.calls.find(c => c[0] === "shared_save")[1];
  assert.deepEqual(list.map(s => s.title), ["Песня 1", "Песня 2", "Песня 4"]);
  assert.deepEqual([list[1].src, list[1].needsMatch, list[1].duration], [null, true, 215]);
  assert.equal(list[0].ref, "r1");
});

test("two songs are not enough, a guest is asked to sign in", async () => {
  const few = await world({ tracks: [song(1), song(2)] });
  await few.press();
  assert.equal(few.toasts.at(-1), "Для общего плейлиста нужно хотя бы три песни");
  const guest = await world({ signed: false });
  await guest.press();
  assert.deepEqual(guest.pages, ["page:account"]);
});

test("a changed playlist is saved again and an unchanged one is not", async () => {
  const tracks = [1, 2, 3].map(n => song(n));
  const w = await world({ mine: [{ local: "my_a", plays: 7 }], tracks });
  await w.shared.follow();
  assert.ok(!w.names().includes("shared_save"));
  tracks.push(song(4));
  await w.shared.follow();
  await w.shared.follow();
  assert.equal(w.names().filter(n => n === "shared_save").length, 1);
  tracks.splice(0, 2);
  await w.shared.follow();
  assert.equal(w.names().at(-1), "shared_drop");
  assert.match(w.shared.button("my_a"), /Показать всем/);
});

test("songs added right before closing the player reach everyone on the next start", async () => {
  const tracks = [1, 2, 3].map(n => song(n));
  const mine = [{ local: "my_a", plays: 0 }];
  const first = await world({ mine, tracks });
  tracks.push(song(4));
  const next = await world({ mine, tracks, kept: first.kept });
  await settle();
  assert.equal(next.calls.find(c => c[0] === "shared_save")[1].list.length, 4);
  assert.ok(!(await world({ mine, tracks, kept: next.kept })).names().includes("shared_save"));
});

test("a press during a save is not lost", async () => {
  const tracks = [1, 2, 3].map(n => song(n));
  let finish = null;
  const w = await world({ mine: [{ local: "my_a", plays: 0 }], tracks, answers: { shared_save: () => new Promise(done => { finish = () => done({ data: "id", error: null }); }) } });
  tracks.push(song(4));
  const job = w.shared.follow();
  await settle();
  await w.press();
  await w.press();
  assert.ok(!w.names().includes("shared_drop"));
  finish();
  await job;
  await settle();
  assert.equal(w.names().at(-1), "shared_drop");
});

test("a deleted playlist is hidden from everyone, an unloaded one is not", async () => {
  const w = await world({ mine: [{ local: "my_a", plays: 0 }] });
  w.registry.playlists.delete("my_a");
  await w.shared.follow();
  assert.ok(!w.names().includes("shared_drop"));
  w.saved.playlists = "[]";
  await w.shared.follow();
  assert.equal(w.names().at(-1), "shared_drop");
});

test("a play is counted once after thirty seconds, from the page or from the cover", async () => {
  const w = await world({ answers: { shared_open: shown } });
  const { tracks, info } = await w.open("one");
  assert.equal(info.about, "luna · 3 трека · 4 прослушивания");
  w.state.queue = tracks.map(t => t.id).reverse();
  w.player.now = tracks[0];
  w.events.emit("list");
  w.listen(20);
  assert.ok(!w.names().includes("shared_played"));
  w.events.emit("trackchange");
  w.player.now = tracks[1];
  w.listen(12);
  w.listen(60);
  assert.deepEqual(w.calls.filter(c => c[0] === "shared_played"), [["shared_played", { which: "one" }]]);
});

test("a jump along the song and another list do not count", async () => {
  const w = await world({ answers: { shared_open: shown } });
  const { tracks } = await w.open("one");
  w.state.queue = tracks.map(t => t.id);
  w.player.now = tracks[0];
  w.events.emit("list");
  [0, 1, 90, 91, 170].forEach(at => w.events.emit("time", at));
  assert.ok(!w.names().includes("shared_played"));
  w.state.queue = ["x", "y", "z"];
  w.events.emit("list");
  w.listen(60);
  assert.ok(!w.names().includes("shared_played"));
});

test("the most played lists are asked once in five minutes", async () => {
  const w = await world({ answers: { shared_top: { data: [{ id: "a", name: "Ночь", author: "luna", size: 9, plays: 0, arts: ["https://x/1.jpg", "javascript:1"] }], error: null } } });
  assert.equal(w.shared.known(), null);
  const [card] = plain(await w.shared.top());
  await w.shared.top();
  assert.equal(w.shared.known().length, 1);
  assert.equal(w.names().filter(n => n === "shared_top").length, 1);
  assert.deepEqual([card.type, card.title, card.sub, card.arts], ["shared", "Ночь", "luna · 9 треков", ["https://x/1.jpg"]]);
});

test("the shelf waits for the account on start and is empty for a guest", async () => {
  const w = await world({ signed: false, answers: { shared_top: { data: [{ id: "a", name: "Ночь", author: "luna", size: 9, plays: 0 }], error: null } } });
  const job = w.shared.top();
  await settle();
  assert.deepEqual(w.names(), []);
  await w.enter();
  assert.equal((await job).length, 1);
  const guest = await world({ signed: false, session: false });
  assert.deepEqual(plain(await guest.shared.top()), []);
});

test("an old server hides the button and the shelf", async () => {
  const none = { data: null, error: { code: "PGRST202", message: "no function" } };
  const w = await world({ answers: { shared_mine: none, shared_top: none } });
  assert.equal(w.shared.button("my_a"), "");
  assert.equal(w.shared.ready(), false);
  assert.deepEqual(plain(await w.shared.top()), []);
});

test("a hidden list says that the author does not show it", async () => {
  const w = await world({ answers: { shared_open: { data: [], error: null } } });
  await assert.rejects(w.open("one"), /Автор больше не показывает/);
});

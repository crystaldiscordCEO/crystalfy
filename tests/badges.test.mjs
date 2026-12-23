import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/badges.js", import.meta.url), "utf8");
const world = (kept = {}, liked = []) => {
  const box = new Map(Object.entries(kept));
  const said = [];
  const Crystal = {
    store: { get: (k, d) => (box.has(k) ? structuredClone(box.get(k)) : d), set: (k, v) => { box.set(k, structuredClone(v)); return true; } },
    state: { liked: new Set(liked) },
    events: { on() {}, emit: (name, data) => said.push([name, data]) },
    ui: { esc: s => String(s) },
    customThemes: { list: () => [] }
  };
  vm.runInContext(code, vm.createContext({ Crystal, setTimeout() {}, clearTimeout() {}, setInterval() {}, Date, structuredClone }));
  return { badges: Crystal.badges, box, said };
};
const plain = value => JSON.parse(JSON.stringify(value));
const stats = data => ({ "plugin.stats.data": { tracks: {}, artists: {}, days: {}, ...data } });
const plays = n => ({ tracks: { a: { plays: n - 3, sec: 0 }, b: { plays: 3, sec: 0 } } });
const ids = badges => Object.keys(badges.earned()).sort();

test("a badge comes exactly at its goal and stays", () => {
  const before = world(stats(plays(99)));
  before.badges.check(true);
  assert.ok(!ids(before.badges).includes("tracks-1"));
  const { badges, box, said } = world(stats(plays(1000)));
  badges.check(true);
  assert.deepEqual(ids(badges).filter(id => id.startsWith("tracks")), ["tracks-1", "tracks-2"]);
  assert.ok(said.some(([name, list]) => name === "badges" && list.includes("tracks-2")));
  box.set("plugin.stats.data", { tracks: {}, artists: {}, days: {} });
  badges.check(true);
  assert.ok(ids(badges).includes("tracks-2"));
});

test("days in a row are counted across months and short days break the row", () => {
  const row = world(stats({ days: { "2026-10-30": 300, "2026-10-31": 300, "2026-11-01": 300 } }));
  row.badges.check(true);
  assert.ok(ids(row.badges).includes("streak-1"));
  const broken = world(stats({ days: { "2026-10-30": 300, "2026-10-31": 5, "2026-11-01": 300, "2026-11-02": 300 } }));
  broken.badges.check(true);
  assert.ok(!ids(broken.badges).includes("streak-1"));
});

test("night and morning hours give their own badges", () => {
  const hours = Array(24).fill(0);
  hours[2] = 5 * 3600;
  const night = world(stats({ months: { "2026-12": { hours } } }));
  night.badges.check(true);
  assert.deepEqual(ids(night.badges), ["owl"]);
});

test("the winter badge needs a song inside the holidays", () => {
  const early = world(stats({ days: { "2026-12-19": 900 } }));
  early.badges.check(true);
  assert.deepEqual(ids(early.badges), []);
  const inside = world(stats({ days: { "2026-12-31": 900 } }));
  inside.badges.check(true);
  assert.deepEqual(ids(inside.badges), ["winter-26"]);
});

test("a mark from a room never goes down", () => {
  const { badges } = world();
  badges.mark("dj", 2);
  badges.mark("dj", 1);
  assert.ok(!ids(badges).includes("dj"));
  badges.mark("dj", 3);
  badges.mark("friends", 1);
  assert.deepEqual(ids(badges), ["dj", "friends"]);
});

test("special badges show only when the server confirms them", () => {
  const { badges } = world();
  assert.deepEqual(plain(badges.shown({ badges: ["owner", "tracks-1", "boom", "constructor"], honors: ["first"] })), ["tracks-1"]);
  assert.deepEqual(plain(badges.shown({ badges: ["owner", "plus"], honors: ["owner", "first", "plus-3"], look: {} })), ["owner", "plus-3"]);
  assert.deepEqual(plain(badges.shown({ badges: ["plus"], honors: ["first"] })), ["first"]);
});

test("special badges are worn from the start and nobody has to choose them", () => {
  const { badges } = world();
  assert.deepEqual(plain(badges.shown({ badges: [], honors: ["owner", "first", "plus-12"], look: {} })), ["owner", "first", "plus-12"]);
  assert.deepEqual(plain(badges.shown(null)), []);
});

test("three badges are free and Plus shows six", () => {
  const { badges } = world();
  const many = ["tracks-1", "hours-1", "streak-1", "likes-1", "artists-1", "owl", "lark"];
  assert.equal(badges.shown({ badges: many, honors: [] }).length, 3);
  assert.equal(badges.shown({ badges: many, honors: [], look: {} }).length, 6);
});

test("the list says how much is left", () => {
  const { badges } = world(stats(plays(140)), Array.from({ length: 10 }, (_, i) => "t" + i));
  badges.check(true);
  const list = plain(badges.list({ badges: [], honors: ["first"] }));
  const of = id => list.find(b => b.id === id);
  assert.deepEqual([of("first").got, of("tracks-1").got, of("tracks-1").have, of("tracks-1").need, of("tracks-1").next], [true, true, 140, 1000, "Меломан"]);
  assert.deepEqual([of("likes-1").got, of("likes-1").have, of("likes-1").need], [false, 10, 25]);
  assert.ok(!of("owner"));
});

test("wearing and taking off", () => {
  const { badges } = world(stats(plays(1000)), []);
  badges.check(true);
  const me = { badges: [], honors: ["first", "plus-3"], look: {} };
  const of = id => badges.list(me).find(b => b.id === id);
  assert.deepEqual(plain(badges.toggled(me, of("tracks-2"))), ["first", "plus", "tracks-2"]);
  assert.deepEqual(plain(badges.toggled(me, of("plus-3"))), ["first"]);
  assert.deepEqual(plain(badges.toggled({ badges: ["tracks-1"], honors: [] }, of("tracks-2"))), ["none"]);
  assert.deepEqual(plain(badges.shown({ badges: ["none"], honors: ["first"] })), []);
  assert.equal(badges.toggled({ badges: ["owl", "lark", "dj"], honors: [] }, of("tracks-2")), null);
});

test("a worn badge grows with its ladder", () => {
  const { badges } = world();
  assert.deepEqual(plain(badges.raised({ badges: ["owl", "tracks-1"] }, ["tracks-2", "hours-1"])), ["owl", "tracks-2"]);
  assert.equal(badges.raised({ badges: ["tracks-3"] }, ["tracks-2"]), null);
  assert.equal(badges.raised({ badges: [] }, ["tracks-2"]), null);
});

test("a badge can tell what it is for, with its level", () => {
  const { badges } = world();
  const about = id => plain(badges.about(id));
  assert.deepEqual(about("tracks-2"), { title: "Меломан", text: "1000 включенных песен", kind: "Уровень 2 из 3", metal: "silver" });
  assert.equal(about("owner").kind, "Особый значок");
  assert.equal(about("plus-6").kind, "Подписка");
  assert.equal(about("winter-26").kind, "Сезонный значок");
  assert.equal(about("owl").kind, "За музыку");
  assert.equal(about("dj").kind, "За компанию");
  assert.equal(badges.about("constructor"), null);
  assert.equal(badges.about(""), null);
});

test("the words fit any profile, not only mine", () => {
  const { badges } = world();
  for (const id of Object.keys(badges.all)) assert.doesNotMatch(badges.about(id).text, /тебя|твой|твоя|твоей|—/, id);
});

test("a drawn badge has a name for a screen reader and no system hint", () => {
  const { badges } = world();
  const html = badges.art("owl", 26);
  assert.match(html, /aria-label="Сова"/);
  assert.doesNotMatch(html, /title=/);
});

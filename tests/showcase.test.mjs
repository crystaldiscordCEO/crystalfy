import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/showcase.js", import.meta.url), "utf8");
const amount = (html, what) => html.split(what).length - 1;
const plain = x => JSON.parse(JSON.stringify(x));
const song = (title, more = {}) => ({ title, artist: "Порт", art: "https://art.test/1.jpg", provider: "audius", ...more });
const tick = () => new Promise(done => setImmediate(done));

const world = ({ plus = true, rows = {}, liked = [], now = null } = {}) => {
  const it = { calls: [], toasts: [], needed: [], played: [], painted: 0, rows, refusal: null, hooks: {}, outside: {}, time: 1e12, plus, pops: [], refreshed: 0 };
  const rpc = async (name, args) => {
    it.calls.push([name, plain(args)]);
    if (it.refusal) return { data: null, error: it.refusal };
    if (name === "showcase_save") { it.rows.me = plain(args.list); return { data: null, error: null }; }
    return { data: it.rows[args.who] ?? null, error: null };
  };
  const Crystal = {
    lang: { code: "ru", locale: "ru", say: text => text, own: text => text, now() {} },
    account: { id: "me", client: { rpc } },
    ui: { esc: s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), toast: text => it.toasts.push(text), sourceName: s => (s.provider === "audius" ? "Audius" : "Crystalfy"), popover: (anchor, items, title) => it.pops.push({ items, title }) },
    lib: { coverFor: key => ({ css: `cover(${key})` }) },
    people: { me: { id: "me" }, clip: (v, n) => String(v ?? "").slice(0, n), safeUrl: u => (/^https:/.test(u || "") ? u : ""), pack: t => ({ local: !!t.local }), songOf: t => ({ title: t.title, artist: t.artist, art: t.art, provider: t.provider, ...(t.link ? { link: t.link } : {}) }), unpack: s => ({ id: "room_" + s.title, ...s }) },
    plus: { active: () => it.plus, need: id => { if (!it.plus) it.needed.push(id); return it.plus; }, addFeature: f => { it.feature = f; }, refresh: async () => { it.refreshed++; }, tag: "Plus" },
    profile: { edit() {} },
    player: { current: () => now, playList: (list, i) => it.played.push([list.map(t => t.title), i]) },
    state: { tracks: liked, liked: new Set(liked.map(t => t.id)) },
    events: { on(name, fn) { (it.hooks[name] ||= []).push(fn); }, emit(name) { if (name === "showcase") it.painted++; } }
  };
  const document = { addEventListener(name, fn) { (it.outside[name] ||= []).push(fn); } };
  vm.runInContext(code, vm.createContext({ Crystal, document, CRYSTALFY_ART: (u, size) => `${u}?${size}`, console: { warn() {} }, setTimeout, Date: class extends Date { static now() { return it.time; } } }));
  it.case = Crystal.showcase;
  it.account = who => { Crystal.account = who; it.hooks.account.forEach(fn => fn(who)); };
  it.press = (what, dataset) => it.outside.click.forEach(fn => fn({ target: { closest: sel => (sel === `[data-${what}]` ? { dataset } : null) } }));
  it.titles = id => plain(it.case.songs(id)).map(s => s.title);
  return it;
};

test("a friend's songs are asked for once and stand as covers in their order", async () => {
  const it = world({ rows: { luna: [song("Ночь <1>"), song("День", { art: "javascript:x" })] } });
  assert.equal(it.case.view("luna"), "");
  assert.deepEqual(await Promise.all([it.case.load("luna"), it.case.load("luna")]), [true, true]);
  assert.equal(await it.case.load("luna"), false);
  assert.equal(it.calls.length, 1);
  const html = it.case.view("luna");
  assert.ok(html.indexOf("Ночь &#60;1&#62;") < html.indexOf("День"));
  assert.equal(amount(html, "data-case-song"), 2);
  assert.equal(amount(html, "<img"), 1);
  assert.match(html, /cover\(Порт\)/);
  assert.match(html, /Audius/);
  assert.doesNotMatch(html, /javascript/);
  it.time += 61000;
  assert.equal(await it.case.load("luna"), false);
  assert.equal(it.calls.length, 2);
});

test("a click plays the showcase from the chosen song", async () => {
  const it = world({ rows: { luna: [song("Ночь"), song("День")] } });
  await it.case.load("luna");
  it.press("case-song", { caseSong: "1", caseOf: "luna" });
  assert.deepEqual(plain(it.played), [[["Ночь", "День"], 1]]);
});

test("a song is added to the end, a double and the seventh are refused with a word", async () => {
  const it = world({ rows: { me: [song("1"), song("2"), song("3"), song("4")] } });
  await it.case.add(song("5"));
  assert.deepEqual(it.titles("me"), ["1", "2", "3", "4", "5"]);
  assert.equal(it.painted, 1);
  await it.case.add(song("5"));
  assert.match(it.toasts.at(-1), /уже/);
  await it.case.add(song("6"));
  await it.case.add(song("7"));
  assert.match(it.toasts.at(-1), /шесть/i);
  assert.deepEqual(it.rows.me.map(s => s.title), ["1", "2", "3", "4", "5", "6"]);
});

test("the same name from another place is another song", async () => {
  const it = world({ rows: { me: [song("Ночь", { link: "https://a.test/1" })] } });
  await it.case.add(song("Ночь", { link: "https://b.test/1" }));
  await it.case.add(song("Ночь", { link: "https://a.test/1" }));
  assert.deepEqual(it.rows.me.map(s => s.link), ["https://a.test/1", "https://b.test/1"]);
});

test("a song from the computer is not put up, nobody could hear it", async () => {
  const it = world();
  await it.case.add(song("Мое", { local: true }));
  assert.equal(it.toasts.length, 1);
  assert.equal(it.calls.filter(([name]) => name === "showcase_save").length, 0);
});

test("a slot moves its song to the front, changes it and takes it away", async () => {
  const liked = [{ id: "a", ...song("А") }, { id: "2", ...song("2") }];
  const it = world({ rows: { me: [song("1"), song("2"), song("3")] }, liked });
  await it.case.load("me");
  const run = async (i, label) => {
    it.case.choose({}, i);
    it.pops.at(-1).items.find(x => x.label === label).run();
    await tick();
  };
  await run(2, "Поставить первой");
  assert.deepEqual(it.titles("me"), ["3", "1", "2"]);
  await run(1, "Убрать");
  assert.deepEqual(it.titles("me"), ["3", "2"]);
  await run(0, "Заменить");
  await new Promise(done => setTimeout(done, 5));
  assert.deepEqual(plain(it.pops.at(-1).items.map(x => x.label)), ["А"]);
  it.pops.at(-1).items[0].run();
  await tick();
  assert.deepEqual(it.titles("me"), ["А", "2"]);
  const windows = it.pops.length;
  it.case.choose({}, 5);
  assert.equal(it.pops.length, windows);
  assert.match(it.toasts.at(-1), /лайк/);
});

test("in the editor the cover itself is the answer, from the menu a word is needed", async () => {
  const it = world({ rows: { me: [song("1")] }, now: { id: "n", ...song("Сейчас") } });
  await it.case.load("me");
  it.case.choose({}, 1);
  it.pops.at(-1).items[0].run();
  await tick();
  assert.deepEqual(it.titles("me"), ["1", "Сейчас"]);
  it.case.choose({}, 1);
  it.pops.at(-1).items.at(-1).run();
  await tick();
  assert.deepEqual(it.titles("me"), ["1"]);
  assert.deepEqual(it.toasts, []);
  it.case.offer(song("2"))[0].run();
  await tick();
  assert.equal(it.toasts.length, 1);
});

test("without Plus nothing is saved and friends do not see it, the songs stay in the editor", async () => {
  const it = world({ plus: false, rows: { me: [song("1"), song("2")] } });
  await it.case.load("me");
  assert.equal(it.case.view("me"), "");
  assert.equal(amount(it.case.slots(), 'data-case-slot="'), 6);
  assert.match(it.case.slots(), /Порт/);
  it.case.choose({}, 2);
  assert.deepEqual(it.needed, ["showcase"]);
  assert.equal(it.pops.length, 0);
  assert.equal(it.case.offer(song("9")).length, 0);
});

test("the playlist menu can put a song up and take it down", async () => {
  const it = world({ rows: { me: [song("1")] } });
  await it.case.load("me");
  const [add] = it.case.offer(song("2"));
  assert.equal(add.active, false);
  add.run();
  await tick();
  assert.deepEqual(it.titles("me"), ["1", "2"]);
  const [drop] = it.case.offer(song("1"));
  assert.equal(drop.active, true);
  drop.run();
  await tick();
  assert.deepEqual(it.titles("me"), ["2"]);
  assert.equal(it.case.offer(song("3", { local: true })).length, 0);
});

test("a failed save changes nothing, a lapsed Plus is noticed", async () => {
  const it = world({ rows: { me: [song("1")] } });
  await it.case.load("me");
  it.refusal = { message: "fetch failed" };
  await it.case.add(song("2"));
  assert.deepEqual(it.titles("me"), ["1"]);
  assert.equal(it.toasts.length, 1);
  assert.equal(it.refreshed, 0);
  it.refusal = { message: "plus" };
  await it.case.add(song("2"));
  assert.equal(it.refreshed, 1);
});

test("an older server without a showcase hides it and is not asked again", async () => {
  const it = world();
  it.refusal = { code: "PGRST202", message: "no function" };
  assert.equal(await it.case.load("luna"), false);
  assert.equal(await it.case.load("mira"), false);
  assert.equal(it.calls.length, 1);
  assert.equal(it.case.slots(), "");
  assert.equal(it.case.offer(song("1")).length, 0);
});

test("another account starts clean", async () => {
  const it = world({ rows: { me: [song("1")] } });
  await it.case.load("me");
  it.account(null);
  assert.deepEqual(it.titles("me"), []);
  assert.equal(await it.case.load("me"), false);
  assert.equal(it.calls.length, 1);
});

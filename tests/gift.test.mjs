import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/gift.js", import.meta.url), "utf8");
const MIRA = { id: "mira", nickname: "mira" };

const world = ({ friends = [MIRA], signedIn = true, offer = { open: true, month: 100, year: 750 } } = {}) => {
  const it = { toasts: [], asked: [], opened: [], places: [], seen: [], bursts: [], rings: 0, chats: [], refreshed: 0, got: [], given: [], refusal: "", ticks: [], later: [], now: 1e12, hooks: {} };
  const settle = async () => {
    for (let i = 0; i < 12; i++) {
      await null;
      const due = it.later.filter(t => t.at <= it.now);
      it.later = it.later.filter(t => t.at > it.now);
      due.forEach(t => t.fn());
    }
  };
  const make = () => {
    const el = { innerHTML: "", className: "", dataset: {}, hooks: {}, children: [], append(child) { el.children.push(child); }, classList: { add() {}, toggle() {} }, setAttribute() {}, addEventListener(name, fn) { el.hooks[name] = fn; }, remove() { it.shown = it.shown.filter(x => x !== el); }, querySelector: () => null };
    return el;
  };
  it.shown = [];
  const document = { createElement: make, body: { append(el) { it.shown.push(el); } }, addEventListener() {}, removeEventListener() {} };
  const client = { rpc: async (name, args) => {
    if (name === "plus_gifts") return it.old ? { data: null, error: { code: "PGRST202" } } : { data: { got: it.got, given: it.given }, error: null };
    it.seen.push(...args.ids);
    return { data: null, error: null };
  } };
  const Crystal = {
    account: signedIn ? { id: "asd", client } : null,
    ui: { esc: String, toast: text => it.toasts.push(text), navigate: async (...to) => { it.places.push(to.join(":")); } },
    events: { on(name, fn) { (it.hooks[name] ||= []).push(fn); } },
    profile: { avatar: p => `(${p.nickname})`, nameOf: p => p.nickname, edit: tab => it.places.push("edit:" + tab) },
    people: { load: async () => false },
    plus: {
      offer: async () => offer, dollars: { month: "2 $", year: "15 $" }, terms: "https://terms.test", explain: e => `!${e.message}`, tag: "", refresh: async () => { it.refreshed++; },
      ask: async body => { it.asked.push(body); if (it.refusal) throw new Error(it.refusal); return { url: "https://t.me/$1", name: "mira" }; }
    },
    sparks: { burst: (host, kind) => it.bursts.push(kind) },
    chime: { ring: () => it.rings++ },
    knock: { flash() {} },
    friends: { list: () => friends, chat: id => it.chats.push(id) }
  };
  const window = { open: url => it.opened.push(url) };
  vm.runInContext(code, vm.createContext({ Crystal, window, document, console: { warn() {} }, Date: class extends Date { static now() { return it.now; } }, setInterval: fn => it.ticks.push(fn), clearInterval() { it.ticks.length = 0; }, setTimeout: (fn, ms = 0) => it.later.push({ fn, at: it.now + ms }) }));
  it.gift = Crystal.gift;
  it.press = async (what, value = "") => {
    const el = it.shown.at(-1);
    el.hooks.click({ target: { closest: sel => (sel === `[data-${what}]` ? { dataset: { [what.replace(/-(\w)/g, (_, c) => c.toUpperCase())]: value } } : null) } });
    await settle();
  };
  it.pass = async seconds => { it.now += seconds * 1000; it.ticks.slice().forEach(fn => fn()); await settle(); };
  it.html = () => it.shown.at(-1)?.children[0].innerHTML || "";
  it.emit = async (name, data) => { (it.hooks[name] || []).forEach(fn => fn(data)); await settle(); };
  return it;
};

test("a gift for a friend: a year or a month, the price is plain and it does not renew", async () => {
  const it = world();
  await it.gift.open(MIRA);
  assert.match(it.html(), /mira/);
  assert.match(it.html(), /<b>100</);
  assert.match(it.html(), /не продлевается/);
  await it.press("gift-plan", "year");
  assert.match(it.html(), /<b>750</);
  await it.press("gift-pay");
  assert.deepEqual(it.asked.map(x => ({ ...x })), [{ act: "gift", plan: "year", to: "mira" }]);
  assert.deepEqual(it.opened, ["https://t.me/$1"]);
  assert.match(it.html(), /Жду оплату/);
});

test("the window sees the payment by itself, an older gift is not mistaken for it", async () => {
  const it = world();
  it.given = [{ id: "old", to: "mira", name: "mira", days: 30 }];
  await it.gift.open(MIRA);
  await it.press("gift-pay");
  await it.pass(4);
  assert.match(it.html(), /Жду оплату/);
  it.given = [...it.given, { id: "other", to: "kai", name: "kai", days: 30 }];
  await it.pass(4);
  assert.match(it.html(), /Жду оплату/);
  it.given = [...it.given, { id: "new", to: "mira", name: "mira", days: 365 }];
  await it.pass(4);
  assert.match(it.html(), /Подарок у mira/);
  assert.deepEqual(it.bursts, ["confetti"]);
  assert.equal(it.ticks.length, 0);
});

test("a closed window still tells about the payment, and it does not wait forever", async () => {
  const it = world();
  await it.gift.open(MIRA);
  await it.press("gift-pay");
  await it.press("x");
  assert.equal(it.shown.length, 0);
  it.given = [{ id: "new", to: "mira", name: "mira", days: 30 }];
  await it.pass(4);
  assert.match(it.toasts.at(-1), /Подарок у mira/);
  await it.gift.open(MIRA);
  await it.press("gift-pay");
  await it.pass(16 * 60);
  assert.equal(it.ticks.length, 0);
  assert.doesNotMatch(it.html(), /Жду оплату/);
});

test("what went wrong is said and the button works again", async () => {
  const it = world();
  it.refusal = "friend";
  await it.gift.open(MIRA);
  await it.press("gift-pay");
  assert.equal(it.toasts.length, 1);
  assert.equal(it.opened.length, 0);
  assert.doesNotMatch(it.html(), /disabled/);
  const shut = world({ offer: { open: false, month: 100, year: 750 } });
  await shut.gift.open(MIRA);
  assert.match(shut.html(), /disabled/);
  assert.match(shut.html(), /скоро откроется/);
});

test("without a chosen friend the window asks who, without an account it leads to it", async () => {
  const it = world({ friends: [MIRA, { id: "kai", nickname: "kai" }] });
  await it.gift.open();
  assert.match(it.html(), /data-gift-to="mira"/);
  assert.match(it.html(), /data-gift-to="kai"/);
  assert.doesNotMatch(it.html(), /data-gift-pay/);
  await it.press("gift-to", "kai");
  await it.press("gift-pay");
  assert.equal(it.asked[0].to, "kai");
  const lonely = world({ friends: [] });
  await lonely.gift.open();
  await lonely.press("gift-find");
  assert.deepEqual(lonely.places, ["page:friends"]);
  assert.equal(lonely.shown.length, 0);
  const nobody = world({ signedIn: false });
  await nobody.gift.open(MIRA);
  assert.equal(nobody.shown.length, 0);
  assert.deepEqual(nobody.places, ["page:account"]);
});

test("a present waits in its box until it is opened, then it is thanked for and never comes back", async () => {
  const it = world();
  it.got = [{ id: "a", from: "mira", name: "mira", days: 30, at: "2026-12-24T00:00:00Z" }];
  await it.emit("account", { id: "asd" });
  assert.equal(it.shown.length, 1);
  assert.match(it.html(), /mira/);
  assert.equal(it.rings, 1);
  assert.deepEqual(it.seen, []);
  await it.emit("gift");
  assert.equal(it.shown.length, 1);
  await it.press("gift-unbox");
  assert.match(it.html(), /месяц/);
  assert.deepEqual(it.seen, ["a"]);
  assert.deepEqual(it.bursts, ["confetti"]);
  assert.ok(it.refreshed > 0);
  await it.press("gift-thanks");
  assert.deepEqual(it.chats, ["mira"]);
  assert.equal(it.shown.length, 0);
});

test("two presents come one after another, a stranger is not thanked in a chat", async () => {
  const it = world({ friends: [] });
  it.got = [{ id: "a", from: null, name: null, days: 365 }, { id: "b", from: "mira", name: "mira", days: 30 }];
  await it.emit("account", { id: "asd" });
  assert.match(it.html(), /Тебе подарок/);
  await it.press("gift-unbox");
  assert.match(it.html(), /год/);
  assert.doesNotMatch(it.html(), /data-gift-thanks/);
  await it.press("x");
  assert.equal(it.shown.length, 1);
  assert.match(it.html(), /mira/);
  await it.press("gift-unbox");
  assert.deepEqual(it.seen, ["a", "b"]);
  await it.press("gift-dress");
  assert.deepEqual(it.places, ["edit:sets"]);
  assert.equal(it.shown.length, 0);
});

test("a present that was put aside unopened waits for the next time", async () => {
  const it = world();
  it.got = [{ id: "a", from: "mira", name: "mira", days: 30 }];
  await it.emit("account", { id: "asd" });
  await it.press("x");
  assert.deepEqual(it.seen, []);
  assert.equal(it.shown.length, 0);
  await it.emit("gift");
  assert.equal(it.shown.length, 0);
  await it.emit("account", null);
  await it.emit("account", { id: "asd" });
  assert.equal(it.shown.length, 1);
});

test("a server without gifts and a flood of signals do no harm", async () => {
  const it = world();
  it.old = true;
  await it.emit("account", { id: "asd" });
  assert.equal(it.shown.length, 0);
  assert.equal(it.toasts.length, 0);
  const busy = world();
  let calls = 0;
  const rpc = busy.gift && busy.hooks.gift;
  assert.ok(rpc?.length);
  const real = busy.got;
  Object.defineProperty(busy, "got", { get() { calls++; return real; } });
  for (let i = 0; i < 50; i++) await busy.emit("gift");
  assert.ok(calls <= 2, String(calls));
});

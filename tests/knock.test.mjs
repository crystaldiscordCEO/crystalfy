import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/knock.js", import.meta.url), "utf8");

const world = () => {
  const ticks = [];
  const flashes = [];
  let away = false;
  let now = 1e12;
  const make = () => {
    const el = { innerHTML: "", className: "", children: [], hooks: {}, classList: { add() {} }, setAttribute() {}, addEventListener(name, fn) { el.hooks[name] = fn; }, append(...more) { more.forEach(m => { m.parent = el; el.children.push(m); }); }, prepend(m) { m.parent = el; el.children.unshift(m); }, remove() { if (el.parent) el.parent.children = el.parent.children.filter(c => c !== el); } };
    return el;
  };
  const body = make();
  const document = { createElement: make, body };
  const Crystal = { ui: { esc: String }, profile: { avatar: p => `(${p.nickname})`, nameOf: p => p.nickname }, people: { load: async () => false }, pace: { away: () => away } };
  const window = { __TAURI__: { window: { UserAttentionType: { Informational: 2 }, getCurrentWindow: () => ({ requestUserAttention: async type => { flashes.push(type); } }) } } };
  vm.runInContext(code, vm.createContext({ Crystal, window, document, Date: { now: () => now }, setInterval: fn => { ticks.push(fn); return 1; }, clearInterval() { ticks.length = 0; }, setTimeout: fn => fn() }));
  const box = () => body.children[0];
  const press = (el, what) => el.hooks.click({ target: { closest: sel => (sel === `[data-${what}]` ? {} : null) } });
  return { knock: Crystal.knock, shown: () => box()?.children || [], press, flashes, leave: v => { away = v; }, pass: s => { for (let i = 0; i < s; i++) { now += 1000; ticks.slice().forEach(fn => fn()); } } };
};
const guest = { key: "a", who: { id: "bob", nickname: "Боб" }, text: "зовет слушать вместе", yes: "Зайти" };

test("a yes runs once and the card leaves", () => {
  const { knock, shown, press } = world();
  let done = 0;
  knock.show({ ...guest, run: () => done++ });
  assert.equal(shown().length, 1);
  assert.match(shown()[0].innerHTML, /Боб/);
  press(shown()[0], "yes");
  assert.equal(done, 1);
  assert.equal(shown().length, 0);
});

test("a no and running out of time are different things", () => {
  const { knock, shown, press, pass } = world();
  let refused = 0;
  knock.show({ ...guest, skip: () => refused++ });
  press(shown()[0], "no");
  assert.equal(refused, 1);
  knock.show({ ...guest, skip: () => refused++ });
  pass(60);
  assert.equal(shown().length, 0);
  assert.equal(refused, 1);
});

test("the card waits while nobody looks but not forever", () => {
  const { knock, shown, pass, leave, flashes } = world();
  leave(true);
  knock.show(guest);
  assert.deepEqual(flashes, [2]);
  pass(300);
  assert.equal(shown().length, 1);
  leave(false);
  pass(60);
  assert.equal(shown().length, 0);
  leave(true);
  knock.show(guest);
  pass(601);
  assert.equal(shown().length, 0);
});

test("the same key replaces its card and there are never more than three", () => {
  const { knock, shown, flashes } = world();
  knock.show(guest);
  knock.show({ ...guest, text: "снова зовет" });
  assert.equal(shown().length, 1);
  assert.match(shown()[0].innerHTML, /снова зовет/);
  ["b", "c", "d"].forEach(key => knock.show({ ...guest, key, text: key }));
  assert.equal(shown().length, 3);
  assert.ok(!shown().some(el => /снова/.test(el.innerHTML)));
  assert.equal(flashes.length, 0);
  knock.close("c");
  assert.equal(shown().length, 2);
  knock.close("нет такого");
  knock.clear();
  assert.equal(shown().length, 0);
});

test("a card without a person has its own title", () => {
  const { knock, shown } = world();
  knock.show({ key: "share", icon: "<svg/>", title: "Показать друзьям, что ты слушаешь?", text: "Увидят только они", yes: "Показывать", no: "Не надо" });
  assert.match(shown()[0].innerHTML, /Показать друзьям/);
  assert.match(shown()[0].innerHTML, /Не надо/);
});

test("a message leaves sooner than an invitation", () => {
  const { knock, shown, pass } = world();
  knock.show({ ...guest, key: "msg", life: 12 });
  knock.show(guest);
  pass(13);
  assert.equal(shown().length, 1);
  assert.match(shown()[0].innerHTML, /зовет слушать вместе/);
});

test("the taskbar calls only when nobody looks", () => {
  const { knock, leave, flashes } = world();
  knock.flash();
  assert.equal(flashes.length, 0);
  leave(true);
  knock.flash();
  assert.deepEqual(flashes, [2]);
});

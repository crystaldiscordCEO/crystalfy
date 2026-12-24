import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = name => fs.readFileSync(new URL(`../app/js/${name}.js`, import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../app/css/app.css", import.meta.url), "utf8");
const drawn = [...read("decor").split("const EFFECTS")[1].matchAll(/^    (\w+): \{ name: "/gm)].map(m => m[1]);

const stage = () => {
  const shown = [];
  const timers = [];
  const Crystal = {
    state: { eco: false },
    pace: { away: () => false },
    ui: { esc: s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`) },
    profile: { avatar: p => `(${p.nickname})` },
    looks: { styled: (name, style) => `[${style}|${name}]` }
  };
  const document = {
    body: { append: el => shown.push(el) },
    createElement: () => ({ style: { setProperty() {} }, dataset: {}, classList: { add() {} }, setAttribute() {}, remove() { shown.splice(shown.indexOf(this), 1); } })
  };
  const calm = { matches: false };
  const context = vm.createContext({ Crystal, document, matchMedia: () => calm, setTimeout: (work, ms) => timers.push([work, ms]), requestAnimationFrame: work => work() });
  vm.runInContext(read("entrance"), context);
  const pass = () => { while (timers.length) timers.shift()[0](); };
  const step = () => timers.shift()?.[0]();
  return { calm, Crystal, entrance: Crystal.entrance, shown, pass, step, timers };
};
const person = (nickname, door) => ({ id: nickname, nickname, look: door === undefined ? null : { door, nick: "gold" } });

test("every entrance uses a drawn effect and a drawn shape", () => {
  const { entrance } = stage();
  const kinds = Object.values(entrance.kinds);
  assert.ok(kinds.length >= 9);
  for (const kind of kinds) {
    assert.ok(drawn.includes(kind.effect), kind.name);
    assert.match(css, new RegExp(`\\.door-${kind.shape}\\b`), kind.shape);
    assert.equal(kind.colors.length, 2);
  }
  assert.equal(new Set(kinds.map(k => k.name)).size, kinds.length);
});

test("only a person with an entrance gets one", () => {
  const { entrance, shown } = stage();
  assert.equal(entrance.play(person("asd")), false);
  assert.equal(entrance.play(person("asd", "")), false);
  assert.equal(entrance.play(person("asd", "nothing")), false);
  assert.equal(shown.length, 0);
  assert.equal(entrance.play(person("asd", "gold")), true);
  assert.equal(shown.length, 1);
});

test("people enter one after another and a crowd does not hold the screen", () => {
  const { entrance, shown, step, pass } = stage();
  const names = ["a", "b", "c", "d", "e", "f"];
  names.forEach(n => entrance.play(person(n, "gold")));
  assert.equal(shown.length, 1);
  assert.match(shown[0].innerHTML, /\(a\)/);
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    shown.forEach(el => seen.add(/\((\w)\)/.exec(el.innerHTML)[1]));
    assert.ok(shown.length <= 1);
    step();
  }
  assert.ok(seen.size <= 4, [...seen].join());
  pass();
  assert.equal(shown.length, 0);
});

test("the saving mode, less motion and a hidden window skip the show", () => {
  const { calm, Crystal, entrance, shown } = stage();
  calm.matches = true;
  assert.equal(entrance.play(person("asd", "gold")), false);
  calm.matches = false;
  Crystal.state.eco = true;
  assert.equal(entrance.play(person("asd", "gold")), false);
  Crystal.state.eco = false;
  Crystal.pace.away = () => true;
  assert.equal(entrance.play(person("asd", "gold")), false);
  assert.equal(shown.length, 0);
});

test("outside of the room page the entrance is a small card", () => {
  const { entrance, shown } = stage();
  entrance.play(person("asd", "gold"), "тут", true);
  assert.match(shown[0].className, /\bsmall\b/);
});

test("a nick can not bring its own markup", () => {
  const { entrance, shown } = stage();
  entrance.play({ id: "x", nickname: "asd", look: { door: "gold", nick: "" } }, "<b>тут</b>");
  assert.doesNotMatch(shown[0].innerHTML, /<b>тут/);
});

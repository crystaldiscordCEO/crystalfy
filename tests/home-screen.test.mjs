import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/home-screen.js", import.meta.url), "utf8");
const iphone = (version, extra = "") => `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${extra}Version/${version} Mobile/15E148 Safari/604.1`;

const open = ({ safari = true, standalone = false, window = false, agent = iphone("26.2"), wide = 393, tall = 852, settled = tall } = {}) => {
  const shown = [];
  const later = [];
  const Crystal = { phone: { safari }, ui: { toast() {} } };
  const world = {
    Crystal,
    navigator: { userAgent: agent, standalone },
    matchMedia: () => ({ matches: window }),
    innerWidth: wide,
    innerHeight: tall,
    screen: { width: 393, height: 852 },
    addEventListener: (name, fn) => { if (name === "load") later.push(fn); },
    setTimeout: fn => later.push(fn),
    location: { origin: "https://example.com", pathname: "/play/" },
    document: {
      createElement: () => ({ querySelector(part) { return this.innerHTML.includes(part.slice(1, -1)) ? { addEventListener() {} } : null; } }),
      body: { append: sheet => shown.push(sheet.innerHTML) }
    }
  };
  vm.runInContext(code, vm.createContext(world));
  world.innerHeight = settled;
  while (later.length) later.shift()();
  return shown;
};

test("a Safari tab shows how to install and has no way to the player", () => {
  const [sheet, ...more] = open();
  assert.equal(more.length, 0);
  assert.match(sheet, /Поставь Crystalfy на iPhone/);
  assert.doesNotMatch(sheet, /<button/);
});

test("the installed app opens the player at once", () => {
  assert.deepEqual(open({ standalone: true }), []);
  assert.deepEqual(open({ window: true }), []);
});

test("computers and the other apps never see the installation", () => {
  assert.deepEqual(open({ safari: false }), []);
});

test("the steps follow the version of Safari", () => {
  assert.match(open()[0], /Добавить на экран/);
  assert.match(open({ agent: iphone("18.6") })[0], /«На экран/);
});

test("other browsers on an iPhone are sent to Safari", () => {
  const [sheet] = open({ agent: iphone("18.6", "CriOS/143.0 ") });
  assert.match(sheet, /Открой эту страницу в Safari/);
  assert.match(sheet, /<button[^>]*data-copy/);
});

test("an icon from the old address asks to be added again", () => {
  const [sheet, ...more] = open({ standalone: true, window: true, tall: 657 });
  assert.equal(more.length, 0);
  assert.match(sheet, /Добавь Crystalfy заново/);
  assert.match(sheet, /crystalapps\.org/);
  assert.match(sheet, /старый значок/i);
  assert.doesNotMatch(sheet, /<button/);
});

test("a new icon is never taken for an old one", () => {
  assert.deepEqual(open({ standalone: true, tall: 793 }), []);
  assert.deepEqual(open({ standalone: true, tall: 0, settled: 852 }), []);
  assert.deepEqual(open({ standalone: true, wide: 852, tall: 393 }), []);
  assert.deepEqual(open({ standalone: true, tall: 500, agent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15" }), []);
});

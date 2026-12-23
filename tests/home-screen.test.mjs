import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/home-screen.js", import.meta.url), "utf8");
const iphone = (version, extra = "") => `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${extra}Version/${version} Mobile/15E148 Safari/604.1`;

const open = ({ safari = true, standalone = false, window = false, agent = iphone("26.2") } = {}) => {
  const shown = [];
  const Crystal = { phone: { safari }, ui: { toast() {} } };
  vm.runInContext(code, vm.createContext({
    Crystal,
    navigator: { userAgent: agent, standalone },
    matchMedia: () => ({ matches: window }),
    location: { origin: "https://example.com", pathname: "/play/" },
    document: {
      createElement: () => ({ querySelector(part) { return this.innerHTML.includes(part.slice(1, -1)) ? { addEventListener() {} } : null; } }),
      body: { append: sheet => shown.push(sheet.innerHTML) }
    }
  }));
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

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = name => fs.readFileSync(new URL(`../app/js/${name}.js`, import.meta.url), "utf8");
const plain = value => JSON.parse(JSON.stringify(value));
const Crystal = {
  ui: { esc: s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`) },
  events: { on() {} },
  badges: { about: () => ({ title: "Crystalfy Plus", text: "", kind: "Подписка", metal: "steel" }), art: id => `<i data-badge="${id}"></i>` }
};
vm.runInContext(read("tips"), vm.createContext({ Crystal, document: { addEventListener() {} }, MutationObserver: class {}, console }));
const { parts, words } = Crystal.tips;

test("a key in brackets becomes a key and a song title stays whole", () => {
  assert.deepEqual(plain(parts("Карточка трека (F)")), { text: "Карточка трека", key: "F" });
  assert.deepEqual(plain(parts("Закрыть (Esc)")), { text: "Закрыть", key: "Esc" });
  assert.deepEqual(plain(parts("Играть или пауза (Пробел)")), { text: "Играть или пауза", key: "Пробел" });
  for (const text of ["Перемешать", "Ночь (Remix)", "Ночь (Live) · Порт", ""]) assert.deepEqual(plain(parts(text)), { text, key: "" });
});

test("words of others never become markup", () => {
  const html = words("<img src=x onerror=1> (F)");
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /<kbd>F<\/kbd>/);
});

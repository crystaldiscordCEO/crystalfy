import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = name => fs.readFileSync(new URL(`../app/js/${name}.js`, import.meta.url), "utf8");
const Crystal = { lang: { say: text => (text === "Показать еще раз" ? "Show again" : text) }, state: {}, ui: { esc: s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`) }, plus: { addFeature() {} } };
vm.runInContext(read("sparks"), vm.createContext({ Crystal, setTimeout, document: { addEventListener() {} } }));
const { sparks } = Crystal;

test("an emoji at the end of a message comes alive", () => {
  assert.equal(sparks.of("с днем рождения 🎉"), "confetti");
  assert.equal(sparks.of("люблю этот трек ❤️"), "hearts");
  assert.equal(sparks.of("люблю этот трек ❤"), "hearts");
  assert.equal(sparks.of("❄️  "), "snow");
  for (const text of ["", null, "привет", "🎉 привет", "🎉!", "🙂"]) assert.equal(sparks.of(text), "", String(text));
});

test("every live emoji has a drawn effect and its own place in the list", () => {
  const drawn = [...read("decor").split("const EFFECTS")[1].matchAll(/^    (\w+): \{ name: "/gm)].map(m => m[1]);
  assert.ok(sparks.list.length >= 8);
  for (const { kind, emoji } of sparks.list) {
    assert.ok(drawn.includes(kind), kind);
    assert.equal(sparks.of(emoji), kind);
  }
  assert.equal(new Set(sparks.list.map(s => s.kind)).size, sparks.list.length);
});

test("a message made of a few emoji is shown big", () => {
  for (const text of ["🔥", "❤️", "🔥🔥🔥", " 👍🏽 ", "👨‍👩‍👧"]) assert.ok(sparks.big(text), text);
  for (const text of ["", "ок", "🔥 огонь", "🔥🔥🔥🔥", "1", "#", "12"]) assert.ok(!sparks.big(text), text);
});

test("the last emoji of a live message is a button and the rest stays plain text", () => {
  assert.equal(sparks.html("<b>ура</b> 🎉", true), '&#60;b&#62;ура&#60;/b&#62; <button type="button" class="spark" data-spark="confetti" title="Show again">🎉</button>');
  assert.equal(sparks.html("ура 🎉", false), "ура 🎉");
  assert.equal(sparks.html("<i>", true), "&#60;i&#62;");
});

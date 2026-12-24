import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const Crystal = {
  ui: { esc },
  decor: { frames: { fire: "Пламя", crystals: "Кристаллы" }, effects: { snow: "Снегопад" } },
  liveThemes: { list: [{ scene: "chrome", name: "Жидкий хром" }] },
  plus: { addFeature() {} },
  chime: { known: id => ["harp", "crystal"].includes(id) },
  entrance: { names: { gold: "Золотой выход", crystal: "Кристаллы" } },
  scenes: {}
};
vm.runInContext(fs.readFileSync(new URL("../app/js/looks.js", import.meta.url), "utf8"), vm.createContext({ Crystal, HTMLElement: class {}, customElements: { define() {} } }));
const { looks } = Crystal;
const ID = "11111111-2222-3333-4444-555555555555";
const plain = value => JSON.parse(JSON.stringify(value));

test("known values stay and strange ones become empty", () => {
  const good = { nick: "holo", ring: "fire", effect: "snow", scene: "chrome", tint: "#A1b2C3", moving: "webp", v: 5, banner: "webp", bv: 6, mark: "gif", mv: 7, mt: "мой", voice: "harp", door: "gold", room: "chrome", bubble: "ice" };
  assert.deepEqual(plain(looks.clean(good)), good);
  const bad = looks.clean({ nick: "constructor", ring: "<b>", effect: "__proto__", scene: 5, tint: "red;}", moving: "../../x", v: "<i>", banner: "html", bv: {}, mark: "svg", mv: null, mt: { a: 1 }, voice: "../a.mp3", door: "toString", room: "<i>", bubble: "x y" });
  assert.deepEqual([bad.nick, bad.ring, bad.effect, bad.scene, bad.tint, bad.moving, bad.v, bad.banner, bad.bv, bad.mark, bad.mv, bad.voice, bad.door, bad.room, bad.bubble], ["", "", "", "", "", "", 0, "", 0, "", 0, "", "", "", ""]);
  assert.ok(typeof bad.mt === "string" && bad.mt.length <= 24);
  assert.equal(looks.clean(null).ring, "");
});

test("the biggest look fits the table", () => {
  const long = { nick: "aurora", ring: "crystals", effect: "snow", scene: "chrome", tint: "#ffffff", moving: "webp", v: 1e13, banner: "webp", bv: 1e13, mark: "webp", mv: 1e13, mt: "я".repeat(80), voice: "crystal", door: "crystal", room: "chrome", bubble: "candy" };
  const stored = JSON.stringify(looks.clean(long)).replace(/":/g, '": ').replace(/,"/g, ', "');
  assert.ok(Buffer.byteLength(stored) < 580, String(Buffer.byteLength(stored)));
});

test("a nick can never bring its own markup", () => {
  for (const nick of ["", ...Object.keys(looks.nicks)]) {
    const html = looks.name('<img src=x onerror="a">', { nick, mark: "webp", mt: '"><b>' }, { id: ID });
    assert.ok(!/<img src=x|<b>|onerror="/.test(html), `${nick}: ${html}`);
  }
});

test("an own badge needs a real person and replaces the gem", () => {
  looks.files = "https://x.supabase.co/storage/v1/object/public/avatars-plus";
  assert.match(looks.name("asd", { nick: "", mark: "webp", mv: 3 }, { id: ID }), /avatars-plus\/11111111-2222-3333-4444-555555555555\/mark\.webp\?v=3/);
  assert.match(looks.name("asd", { nick: "", mark: "webp", mv: 3 }, { id: "../../x" }), /class="gem"/);
  assert.match(looks.name("asd", { nick: "" }, { id: ID }), /class="gem"/);
  assert.equal(looks.name("asd", null), '<bdi translate="no">asd</bdi>');
});

test("every ready look is made of real parts", () => {
  const read = name => fs.readFileSync(new URL(`../app/js/${name}.js`, import.meta.url), "utf8");
  const names = text => [...text.matchAll(/^    (\w+): \{ name: "/gm)].map(m => m[1]);
  const [frames, effects] = read("decor").split("const EFFECTS").map(names);
  const scenes = [...read("live-themes").matchAll(/scene: "(\w+)"/g)].map(m => m[1]);
  const parts = { ring: frames, nick: Object.keys(looks.nicks), effect: effects, scene: scenes };
  assert.ok(looks.sets.length >= 10);
  for (const { id, name, look } of looks.sets) {
    assert.deepEqual(Object.keys(look).sort(), ["effect", "nick", "ring", "scene", "tint"], id);
    for (const [part, list] of Object.entries(parts)) assert.ok(list.includes(look[part]), `${name}: ${part} ${look[part]}`);
    assert.match(look.tint, /^(#[0-9a-f]{6})?$/, name);
  }
  for (const key of ["id", "name"]) assert.equal(new Set(looks.sets.map(s => s[key])).size, looks.sets.length);
  assert.equal(new Set(looks.sets.map(s => s.look.ring)).size, looks.sets.length);
});

test("every message style is drawn in the stylesheet", () => {
  const css = fs.readFileSync(new URL("../app/css/app.css", import.meta.url), "utf8");
  const styles = Object.keys(looks.bubbles).filter(Boolean);
  assert.ok(styles.length >= 9);
  for (const id of styles) assert.match(css, new RegExp(`\\.bub-${id} \\{`), id);
  const light = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  const contrast = (a, b) => (Math.max(light(a), light(b)) + .05) / (Math.min(light(a), light(b)) + .05);
  for (const id of styles.filter(id => id !== "glass")) {
    const rule = new RegExp(`^\\.bub-${id} \\{(.*)\\}$`, "m").exec(css)[1];
    const ink = /--ink: (#[0-9a-f]{6})/.exec(rule)?.[1] || "#ffffff";
    for (const stop of /--fill: ([^;]*)/.exec(rule)[1].match(/#[0-9a-f]{6}\b/g)) assert.ok(contrast(ink, stop) >= 4.5, `${id} ${stop} ${contrast(ink, stop).toFixed(2)}`);
  }
  assert.equal(looks.bubble({ bubble: "ice" }), " bub bub-ice");
  assert.equal(looks.bubble({ bubble: "" }), "");
  assert.equal(looks.bubble(null), "");
});

test("a random look changes something and stays real", () => {
  const now = { ring: "fire", nick: "gold", effect: "snow", scene: "chrome", tint: "" };
  for (let i = 0; i < 40; i++) {
    const next = looks.random(now);
    assert.ok(next.ring && next.ring !== now.ring && next.nick && next.nick !== now.nick);
    const kept = looks.clean(next);
    for (const part of ["ring", "nick", "effect", "scene", "tint"]) assert.equal(kept[part], next[part]);
  }
});

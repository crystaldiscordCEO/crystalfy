import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/app-icon.js", import.meta.url), "utf8");

const make = ({ plus = false, kept = {}, native = true, phone = false } = {}) => {
  const heard = {};
  const sent = [];
  const said = [];
  const timers = [];
  const settings = new Map(Object.entries(kept));
  const logo = { src: "assets/crystal-64.png" };
  const picture = Uint8ClampedArray.from([0, 0, 0, 255, 255, 255, 255, 128, 128, 128, 128, 0, 90, 90, 90, 255]);
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage() {}, clearRect() {}, getImageData: () => ({ data: Uint8ClampedArray.from(picture) }), putImageData: image => { canvas.shown = [...image.data]; } }), toDataURL: () => "data:image/png;base64,made" };
  const state = { plus };
  const Crystal = {
    ui: { esc: String, toast: text => said.push(text), navigate() {}, addCommand() {} },
    store: { get: (key, other) => (settings.has(key) ? settings.get(key) : other), set: (key, value) => settings.set(key, value) },
    events: { on: (name, fn) => { heard[name] = fn; } },
    registry: { pages: new Map() },
    phone: { any: () => phone },
    plus: { active: () => state.plus, addFeature() {}, tag: "" }
  };
  class Image { set src(_) { this.onload?.(); } decode() { return Promise.resolve(); } }
  const world = vm.createContext({
    Crystal, Image, Uint8Array, Uint8ClampedArray, console,
    window: native ? { __TAURI__: { core: { invoke: async (name, body) => { sent.push([name, body?.length ?? body]); } } } } : {},
    document: { createElement: () => canvas, querySelector: () => logo, addEventListener() {} },
    setTimeout: (fn, ms) => { timers.push([fn, ms]); return timers.length; }, clearTimeout() {}
  });
  vm.runInContext(code, world);
  return { icon: Crystal.appIcon, heard, sent, said, settings, logo, state, timers, pages: Crystal.registry.pages };
};
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(done => setImmediate(done)); };

test("the color follows the light of the crystal and the edges stay as they were", () => {
  const { icon } = make();
  const gold = icon.kinds.gold;
  const painted = icon.paint(Uint8ClampedArray.from([0, 0, 0, 255, 255, 255, 255, 128, 128, 128, 128, 0]), gold);
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  assert.deepEqual([...painted.slice(0, 4)], [...rgb(gold.colors[0]), 255]);
  assert.deepEqual([...painted.slice(4, 8)], [...rgb(gold.colors.at(-1)), 128]);
  assert.equal(painted[11], 0);
});

test("the usual icon is not repainted at all", async () => {
  const { sent, logo } = make({ plus: true });
  await settle();
  assert.equal(sent.length, 0);
  assert.equal(logo.src, "assets/crystal-64.png");
});

test("a chosen icon comes back after a restart, in the menu and on the taskbar", async () => {
  const { sent, logo } = make({ plus: true, kept: { appIcon: "gold" } });
  await settle();
  assert.equal(logo.src, "data:image/png;base64,made");
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], "set_app_icon");
});

test("without Plus an icon is only shown for a while and is not kept", async () => {
  const w = make();
  await w.icon.choose("ruby");
  assert.equal(w.logo.src, "data:image/png;base64,made");
  assert.equal(w.settings.get("appIcon"), undefined);
  assert.equal(w.said.length, 1);
  w.timers.at(-1)[0]();
  await settle();
  assert.equal(w.logo.src, "assets/crystal-64.png");
  assert.deepEqual(w.sent.at(-1), ["set_app_icon", 0]);
});

test("when Plus ends the usual icon returns and a new Plus brings the chosen one back", async () => {
  const w = make({ plus: true });
  await w.icon.choose("ice");
  assert.equal(w.settings.get("appIcon"), "ice");
  w.state.plus = false;
  w.heard.plus();
  await settle();
  assert.equal(w.logo.src, "assets/crystal-64.png");
  w.state.plus = true;
  w.heard.plus();
  await settle();
  assert.equal(w.logo.src, "data:image/png;base64,made");
});

test("a strange saved name means the usual icon", async () => {
  const { sent } = make({ plus: true, kept: { appIcon: "constructor" } });
  await settle();
  assert.equal(sent.length, 0);
});

test("a phone has no taskbar, so it has no page for its icon", () => {
  assert.ok(make().pages.has("icon"));
  const { pages, heard } = make({ phone: true });
  assert.equal(pages.size, 0);
  assert.deepEqual(Object.keys(heard), []);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../app/${path}`, import.meta.url), "utf8");

const host = async (saved = {}) => {
  const data = new Map(Object.entries(saved));
  const heard = new Map();
  const engines = new Set();
  const spot = { addEventListener() {}, textContent: "" };
  const registry = { upgraders: [], search: new Map(), quiet: new Map(), pages: new Map(), tabs: new Map(), playlists: new Map() };
  const Crystal = {
    store: { get: (key, fallback) => (data.has(key) ? data.get(key) : fallback), set: (key, value) => data.set(key, value) },
    events: { on: (name, fn) => { heard.set(name, fn); return () => {}; } },
    engines: { register: name => { engines.add(name); return () => engines.delete(name); } },
    ui: { $: () => spot, esc: String },
    state: { view: "home" },
    graph: {},
    lang: {},
    registry
  };
  vm.runInNewContext(read("js/plugin-host.js"), { Crystal, document: { getElementById: () => spot, addEventListener() {} }, console });
  const started = [];
  const source = (id, more = {}) => Crystal.plugin({
    id,
    name: id,
    defaultEnabled: true,
    start(api) {
      started.push(`${id} ${api.quiet ? "quiet" : "loud"}`);
      api.addSearchProvider({ id, name: id });
      api.addUpgrader({ id, order: 1 });
      api.addEngine(id, {});
    },
    ...more
  });
  source("soundcloud", { whole: true });
  source("deezer");
  await Crystal.plugins.boot();
  const look = () => ({ tabs: [...registry.search.keys()], quiet: [...registry.quiet.keys()], finders: registry.upgraders.map(u => u.id), engines: [...engines], count: spot.textContent });
  return { Crystal, look, started, data, restored: keys => heard.get("restored")(new Set(keys)) };
};

test("a switched off source still finds full songs, without its tab", async () => {
  const { Crystal, look, started } = await host({ "plugins.enabled": { soundcloud: false } });
  assert.deepEqual(look(), { tabs: ["deezer"], quiet: ["soundcloud"], finders: ["soundcloud", "deezer"], engines: ["soundcloud", "deezer"], count: 1 });
  assert.deepEqual(started, ["soundcloud quiet", "deezer loud"]);
  assert.equal(Crystal.plugins.isRunning("soundcloud"), false);
});

test("without full versions a switched off source does nothing at all", async () => {
  const { look } = await host({ "plugins.enabled": { soundcloud: false }, "plugins.whole": false });
  assert.deepEqual(look(), { tabs: ["deezer"], quiet: [], finders: ["deezer"], engines: ["deezer"], count: 1 });
});

test("the switch moves a source between its tab and the quiet search, and never leaves two of them", async () => {
  const { Crystal, look } = await host();
  assert.deepEqual(look().tabs, ["soundcloud", "deezer"]);
  Crystal.plugins.setEnabled("soundcloud", false);
  assert.deepEqual(look(), { tabs: ["deezer"], quiet: ["soundcloud"], finders: ["deezer", "soundcloud"], engines: ["deezer", "soundcloud"], count: 1 });
  Crystal.plugins.setEnabled("soundcloud", true);
  assert.deepEqual(look(), { tabs: ["deezer", "soundcloud"], quiet: [], finders: ["deezer", "soundcloud"], engines: ["deezer", "soundcloud"], count: 2 });
});

test("other plugins stay off when they are switched off", async () => {
  const { look } = await host({ "plugins.enabled": { deezer: false } });
  assert.deepEqual(look().finders, ["soundcloud"]);
});

test("the choice that came from the cloud is applied at once", async () => {
  const { look, data, restored } = await host({ "plugins.enabled": { soundcloud: false } });
  data.set("plugins.whole", false);
  restored(["plugins.whole"]);
  assert.deepEqual(look().finders, ["deezer"]);
});

test("SoundCloud, YouTube and Audius can all find full songs while switched off", () => {
  ["soundcloud", "youtube", "audius"].forEach(id => {
    let plugin = null;
    vm.runInNewContext(read(`plugins/${id}.js`), { Crystal: { plugin: p => { plugin = p; } } });
    assert.equal(plugin.whole, true, id);
  });
  assert.doesNotMatch(read("plugins/audius.js"), /searchIn\("audius"/);
});

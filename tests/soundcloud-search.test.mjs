import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = name => fs.readFileSync(new URL(`../app/${name}`, import.meta.url), "utf8");

const make = answer => {
  const asked = [];
  const upgraders = new Map();
  let clock = 1000000;
  const box = () => ({ hidden: true, append() {}, addEventListener() {}, remove() {} });
  const netFetch = async (_, { body }) => {
    const { q } = JSON.parse(body);
    asked.push(q);
    const tracks = answer(q);
    return { ok: !!tracks, status: tracks ? 200 : 500, json: async () => (tracks ? { tracks, next: null } : { error: "down" }) };
  };
  const api = {
    audio: { volume: 1 },
    player: { queue: () => ({ ids: [], index: 0 }) },
    storage: { get: (_, value) => value, set() {} },
    ui: { element: box, css() {}, toast() {} },
    lib: { byId() {}, songNames: title => [title.toLowerCase()], sameTake: () => true, netFetch },
    on() {}, onDispose() {}, addSearchProvider() {}, addEngine: () => () => {},
    addUpgrader: u => upgraders.set(u.id, u)
  };
  const Crystal = {
    phone: {}, services: {}, lib: { untwin: s => s },
    store: { get: (_, value) => value, set() {} }, events: { on() {}, emit() {} },
    plugin: def => def.start(api)
  };
  const window = { CRYSTALFY_CONFIG: { supabaseUrl: "https://db.test", supabaseKey: "key" }, addEventListener() {} };
  const document = { head: box(), body: box(), addEventListener() {}, removeEventListener() {}, createElement: box };
  const context = vm.createContext({ Crystal, window, document, localStorage: { removeItem() {} }, console: { warn() {} }, setTimeout, clearTimeout, AbortSignal, URL, Audio: function () { return box(); }, Date: { now: () => clock } });
  ["js/artists.js", "plugins/soundcloud.js"].forEach(name => vm.runInContext(read(name), context));
  return { asked, find: t => upgraders.get("soundcloud-all").find(t), pass: seconds => { clock += seconds * 1000; } };
};

const numb = { title: "Numb", artist: "Linkin Park", full: 187 };
const cloudNumb = { id: 7, title: "Numb", user: { username: "Linkin Park" }, duration: 187000 };

test("the server is asked for the same song only once", async () => {
  const world = make(() => [cloudNumb]);
  const [first, second] = await Promise.all([world.find(numb), world.find({ ...numb })]);
  assert.equal(first.ref, "7");
  assert.equal(second.ref, "7");
  assert.equal((await world.find(numb)).ref, "7");
  assert.deepEqual(world.asked, ["Linkin Park Numb"]);
});

test("a question that failed is asked again", async () => {
  let up = false;
  const world = make(() => (up ? [cloudNumb] : null));
  await assert.rejects(world.find(numb));
  up = true;
  world.pass(61);
  assert.equal((await world.find(numb)).ref, "7");
  assert.equal(world.asked.length, 3);
});

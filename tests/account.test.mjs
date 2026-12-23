import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/plugins/together.js", import.meta.url), "utf8");

const anything = own => new Proxy(function () {}, {
  get: (_, k) => (own && k in own ? own[k] : k === Symbol.toPrimitive ? () => "" : k === "then" ? undefined : anything()),
  set: () => true,
  apply: () => anything()
});

const makeApp = ({ saved = true } = {}) => {
  const heard = new Map();
  const said = [];
  const net = { up: false, broken: false, asked: 0 };
  const kept = new Map(saved ? [["cf.auth", "{}"]] : []);
  const people = {
    me: null, entered: 0,
    explain: e => e.message,
    enter: async (client, user) => { if (!net.up) throw new Error("offline"); people.entered++; return user; },
    settle: user => { people.me = user; },
    leave() {}
  };
  const auth = {
    getSession: async () => {
      net.asked++;
      if (net.broken) { kept.delete("cf.auth"); return { data: { session: null }, error: { message: "broken" } }; }
      return net.up ? { data: { session: { user: { id: "asd" } } }, error: null } : { data: { session: null }, error: { message: "offline" } };
    }
  };
  const listen = (name, fn) => heard.set(name, [...(heard.get(name) || []), fn]);
  const document = anything({ hidden: false, createElement: () => anything(), querySelector: () => null, addEventListener: listen, removeEventListener() {} });
  const window = { CRYSTALFY_CONFIG: { supabaseUrl: "https://example.test", supabaseKey: "key" }, supabase: { createClient: () => anything({ auth }) }, addEventListener: listen, removeEventListener() {} };
  let plugin;
  const Crystal = { plugin: p => { plugin = p; }, account: null, people: anything(people), profile: anything(), badges: anything(), events: { emit() {} }, profileEditor: anything() };
  const waits = [];
  const api = anything({ timeout: (fn, ms) => waits.push({ fn, ms }), storage: { get: (k, d) => d, set() {} }, ui: anything({ esc: String, toast: text => said.push(text), element: () => anything() }), onDispose() {} });
  const localStorage = { getItem: k => kept.get(k) ?? null };
  const world = vm.createContext({ Crystal, window, document, localStorage, console, crypto, setTimeout, clearTimeout, location: {} });
  vm.runInContext(code, world);
  plugin.start(api);
  const settle = () => new Promise(done => setTimeout(done, 5));
  const fire = async name => { (heard.get(name) || []).forEach(fn => fn({ target: { closest: () => null } })); await settle(); };
  const wait = async () => { waits.splice(0).forEach(w => w.fn()); await settle(); };
  return { net, people, said, settle, fire, wait, waits, account: () => Crystal.account?.id };
};

test("the saved account comes back by itself when the internet returns", async () => {
  const app = makeApp();
  await app.settle();
  assert.equal(app.account(), undefined);
  app.net.up = true;
  await app.fire("online");
  assert.equal(app.account(), "asd");
  await app.fire("online");
  await app.fire("visibilitychange");
  assert.equal(app.people.entered, 1);
});

test("the saved account comes back when the app is opened again", async () => {
  const app = makeApp();
  await app.settle();
  app.net.up = true;
  await app.fire("visibilitychange");
  assert.equal(app.account(), "asd");
});

test("a server that did not answer once is asked again in half a minute", async () => {
  const app = makeApp();
  await app.settle();
  assert.deepEqual(app.waits.map(w => w.ms), [30000]);
  app.net.up = true;
  await app.wait();
  assert.equal(app.account(), "asd");
  assert.equal(app.waits.length, 0);
});

test("being offline is not reported again on every opening", async () => {
  const app = makeApp();
  await app.settle();
  for (let i = 0; i < 4; i++) await app.fire("visibilitychange");
  assert.ok(app.said.length <= 1, app.said.join());
});

test("a guest and an ended session are not asked for again and again", async () => {
  const guest = makeApp({ saved: false });
  await guest.settle();
  await guest.fire("online");
  assert.equal(guest.net.asked, 0);
  const ended = makeApp();
  ended.net.broken = true;
  await ended.settle();
  await ended.fire("online");
  await ended.fire("visibilitychange");
  assert.ok(ended.net.asked <= 2);
});

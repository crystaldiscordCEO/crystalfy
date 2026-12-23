import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const code = readFileSync(new URL("../app/js/renew.js", import.meta.url), "utf8");
const settle = async () => { for (let i = 0; i < 8; i++) await null; };

const open = ({ platform = "ios", web = false, added = true, version = "1.2.0", before = "1.1.8", found = null, news = false, refuse = [] } = {}) => {
  const calls = [];
  const cards = [];
  const toasts = [];
  const timers = [];
  const on = {};
  const kept = { appVersion: before };
  let now = 1e12;
  const answers = { found };
  const world = {
    Crystal: {
      version,
      phone: { platform: platform || (web ? "ios" : null), safari: web },
      store: { get: (k, d) => kept[k] ?? d, set: (k, v) => { kept[k] = v; } },
      ui: { toast: text => toasts.push(text) },
      news: { show: (...args) => { calls.push(["news", ...args]); return news; } },
      knock: { show: card => cards.push(card) }
    },
    CrystalShell: platform && {
      platform,
      call: async (cmd, args) => {
        calls.push(args ? [cmd, args] : [cmd]);
        if (refuse.includes(cmd)) throw new Error("unknown command");
        return cmd === "fresh" ? answers.found : null;
      }
    },
    navigator: { standalone: added },
    document: { hidden: false, addEventListener: (name, fn) => { const before = on[name]; on[name] = () => { before?.(); fn(); }; } },
    setTimeout: fn => timers.push(fn),
    Date: { now: () => now },
    console: { warn() {} }
  };
  world.window = world;
  vm.runInContext(code, vm.createContext(world));
  return {
    calls, cards, toasts, kept, answers,
    names: () => calls.map(c => c[0]),
    load: async () => { on.DOMContentLoaded?.(); await settle(); while (timers.length) timers.shift()(); await settle(); },
    show: async minutes => { now += minutes * 60000; on.visibilitychange?.(); await settle(); }
  };
};

test("a computer has nothing to do here", async () => {
  const app = open({ platform: null });
  await app.load();
  assert.deepEqual([app.calls, app.toasts, app.kept.appVersion], [[], [], "1.1.8"]);
});

test("Android and the Home Screen version only tell what is new", async () => {
  for (const place of [{ platform: "android" }, { platform: null, web: true }]) {
    const app = open(place);
    await app.load();
    assert.deepEqual(app.names(), ["news"]);
    assert.deepEqual(app.toasts, ["Crystalfy обновлен до 1.2.0"]);
  }
});

test("the install page in a Safari tab stays quiet", async () => {
  const app = open({ platform: null, web: true, added: false });
  await app.load();
  assert.deepEqual([app.calls, app.toasts, app.kept.appVersion], [[], [], "1.1.8"]);
});

test("the page says it is alive and tells about the new version once", async () => {
  const app = open();
  await app.load();
  assert.ok(app.names().includes("ready"));
  assert.deepEqual(app.toasts, ["Crystalfy обновлен до 1.2.0"]);
  assert.equal(app.kept.appVersion, "1.2.0");
  const again = open({ before: "1.2.0" });
  await again.load();
  assert.deepEqual(again.toasts, []);
  const first = open({ before: "" });
  await first.load();
  assert.deepEqual(first.toasts, []);
  assert.equal(first.kept.appVersion, "1.2.0");
});

test("the list of news replaces the short word", async () => {
  const app = open({ news: true });
  await app.load();
  assert.deepEqual(app.calls.find(c => c[0] === "news"), ["news", "1.2.0", "1.1.8"]);
  assert.deepEqual(app.toasts, []);
});

test("a downloaded version waits for a word", async () => {
  const app = open({ found: { version: "1.3.0" } });
  await app.load();
  assert.equal(app.cards.length, 1);
  assert.match(app.cards[0].title, /1\.3\.0/);
  assert.ok(!app.names().includes("renew"));
  app.cards[0].run();
  assert.ok(app.names().includes("renew"));
});

test("a version that needs a new file leads to the instructions", async () => {
  const app = open({ found: { version: "2.0.0", file: true } });
  await app.load();
  app.cards[0].run();
  assert.ok(!app.names().includes("renew"));
  assert.match(app.calls.find(c => c[0] === "open")[1].url, /^https:\/\/crystalapps\.org\/music\.html#ipa$/);
});

test("it looks again after a while and names one version once", async () => {
  const app = open();
  await app.load();
  const asked = () => app.names().filter(n => n === "fresh").length;
  assert.equal(asked(), 1);
  await app.show(5);
  assert.equal(asked(), 1);
  app.answers.found = { version: "1.3.0" };
  await app.show(31);
  assert.equal(asked(), 2);
  assert.equal(app.cards.length, 1);
  await app.show(31);
  assert.equal(app.cards.length, 1);
});

test("an old shell without these commands stays quiet", async () => {
  const app = open({ refuse: ["ready", "fresh"] });
  await app.load();
  assert.deepEqual(app.cards, []);
});

test("a repair of the same version comes quietly with the next start", async () => {
  const app = open({ found: { version: "1.2.0" } });
  await app.load();
  assert.ok(app.names().includes("fresh"));
  assert.deepEqual(app.cards, []);
});

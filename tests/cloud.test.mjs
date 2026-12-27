import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = name => fs.readFileSync(new URL(`../app/js/${name}`, import.meta.url), "utf8");
const [mergeCode, cloudCode] = [read("merge.js"), read("cloud.js")];
const T = (id, more) => ({ id, title: "t" + id, artist: "a", ...more });
const ids = list => (list || []).map(x => x.id).sort().join(" ");
const plain = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

const makeServer = () => {
  const rows = new Map();
  const lines = new Set();
  let n = 0;
  const server = {
    rows, limit: 1000000, saves: 0, down: false, deaf: false,
    client(id, plus) {
      const mine = () => rows.get(id) || [];
      const down = () => { if (server.down) throw new Error("offline"); };
      return {
        from: () => {
          const ask = { limit: Infinity };
          const chain = {
            select: () => chain,
            order: () => chain,
            limit: k => { ask.limit = k; return chain; },
            eq: (column, v) => { if (column === "n") ask.n = v; return chain; },
            delete: () => { ask.wipe = true; return chain; },
            then: (ok, no) => Promise.resolve().then(() => {
              down();
              if (ask.wipe) rows.delete(id);
              return { data: mine().filter(r => ask.n === undefined || r.n === ask.n).sort((a, b) => b.n - a.n).slice(0, ask.limit), error: null };
            }).then(ok, no)
          };
          return chain;
        },
        rpc: async (name, { base, made_on, content }) => {
          down();
          if (server.deaf) throw new Error("offline");
          assert.equal(name, "cloud_save");
          const head = mine().length ? Math.max(...mine().map(r => r.n)) : null;
          if (!plus() && content.length > server.limit) return { data: null, error: { message: "big" } };
          if (head !== base) return { data: null, error: { message: "moved" } };
          rows.set(id, [...mine().filter(() => plus()), { n: ++n, data: content, device: made_on, made_at: new Date().toISOString() }]);
          server.saves++;
          return { data: n, error: null };
        },
        channel: () => {
          const line = { on: (kind, about, fn) => { line.hear = fn; return line; }, subscribe: () => { lines.add(line); return line; }, send: () => { [...lines].filter(x => x !== line).forEach(x => x.hear()); } };
          return line;
        },
        removeChannel: line => lines.delete(line)
      };
    },
    async latest(id) {
      const row = (rows.get(id) || []).at(-1);
      const bytes = Uint8Array.from(atob(row.data), c => c.charCodeAt(0));
      return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
    }
  };
  return server;
};

const makeDevice = (server, { library = {}, plus = false, room = Infinity, platform = null } = {}) => {
  const box = new Map(Object.entries(library).map(([k, v]) => ["cf." + k, JSON.stringify(v)]));
  const kept = new Map();
  const handlers = new Map();
  const heard = { document: new Map(), window: new Map() };
  const said = [];
  const cards = [];
  const device = { plus, room, said, cards, box };
  let timers = [];
  let serial = 0;
  const size = () => [...box].reduce((all, [k, v]) => all + k.length + v.length, 0);
  const store = {
    get: (k, d) => (box.has("cf." + k) ? JSON.parse(box.get("cf." + k)) : d),
    raw: k => box.get("cf." + k) ?? null,
    set: (k, v) => {
      const text = JSON.stringify(v);
      if (size() - (box.get("cf." + k)?.length ?? 0) + text.length > device.room) return false;
      box.set("cf." + k, text);
      return true;
    }
  };
  const events = {
    on: (name, fn) => handlers.set(name, [...(handlers.get(name) || []), fn]),
    emit: (name, data) => (handlers.get(name) || []).forEach(fn => fn(data))
  };
  const ui = { esc: String, toast: text => said.push(text), navigate: async () => {}, render() {}, renderSide() {}, confirmInline: () => true, addCommand() {} };
  const empty = { innerHTML: "", classList: { add() {} } };
  const document = {
    hidden: false, visibilityState: "visible",
    querySelector: q => (q === "#view .empty" && Crystal.state.view === "library" && !Crystal.state.tracks.length ? empty : null),
    createElement: () => {
      const card = { className: "", innerHTML: "", remove() { cards.splice(cards.indexOf(card), 1); }, press: name => card.onclick({ target: { closest: q => (q === "button" || q === `[data-${name}]` ? {} : null) } }) };
      return card;
    },
    body: { appendChild: card => cards.push(card), append: card => cards.push(card) },
    addEventListener: (name, fn) => heard.document.set(name, fn)
  };
  const Crystal = {
    store, events, ui, state: { view: "home", tracks: [] }, account: null,
    registry: { pages: new Map() },
    files: { save: async () => {} },
    plus: { active: () => device.plus, need: () => device.plus, tag: "", addFeature() {} },
    phone: platform ? { platform } : undefined
  };
  const indexedDB = {
    open() {
      const ask = {};
      const pool = { get: k => ({ result: kept.get(k) }), put: (v, k) => { kept.set(k, v); return {}; }, delete: k => { kept.delete(k); return {}; } };
      ask.result = { createObjectStore() {}, transaction: () => { const act = { objectStore: () => pool }; setImmediate(() => act.oncomplete()); return act; } };
      setImmediate(() => ask.onsuccess());
      return ask;
    }
  };
  class FileReader {
    readAsDataURL(blob) { blob.arrayBuffer().then(b => { this.result = "data:;base64," + Buffer.from(b).toString("base64"); this.onload(); }); }
  }
  const later = (fn, wait = 0) => { timers.push({ id: ++serial, fn, at: wait }); return serial; };
  const window = { addEventListener: (name, fn) => heard.window.set(name, fn) };
  const world = vm.createContext({ Crystal, window, document, indexedDB, FileReader, Blob, Response, CompressionStream, DecompressionStream, atob, console: { warn() {}, error: console.error }, setTimeout: later, clearTimeout: id => { timers = timers.filter(t => t.id !== id); }, setInterval() {}, structuredClone, navigator: { userAgent: "" } });
  vm.runInContext(mergeCode, world);
  vm.runInContext(cloudCode, world);

  const settle = async () => {
    for (let i = 0; i < 500; i++) {
      await new Promise(done => setTimeout(done, 1));
      if (i > 2 && Crystal.cloud.state().kind !== "busy") return;
    }
  };
  return Object.assign(device, {
    settle,
    signIn: async id => { device.begin(id); await settle(); },
    begin: id => {
      Crystal.account = { id, client: server.client(id, () => device.plus) };
      events.emit("account", Crystal.account);
    },
    signOut: async () => { Crystal.account = null; events.emit("account", null); await settle(); },
    open: view => { Crystal.state.view = view; empty.innerHTML = "old"; events.emit("render", view); },
    note: () => empty.innerHTML,
    press: async name => { heard.document.get("click")({ target: { closest: q => (q === `[data-${name}]` || q.includes(".cloud-hint") ? {} : null) } }); await settle(); },
    setPlus: async on => { device.plus = on; events.emit("plus", {}); await settle(); },
    change: (key, value) => Crystal.store.set(key, value),
    pass: async () => { const due = timers; timers = []; due.forEach(t => t.fn()); await settle(); },
    pending: () => timers.length,
    hide: async () => { Object.assign(document, { hidden: true, visibilityState: "hidden" }); heard.document.get("visibilitychange")?.(); await settle(); },
    show: async () => { Object.assign(document, { hidden: false, visibilityState: "visible" }); heard.document.get("visibilitychange")?.(); await settle(); },
    get: key => plain(store.get(key)),
    state: () => Crystal.cloud.state().kind,
    again: () => makeDevice(server, { library: Object.fromEntries([...box].map(([k, v]) => [k.slice(3), JSON.parse(v)])), plus: device.plus, room: device.room, platform })
  });
};

const LIBRARY = { saved: [T(1), T(2)], likedIds: [1, 2], playlists: [{ id: "p", name: "Мой", tracks: [T(1)] }], theme: "nord" };

test("likes and playlists come to a phone right after signing in, without Plus and without a switch", async () => {
  const server = makeServer();
  const pc = makeDevice(server, { library: LIBRARY });
  await pc.signIn("asd");
  assert.equal(pc.state(), "ok");
  const phone = makeDevice(server, { platform: "ios" });
  await phone.signIn("asd");
  assert.equal(phone.state(), "ok");
  assert.equal(ids(phone.get("saved")), "1 2");
  assert.deepEqual(phone.get("likedIds"), [1, 2]);
  assert.equal(phone.get("playlists")[0].name, "Мой");
  assert.match(phone.said.join(), /2.*1/);
  assert.equal(phone.cards.length, 0);
});

test("songs that were already on the phone stay and reach the computer", async () => {
  const server = makeServer();
  const pc = makeDevice(server, { library: LIBRARY });
  await pc.signIn("asd");
  const phone = makeDevice(server, { library: { saved: [T(7)], likedIds: [7] } });
  await phone.signIn("asd");
  await pc.pass();
  for (const device of [pc, phone]) assert.equal(ids(device.get("saved")), "1 2 7");
});

test("a like on one device and a removal on the other both count", async () => {
  const server = makeServer();
  const [pc, phone] = [makeDevice(server, { library: LIBRARY }), makeDevice(server)];
  await pc.signIn("asd");
  await phone.signIn("asd");
  phone.change("saved", [T(1), T(2), T(3)]);
  phone.change("likedIds", [1, 2, 3]);
  pc.change("saved", [T(2)]);
  pc.change("likedIds", [2]);
  await phone.pass();
  await pc.pass();
  await phone.pass();
  for (const device of [pc, phone]) assert.deepEqual(device.get("likedIds"), [2, 3]);
});

test("taste follows the account without Plus", async () => {
  const server = makeServer();
  const key = "plugin.taste.profile";
  const taste = artists => ({ done: true, genres: {}, artists });
  const pc = makeDevice(server, { library: { ...LIBRARY, [key]: taste({ a: 8 }), "plugin.wave.banned": ["x"] } });
  await pc.signIn("asd");
  const phone = makeDevice(server);
  await phone.signIn("asd");
  assert.equal(phone.get(key).artists.a, 8);
  assert.deepEqual(phone.get("plugin.wave.banned"), ["x"]);
});

test("without Plus only likes, playlists and taste leave the device", async () => {
  const server = makeServer();
  const pc = makeDevice(server, { library: { ...LIBRARY, "plugin.stats.data": { tracks: {}, artists: { a: 5 }, days: {} } } });
  await pc.signIn("asd");
  assert.deepEqual(Object.keys(await server.latest("asd")).sort(), ["likedIds", "playlists", "saved"]);
  await pc.setPlus(true);
  await pc.pass();
  assert.deepEqual(Object.keys(await server.latest("asd")).sort(), ["likedIds", "playlists", "plugin.stats.data", "saved", "theme"]);
});

test("what Plus kept in the cloud survives changes made after it ended", async () => {
  const server = makeServer();
  const pc = makeDevice(server, { library: { ...LIBRARY, "plugin.stats.data": { tracks: {}, artists: { a: 5 }, days: {} } }, plus: true });
  await pc.signIn("asd");
  await pc.setPlus(false);
  pc.change("likedIds", [1]);
  pc.change("plugin.stats.data", { tracks: {}, artists: { a: 8 }, days: {} });
  await pc.pass();
  const between = await server.latest("asd");
  assert.deepEqual(between.likedIds, [1]);
  assert.equal(between.theme, "nord");
  assert.equal(between["plugin.stats.data"].artists.a, 5);
  await pc.setPlus(true);
  await pc.pass();
  assert.equal((await server.latest("asd"))["plugin.stats.data"].artists.a, 8);
  assert.equal(pc.get("plugin.stats.data").artists.a, 8);
});

test("themes of another computer are not wiped by a device that joined without Plus", async () => {
  const server = makeServer();
  const pc = makeDevice(server, { library: { ...LIBRARY, customThemes: [{ id: "x", name: "Моя" }] }, plus: true });
  await pc.signIn("asd");
  const phone = makeDevice(server, { library: { customThemes: [{ id: "y", name: "С телефона" }] } });
  await phone.signIn("asd");
  await phone.setPlus(true);
  await phone.pass();
  assert.equal(ids(phone.get("customThemes")), "x y");
  assert.equal(ids((await server.latest("asd")).customThemes), "x y");
});

test("a switched off cloud stays off", async () => {
  const server = makeServer();
  const pc = makeDevice(server, { library: { ...LIBRARY, "cloud.on": false } });
  await pc.signIn("asd");
  assert.equal(pc.state(), "off");
  assert.equal(server.saves, 0);
});

test("a library of another account is mixed only when the person agrees", async () => {
  const server = makeServer();
  const other = makeDevice(server, { library: { saved: [T(9)], likedIds: [9] } });
  await other.signIn("friend");
  const pc = makeDevice(server, { library: LIBRARY });
  await pc.signIn("asd");
  await pc.signOut();
  await pc.signIn("friend");
  assert.equal(pc.state(), "other");
  assert.equal(ids(pc.get("saved")), "1 2");
  assert.equal(pc.cards.length, 1);
  pc.cards[0].press("yes");
  await pc.settle();
  assert.equal(pc.state(), "ok");
  assert.equal(ids(pc.get("saved")), "1 2 9");
});

test("a refused mix is not offered again", async () => {
  const server = makeServer();
  const pc = makeDevice(server, { library: { ...LIBRARY, "cloud.owner": "asd" } });
  await pc.signIn("friend");
  pc.cards[0].press("no");
  assert.equal(pc.cards.length, 0);
  const later = pc.again();
  await later.signIn("friend");
  assert.equal(later.cards.length, 0);
  assert.equal(later.state(), "other");
  assert.equal(server.saves, 0);
});

test("what does not fit on a phone stays in the account and does not stop the rest", async () => {
  const server = makeServer();
  const heavy = [{ id: "x", name: "Моя", image: "z".repeat(50000) }];
  const heard = n => ({ tracks: {}, artists: { a: n }, days: {} });
  const pc = makeDevice(server, { library: { ...LIBRARY, customThemes: heavy, "plugin.stats.data": heard(10) }, plus: true });
  await pc.signIn("asd");
  const phone = makeDevice(server, { library: { "plugin.stats.data": heard(3) }, plus: true, room: 20000 });
  await phone.signIn("asd");
  assert.equal(phone.get("plugin.stats.data").artists.a, 13);
  assert.equal(ids(phone.get("saved")), "1 2");
  assert.equal(phone.get("customThemes"), undefined);
  assert.equal(phone.state(), "disk");
  phone.change("likedIds", [1, 2, 5]);
  await phone.pass();
  await pc.pass();
  assert.deepEqual(pc.get("likedIds"), [1, 2, 5]);
  assert.equal(pc.get("customThemes")[0].image.length, 50000);
  assert.equal((await server.latest("asd")).customThemes[0].image.length, 50000);
});

test("a library too big for a free account says so and keeps working on the device", async () => {
  const server = makeServer();
  server.limit = 50;
  const pc = makeDevice(server, { library: LIBRARY });
  await pc.signIn("asd");
  assert.equal(pc.state(), "big");
  assert.equal(ids(pc.get("saved")), "1 2");
});

test("heavy leftovers of Plus give way to songs in a free account", async () => {
  const server = makeServer();
  const noise = Array.from({ length: 9000 }, (_, i) => ((i * 7919 + 13) % 104729).toString(36)).join("");
  const pc = makeDevice(server, { library: { ...LIBRARY, customThemes: [{ id: "x", name: "Моя", image: noise }] }, plus: true });
  await pc.signIn("asd");
  server.limit = 3000;
  await pc.setPlus(false);
  pc.change("likedIds", [2]);
  await pc.pass();
  assert.equal(pc.state(), "ok");
  assert.deepEqual(Object.keys(await server.latest("asd")).sort(), ["likedIds", "playlists", "saved"]);
  await pc.setPlus(true);
  await pc.pass();
  assert.equal((await server.latest("asd")).customThemes[0].image, noise);
});

test("changes leave the phone when it is locked and come when it is opened", async () => {
  const server = makeServer();
  const [pc, phone] = [makeDevice(server, { library: LIBRARY }), makeDevice(server)];
  await pc.signIn("asd");
  await phone.signIn("asd");
  phone.change("likedIds", [1, 2, 3]);
  await phone.hide();
  assert.deepEqual((await server.latest("asd")).likedIds, [1, 2, 3]);
  await pc.pass();
  pc.change("likedIds", [3]);
  await pc.pass();
  await phone.show();
  await phone.pass();
  assert.deepEqual(phone.get("likedIds"), [3]);
});

test("without the internet everything stays and is sent later", async () => {
  const server = makeServer();
  const pc = makeDevice(server, { library: LIBRARY });
  server.down = true;
  await pc.signIn("asd");
  assert.equal(pc.state(), "wait");
  assert.equal(ids(pc.get("saved")), "1 2");
  server.down = false;
  await pc.pass();
  assert.equal(pc.state(), "ok");
  assert.equal(server.saves, 1);
});

test("minutes are not counted twice when the phone could not send its changes", async () => {
  const server = makeServer();
  const heard = n => ({ tracks: {}, artists: { a: n }, days: {} });
  const pc = makeDevice(server, { library: { ...LIBRARY, "plugin.stats.data": heard(10) }, plus: true });
  await pc.signIn("asd");
  const phone = makeDevice(server, { plus: true });
  await phone.signIn("asd");
  pc.change("plugin.stats.data", heard(15));
  await pc.pass();
  phone.change("plugin.stats.data", heard(12));
  server.deaf = true;
  await phone.pass();
  assert.equal(phone.get("plugin.stats.data").artists.a, 17);
  server.deaf = false;
  await phone.pass();
  await pc.pass();
  for (const device of [pc, phone]) assert.equal(device.get("plugin.stats.data").artists.a, 17);
});

test("copies deleted on one device switch the cloud off on the others", async () => {
  const server = makeServer();
  const [pc, phone] = [makeDevice(server, { library: LIBRARY }), makeDevice(server)];
  await pc.signIn("asd");
  await phone.signIn("asd");
  server.rows.clear();
  phone.change("likedIds", [1]);
  await phone.pass();
  assert.equal(phone.state(), "off");
  assert.equal(server.saves, 1);
});

test("the empty library says where the songs are", async () => {
  const server = makeServer();
  const phone = makeDevice(server, { platform: "ios" });
  phone.open("library");
  assert.match(phone.note(), /войди/i);
  assert.match(phone.note(), /data-go-in/);
  server.down = true;
  phone.begin("asd");
  assert.match(phone.note(), /Загружаю/);
  await phone.settle();
  assert.match(phone.note(), /Нет связи/);
  server.down = false;
  await phone.press("cloud-now");
  assert.match(phone.note(), /других устройств/);
  await phone.hide();
  await phone.show();
  assert.doesNotMatch(phone.note(), /Загружаю/);
});

test("a saved account that has not answered yet is not asked to sign in again", () => {
  const phone = makeDevice(makeServer(), { library: { auth: { access_token: "x" } } });
  phone.open("library");
  assert.doesNotMatch(phone.note(), /data-go-in/);
  assert.match(phone.note(), /Вхожу/);
});

test("the switched off cloud can be turned on right from the empty library", async () => {
  const server = makeServer();
  const pc = makeDevice(server, { library: LIBRARY });
  await pc.signIn("asd");
  const phone = makeDevice(server, { library: { "cloud.on": false } });
  await phone.signIn("asd");
  phone.open("library");
  assert.match(phone.note(), /data-cloud-start/);
  await phone.press("cloud-start");
  assert.equal(phone.state(), "ok");
  assert.equal(ids(phone.get("saved")), "1 2");
});

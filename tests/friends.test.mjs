import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = name => fs.readFileSync(new URL(`../app/js/${name}.js`, import.meta.url), "utf8");
const sources = [read("sparks"), read("friends-view"), read("friends")];
const config = () => ({ url: "https://example.supabase.co", key: "public-key" });
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise(done => setImmediate(done)); };
const plain = value => JSON.parse(JSON.stringify(value));

const decided = { "shareListening.alice": false };

const fake = ({ native = false, response = {}, failure = null, answers = {}, kept = decided, voices = {} } = {}) => {
  const flashes = { count: 0 };
  const bursts = [];
  const calls = [];
  const hooks = {};
  const rootHooks = {};
  const said = [];
  const knocks = [];
  const closed = [];
  const waits = [];
  const answer = (name, args) => (name in answers ? (typeof answers[name] === "function" ? answers[name](args) : answers[name]) : response);
  const rang = [];
  const opened = [];
  const boxes = [];
  let away = false;
  const make = () => {
    const el = { hooks: boxes.length ? {} : rootHooks, innerHTML: "", className: "", dataset: {}, isConnected: false, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, querySelector: () => null, querySelectorAll: () => [], setAttribute() {}, append() {}, focus() {}, addEventListener(name, fn) { el.hooks[name] = fn; }, remove() { el.isConnected = false; } };
    boxes.push(el);
    return el;
  };
  const window = { addEventListener() {}, removeEventListener() {} };
  const outside = {};
  const document = { hidden: false, body: { append(el) { el.isConnected = true; } }, createElement: make, querySelector: () => null, querySelectorAll: () => [], addEventListener(name, fn) { outside[name] = fn; }, removeEventListener() {} };
  const Crystal = {
    ui: { esc: String, toast: text => said.push(text) },
    profile: { avatar: () => "", nameOf: p => p.nickname, close() {}, open: p => opened.push(["mini", p.id]), whole: p => opened.push(["whole", p.id]) },
    people: { clip: (v, n) => String(v ?? "").slice(0, n), load: async () => false, find: async () => [], of: p => ({ ...p, look: voices[p.id] ? { voice: voices[p.id] } : null }) },
    knock: { show: k => knocks.push(k), close: key => closed.push(key), clear() {}, flash() { flashes.count++; } },
    chime: { ring: (kind, how = {}) => { rang.push([kind, how.voice || "", !!how.soft]); return true; }, settings: () => ({ on: true }) },
    pace: { away: () => away },
    looks: { bubble: () => "" },
    plus: { active: () => false, tag: "" },
    state: {},
    account: null
  };
  const account = { id: "alice", client: {
    auth: { getSession: async () => ({ data: { session: { user: { id: "alice" }, access_token: "token" } } }) },
    rpc: async (name, args) => { calls.push({ kind: "web", name, args }); return { data: failure ? null : answer(name, args), error: failure }; }
  } };
  if (native) window.__TAURI__ = { core: { invoke: async (name, args) => { calls.push({ kind: "native", name, args }); if (failure) throw failure; return answer(name, args.args); } } };
  const world = vm.createContext({ Crystal, window, document, console, setTimeout, clearTimeout });
  const [sparks, ...rest] = sources;
  vm.runInContext(sparks, world);
  Crystal.sparks.burst = (host, kind) => { if (kind) bursts.push(kind); };
  rest.forEach(code => vm.runInContext(code, world));
  const settings = new Map(Object.entries(kept));
  const api = {
    state: { view: "home" }, storage: { get: (k, d) => (settings.has(k) ? settings.get(k) : d), set: (k, v) => settings.set(k, v) },
    player: { current: () => ({ title: "Test", artist: "Artist" }) }, audio: { paused: false },
    ui: { addPage() {}, navigate: async () => {} }, on: (name, fn) => { hooks[name] = fn; }, interval() {}, timeout: (fn, ms) => { waits.push({ fn, ms }); return waits.length; }, onDispose: fn => { hooks.dispose = fn; }
  };
  const rooms = {
    now: "", refuse: false, opened: 0, told: 0, joined: [], nudged: [], guests: new Set(),
    code: () => rooms.now || null, has: id => rooms.guests.has(id), size: () => rooms.guests.size + 1,
    open: async () => { rooms.opened++; if (rooms.refuse) return ""; return rooms.now ||= "RMMA2345"; },
    join: code => { rooms.joined.push(code); rooms.now = code; }, show() {}, listed: () => rooms.told++, nudge: id => rooms.nudged.push(id)
  };
  const asked = name => calls.filter(c => c.name === name).map(c => plain(c.kind === "native" ? c.args.args : c.args));
  const start = () => { Crystal.account = account; return Crystal.friends.start(api, config, rooms); };
  const later = async () => { waits.splice(0).forEach(w => w.fn()); await flush(); };
  const press = async (name, value) => {
    const data = { [name]: value };
    const button = { dataset: data, closest: sel => (/button$/.test(sel) ? button : null) };
    outside.click?.({ target: button });
    await flush();
  };
  return { Crystal, account, calls, api, hooks, rootHooks, said, knocks, closed, waits, rooms, settings, document, asked, start, later, rang, opened, flashes, bursts, press, leave: v => { away = v; hooks.seen?.(!v); }, cards: Crystal.friendsView.cards };
};

const bob = { id: "bob", nickname: "Боб", avatar_url: null, unread: 0 };
const crowd = (more = {}) => ({ friends: [bob], incoming: [], outgoing: [], ...more });
const note = (id, body, minutes = 0, more = {}) => ({ id, sender_id: "bob", receiver_id: "alice", body, created_at: new Date(Date.now() - minutes * 60000).toISOString(), read_at: null, ...more });
const mail = () => {
  const box = { rows: [] };
  box.answers = {
    friends_list: () => crowd({ friends: [{ ...bob, unread: box.rows.filter(m => m.receiver_id === "alice" && !m.read_at).length }] }),
    message_history: () => box.rows,
    message_read: ({ message_ids }) => { box.rows = box.rows.map(m => (message_ids.includes(m.id) ? { ...m, read_at: "now" } : m)); return message_ids.length; },
    message_send: () => "sent"
  };
  return box;
};

test("Windows sends the current account token to a fixed Tauri RPC", async () => {
  const { Crystal, account, calls } = fake({ native: true, response: "sent" });
  Crystal.account = account;
  assert.equal(await Crystal.friends.rpc(account, config, "message_send", { other_id: "bob", message_body: "Привет" }), "sent");
  const call = calls[0];
  assert.equal(call.kind, "native");
  assert.equal(call.name, "message_send");
  assert.equal(call.args.session.accessToken, "token");
  assert.equal(call.args.session.url, config().url);
  assert.equal(call.args.args.message_body, "Привет");
});

test("web or custom Supabase uses the existing JS client, including on mobile", async () => {
  for (const native of [false, true]) {
    const { Crystal, account, calls } = fake({ native, response: "ok" });
    Crystal.account = account;
    await Crystal.friends.rpc(account, () => ({ url: "https://my-supabase.example", key: "public-key" }), "friends_list");
    assert.equal(calls[0].kind, "web");
    assert.equal(calls[0].name, "friends_list");
  }
});

test("an ended session cannot send another account's message", async () => {
  const { Crystal, account, calls } = fake({ native: true });
  Crystal.account = { id: "bob" };
  await assert.rejects(() => Crystal.friends.rpc(account, config, "message_send", {}), /signin/);
  assert.equal(calls.length, 0);
});

test("failed native writes are not silently retried by the web client", async () => {
  const { Crystal, account, calls } = fake({ native: true, failure: new Error("friend_network") });
  Crystal.account = account;
  await assert.rejects(() => Crystal.friends.rpc(account, config, "message_send", {}), /friend_network/);
  assert.equal(calls.length, 1);
  assert.equal(Crystal.friends.explain({ code: "PGRST202" }), "Друзья пока не настроены на сервере");
});

test("profile actions follow friendship state and are cleared on logout", async () => {
  const w = fake({ answers: { friends_list: crowd({ incoming: [{ id: "carol", request_id: "r1" }], outgoing: [{ id: "dave" }] }) } });
  w.start();
  await flush();
  const buttons = id => w.Crystal.friends.profileButtons({ id });
  for (const what of ["chat", "call", "ask"]) assert.match(buttons("bob"), new RegExp(`data-friend-profile-${what}="bob"`));
  assert.match(buttons("carol"), /data-friend-profile-accept="r1"/);
  assert.match(buttons("dave"), /Заявка отправлена/);
  assert.match(buttons("eve"), /data-pro-look[^]*data-friend-profile-add="eve"/);
  assert.match(buttons("carol"), /data-pro-look/);
  assert.doesNotMatch(w.Crystal.friends.profileButtons({ id: "eve" }, true), /data-pro-look/);
  assert.equal(buttons("alice"), "");
  const corner = id => w.Crystal.friends.profileCorner({ id });
  assert.match(corner("bob"), /data-friend-profile-gift="bob"/);
  for (const id of ["carol", "dave", "eve", "alice"]) assert.equal(corner(id), "", id);
  assert.deepEqual(plain(w.Crystal.friends.list().map(p => p.id)), ["bob"]);
  w.Crystal.account = null;
  w.hooks.account();
  assert.equal(buttons("bob"), "");
  assert.equal(corner("bob"), "");
  assert.deepEqual(plain(w.Crystal.friends.list()), []);
  w.hooks.dispose();
  assert.deepEqual(plain(w.Crystal.friends.list()), []);
});

test("sharing is off until opted in and pause or exit clears the private track/room", async () => {
  const w = fake();
  w.rooms.now = "ABCD1234";
  const activity = w.start();
  await flush();
  assert.equal(w.asked("friend_activity_update").length, 0);
  const flip = checked => w.rootHooks.change({ target: { matches: () => true, checked } });
  const published = () => w.asked("friend_activity_update").at(-1);
  await flip(true);
  assert.equal(published().title, "Test");
  assert.equal(published().live_room, "ABCD1234");
  w.api.audio.paused = true;
  w.hooks.pause();
  await flush();
  assert.equal(published().title, null);
  w.rooms.now = "";
  activity.roomChanged();
  await flush();
  assert.equal(published().live_room, null);
  await flip(false);
  assert.deepEqual(published(), { share_activity: false, title: null, artist: null, live_room: null });
  w.hooks.dispose();
});

test("calling a friend opens a room and hands the code only to that friend", async () => {
  const w = fake({ answers: { friends_list: crowd() } });
  const it = w.start();
  await flush();
  await it.call("bob");
  assert.equal(w.rooms.opened, 1);
  assert.deepEqual(w.asked("message_send"), [{ other_id: "bob", message_body: w.cards.invite("RMMA2345") }]);
  assert.deepEqual(w.rooms.nudged, ["bob"]);
  await it.call("bob");
  assert.equal(w.asked("message_send").length, 1);
  assert.match(w.said.at(-1), /уже/i);
});

test("nothing is sent when the room did not open", async () => {
  const w = fake({ answers: { friends_list: crowd() } });
  w.rooms.refuse = true;
  const it = w.start();
  await flush();
  await it.call("bob");
  assert.equal(w.asked("message_send").length, 0);
  assert.match(w.said.at(-1), /Не получилось открыть комнату/);
});

test("a request works with a hidden status and the answer lets me in at once", async () => {
  const box = mail();
  const w = fake({ answers: box.answers });
  const it = w.start();
  await flush();
  await it.ask("bob");
  assert.deepEqual(w.asked("message_send"), [{ other_id: "bob", message_body: w.cards.ask }]);
  assert.equal(w.rooms.opened, 0);
  box.rows = [note("m1", w.cards.invite("BBBB2345"))];
  it.ping();
  await w.later();
  assert.deepEqual(w.rooms.joined, ["BBBB2345"]);
  assert.equal(w.knocks.length, 0);
  assert.deepEqual(w.asked("message_read"), [{ other_id: "bob", message_ids: ["m1"] }]);
});

test("an invitation I did not ask for waits for my yes", async () => {
  const box = mail();
  const w = fake({ answers: box.answers });
  const it = w.start();
  await flush();
  box.rows = [note("m1", w.cards.invite("BBBB2345"))];
  it.ping();
  await w.later();
  assert.deepEqual(w.rooms.joined, []);
  assert.equal(w.knocks.length, 1);
  assert.equal(w.knocks[0].who.id, "bob");
  assert.match(w.knocks[0].text, /зовет слушать вместе/);
  it.ping();
  await w.later();
  assert.equal(w.knocks.length, 1);
  w.knocks[0].run();
  await flush();
  assert.deepEqual(w.rooms.joined, ["BBBB2345"]);
  assert.deepEqual(w.asked("message_read"), [{ other_id: "bob", message_ids: ["m1"] }]);
});

test("the answer does not pull me out of another room", async () => {
  const box = mail();
  const w = fake({ answers: box.answers });
  const it = w.start();
  await flush();
  await it.ask("bob");
  w.rooms.now = "MMMM2345";
  box.rows = [note("m1", w.cards.invite("BBBB2345"))];
  it.ping();
  await w.later();
  assert.deepEqual(w.rooms.joined, []);
  assert.match(w.knocks[0].text, /выйдешь/);
});

test("a yes to a request opens my room and sends its code back", async () => {
  const box = mail();
  const w = fake({ answers: box.answers });
  const it = w.start();
  await flush();
  box.rows = [note("m1", w.cards.ask)];
  it.ping();
  await w.later();
  assert.equal(w.knocks.length, 1);
  w.knocks[0].run();
  await flush();
  assert.equal(w.rooms.opened, 1);
  assert.deepEqual(w.asked("message_send"), [{ other_id: "bob", message_body: w.cards.invite("RMMA2345") }]);
  assert.deepEqual(w.asked("message_read"), [{ other_id: "bob", message_ids: ["m1"] }]);
});

test("after a start only a fresh invitation knocks and old words stay quiet", async () => {
  const late = mail();
  const old = fake({ answers: late.answers });
  late.rows = [note("m1", old.cards.invite("BBBB2345"), 40), note("m2", "привет", 30)];
  old.start();
  await flush();
  assert.equal(old.knocks.length, 0);
  assert.equal(old.said.length, 0);
  assert.equal(old.rang.length, 0);
  const just = mail();
  const now = fake({ answers: just.answers });
  just.rows = [note("m1", now.cards.invite("BBBB2345"), 2)];
  now.start();
  await flush();
  assert.equal(now.knocks.length, 1);
});

test("new words are heard and shown once, with a way to answer", async () => {
  const box = mail();
  const w = fake({ answers: box.answers, voices: { bob: "harp" } });
  const it = w.start();
  await flush();
  box.rows = [note("m1", "привет")];
  it.ping();
  await w.later();
  it.ping();
  await w.later();
  assert.deepEqual(w.rang, [["message", "harp", false]]);
  assert.equal(w.knocks.length, 1);
  assert.equal(w.knocks[0].text, "привет");
  assert.equal(w.knocks[0].yes, "Ответить");
  assert.ok(w.knocks[0].life < 30);
  w.knocks[0].run();
  await flush();
  assert.ok(w.closed.includes("msg:bob"));
  assert.deepEqual(w.asked("message_read").at(-1), { other_id: "bob", message_ids: ["m1"] });
});

test("words in the chat I am looking at are quiet and get no card", async () => {
  const box = mail();
  const w = fake({ answers: box.answers });
  const it = w.start();
  await flush();
  await w.press("friendProfileChat", "bob");
  box.rows = [note("m1", "привет")];
  it.ping();
  await w.later();
  assert.deepEqual(w.rang, [["message", "", true]]);
  assert.equal(w.knocks.length, 0);
  assert.equal(w.asked("message_read").length, 1);
});

test("an emoji from a friend with Plus comes alive in the open chat", async () => {
  for (const [voices, seen] of [[{ bob: "harp" }, ["confetti"]], [{}, []]]) {
    const box = mail();
    const w = fake({ answers: box.answers, voices });
    const it = w.start();
    await flush();
    await w.press("friendProfileChat", "bob");
    box.rows = [note("m1", "ура 🎉")];
    it.ping();
    await w.later();
    assert.deepEqual(w.bursts, seen);
  }
});

test("an emoji that waited unread comes alive when the chat opens", async () => {
  const box = mail();
  box.rows = [note("m1", "ура 🎉")];
  const w = fake({ answers: box.answers, voices: { bob: "harp" } });
  w.start();
  await flush();
  assert.deepEqual(w.bursts, []);
  await w.press("friendProfileChat", "bob");
  await flush();
  assert.deepEqual(w.bursts, ["confetti"]);
});

test("words wait unread while another window is in front", async () => {
  const box = mail();
  const w = fake({ answers: box.answers });
  const it = w.start();
  await flush();
  await w.press("friendProfileChat", "bob");
  w.leave(true);
  box.rows = [note("m1", "привет")];
  it.ping();
  await w.later();
  assert.deepEqual(w.rang, [["message", "", false]]);
  assert.equal(w.knocks.length, 0);
  assert.equal(w.flashes.count, 1);
  assert.equal(w.asked("message_read").length, 0);
  w.leave(false);
  await flush();
  assert.equal(w.asked("message_read").length, 1);
  assert.equal(w.rang.length, 1);
});

test("the chat opens only from the card and stays when the page changes", async () => {
  const w = fake({ answers: { friends_list: crowd(), message_history: [] } });
  w.start();
  await flush();
  const { closeChat } = w.Crystal.friends;
  assert.equal(closeChat(), false);
  w.rootHooks.click({ target: { closest: () => ({ dataset: { friendPerson: "bob" } }) } });
  assert.deepEqual(w.opened, [["mini", "bob"]]);
  assert.equal(closeChat(), false);
  await w.press("friendProfileChat", "bob");
  w.api.state.view = "home";
  w.hooks.render();
  assert.equal(closeChat(), true);
  assert.equal(closeChat(), false);
});

test("an invitation, a request and a new friend have their own sounds", async () => {
  const box = mail();
  let incoming = [];
  const w = fake({ answers: { ...box.answers, friends_list: () => ({ ...box.answers.friends_list(), incoming }) } });
  const it = w.start();
  await flush();
  box.rows = [note("m1", w.cards.invite("BBBB2345"))];
  it.ping();
  await w.later();
  assert.deepEqual(w.rang, [["call", "", false]]);
  incoming = [{ id: "carol", nickname: "Кэрол", request_id: "r1" }];
  it.ping();
  await w.later();
  assert.deepEqual(w.rang.at(-1), ["friend", "", false]);
  assert.equal(w.rang.length, 2);
});

test("signals are gathered and work in a minimized window", async () => {
  const w = fake({ answers: { friends_list: crowd() } });
  const it = w.start();
  await flush();
  w.document.hidden = true;
  const before = w.asked("friends_list").length;
  for (let i = 0; i < 20; i++) it.ping();
  assert.equal(w.waits.length, 1);
  await w.later();
  assert.equal(w.asked("friends_list").length, before + 1);
});

test("the player asks once whether friends may see the song", async () => {
  const w = fake({ kept: {}, answers: { friends_list: crowd() } });
  w.start();
  await flush();
  assert.deepEqual(w.knocks.map(k => k.key), ["share"]);
  w.hooks.play();
  assert.equal(w.knocks.length, 1);
  w.knocks[0].skip();
  await flush();
  assert.equal(w.settings.get("shareListening.alice"), false);
  assert.equal(w.asked("friend_activity_update").at(-1)?.share_activity ?? false, false);
  const again = fake({ answers: { friends_list: crowd() } });
  again.start();
  await flush();
  assert.equal(again.knocks.length, 0);
  const alone = fake({ kept: {}, answers: { friends_list: crowd({ friends: [] }) } });
  alone.start();
  await flush();
  assert.equal(alone.knocks.length, 0);
});

test("a yes to that question starts sharing", async () => {
  const w = fake({ kept: {}, answers: { friends_list: crowd() } });
  w.start();
  await flush();
  w.knocks[0].run();
  await flush();
  assert.equal(w.settings.get("shareListening.alice"), true);
  assert.equal(w.asked("friend_activity_update").at(-1).title, "Test");
});

test("a request from an older player can still be answered", async () => {
  const incoming = [];
  const w = fake({ kept: { "shareListening.alice": true }, answers: { friends_list: crowd(), friend_activity_list: () => ({ activity: [], incoming, outgoing: [] }), room_join_respond: true } });
  w.rooms.now = "ABCD2345";
  const it = w.start();
  await flush();
  incoming.push({ id: "q1", sender_id: "bob", receiver_id: "alice", status: "pending" });
  it.ping();
  await w.later();
  assert.equal(w.knocks.length, 1);
  w.knocks[0].run();
  await flush();
  assert.deepEqual(w.asked("room_join_respond"), [{ request_id: "q1", accept_request: true, live_room: "ABCD2345" }]);
  incoming.length = 0;
  it.ping();
  await w.later();
  assert.ok(w.closed.includes("door:q1"));
});

test("a new request to be friends knocks, the ones waiting from before do not", async () => {
  const incoming = [{ id: "carol", nickname: "Кэрол", request_id: "r1" }];
  const w = fake({ answers: { friends_list: () => crowd({ incoming: [...incoming] }), friend_respond: true } });
  const it = w.start();
  await flush();
  assert.equal(w.knocks.length, 0);
  incoming.push({ id: "dave", nickname: "Дэйв", request_id: "r2" });
  it.ping();
  await w.later();
  assert.equal(w.knocks.length, 1);
  w.knocks[0].run();
  await flush();
  assert.deepEqual(w.asked("friend_respond"), [{ request_id: "r2", accept_request: true }]);
  assert.deepEqual(w.rooms.nudged, ["dave"]);
});

const press = (w, dataset) => w.rootHooks.click({ target: { closest: () => ({ dataset }) } });

test("on the friends page nothing is announced twice", async () => {
  const box = mail();
  const incoming = [];
  const w = fake({ answers: { ...box.answers, friends_list: () => crowd({ friends: box.answers.friends_list().friends, incoming: [...incoming] }) } });
  const it = w.start();
  await flush();
  box.rows = [note("m1", w.cards.ask)];
  incoming.push({ id: "carol", nickname: "Кэрол", request_id: "r1" });
  it.ping();
  await w.later();
  assert.equal(w.knocks.length, 2);
  Object.assign(w.api.state, { view: "page", param: "friends" });
  press(w, { friendChat: "bob" });
  await flush();
  assert.ok(w.closed.includes("room:bob"));
  assert.ok(!w.closed.includes("friend:carol"));
  press(w, { friendTab: "add" });
  assert.ok(w.closed.includes("friend:carol"));
  incoming.push({ id: "dave", nickname: "Дэйв", request_id: "r2" });
  box.rows = [...box.rows, note("m2", "привет")];
  it.ping();
  await w.later();
  assert.equal(w.knocks.length, 2);
  assert.deepEqual(w.said, []);
});

test("the room page hears about a changed circle of friends and nothing else", async () => {
  const friends = [bob];
  const w = fake({ answers: { friends_list: () => crowd({ friends: [...friends] }) } });
  const it = w.start();
  await flush();
  assert.equal(w.rooms.told, 1);
  it.ping();
  await w.later();
  assert.equal(w.rooms.told, 1);
  friends.push({ id: "eve", nickname: "Ева", unread: 0 });
  it.ping();
  await w.later();
  assert.equal(w.rooms.told, 2);
});

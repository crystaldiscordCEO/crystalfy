import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../app/js/friends.js", import.meta.url), "utf8");
const config = () => ({ url: "https://example.supabase.co", key: "public-key" });
const fake = ({ native = false, response = {}, failure = null } = {}) => {
  const calls = [];
  const hooks = {};
  const root = { innerHTML: "", classList: { remove() {}, toggle() {} }, querySelector: () => null, addEventListener() {}, remove() {} };
  const window = { addEventListener() {}, removeEventListener() {} };
  const document = { createElement: () => root, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const Crystal = { ui: { esc: String, toast() {} }, profile: {}, people: {}, account: null };
  const account = { id: "alice", client: {
    auth: { getSession: async () => ({ data: { session: { user: { id: "alice" }, access_token: "token" } } }) },
    rpc: async (name, args) => { calls.push({ kind: "web", name, args }); return { data: response, error: failure }; }
  } };
  if (native) window.__TAURI__ = { core: { invoke: async (name, args) => { calls.push({ kind: "native", name, args }); if (failure) throw failure; return response; } } };
  vm.runInContext(source, vm.createContext({ Crystal, window, document, console }));
  const api = { state: { view: "home" }, ui: { addPage: () => {} }, on: (name, fn) => { hooks[name] = fn; }, interval() {}, onDispose: fn => { hooks.dispose = fn; } };
  const flush = () => new Promise(resolve => setImmediate(resolve));
  return { Crystal, account, calls, api, hooks, root, flush };
};

test("Windows sends the current account token to a fixed Tauri RPC", async () => {
  const { Crystal, account, calls } = fake({ native: true, response: "sent" });
  Crystal.account = account;
  assert.equal(await Crystal.friends.rpc(account, config, "message_send", { other_id: "bob", message_body: "Привет" }), "sent");
  const call = calls[0];
  assert.equal(call.kind, "native"); assert.equal(call.name, "message_send");
  assert.equal(call.args.session.accessToken, "token"); assert.equal(call.args.session.url, config().url);
  assert.equal(call.args.args.message_body, "Привет");
});

test("web or custom Supabase uses the existing JS client, including on mobile", async () => {
  for (const native of [false, true]) {
    const { Crystal, account, calls } = fake({ native, response: "ok" });
    Crystal.account = account;
    await Crystal.friends.rpc(account, () => ({ url: "https://my-supabase.example", key: "public-key" }), "friends_list");
    assert.equal(calls[0].kind, "web"); assert.equal(calls[0].name, "friends_list");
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
  assert.equal(Crystal.friends.explain({ code: "PGRST202" }), "Система друзей пока не настроена на сервере");
});

test("profile actions follow friendship state and are cleared on logout", async () => {
  const data = { friends: [{ id: "bob", nickname: "Bob" }], incoming: [{ id: "carol" }], outgoing: [{ id: "dave" }] };
  const { Crystal, account, api, hooks, flush } = fake({ response: data });
  Crystal.account = account;
  Crystal.friends.start(api, config);
  await flush();
  assert.match(Crystal.friends.profileButtons({ id: "bob" }), /Написать сообщение/);
  assert.match(Crystal.friends.profileButtons({ id: "carol" }), /Входящая заявка/);
  assert.match(Crystal.friends.profileButtons({ id: "dave" }), /Заявка отправлена/);
  assert.match(Crystal.friends.profileButtons({ id: "eve" }), /Добавить в друзья/);
  assert.equal(Crystal.friends.profileButtons({ id: "alice" }), "");
  Crystal.account = null; hooks.account();
  assert.equal(Crystal.friends.profileButtons({ id: "bob" }), "");
  hooks.dispose();
});

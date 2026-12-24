import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/friends-view.js", import.meta.url), "utf8");
const Crystal = {
  lang: { code: "ru", locale: "ru", say: text => text, own: text => text, now() {} },
  ui: { esc: s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`) },
  profile: { avatar: p => `(${p.nickname[0]})`, nameOf: p => p.nickname },
  looks: { bubble: look => (look?.bubble ? ` bub bub-${look.bubble}` : "") },
  sparks: { open: "", big: text => text === "🔥", html: (text, live) => (live ? `live:${text}` : Crystal.ui.esc(text)) }
};
vm.runInContext(code, vm.createContext({ Crystal, Date }));
const view = Crystal.friendsView;
const { cards } = view;
const plain = value => JSON.parse(JSON.stringify(value));
const NOW = new Date(2026, 11, 23, 23, 40);
const ago = minutes => new Date(NOW - minutes * 60000).toISOString();
const said = (id, from, body, minutes, more = {}) => ({ id, sender_id: from, receiver_id: from === "me" ? "bob" : "me", body, created_at: ago(minutes), read_at: null, ...more });
const history = (rows, more = {}) => view.history({ rows, more: false, loading: false, error: "" }, { me: "me", room: "", now: NOW, ...more });
const amount = (html, what) => html.split(what).length - 1;

test("an invitation and a request are plain words that the player reads back", () => {
  assert.deepEqual(plain(cards.read(cards.invite("ABCD2345"))), { kind: "invite", code: "ABCD2345" });
  assert.deepEqual(plain(cards.read(cards.ask)), { kind: "ask" });
  for (const text of ["привет", "Код комнаты: ABCD2345", cards.invite("abcd2345"), cards.invite("ABCD2345") + " <b>", cards.ask + "!", "", null]) assert.equal(cards.read(text), null, String(text));
});

test("only the newest invitation has a button and it does not outlive the room for long", () => {
  const two = history([said("a", "bob", cards.invite("AAAA2222"), 20), said("b", "bob", cards.invite("BBBB2222"), 2)]);
  assert.equal(amount(two, "data-room-join"), 1);
  assert.match(two, /data-room-join="BBBB2222"/);
  assert.doesNotMatch(two, /Код комнаты/);
  assert.equal(amount(history([said("a", "bob", cards.invite("AAAA2222"), 200)]), "data-room-join"), 0);
  assert.equal(amount(history([said("a", "me", cards.invite("AAAA2222"), 1)]), "data-room-join"), 0);
});

test("an invitation to the room I am in has no button", () => {
  const html = history([said("a", "bob", cards.invite("AAAA2222"), 1)], { room: "AAAA2222" });
  assert.equal(amount(html, "data-room-join"), 0);
  assert.match(html, /Ты уже здесь/);
});

test("a request can be answered until I invite back", () => {
  const asked = said("a", "bob", cards.ask, 5);
  assert.equal(amount(history([asked]), 'data-room-let="bob"'), 1);
  assert.equal(amount(history([asked, said("b", "me", cards.invite("AAAA2222"), 4)]), "data-room-let"), 0);
  assert.equal(amount(history([said("a", "me", cards.ask, 5)]), "data-room-let"), 0);
});

test("messages stand under their day, close ones keep together and nothing runs as code", () => {
  const html = history([said("a", "bob", "<img src=x>", 60 * 24 + 5), said("b", "bob", "раз", 6), said("c", "bob", "два", 5), said("d", "me", "три", 4, { read_at: ago(3) }), said("e", "me", "четыре", 1)]);
  assert.equal(amount(html, "dm-day"), 2);
  assert.match(html, /Вчера/);
  assert.match(html, /Сегодня/);
  assert.equal(amount(html, "near"), 2);
  assert.doesNotMatch(html, /<img src=x>/);
  assert.match(html, /23:39/);
  assert.equal(amount(html, "Прочитано"), 1);
  assert.equal(amount(html, "Отправлено"), 1);
  assert.doesNotMatch(html, /—/);
});

test("older days have a date and another year is written out", () => {
  assert.equal(view.dayName(new Date(2026, 11, 20, 1), NOW), "20 декабря");
  assert.match(view.dayName(new Date(2025, 11, 20, 1), NOW), /20 декабря 2025/);
  assert.equal(view.dayName(new Date(2026, 11, 22, 23, 59), NOW), "Вчера");
});

const bob = { id: "bob", nickname: "Боб", unread: 0 };
const ann = { id: "ann", nickname: "Аня", unread: 0 };
const vic = { id: "vic", nickname: "Вик", unread: 0 };
const rows = (list, activity = {}, more = {}) => view.friends(list, { chosen: "", activityOf: id => activity[id], inside: () => false, ...more });

test("a friend shows the song, the room or that nothing is known", () => {
  const html = rows([ann, bob, vic], { ann: { title: "Ночь <1>", artist: "Порт", in_room: true }, bob: { title: null, artist: null, in_room: false } });
  assert.match(html, /Ночь &#60;1&#62; · Порт/);
  assert.match(html, /Сейчас не слушает/);
  assert.match(html, /title="Друг не в сети или не показывает, что слушает">Статус не виден</);
});

test("a click on a friend opens the person and nothing else is offered in the list", () => {
  const html = rows([ann, { ...bob, unread: 3 }], { ann: { title: "x", in_room: true } });
  assert.equal(amount(html, "data-friend-person="), 2);
  assert.equal(amount(html, "<button"), 2);
  assert.doesNotMatch(html, /data-friend-chat|data-friend-room|data-room-/);
  assert.match(html, />3</);
  assert.equal(amount(html, "fr-here"), 1);
});

test("who writes and who listens stands first", () => {
  assert.deepEqual(plain(view.order([ann, bob, vic], id => ({ vic: { title: "x" } })[id]).map(p => p.id)), ["vic", "ann", "bob"]);
  assert.deepEqual(plain(view.order([ann, { ...bob, unread: 2 }, vic], id => ({ vic: { title: "x" } })[id]).map(p => p.id)), ["bob", "vic", "ann"]);
});

test("a friend's card offers the chat, the profile and both ways to listen together", () => {
  const html = view.actions({ ...bob, unread: 2 }, { rooms: true, here: false, activity: null });
  for (const what of ["chat", "call", "ask"]) assert.equal(amount(html, `data-friend-profile-${what}="bob"`), 1, what);
  assert.match(html, /data-friend-profile-chat="bob"[^]*>2<[^]*data-pro-look/);
  assert.doesNotMatch(html, /strong/);
  assert.match(view.actions(bob, { rooms: true, here: false, activity: { in_room: true } }), /class="[^"]*strong[^"]*" data-friend-profile-ask/);
});

test("the whole profile has no button to itself but lets me part", () => {
  const html = view.actions(bob, { rooms: true, here: false, activity: null, whole: true });
  assert.doesNotMatch(html, /data-pro-look/);
  assert.match(html, /data-friend-profile-part="bob"/);
  assert.doesNotMatch(view.actions(bob, { rooms: true, here: false, activity: null }), /data-friend-profile-part/);
});

test("Plus can be given from both profiles, in the small one it does not take a row", () => {
  assert.match(view.actions(bob, { rooms: true, here: false, activity: null, whole: true }), /data-friend-profile-gift="bob"[^]*Подарить Plus/);
  assert.doesNotMatch(view.actions(bob, { rooms: true, here: false, activity: null }), /data-friend-profile-gift/);
  assert.match(view.gift("bob"), /class="icon pro-gift" data-friend-profile-gift="bob" title="Подарить Plus"/);
});

test("a friend who is already with me is not called again", () => {
  assert.match(rows([bob], { bob: { title: "x", in_room: true } }, { inside: id => id === "bob" }), /Слушает с тобой/);
  const html = view.actions(bob, { rooms: true, here: true, activity: { in_room: true } });
  assert.doesNotMatch(html, /data-friend-profile-(call|ask)/);
  assert.match(html, /data-friend-profile-chat="bob"/);
  assert.match(html, /data-friend-to-room/);
  assert.doesNotMatch(view.actions(bob, { rooms: false, here: false, activity: null }), /data-friend-profile-(call|ask)/);
});

test("the card shows the friend's song and the way to find it", () => {
  assert.match(view.now({ title: "Ночь <1>", artist: "Порт" }), /data-friend-song="Порт Ночь &#60;1&#62;"[^]*Ночь &#60;1&#62;[^]*Порт/);
  assert.equal(view.now({ title: null, artist: null, in_room: true }), "");
  assert.equal(view.now(undefined), "");
});

test("the chat window has only the person and a way to close it", () => {
  const html = view.top(bob, { activityOf: () => null, inside: () => false });
  assert.equal(amount(html, "<button"), 2);
  assert.match(html, /data-friend-person="bob"/);
  assert.match(html, /data-friend-close/);
});

test("the page has no chat of its own", () => {
  const html = view.frame({ tab: "all", rooms: true, nick: "asd" });
  assert.doesNotMatch(html, /data-friend-chat-panel/);
  assert.match(html, /data-friend-list/);
  assert.match(html, /data-friend-sound/);
});

test("a found person has the button that fits", () => {
  const relation = id => ({ bob: { kind: "friend" }, ann: { kind: "incoming", request: "r1" }, vic: { kind: "outgoing" } })[id] || { kind: "" };
  const html = view.found([bob, ann, vic, { id: "eve", nickname: "Ева" }], { query: "а", relation });
  assert.match(html, /data-friend-chat="bob"/);
  assert.match(html, /data-friend-accept="r1"/);
  assert.match(html, /Заявка отправлена/);
  assert.match(html, /data-friend-add="eve"/);
  assert.equal(amount(html, "data-friend-add="), 1);
  assert.match(view.found([], { query: "нет такого", relation }), /Никого не нашел/);
});

test("empty lists do not take a card of their own", () => {
  const html = view.requests({ incoming: [], outgoing: [] });
  assert.match(html, /Новых заявок нет/);
  assert.doesNotMatch(html, /Ждут ответа/);
  const full = view.requests({ incoming: [{ ...bob, request_id: "r1" }], outgoing: [ann] });
  assert.match(full, /data-friend-accept="r1"/);
  assert.match(full, /data-friend-reject="r1"/);
  assert.match(full, /Ждут ответа/);
});

test("the room line does not call a friend's room mine", () => {
  assert.match(view.line(1), /Комната открыта/);
  assert.match(view.line(3), /Слушаете вместе.*3/);
  assert.doesNotMatch(view.line(3), /[Тт]во/);
});

test("a message wears the style of its author and only a Plus emoji is alive", () => {
  const lookOf = id => (id === "bob" ? { bubble: "gold" } : null);
  const html = history([said("a", "bob", "🔥", 4), said("b", "me", "🔥 да", 3), said("c", "bob", "привет", 2)], { lookOf });
  assert.equal(amount(html, "bub-gold"), 1);
  assert.equal(amount(html, "live:"), 2);
  assert.equal(amount(html, "dm-big"), 1);
  assert.doesNotMatch(history([said("a", "bob", "🔥", 3)]), /bub-|live:/);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/profile.js", import.meta.url), "utf8");
const amount = (html, what) => html.split(what).length - 1;

const world = ({ video = null } = {}) => {
  const hooks = {};
  const outside = {};
  const added = [];
  const places = {};
  const make = () => {
    const el = { innerHTML: "", className: "", style: {}, isConnected: false, setAttribute() {}, focus() {}, querySelectorAll: () => [], querySelector: sel => places[sel] || null, offsetWidth: 300, offsetHeight: 400, getBoundingClientRect: () => ({ left: 0, right: 0, top: 0, width: 270, height: 360 }), remove() { el.isConnected = false; added.splice(added.indexOf(el), 1); } };
    return el;
  };
  const document = { body: { appendChild(el) { el.isConnected = true; added.push(el); } }, createElement: make, querySelector: () => (video ? { getBoundingClientRect: () => video } : null), addEventListener(name, fn) { (outside[name] ||= []).push(fn); } };
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const Crystal = {
    lang: { code: "ru", locale: "ru", say: text => text, own: text => text, now() {} },
    state: { view: "page", param: "friends" },
    ui: { esc, navigate: async () => {} },
    looks: { frame: html => html, name: s => esc(s) },
    badges: { shown: p => p.badges || [], art: id => `<i data-badge="${id}"></i>`, about: id => ({ title: "Значок " + id, text: "За что " + id }) },
    people: { of: p => p, load: async () => false, clip: (v, n) => String(v ?? "").slice(0, n), safeUrl: u => u || "", photo: () => "", movingOf: () => "", me: { id: "me" }, preview: () => ({}), unpack: s => s },
    player: { playList() {} },
    events: { on(name, fn) { hooks[name] = fn; } },
    friends: { profileButtons: (p, whole) => `<button data-friend-profile-chat="${p.id}">${whole ? "весь" : "мини"}</button>`, profileNow: () => '<button class="pro-now">Сейчас</button>', profileCorner: () => '<button class="pro-gift"></button>' }
  };
  vm.runInContext(code, vm.createContext({ Crystal, document, innerWidth: 1400, innerHeight: 900, console }));
  return { Crystal, places, profile: Crystal.profile, added, hooks, fire: (name, e) => (outside[name] || []).forEach(fn => fn({ stopPropagation() {}, preventDefault() {}, ...e })) };
};
const anna = { id: "anna", nickname: "Анна", about: "Слушаю <всё>", badges: ["dj"], song: { title: "Ночь", artist: "Порт" }, since: Date.UTC(2026, 11, 21), look: null };
const anchor = { isConnected: true, getBoundingClientRect: () => ({ left: 100, right: 300, top: 200, bottom: 240, width: 200, height: 40 }) };

test("the mini-profile shows the person, the song of the moment and what to do", () => {
  const { profile, added } = world();
  profile.open(anna, anchor);
  assert.equal(added.length, 1);
  const html = added[0].innerHTML;
  assert.match(html, /class="pro mini/);
  assert.match(html, /Анна/);
  assert.match(html, /Слушаю &#60;всё&#62;/);
  assert.match(html, /pro-now/);
  assert.match(html, />мини</);
  assert.equal(amount(html, "data-pro-song"), 0);
  assert.equal(amount(html, "pro-gift"), 1);
});

test("the whole profile tells everything and replaces the mini one", () => {
  const { profile, added } = world();
  profile.open(anna, anchor);
  profile.whole(anna);
  assert.equal(added.length, 1);
  const html = added[0].innerHTML;
  assert.match(html, /class="pro big/);
  assert.match(html, /Значок dj/);
  assert.match(html, /data-pro-song/);
  assert.match(html, /декабря 2026/);
  assert.match(html, />весь</);
  assert.match(html, /data-pro-shut/);
});

test("the whole profile shows the showcase as soon as it comes, the mini one does not ask for it", async () => {
  const asked = [];
  const w = world();
  let songs = "";
  w.Crystal.showcase = { view: id => (id === "anna" ? songs : ""), load: async id => { asked.push(id); songs = "<h4>Витрина</h4>"; return true; } };
  w.profile.open(anna, anchor);
  assert.deepEqual(asked, []);
  const box = { innerHTML: "" };
  w.places["[data-case]"] = box;
  w.profile.whole(anna);
  assert.match(w.added[0].innerHTML, /data-case><\/div>/);
  await new Promise(done => setImmediate(done));
  assert.deepEqual(asked, ["anna"]);
  assert.match(box.innerHTML, /Витрина/);
  w.profile.whole(anna);
  assert.match(w.added[0].innerHTML, /data-case><h4>Витрина/);
});

test("Esc, a click past the card and another page close the profile", () => {
  for (const leave of [w => w.fire("keydown", { key: "Escape" }), w => w.fire("pointerdown", { target: { closest: () => null } }), w => { w.Crystal.state.param = "plus"; w.hooks.render(); }]) {
    const w = world();
    w.profile.whole(anna);
    leave(w);
    assert.equal(w.added.length, 0);
  }
});

test("the next song redraws the page, the open profile stays", () => {
  const w = world();
  w.profile.whole(anna);
  w.hooks.render();
  assert.equal(w.added.length, 1);
  w.Crystal.state.view = "home";
  w.hooks.render();
  assert.equal(w.added.length, 0);
});

test("the card in the editor stays complete", () => {
  const { profile } = world();
  const html = profile.card(anna);
  assert.match(html, /data-pro-song/);
  assert.match(html, /декабря 2026/);
  assert.doesNotMatch(html, /pro-buttons/);
});

test("the mini-profile never covers the video", () => {
  const video = { left: 1060, right: 1376, top: 524, bottom: 756, width: 316, height: 232 };
  const spots = [[700, 900, 200], [700, 900, 560], [980, 1040, 700], [20, 60, 700]];
  for (const [left, right, top] of spots) {
    const { profile, added } = world({ video });
    profile.open(anna, { isConnected: true, getBoundingClientRect: () => ({ left, right, top, bottom: top + 40, width: right - left, height: 40 }) });
    const x = parseFloat(added[0].style.left);
    const y = parseFloat(added[0].style.top);
    const apart = x + 300 <= video.left || x >= video.right || y + 400 <= video.top || y >= video.bottom;
    assert.ok(apart, `anchor ${left},${top}: card at ${x},${y}`);
    assert.ok(x >= 12 && y >= 12 && x + 300 <= 1400 && y + 400 <= 900, `${x},${y}`);
  }
});

test("from the mini-profile one can go on to the whole one", () => {
  const { profile, added, fire } = world();
  profile.open(anna, anchor);
  fire("click", { target: { closest: what => (what === "[data-pro-look]" ? {} : null) } });
  assert.equal(added.length, 1);
  assert.match(added[0].innerHTML, /class="pro big[^]*Анна/);
});

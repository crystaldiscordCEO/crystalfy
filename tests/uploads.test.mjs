import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/uploads.js", import.meta.url), "utf8");
const BASE = "https://base.test";
const HER = "22222222-2222-4222-8222-222222222222";
const SONG = "33333333-3333-4333-8333-333333333333";
const plain = x => JSON.parse(JSON.stringify(x));

const world = ({ account = "me", answers = {}, later = fn => fn() } = {}) => {
  const it = { calls: [], asked: [], pops: [], hooks: {}, ticks: [], measured: [], paused: false };
  const nothing = () => {};
  const node = () => ({ addEventListener(name, fn) { this[name] = fn; }, append: nothing });
  class Sound {
    duration = 90;
    set src(blob) { it.measured.push(blob.type); this.onloadedmetadata(); }
  }
  const registry = { search: new Map(), pages: new Map() };
  const Crystal = {
    account: account && { id: account, client: { rpc: async (name, args) => { it.calls.push([name, plain(args)]); return { data: null, error: null }; } } },
    audio: { get paused() { return it.paused; } },
    state: {},
    ui: { esc: String, toast: nothing, addCommand: nothing, popover: (anchor, items) => it.pops.push(items) },
    lib: {}, player: {}, people: {}, artists: {}, registry,
    plus: { active: () => true, addFeature: nothing },
    events: { on(name, fn) { it.hooks[name] = fn; } }
  };
  const fetch = async (url, { body }) => { it.asked.push([url, JSON.parse(body)]); return { ok: true, json: async () => answers[url.split("/").at(-1)] || [] }; };
  vm.runInContext(code, vm.createContext({ Crystal, window: { CRYSTALFY_CONFIG: { supabaseUrl: BASE, supabaseKey: "key" } }, document: { ...node(), createElement: () => it.last = node(), body: node() }, fetch, AbortSignal, TextDecoder, Blob, Audio: Sound, URL: { createObjectURL: blob => blob, revokeObjectURL: nothing }, setInterval: fn => it.ticks.push(fn), setTimeout: later, clearTimeout: nothing, console }));
  const chooser = it.last;
  it.choose = file => { chooser.files = [file]; return chooser.change(); };
  it.uploads = Crystal.uploads;
  it.source = registry.search.get("crystalfy");
  it.wait = n => { for (let i = 0; i < n; i++) it.ticks.forEach(fn => fn()); };
  return it;
};
const link = (kind = "mp3") => `${BASE}/storage/v1/object/public/tracks/${HER}/${SONG}.${kind}`;
const frame = (name, body, four) => { const n = body.length; return [...Buffer.from(name), 0, 0, four ? n >> 7 : n >> 8, four ? n & 127 : n & 255, 0, 0, ...body]; };
const tagged = (version, frames) => { const body = frames.flat(); return new Uint8Array([...Buffer.from("ID3"), version, 0, 0, 0, 0, body.length >> 7, body.length & 127, ...body, 0, 0]); };

test("the file is known by its beginning, not by its name", () => {
  const { kindOf } = world().uploads;
  const bytes = list => new Uint8Array([...list, ...new Array(16).fill(0)]);
  assert.equal(kindOf(bytes(Buffer.from("ID3"))), "mp3");
  assert.equal(kindOf(bytes([0xff, 0xfb, 0x90])), "mp3");
  assert.equal(kindOf(bytes([0, 0, 0, 32, ...Buffer.from("ftypM4A ")])), "m4a");
  assert.equal(kindOf(bytes(Buffer.from("RIFF1234WAVE"))), null);
  assert.equal(kindOf(bytes(Buffer.from("fLaC"))), null);
  assert.equal(kindOf(bytes([0xff, 0xf1, 0x50])), null);
});

test("the player is told the kind found inside the file, an iPhone does not open M4A without it", async () => {
  const it = world({ later: () => {} });
  const m4a = [0, 0, 0, 32, ...Buffer.from("ftypM4A "), 0, 0, 0, 0];
  for (const [bytes, name, type] of [[m4a, "song.m4a", ""], [m4a, "song.m4a", "audio/x-m4a"], [m4a, "song.mp3", "audio/mpeg"], [Buffer.from("ID3"), "song", ""]]) {
    await it.choose(new File([new Uint8Array(bytes)], name, { type }));
  }
  assert.deepEqual(it.measured, ["audio/mp4", "audio/mp4", "audio/mp4", "audio/mpeg"]);
});

test("title and artist are read from the tags in every encoding", () => {
  const { tagsOf } = world().uploads;
  const wide = text => [1, 0xff, 0xfe, ...Buffer.from(text, "utf16le"), 0, 0];
  const long = "Д".repeat(100);
  assert.deepEqual(plain(tagsOf(tagged(3, [frame("TIT2", wide("Снег")), frame("TPE1", [0, ...Buffer.from("Luna")])]))), { title: "Снег", artist: "Luna" });
  assert.deepEqual(plain(tagsOf(tagged(4, [frame("TALB", [3, 65], true), frame("TIT2", [3, ...Buffer.from(long)], true)]))), { title: long });
  assert.deepEqual(plain(tagsOf(tagged(3, [frame("TIT2", [0, 0xd1, 0xed, 0xe5, 0xe3])]))), { title: "Снег" });
  assert.deepEqual(plain(tagsOf(tagged(3, [[...Buffer.from("TIT2"), 0x7f, 0xff, 0xff, 0xff, 0, 0, 0, 65]]))), {});
  assert.deepEqual(plain(tagsOf(new Uint8Array(8))), {});
});

test("a found track is an ordinary song with an address, guests can search too", async () => {
  const it = world({ account: null, answers: { track_find: [{ id: SONG, owner: HER, title: "Снег", artist: "mira", kind: "m4a", seconds: 90, art: true }] } });
  const [t] = await it.source.search("снег");
  assert.deepEqual(plain(it.asked), [[`${BASE}/rest/v1/rpc/track_find`, { words: "снег" }]]);
  assert.equal(t.src, link("m4a"));
  assert.equal(t.art, link("jpg"));
  assert.deepEqual([t.id, t.artist, t.duration, t.provider], [`cf_${SONG}`, "mira", 90, "crystalfy"]);
});

test("a listen counts after half a minute of sound, once", () => {
  const it = world();
  it.hooks.trackchange({ src: link(), duration: 200 });
  it.wait(20);
  it.paused = true;
  it.wait(60);
  assert.equal(it.calls.length, 0);
  it.paused = false;
  it.wait(60);
  assert.deepEqual(it.calls, [["track_heard", { which: SONG }]]);
  it.hooks.trackchange({ src: link(), duration: 20 });
  it.wait(9);
  assert.equal(it.calls.length, 1);
  it.wait(1);
  assert.equal(it.calls.length, 2);
  it.hooks.trackchange({ src: "https://other.test/a.mp3", duration: 200 });
  it.wait(60);
  assert.equal(it.calls.length, 2);
});

test("a stranger's track can be reported, your own and songs from elsewhere cannot", () => {
  const it = world();
  const [line] = it.uploads.offer({ src: link() }, {});
  line.run();
  it.pops[0][0].run();
  assert.deepEqual(it.calls, [["track_report", { which: SONG, reason: "rights" }]]);
  assert.equal(world({ account: HER }).uploads.offer({ src: link() }).length, 0);
  assert.equal(world({ account: null }).uploads.offer({ src: link() }).length, 0);
  for (const src of [null, "", "https://other.test/a.mp3", link().replace(BASE, "https://evil.test")]) assert.equal(it.uploads.offer({ src }).length, 0);
});

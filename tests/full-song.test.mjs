import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../app/${path}`, import.meta.url), "utf8");
const core = read("js/core.js");
const line = name => core.split("\n").find(x => x.startsWith(`const ${name} =`));
const section = (from, to) => core.slice(core.indexOf(from), core.indexOf(to, core.indexOf(from)));

const artists = () => {
  const box = vm.createContext({});
  vm.runInContext(`${line("TWINS")}\n${line("untwin")}\n${line("REWORK")}\n${line("USUAL")}\n${line("sameTake")}\nthis.lib = { untwin, sameTake };`, box);
  box.Crystal = { lib: { ...box.lib, aliasOf: () => null, aliases: {}, searchIn: async () => [], netFetch: async () => ({ ok: false }) }, store: { get: (k, d) => d, set() {} }, services: {} };
  vm.runInContext(read("js/artists.js"), box);
  return box.Crystal.artists;
};
const { songMatch, askFor, EXACT } = artists();
const sameSong = (x, t) => songMatch(x, t) > 0;
const exact = (x, t, own) => songMatch(x, t, own) === EXACT;
const song = (artist, title, full) => ({ artist, title, full, duration: 30, preview: true });
const sound = (artist, title, duration, more = {}) => ({ artist, title, duration, engine: "soundcloud", ref: "1", ...more });

test("accents, apostrophes and a glued dash do not hide the full song", () => {
  assert.ok(sameSong(sound("cherryfiress", "Promises-Jhene Aiko", 307), song("Jhené Aiko", "Promises", 298)));
  assert.ok(sameSong(sound("Aeropostale EG", "Feliz Navidad- Jose Feliciano", 190), song("José Feliciano", "Feliz Navidad", 182)));
  assert.ok(sameSong(sound("someone", "Michael Jackson - Dont Stop Til You Get Enough", 365), song("Michael Jackson", "Don't Stop 'Til You Get Enough", 364)));
});

test("release notes in brackets do not hide the full song", () => {
  assert.ok(sameSong(sound("Paul McCartney", "Wonderful Christmastime", 228), song("Paul McCartney", "Wonderful Christmastime (Edited Version / Remastered 2011)", 227)));
  assert.ok(sameSong(sound("Eagles", "Please Come Home for Christmas", 177), song("Eagles", "Please Come Home for Christmas (2013 Remaster)", 177)));
  assert.ok(sameSong(sound("Michael Jackson", "Rock With You (Official Video)", 219), song("Michael Jackson", "Rock with You (Single Version)", 219)));
  assert.ok(sameSong(sound("IDGAF", "Xzibit Feat. Eminem - Don't Approach Me", 280), song("Xzibit", "Don't Approach Me (feat. Eminem)", 277)));
});

test("an artist written in another alphabet is the same artist", () => {
  assert.ok(sameSong(sound("Океан Ельзи", "Колискова вітру", 190), song("Okean Elzy", "Колискова вітру", 189)));
  assert.ok(sameSong(sound("fan", "Скриптонит - Положение", 200), song("Skryptonite", "Положение", 199)));
});

test("a rework, a stranger or another song never replaces the original", () => {
  const stargazing = song("Myles Smith", "Stargazing", 172);
  ["Myles Smith - Stargazing (Kinchy Remix)", "Myles Smith - Stargazing (slowed)", "Stargazing - Myles Smith (cover)", "Myles Smith - Stargazing (Acapella)"].forEach(title => assert.ok(!sameSong(sound("dj", title, 172), stargazing), title));
  assert.ok(!sameSong(sound("The Neighbourhood", "Stargazing", 172), stargazing));
  assert.ok(!sameSong(sound("Lesha Kashtan", "Rammstein - Rein Raus (20% Lower Pitch)", 190), song("Rammstein", "Rein raus", 190)));
  assert.ok(!sameSong(sound("Ваня Дмитриенко", "Настоящая", 151), song("Ваня Дмитриенко", "Отражение", 151)));
  assert.ok(!sameSong(sound("Кино", "Группа крови", 285), song("Земфира", "Группа крови", 285)));
});

test("length separates versions, and a slightly longer upload is only a close take", () => {
  const promises = song("Jhené Aiko", "Promises", 298);
  assert.ok(exact(sound("Jhené Aiko", "Promises", 300), promises));
  assert.ok(exact(sound("Jhené Aiko", "Promises", 0), promises));
  assert.ok(sameSong(sound("Jhené Aiko", "Promises", 330), promises));
  assert.ok(!exact(sound("Jhené Aiko", "Promises", 330), promises));
  assert.ok(!sameSong(sound("Jhené Aiko", "Promises", 270), promises));
  assert.ok(!sameSong(sound("Jhené Aiko", "Promises", 400), promises));
  assert.ok(!sameSong(sound("fan", "The Weeknd - Save Your Tears (Remix)", 157), song("The Weeknd", "Save Your Tears (Remix)", 191)));
});

const retries = () => {
  const loads = [];
  const box = vm.createContext({ loads, media: {}, saveRemoteLibrary() {}, events: { emit() {} }, load: () => loads.push(1) });
  vm.runInContext(`${section("const RETRY_AFTER", "const matching")}\n${section("const failedMatchers", "const matchers")}\n${section("const REFUSALS", "let sweeping")}\nthis.again = retryElsewhere; this.resting = failedProviders;`, box);
  const t = { id: "dz_1", title: "Without Me", source: "deezer", provider: "deezer", link: "deezer" };
  const plays = (matchedBy, ref) => Object.assign(t, { matchedBy, ref, engine: "youtube", provider: "youtube", upgradedFrom: "deezer", needsMatch: false });
  return { t, plays, loads, again: kind => box.again(t, kind), resting: () => [...box.resting(t)] };
};

test("a refused video gives way to another video of the same song, and three refusals rest the source", () => {
  const r = retries();
  r.plays("youtube-channel", "one");
  assert.ok(r.again("playback"));
  assert.deepEqual([...r.t.badRefs], ["one"]);
  assert.deepEqual(r.resting(), []);
  r.plays("youtube-channel", "two");
  assert.ok(r.again("playback"));
  r.plays("youtube-channel", "three");
  assert.ok(r.again("playback"));
  assert.deepEqual(r.resting(), ["youtube-channel"]);
  assert.equal(r.loads.length, 3);
  assert.doesNotMatch(line("SAVE_FIELDS"), /badRefs/);
});

test("a source that did not answer in time rests, but its song is not marked as refused", () => {
  const r = retries();
  r.plays("soundcloud-all", "101");
  assert.ok(r.again("timeout"));
  assert.equal(r.t.badRefs, undefined);
  assert.deepEqual(r.resting(), ["soundcloud-all"]);
});

test("a cut that is only a little shorter is still taken when nothing better is found", () => {
  const day = song("Markul", "Тренировочный День", 194);
  const cut = sound("Markul", "Тренировочный день (feat. КУОК)", 180);
  assert.ok(sameSong(cut, day));
  assert.ok(!exact(cut, day));
  assert.ok(sameSong(sound("VSRAP", "SALUKI & 104 & J.ROUH - XXX", 228), song("SALUKI", "XXX", 242)));
  assert.ok(!sameSong(sound("Markul", "Тренировочный день", 172), day));
  assert.ok(!sameSong(sound("IOUG", "MARKUL feat. КУОК - Тренировочный День (IOUG remix)", 182), day));
});

test("a fan upload signed backwards is a close take, the artist's own one is exact", () => {
  const thunder = song("Imagine Dragons", "Thunder", 187);
  assert.ok(exact(sound("fan", "Imagine Dragons - Thunder", 187), thunder));
  assert.ok(exact(sound("Imagine Dragons", "Thunder - Imagine Dragons", 187), thunder));
  assert.ok(!sameSong(sound("fan", "A villager sings Imagine Dragons - Thunder", 187), thunder));
  ["Thunder by Imagine Dragons", "Thunder - Imagine Dragons", "Kaskade x Imagine Dragons - Thunder"].forEach(title => {
    assert.ok(sameSong(sound("fan", title, 187), thunder), title);
    assert.ok(!exact(sound("fan", title, 187), thunder), title);
  });
});

test("the address of an upload gives a cover away", () => {
  const thunder = song("Imagine Dragons", "Thunder", 187);
  assert.ok(!sameSong(sound("fan", "Imagine Dragons - Thunder", 187, { link: "https://soundcloud.com/fan/imagine-dragons-thunder-cover?utm=1" }), thunder));
  assert.ok(sameSong(sound("fan", "Imagine Dragons - Thunder", 187, { link: "https://soundcloud.com/live/imagine-dragons-thunder" }), thunder));
});

test("a cover band or a noticeably different length is not taken for the original", () => {
  const clash = song("The Clash", "Should I Stay or Should I Go", 186);
  assert.ok(!sameSong(sound("Gauthier Manesse Covers", "The Clash - Should I Stay or Should I Go", 187), clash));
  assert.ok(!sameSong(sound("Molly", "The Clash - Should I Stay or Should I Go", 187, { link: "https://soundcloud.com/mollytribute/the-clash" }), clash));
  assert.ok(exact(sound("fan", "The Clash - Should I Stay or Should I Go", 188), clash));
  assert.ok(!exact(sound("fan", "The Clash - Should I Stay or Should I Go", 194), clash));
  assert.ok(exact(sound("The Clash", "Should I Stay or Should I Go", 194), clash));
  assert.ok(exact(sound("Discovery Music", "The Clash - Should I Stay or Should I Go", 186), clash));
});

test("of two equal uploads the more played one is taken", async () => {
  const { find } = cloud({ "Queen Song": [["one", "Queen - Song", 200, 5], ["two", "Queen - Song", 200, 900000]] });
  assert.equal((await find(song("Queen", "Song", 200))).ref, "2");
});

test("previews and closed tracks are not full songs", () => {
  const t = song("Miyagi", "Captain", 214);
  assert.ok(!sameSong(sound("Miyagi", "Captain", 214, { preview: true }), t));
  assert.ok(!sameSong({ artist: "Miyagi", title: "Captain", duration: 214 }, t));
});

test("on the artist's own page the name of the page does not matter", () => {
  const t = song("PHARAOH", "Дико, например", 168);
  assert.ok(!sameSong(sound("dead dynasty", "Дико, например", 168), t));
  assert.ok(exact(sound("dead dynasty", "Дико, например", 168), t, true));
});

const anything = () => new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => "" : key === "then" ? undefined : anything()), apply: () => anything() });
const cloud = answers => {
  const asked = [];
  const found = {};
  let plugin = null;
  const Crystal = { plugin: p => { plugin = p; }, artists: artists(), services: {} };
  const window = { CRYSTALFY_CONFIG: { supabaseUrl: "https://x.test", supabaseKey: "k" }, addEventListener() {}, removeEventListener() {} };
  const netFetch = async (url, { body }) => {
    const { q } = JSON.parse(body);
    asked.push(q);
    return { ok: true, status: 200, json: async () => ({ tracks: (answers[q] || []).map(([username, title, seconds, playback_count = 0], id) => ({ id: id + 1, title, playback_count, duration: seconds * 1000, user: { username } })) }) };
  };
  const api = {
    ui: { css() {}, element: anything(), toast() {} }, storage: { get: (_, d) => d, set() {}, watch() {} }, audio: { volume: 1 },
    lib: { netFetch }, on() {}, onDispose() {}, addSearchProvider() {}, addEngine: () => () => {}, addUpgrader: u => { found[u.id] = u; }
  };
  vm.runInContext(read("plugins/soundcloud.js"), vm.createContext({ Crystal, window, AbortSignal, navigator: { onLine: true }, console, localStorage: { removeItem() {} }, document: anything(), indexedDB: { open: () => ({}) }, setTimeout, clearTimeout }));
  plugin.start(api);
  return { asked, find: t => found["soundcloud-all"].find(t) };
};

test("a Latin name with a Cyrillic title is also asked by the title alone", async () => {
  const { asked, find } = cloud({ "Колискова вітру": [["Океан Ельзи", "Колискова вітру", 190]] });
  const hit = await find(song("Okean Elzy", "Колискова вітру", 189));
  assert.deepEqual(asked, ["Okean Elzy Колискова вітру", "Колискова вітру"]);
  assert.equal(hit.ref, "1");
  assert.equal(hit.close, undefined);
});

test("a longer upload is offered only as a close take", async () => {
  const { find } = cloud({ "Xzibit Song": [["fan", "Xzibit - Song", 310]], "Xzibit Other": [["fan", "Xzibit - Other", 700]] });
  assert.equal((await find(song("Xzibit", "Song", 280))).close, true);
  assert.equal(await find(song("Xzibit", "Other", 280)), null);
});

test("the question is asked without release notes", () => {
  assert.equal(askFor(song("Heronwater", "Со сцены (Prod. by Heronwater & SAINTRACKS & SADBOY91)", 142)), "Heronwater Со сцены");
  assert.equal(askFor(song("Eagles", "Please Come Home for Christmas (2013 Remaster)", 177)), "Eagles Please Come Home for Christmas");
  assert.equal(askFor(song("Miyagi & Andy Panda", "Там ревели горы", 200)), "Miyagi Там ревели горы");
  assert.equal(askFor(song("Drake", "Song (Remix)", 200)), "Drake Song (Remix)");
});

const matchWorld = upgraders => {
  const box = vm.createContext({ registry: { upgraders }, performance, AbortController, setTimeout: (f, n) => setTimeout(f, n / 50), clearTimeout, setInterval: (f, n) => setInterval(f, n / 50), clearInterval, state: {}, events: { emit() {} }, console: { warn() {} }, URL, Headers, Response, window: {}, location: { protocol: "https:" } });
  vm.runInContext(`${section("const netFault =", "const shelf =")}\n${section("const FALLBACK =", "function applyMatch")}\nthis.findFull = findFull;`, box);
  return box.findFull;
};
const after = (ms, value) => () => new Promise(done => setTimeout(() => done(value), ms));

test("a close take waits for the exact one from a later source", async () => {
  const find = matchWorld([
    { id: "first", order: 1, find: async () => ({ ref: "long", close: true }) },
    { id: "second", order: 5, find: after(60, { ref: "exact" }) }
  ]);
  assert.equal((await find({ id: "t", preview: true }, true)).hit.ref, "exact");
});

test("a close take plays when nobody has the exact one", async () => {
  const find = matchWorld([
    { id: "first", order: 1, find: async () => ({ ref: "long", close: true }) },
    { id: "second", order: 5, find: async () => null }
  ]);
  const { hit } = await find({ id: "t", preview: true }, true);
  assert.equal(hit.ref, "long");
  assert.equal(hit.close, undefined);
});

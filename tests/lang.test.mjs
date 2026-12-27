import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { everything, phrases, RUSSIAN } from "./phrases.mjs";

const root = new URL("../", import.meta.url);
const read = path => fs.readFileSync(new URL(path, root), "utf8");
const LANG = read("app/js/lang.js");
const ENGLISH = read("app/js/english.js");
const STAYS = {
  "artists.js": "микс|ремикс|музыка|песни|треки|плейлист|для|е",
  "bridge.js": "Кино|Скриптонит",
  "core.js": "с|ч|мин|фараон|кизару|мияги|моргенштерн|макан|биг бейби тейп|оксимирон|оксксимирон|джони|ог буда|майот|буда|инстасамка|бульвар депо|тревис скотт|травис скотт|трэвис скотт|дрейк|эминем|канье вест|кендрик ламар|плейбой карти|лил пип|лил памп|викенд|уикнд|билли айлиш|дуа липа|рианна|скриллекс|рамштайн|металлика|нирвана|линкин парк|а|о|р|х|у|к|м|т|в|н",
  "looks.js": "мира|л",
  "recap.js": "г.",
  "smart-lists.js": "ё",
  "playlist-import.js": "исполнитель|альбом|длительность",
  "stats.js": "Неоновый дождь|Полночный экспресс|Кристальная пыль",
  "taste.js": "русский рэп|новый русский рэп|Скриптонит|Платина|рэп|фонк|поп|русский поп|хиты русский поп|Мот|Ёлка|Клава Кока|электрон|хаус|техно|лоу|рок|Кино|метал|инди|Молчат Дома|джаз|классик|Пошлая Молли",
  "lang.js": "Русский"
};

const REAL = { "{a} за {b}": "≈ $9 за год", "{a} музыки, {b} {c}": "3 часа музыки, 5 песен", "{a} вместе": "12 минут вместе", "Трек ·": "Трек · Duster" };
const example = text => REAL[text] || text.replace(/\{[a-z]\}(?=\p{L})|(?<=\p{L})\{[a-z]\}/gu, "").replace(/\{[a-z]\}/g, "7");

const note = (data, own = false) => ({ nodeType: 3, data, parentElement: { closest: () => (own ? {} : null) } });
const mark = (values, own = false) => ({ values, getAttribute: name => values[name] ?? null, setAttribute: (name, text) => { values[name] = text; }, closest: () => (own ? {} : null) });
const COMPUTER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0";
const PHONES = {
  "Android": ["Mozilla/5.0 (Linux; Android 16; Pixel 9 Build/BP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36", 5],
  "iPhone": ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1", 5],
  "iPad": ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15", 5]
};
const open = ({ saved = {}, system = "en-US", device: [userAgent, maxTouchPoints] = [COMPUTER, 0], texts = [], marks = [] } = {}) => {
  const store = new Map(Object.entries(saved));
  const written = [];
  const world = {
    localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) },
    navigator: { language: system, languages: [system], userAgent, maxTouchPoints },
    location: { times: 0, reload() { this.times++; } },
    NodeFilter: { SHOW_TEXT: 4 },
    MutationObserver: class {
      constructor(hear) { world.hear = hear; }
      observe() {}
      takeRecords() { return []; }
    },
    document: {
      documentElement: { nodeType: 1, lang: "", getAttribute: () => null, closest: () => null, querySelectorAll: () => marks },
      currentScript: { src: "https://a.b/js/lang.js?v=1.2.6" },
      write: html => written.push(html),
      createTreeWalker: () => ({ at: -1, get currentNode() { return texts[this.at]; }, nextNode() { return ++this.at < texts.length; } }),
    },
  };
  world.window = world;
  vm.createContext(world);
  vm.runInContext(LANG, world);
  if (written.length) vm.runInContext(ENGLISH, world);
  return { lang: world.CRYSTALFY_LANG, store, written, world };
};
const { say } = open().lang;
const book = {};
vm.runInNewContext(ENGLISH, { CRYSTALFY_LANG: { learn: all => Object.assign(book, all) } });

test("on a computer a new person gets the language of the system and it is remembered", () => {
  for (const [system, code] of [["en-US", "en"], ["de-DE", "en"], ["pl", "en"], ["ru-RU", "ru"], ["uk-UA", "ru"], ["be", "ru"], ["kk-KZ", "ru"], ["kab", "en"]]) {
    const { lang, store } = open({ system });
    assert.equal(lang.code, code, system);
    assert.equal(store.get("cf.language"), JSON.stringify(code), system);
  }
});

test("on a computer a choice wins, the site knows better than the system, those who already listen stay in Russian", () => {
  assert.equal(open({ system: "ru-RU", saved: { "cf.language": '"en"' } }).lang.code, "en");
  assert.equal(open({ system: "en-US", saved: { "cf.language": '"ru"' } }).lang.code, "ru");
  assert.equal(open({ system: "en-US", saved: { "cd-lang": "ru" } }).lang.code, "ru");
  assert.equal(open({ system: "ru-RU", saved: { "cd-lang": "en" } }).lang.code, "en");
  assert.equal(open({ system: "en-US", saved: { "cf.appVersion": '"1.2.5"' } }).lang.code, "ru");
  assert.equal(open({ system: "en-US", saved: { "cf.appVersion": '"1.2.5"', "cf.language": '"en"' } }).lang.code, "en");
  assert.equal(open({ system: "ru-RU", saved: { "cf.language": '"xx"' } }).lang.code, "ru");
});

test("a phone speaks the language of the device, those who already listen included", () => {
  const before = [{}, { "cf.appVersion": '"1.2.5"' }, { "cf.appVersion": '"1.2.6"', "cf.language": '"ru"' }, { "cf.appVersion": '"1.2.6"', "cf.language": '"en"' }, { "cd-lang": "ru" }, { "cd-lang": "en" }];
  for (const [name, device] of Object.entries(PHONES)) {
    for (const [system, code] of [["en-US", "en"], ["de-DE", "en"], ["ru-RU", "ru"], ["uk-UA", "ru"], ["kk-KZ", "ru"]]) {
      for (const saved of before) assert.equal(open({ system, device, saved }).lang.code, code, `${name} ${system} ${JSON.stringify(saved)}`);
    }
  }
  assert.equal(open({ system: "en-US", device: [PHONES.iPad[0], 0], saved: { "cf.appVersion": '"1.2.5"' } }).lang.code, "ru");
});

test("a phone keeps the other language only when it is chosen by hand", () => {
  const device = PHONES.iPhone;
  const start = (system, store = new Map()) => open({ system, device, saved: Object.fromEntries(store) });
  const german = start("de-DE");
  assert.equal(start("ru-RU", german.store).lang.code, "ru");
  german.lang.set("ru");
  assert.equal(german.world.location.times, 1);
  const chosen = start("de-DE", german.store);
  assert.equal(chosen.lang.code, "ru");
  assert.equal(start("en-US", chosen.store).lang.code, "ru");
  chosen.lang.set("en");
  assert.equal(chosen.world.location.times, 1);
  const back = start("de-DE", chosen.store);
  assert.equal(back.lang.code, "en");
  assert.equal(start("ru-RU", back.store).lang.code, "ru");
});

test("Russian loads no dictionary and changes nothing", () => {
  const { lang, written, world } = open({ system: "ru" });
  assert.deepEqual(written, []);
  assert.equal(lang.say("Настройки"), "Настройки");
  assert.equal(world.document.documentElement.lang, "ru");
  assert.equal(world.hear, undefined);
});

test("English brings its dictionary of the same version", () => {
  const { written, world } = open();
  assert.deepEqual(written, ['<script src="https://a.b/js/english.js?v=1.2.6"></script>']);
  assert.equal(world.document.documentElement.lang, "en");
});

test("another language is saved and opens the player again", () => {
  const { lang, store, world } = open();
  lang.set("en");
  lang.set("xx");
  assert.equal(world.location.times, 0);
  lang.set("ru");
  assert.equal(store.get("cf.language"), '"ru"');
  assert.equal(world.location.times, 1);
});

test("numbers, names and whole sentences read as English", () => {
  for (const [from, to] of [
    ["1 трек", "1 track"], ["2 трека", "2 tracks"], ["21 трек", "21 tracks"], ["25 треков", "25 tracks"], [" · 1 трек", " · 1 track"],
    ["2 ч 15 мин", "2 h 15 min"], ["Плейлист · 5", "Playlist · 5"], ["Добавлено в «Дождь»", "Added to “Дождь”"], ["Слушать: Закат", "Play: Закат"],
    ["Целиком играют 5 из 7", "Playing in full: 5 of 7"], ["Crystalfy · идея из SoundCloud API и Widget API", "Crystalfy · idea from SoundCloud API and Widget API"],
    ["Если передумаешь в первые 14 дней после оплаты, вернем звезды. Вопросы по оплате: ", "If you change your mind in the first 14 days after payment, we will return the stars. Payment questions: "],
    ["Надето 2 из 6. Нажми на полученный значок, чтобы надеть его или снять.", "Wearing 2 of 6. Click a badge you have earned to put it on or take it off."],
    ["Пролистай вниз и выбери «Добавить на экран „Домой“»", "Scroll down and choose “Add to Home Screen”"], ["Пролистай вниз и выбери «На экран „Домой“»", "Scroll down and choose “Add to Home Screen”"],
    ["\n  Настройки ", "\n  Settings "], ["У тебя последняя версия 1.2.6", "You have the latest version 1.2.6"], ["Song name", "Song name"], ["Просто чужие слова", "Просто чужие слова"],
  ]) assert.equal(say(from), to);
});

test("a translated line is not translated again when the page sees it", () => {
  for (const text of ["Слушать: Закат", "Закладка: Друзья, 3:20", "Добавлено в «Дождь»"]) {
    const once = say(text);
    assert.notEqual(once, text);
    assert.equal(say(once), once);
  }
});

test("a name glued to words of the interface is marked and stays", () => {
  const texts = [];
  const { lang, world } = open({ texts });
  assert.equal(lang.say(`${lang.own("Друзья, Закат")} · 2001 · Сингл`), "Друзья, Закат · 2001 · Single");
  assert.equal(lang.say(`Открыть страницу трека: ${lang.own("Закат")}`), "Open the track page: Закат");
  const line = note(`${lang.own("Duster")} · 14 треков`);
  const plain = note(lang.own("Duster"));
  world.hear([{ type: "childList", target: null, addedNodes: [line, plain] }]);
  assert.deepEqual([line.data, plain.data], ["Duster · 14 tracks", "Duster"]);
  assert.equal(open({ system: "ru" }).lang.own("Друзья"), "Друзья");
});

test("a search finds a line by its Russian and by its English words", () => {
  assert.equal(open().lang.both("Очередь"), "Очередь Queue");
  assert.equal(open({ system: "ru" }).lang.both("Очередь"), "Очередь");
});

test("names of people and songs stay as they are, everything around them is translated", () => {
  const texts = [note("Настройки"), note("Закат", true), note("Друзья")];
  const marks = [mark({ title: "Поиск", "aria-label": "Закрыть" }), mark({ title: "Закат" }, true)];
  const { world, lang } = open({ texts, marks });
  assert.deepEqual(texts.map(x => x.data), ["Settings", "Закат", "Friends"]);
  assert.deepEqual(marks[0].values, { title: "Search", "aria-label": "Close" });
  assert.deepEqual(marks[1].values, { title: "Закат" });
  const later = note("Очередь");
  world.hear([{ type: "childList", target: null, addedNodes: [later] }]);
  assert.equal(later.data, "Queue");
  later.data = "Текст";
  world.hear([{ type: "characterData", target: later, addedNodes: [] }]);
  assert.equal(later.data, "Lyrics");
  lang.now();
});

test("the dictionary keeps the places, speaks no Russian and has no long dashes", () => {
  const places = text => [...text.matchAll(/\{[a-z]\}/gi)].map(x => x[0]).sort().join("");
  for (const [from, to] of Object.entries({ ...book.phrases, ...book.counted })) {
    assert.equal(places(from), places(to), from);
    assert.ok(!RUSSIAN.test(to) && !/[\u2013\u2014]/.test(to) && to.trim(), `${from} > ${to}`);
  }
});

test("everything the player says is there in English", () => {
  const missing = [...everything(root)].filter(([text, file]) => !(STAYS[file] || "").split("|").includes(text) && !/^Crystal\.plugin\(|onClick: \(\) => api/.test(text) && RUSSIAN.test(say(example(text))));
  assert.deepEqual(missing, []);
});

test("the phrases are found inside strings, templates and pages", () => {
  assert.deepEqual(phrases('const a = "Привет"; const b = `<b title="Друг">Как ${x} дела</b><i>${y ? `Еще` : "нет"}</i>`; const c = /Не то/.test("no");'), ["Привет", "Друг", "Как {a} дела", "Еще", "нет"]);
  assert.deepEqual(phrases('<p>Раз&nbsp;два</p><script>"Не то"</script>', true), ["Раз\u00a0два"]);
});

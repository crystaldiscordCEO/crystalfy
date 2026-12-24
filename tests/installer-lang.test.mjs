import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { literals, phrases, RUSSIAN } from "./phrases.mjs";

const read = path => fs.readFileSync(new URL(`../installer/${path}`, import.meta.url), "utf8");
const page = read("ui/index.html");
const open = (language, texts = [], titled = []) => {
  const document = {
    documentElement: { lang: "ru" },
    body: { querySelectorAll: () => titled },
    createTreeWalker: () => ({ at: -1, get currentNode() { return texts[this.at]; }, nextNode() { return ++this.at < texts.length; } }),
  };
  const world = vm.createContext({ navigator: { language }, document, NodeFilter: { SHOW_TEXT: 4 } });
  vm.runInContext(read("ui/lang.js") + "\nglobalThis.say = say;", world);
  return { say: world.say, document };
};

test("the installer speaks the language of the system", () => {
  for (const language of ["ru-RU", "uk", "be-BY"]) {
    const { say, document } = open(language);
    assert.equal(say("Установить"), "Установить", language);
    assert.equal(document.documentElement.lang, "ru", language);
  }
  const texts = [{ data: "\n      " }, { data: "Уже уходишь?" }, { data: "Удалить мои плейлисты и настройки" }];
  const titled = [{ title: "Закрыть" }];
  const { say, document } = open("en-US", texts, titled);
  assert.equal(document.documentElement.lang, "en");
  assert.deepEqual(texts.map(x => x.data), ["\n      ", "Leaving already?", "Delete my playlists and settings"]);
  assert.equal(titled[0].title, "Close");
  assert.equal(say("Нет доступа к папке: Access is denied. (os error 5)"), "No access to the folder: Access is denied. (os error 5)");
  assert.equal(say("Найдена версия 1.2.5. Обновим плеер, а твои плейлисты, темы и настройки останутся на месте."), "Version 1.2.5 is installed. The player will be updated, and your playlists, themes and settings will stay.");
});

test("nothing in the installer stays without English", () => {
  const { say } = open("en-US");
  const script = page.match(/<script>([\s\S]*)<\/script>/)[1];
  const all = [...phrases(page, true), ...literals(script).flat().filter(x => typeof x === "string"), ...[...read("src/main.rs").matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(x => x[1])].filter(text => RUSSIAN.test(text));
  assert.ok(all.length > 45, String(all.length));
  assert.deepEqual(all.filter(text => RUSSIAN.test(say(text))), []);
});

test("the page brings its language before its own script and translates what it writes", () => {
  assert.ok(page.indexOf('<script src="lang.js"></script>') > 0 && page.indexOf('<script src="lang.js"></script>') < page.indexOf("<script>\n"));
  const script = page.match(/<script>([\s\S]*)<\/script>/)[1];
  for (const line of script.split("\n").filter(x => RUSSIAN.test(x))) assert.match(line, /say\(|map\(say\)/, line.trim());
  assert.match(script, /setLabel\(say\(e\.payload\.label\)\)/);
  assert.match(script, /say\(String\(err\)\)/);
});

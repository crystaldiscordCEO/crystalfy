import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/files.js", import.meta.url), "utf8");
const open = ({ platform = "", native = true } = {}) => {
  const saved = [];
  const links = [];
  const toasts = [];
  const world = vm.createContext({
    Crystal: { phone: { platform }, ui: { toast: text => toasts.push(text) } },
    URL: { createObjectURL: () => "blob:1", revokeObjectURL() {} },
    document: { createElement: () => ({ click() { links.push(this.download); } }) },
    setTimeout() {}, Uint8Array
  });
  world.window = native ? { __TAURI__: { core: { invoke: async (cmd, bytes, { headers }) => { saved.push([cmd, headers.name, bytes.length]); return `/files/${headers.name}`; } } } } : {};
  vm.runInContext(code, world);
  return { files: world.Crystal.files, saved, links, toasts };
};
const blob = new Blob(["{}"]);

test("a plain name is saved by the app itself", async () => {
  const { files, saved, links, toasts } = open();
  await files.save("crystalfy-copy.json", blob);
  assert.deepEqual(saved, [["save_file", "crystalfy-copy.json", 2]]);
  assert.deepEqual(links, []);
  assert.deepEqual(toasts, ["Сохранил в Загрузки: crystalfy-copy.json"]);
});

test("a phone gets a name that its shell accepts", async () => {
  for (const [name, wanted] of [["Моя-тема.crystaltheme.json", "crystaltheme.json"], ["Лед-Ice-2.crystaltheme.json", "Ice-2.crystaltheme.json"], [`${"a".repeat(120)}.json`, `${"a".repeat(65)}.json`]]) {
    const { files, saved, links } = open({ platform: "ios" });
    await files.save(name, blob);
    assert.deepEqual(saved.map(x => x[1]), [wanted]);
    assert.match(wanted, /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,75}\.(png|json)$/);
    assert.deepEqual(links, []);
  }
});

test("a computer keeps a Russian name by downloading the file as before", async () => {
  const { files, saved, links } = open();
  await files.save("Моя-тема.crystaltheme.json", blob);
  assert.deepEqual(saved, []);
  assert.deepEqual(links, ["Моя-тема.crystaltheme.json"]);
});

test("a browser downloads the file by a link", async () => {
  const { files, links } = open({ platform: "ios", native: false });
  await files.save("Моя-тема.crystaltheme.json", blob);
  assert.deepEqual(links, ["Моя-тема.crystaltheme.json"]);
});

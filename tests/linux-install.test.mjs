import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const skip = process.platform !== "linux" && "only for Linux";

const place = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crystalfy pack "));
  const pack = path.join(dir, "Crystalfy");
  const home = path.join(dir, "my home");
  fs.mkdirSync(pack);
  fs.mkdirSync(home);
  fs.copyFileSync("/bin/true", path.join(pack, "crystalfy"));
  fs.copyFileSync(path.join(root, "linux/install.sh"), path.join(pack, "install.sh"));
  fs.copyFileSync(path.join(root, "src-tauri/icons/128x128@2x.png"), path.join(pack, "crystalfy.png"));
  const run = (...args) => execFileSync("sh", [path.join(pack, "install.sh"), ...args], { env: { PATH: process.env.PATH, HOME: home }, encoding: "utf8" });
  return { dir, home, pack, run, at: file => path.join(home, ".local", file), done: () => fs.rmSync(dir, { recursive: true }) };
};

test("the player goes into the own folder and into the menu without a password", { skip }, () => {
  const w = place();
  const said = w.run();
  assert.match(said, /Crystalfy/);
  assert.equal(fs.statSync(w.at("bin/crystalfy")).mode & 0o777, 0o755);
  assert.ok(fs.existsSync(w.at("share/icons/hicolor/256x256/apps/crystalfy.png")));
  const entry = fs.readFileSync(w.at("share/applications/crystalfy.desktop"), "utf8");
  assert.match(entry, new RegExp(`^Exec="${w.at("bin/crystalfy")}"$`, "m"));
  assert.match(entry, /^StartupWMClass=crystalfy$/m);
  assert.match(entry, /^Categories=AudioVideo;Audio;Music;$/m);
  w.done();
});

test("a second run replaces the old version and --remove takes everything away", { skip }, () => {
  const w = place();
  w.run();
  fs.copyFileSync("/bin/echo", path.join(w.pack, "crystalfy"));
  w.run();
  assert.deepEqual(fs.readFileSync(w.at("bin/crystalfy")), fs.readFileSync("/bin/echo"));
  w.run("--remove");
  ["bin/crystalfy", "share/applications/crystalfy.desktop", "share/icons/hicolor/256x256/apps/crystalfy.png"].forEach(file => assert.ok(!fs.existsSync(w.at(file)), file));
  w.done();
});

test("missing libraries are named before anything is copied", { skip }, () => {
  const w = place();
  const tools = path.join(w.dir, "tools");
  fs.mkdirSync(tools);
  fs.writeFileSync(path.join(tools, "ldd"), "#!/bin/sh\nprintf '\\tlibwebkit2gtk-4.1.so.0 => not found\\n\\tlibc.so.6 => /lib/libc.so.6 (0x1)\\n'\n", { mode: 0o755 });
  let failed;
  try {
    execFileSync("sh", [path.join(w.pack, "install.sh")], { env: { PATH: `${tools}:${process.env.PATH}`, HOME: w.home }, encoding: "utf8", stdio: "pipe" });
  } catch (e) { failed = e; }
  assert.equal(failed?.status, 1);
  assert.match(failed.stderr, /libwebkit2gtk-4\.1\.so\.0/);
  assert.match(failed.stderr, /pacman -S webkit2gtk-4\.1/);
  assert.doesNotMatch(failed.stderr, /libc\.so/);
  assert.ok(!fs.existsSync(w.at("bin/crystalfy")));
  w.done();
});

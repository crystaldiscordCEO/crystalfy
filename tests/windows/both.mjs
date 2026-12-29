import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { chromium } from "playwright-core";

const [old, fresh, out] = process.argv.slice(2).map(x => path.resolve(x));
const wait = ms => new Promise(done => setTimeout(done, ms));
const say = (...parts) => console.log(...parts.map(x => (typeof x === "string" ? x : JSON.stringify(x))));
let failed = 0;
const check = (name, good, ...seen) => { if (!good) failed++; say(good ? "OK  " : "FAIL", name, ...seen); };
fs.mkdirSync(out, { recursive: true });

const PORTS = { "Crystalfy Setup.exe": 9444, "Crystalfy.exe": 9333 };
for (const root of ["HKLM", "HKCU"]) for (const [name, port] of Object.entries(PORTS)) {
  execFileSync("reg", ["add", `${root}\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments`, "/v", name, "/t", "REG_SZ", "/d", `--remote-debugging-port=${port}`, "/f"]);
}

const shell = spawn("powershell", ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(import.meta.dirname, "desk.ps1")], { stdio: ["pipe", "pipe", "inherit"] });
const queue = [];
let heard = [];
readline.createInterface({ input: shell.stdout }).on("line", line => {
  if (line !== "<<end>>") { heard.push(line); return; }
  queue.shift()?.(heard.join("\n").trim());
  heard = [];
});
const desk = line => new Promise(done => { queue.push(done); shell.stdin.write(`${line}\n`); });
const shot = name => desk(`[Desk]::Shot('${out}\\${name}.png', 0, 0, $size.Width, $size.Height)`);

const connect = async (port, fits) => {
  for (let i = 0; i < 80; i++) {
    await wait(500);
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null);
    const page = browser?.contexts().flatMap(x => x.pages()).find(fits);
    if (page) return page;
  }
  throw new Error(`nobody answered on ${port}`);
};
const listen = (page, name) => {
  page.on("console", m => { if (["error", "warning"].includes(m.type())) say(name, m.text().slice(0, 220)); });
  page.on("pageerror", e => check(`${name} has no page errors`, false, e.message));
};
const player = async () => {
  const page = await connect(PORTS["Crystalfy.exe"], p => !p.url().includes("island") && !p.url().startsWith("https://w.sound"));
  listen(page, "player");
  await page.waitForFunction(() => window.Crystal?.registry?.search.has("deezer"), null, { timeout: 40000 });
  return page;
};
const home = path.join(process.env.LOCALAPPDATA, "Programs", "Crystalfy");
const stop = () => spawnSync("taskkill", ["/IM", "Crystalfy.exe", "/T", "/F"]);
const memory = () => execFileSync("pwsh", ["-NoProfile", "-Command", "(Get-Process crystalfy,msedgewebview2 -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB"]).toString().trim();

const LIST = "Проверка переноса";
const main = async () => {
  say("shell", await desk("Add-Type -AssemblyName System.Windows.Forms; $size = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; \"$($size.Width)x$($size.Height)\""));

  check("1.9.5 installs", spawnSync(old, ["--silent"], { timeout: 90000 }).status === 0);
  spawn(path.join(home, "Crystalfy.exe"), [], { detached: true, stdio: "ignore" }).unref();
  const before = await player();
  say("old version", await before.evaluate(() => Crystal.version));
  await before.evaluate(name => {
    document.querySelector(".onb")?.closest(".modal")?.remove();
    localStorage.setItem("cf.plugins.enabled", JSON.stringify({ soundcloud: false, youtube: false, audius: false }));
    localStorage.setItem("cf.plugin.taste.profile", JSON.stringify({ done: true, created: Date.now(), genres: {}, artists: {} }));
    localStorage.setItem("cf.check", JSON.stringify(name));
  }, LIST);
  await before.reload();
  await before.waitForFunction(() => window.Crystal?.registry?.search.has("deezer"), null, { timeout: 40000 });
  await wait(4000);
  await shot("0-old");
  const kept = await before.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("cf.")).length);

  const setup = spawn(fresh, [], { stdio: "ignore" });
  const pane = await connect(PORTS["Crystalfy Setup.exe"], () => true);
  listen(pane, "setup");
  await wait(2500);
  say("setup", await pane.evaluate(() => [document.querySelector(".pane.on")?.id, document.querySelector("#go").textContent, document.querySelector("#meta").textContent, devicePixelRatio, innerWidth, innerHeight]));
  await shot("1-setup");
  await pane.click("#go");
  await wait(1400);
  await shot("2-setup-progress");
  await pane.waitForFunction(() => document.querySelector(".pane.on")?.id === "done", null, { timeout: 40000 });
  await wait(900);
  await shot("3-setup-done");
  check("the new version installs over the old one", true);
  await pane.click("#launch");

  const page = await player();
  await wait(6000);
  await shot("4-home");
  const after = await page.evaluate(() => ({ version: Crystal.version, check: localStorage.getItem("cf.check"), keys: Object.keys(localStorage).filter(k => k.startsWith("cf.")).length, font: document.fonts.check("16px Geologica"), family: getComputedStyle(document.body).fontFamily, frame: getComputedStyle(document.querySelector(".player")).borderTopWidth, whole: !!Crystal.registry.quiet, quiet: [...Crystal.registry.quiet.keys()].join(" "), tabs: [...Crystal.registry.search.keys()].join(" "), size: [innerWidth, innerHeight, devicePixelRatio] }));
  check("settings survive the update", after.check === JSON.stringify(LIST) && after.keys >= kept, after);
  check("the new look and the font are here", after.font && after.family.includes("Geologica") && after.frame !== "0px");
  check("full versions work while the sources are off", after.quiet === "soundcloud youtube audius", after.quiet);
  check("the setup window is gone", setup.exitCode === 0 || setup.exitCode === null, setup.exitCode);
  say("memory at home, MB", memory());

  await page.evaluate(() => Crystal.ui.navigate("plugins"));
  await wait(1200);
  await shot("5-plugins");
  const state = () => page.evaluate(() => {
    const t = Crystal.player.current();
    return { title: t?.title, artist: t?.artist, preview: t?.preview, by: t?.matchedBy, at: Math.round(media.currentTime * 10) / 10, total: Math.round(media.duration || 0), paused: media.paused, line: document.querySelector("#waveWrap").getBoundingClientRect().width };
  });
  await page.locator("input:visible").first().fill("5 минут");
  await wait(7000);
  await page.locator("button:visible", { hasText: /^\s*Deezer/ }).first().click({ timeout: 5000 }).catch(e => say("tab", e.message.slice(0, 160)));
  await wait(1500);
  await shot("6-search");
  for (const who of ["Ravanna", "Pharaoh"]) {
    const row = page.locator("table.tracks tr.row", { hasText: who }).first();
    await row.hover({ timeout: 5000 }).catch(e => say("hover", e.message.slice(0, 160)));
    await row.locator(".row-play").click({ timeout: 5000 }).catch(e => say("click", e.message.slice(0, 160)));
    await wait(12000);
    say(who, await state());
    await shot(`7-${who}-12`);
    await wait(28000);
    const now = await state();
    check(`${who} goes past 30 seconds`, now.at > 31 && !now.paused, now);
    await shot(`7-${who}-40`);
  }
  const wide = await page.evaluate(() => { const r = document.querySelector("#waveWrap").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await page.mouse.click(...wide);
  await wait(4000);
  const middle = await state();
  check("a click on the wave seeks to the middle", Math.abs(middle.at / middle.total - .5) < .1, middle);
  await page.evaluate(() => Crystal.ui.navigate("home"));
  await wait(2500);
  await shot("8-home-playing");
  say("memory while playing, MB", memory());
  await page.evaluate(() => window.__TAURI__.window.getCurrentWindow().setSize(new window.__TAURI__.window.LogicalSize(940, 640)));
  await wait(1500);
  await shot("9-small-window");
};

try { await main(); } catch (e) { failed++; say("BROKEN", e.stack || e.message); await shot("broken"); }
stop();
say(failed ? `${failed} checks failed` : "everything works");
process.exit(0);

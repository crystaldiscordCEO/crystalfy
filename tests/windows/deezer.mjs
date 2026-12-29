import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const [binary, out] = process.argv.slice(2).map(x => path.resolve(x));
const PORT = 9333;
const OFF = { soundcloud: false, youtube: false, audius: false };
const wait = ms => new Promise(done => setTimeout(done, ms));
const say = (...parts) => console.log(...parts.map(x => (typeof x === "string" ? x : JSON.stringify(x))));
fs.mkdirSync(out, { recursive: true });

for (const root of ["HKLM", "HKCU"]) {
  execFileSync("reg", ["add", `${root}\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments`, "/v", path.basename(binary), "/t", "REG_SZ", "/d", `--remote-debugging-port=${PORT}`, "/f"]);
}
const app = spawn(binary, [], { stdio: "inherit" });

const connect = async () => {
  for (let i = 0; i < 60; i++) {
    await wait(500);
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => null);
    const home = browser?.contexts().flatMap(x => x.pages()).find(p => !p.url().includes("island"));
    if (home) return { browser, home };
  }
  throw new Error("the player did not answer");
};

const main = async () => {
  const { home } = await connect();
  home.on("console", m => { if (["error", "warning"].includes(m.type())) say("console", m.text().slice(0, 200)); });
  home.on("pageerror", e => say("error", e.message));
  const ready = () => home.waitForFunction(() => window.Crystal?.registry?.search.has("deezer"), null, { timeout: 30000 });
  const state = () => home.evaluate(() => {
    const t = Crystal.player.current();
    return { title: t?.title, artist: t?.artist, preview: t?.preview, by: t?.matchedBy, engine: t?.engine, long: Math.round(t?.duration || 0), at: Math.round(media.currentTime * 10) / 10, total: Math.round(media.duration || 0), paused: media.paused, manual: !!document.querySelector(".sc-manual") };
  });
  await ready();
  await home.evaluate(off => {
    localStorage.setItem("cf.plugins.enabled", JSON.stringify(off));
    localStorage.setItem("cf.plugin.taste.profile", JSON.stringify({ done: true, created: Date.now(), genres: {}, artists: {} }));
  }, OFF);
  await home.reload();
  await ready();
  await wait(3000);
  say("version", await home.evaluate(() => [Crystal.version, location.href, Crystal.registry.upgraders.map(u => u.id).join(" "), [...Crystal.registry.search.keys()].join(" ")]));

  await home.evaluate(() => Crystal.ui.navigate("search"));
  await home.locator("input:visible").first().fill("5 минут");
  await wait(6000);
  await home.locator("button:visible", { hasText: /^\s*Deezer/ }).first().click({ timeout: 5000 });
  await wait(1500);
  say("badges", await home.evaluate(() => [...document.querySelectorAll("table.tracks tr.row .src-badge")].slice(0, 8).map(x => x.textContent)));
  await home.screenshot({ path: path.join(out, "1-search.png") });
  for (const who of ["Ravanna", "Pharaoh"]) {
    const row = home.locator("table.tracks tr.row", { hasText: who }).first();
    await row.hover({ timeout: 5000 }).catch(e => say("hover", e.message.slice(0, 120)));
    await row.locator(".row-play").click({ timeout: 5000 }).catch(e => say("click", e.message.slice(0, 120)));
    for (const at of [12, 40]) {
      await wait(at === 12 ? 12000 : 28000);
      const now = await state();
      say(who, `after ${at} s`, now);
      if (at === 40) say(now.at > 31 && !now.paused ? "OK   goes past 30 seconds" : "FAIL stops early", who);
    }
    await home.screenshot({ path: path.join(out, `2-${who}.png`) });
  }

  for (const [artist, title] of [["Mayot", "Море"], ["Loc-Dog", "На траве сырой"], ["Zivert", "мятные поцелуи"], ["Markul", "Тренировочный День"], ["Джизус", "ОТКРОЙ ГЛАЗА"], ["Eminem", "Without Me"], ["Imagine Dragons", "Thunder"]]) {
    const found = await home.evaluate(async ([artist, title]) => {
      const list = await Crystal.lib.searchIn("deezer", `${artist} ${title}`).catch(() => []);
      const t = list.find(x => x.artist.toLowerCase().includes(artist.toLowerCase())) || list[0];
      if (t) Crystal.player.playList([Crystal.lib.makeTrack(t)], 0, { source: "deezer" });
      return !!t;
    }, [artist, title]);
    if (!found) { say("SKIP not on Deezer", artist, title); continue; }
    await wait(16000);
    await home.evaluate(() => Crystal.player.seek(50));
    await wait(6000);
    const now = await state();
    say(now.at > 50 && !now.paused ? "OK  " : "FAIL", artist, now);
    await home.screenshot({ path: path.join(out, `3-${artist.replace(/\W+/g, "") || "lsp"}.png`) });
  }
};

try { await main(); } catch (e) { say("BROKEN", e.stack || e.message); }
app.kill();
process.exit(0);

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { chromium } from "playwright-core";

const [binary, out] = process.argv.slice(2).map(x => path.resolve(x));
const PORT = 9333;
const wait = ms => new Promise(done => setTimeout(done, ms));
const say = (...parts) => console.log(...parts.map(x => (typeof x === "string" ? x : JSON.stringify(x))));
fs.mkdirSync(out, { recursive: true });
const { song, more } = JSON.parse(fs.readFileSync(new URL("../../home.json", import.meta.url)));
const songs = [song, ...more].map(t => ({ ...t, id: `sc_${t.ref}`, engine: "soundcloud", source: "soundcloud", provider: "soundcloud" }));

const shell = spawn("powershell", ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(import.meta.dirname, "desk.ps1")], { stdio: ["pipe", "pipe", "inherit"] });
const queue = [];
let heard = [];
readline.createInterface({ input: shell.stdout }).on("line", line => {
  if (line !== "<<end>>") { heard.push(line); return; }
  queue.shift()?.(heard.join("\n").trim());
  heard = [];
});
const desk = line => new Promise(done => { queue.push(done); shell.stdin.write(`${line}\n`); });
for (const root of ["HKLM", "HKCU"]) execFileSync("reg", ["add", `${root}\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments`, "/v", path.basename(binary), "/t", "REG_SZ", "/d", `--remote-debugging-port=${PORT}`, "/f"]);
const app = spawn(binary, [], { stdio: "inherit" });

const spy = () => {
  const known = window.__known = new Set();
  for (const name of ["play", "load"]) {
    const old = HTMLMediaElement.prototype[name];
    HTMLMediaElement.prototype[name] = function (...args) { known.add(this); return old.apply(this, args); };
  }
  window.__sound = () => [...known].filter(x => x.duration > 0).map(x => ({ at: x.currentTime, paused: x.paused, seeking: x.seeking, volume: x.muted ? 0 : x.volume, src: String(x.currentSrc).slice(0, 40) }));
  window.__watch = goal => { window.__log = []; const id = setInterval(() => { const now = Date.now(); if (now > goal - 1500) window.__log.push([now, __sound()]); if (now > goal + 700) clearInterval(id); }, 4); };
};

const main = async () => {
  await desk("Add-Type -AssemblyName System.Windows.Forms; $size = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; 1");
  let browser = null;
  for (let i = 0; i < 40 && !browser; i++) { await wait(500); browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => null); }
  const context = browser.contexts()[0];
  await context.addInitScript(spy);
  const home = context.pages().find(p => !p.url().includes("island"));
  home.on("console", m => { if (m.type() === "error" || m.type() === "warning") say("console", m.text().slice(0, 200)); });
  await home.waitForFunction(() => window.Crystal?.services?.midnight, null, { timeout: 30000 });
  await wait(2500);
  await home.evaluate(spy);
  await home.evaluate(() => { document.querySelector(".onb")?.closest(".modal").remove(); Crystal.ui.setTheme("amethyst"); });
  say("version", await home.evaluate(() => [Crystal.version, navigator.userAgent, "wakeLock" in navigator, typeof Worker]));
  say("clock", await home.evaluate(async () => { const M = Crystal.services.midnight; const ok = await M.sync(); return { ok, spread: Math.round(M.clock.spread), ahead: Math.round(M.wall() - Date.now()) }; }));
  say("w32tm", await desk("w32tm /stripchart /computer:time.windows.com /samples:3 /dataonly"));

  const make = t => ({ ...t });
  const shot = name => desk(`[Desk]::Shot('${out}\\${name}.png', 0, 0, $size.Width, $size.Height)`);
  const trial = async (label, song, at, after, { away = false, shots = [] } = {}) => {
    const goal = await home.evaluate(({ song, other, at, after }) => {
      const M = Crystal.services.midnight;
      const mine = Crystal.lib.makeTrack(song);
      M.set(mine, at);
      const goal = Math.round(M.wall() + after * 1000);
      M.change({ goal });
      return { goal, own: goal - (M.wall() - Date.now()) };
    }, { song: make(song), at, after });
    await home.evaluate(async away => { const win = window.__TAURI__.window.getCurrentWindow(); if (away) await win.minimize(); await new Promise(r => setTimeout(r, 1000)); window.__small = await win.isMinimized().catch(e => String(e)); }, away);
    const stages = [];
    let last = "";
    let spied = null;
    const shown = new Set();
    while (Date.now() < goal.own + 900) {
      const run = await home.evaluate(() => { const r = Crystal.services.midnight.run(); return r && { stage: r.stage, off: r.off, lag: r.lag, lags: r.lags, n: r.heard.length }; });
      const left = (goal.own - Date.now()) / 1000;
      if (run && run.stage !== last) { last = run.stage; stages.push([last, +left.toFixed(1)]); }
      if (left < 3 && !spied) {
        const engine = await home.evaluate(() => Crystal.player.playing()?.engine || "");
        spied = engine === "soundcloud" ? home.frames().find(f => f.url().includes("w.soundcloud.com")) : engine === "youtube" ? home.frames().find(f => /youtube(-nocookie)?\.com\/embed/.test(f.url())) : home;
        if (!spied) say("no frame", engine, home.frames().map(f => f.url().slice(0, 60)));
        else await spied.evaluate(goal => window.__watch(goal), goal.own).catch(e => { say("spy", e.message); });
      }
      for (const [name, when] of shots) if (left < when && !shown.has(name)) { shown.add(name); await desk(`[Desk]::Shot('${out}\\${name}.png', 0, 0, $size.Width, $size.Height)`); }
      await wait(left < 3.2 ? 60 : 200);
    }
    const log = await spied?.evaluate(() => window.__log).catch(() => null) || [];
    const near = log.filter(([, all]) => all.some(x => !x.paused)).sort((a, b) => Math.abs(a[0] - goal.own) - Math.abs(b[0] - goal.own))[0];
    const real = near?.[1].find(x => !x.paused);
    const state = await home.evaluate(() => { const r = Crystal.services.midnight.run(); return { stage: r?.stage, thinks: Math.round(r?.off * 1000), lags: r?.lags.map(x => Math.round(x * 1000)), song: Crystal.player.current()?.title, by: Crystal.player.playing()?.engine, hidden: document.hidden, small: window.__small, now: Crystal.audio.currentTime }; });
    say(label, { miss: real ? Math.round((real.at - at - (near[0] - goal.own) / 1000) * 1000) : null, volume: real?.volume, src: real?.src, samples: log.length, ...state }, "stages", stages);
    if (away) { await desk(`(New-Object -ComObject WScript.Shell).AppActivate(${app.pid})`); await home.evaluate(() => 1); }
    await home.evaluate(() => Crystal.services.midnight.cancel());
    await wait(800);
  };

  const found = await home.evaluate(async () => (await Crystal.lib.searchIn("soundcloud", "phonk slowed").catch(e => { console.warn("search", e.message); return []; })).filter(t => !t.preview && t.engine === "soundcloud" && t.duration > 90).slice(0, 2).map(t => Crystal.lib.packTrack(t)));
  const pick = [...songs, ...found];
  say("songs", pick.map(s => [s.title, s.engine, s.ref, s.duration]));
  const video = { id: "yt_check", title: "Video", artist: "YouTube", duration: 212, engine: "youtube", ref: "dQw4w9WgXcQ", source: "youtube", provider: "youtube" };
  await trial("1 from the start", pick[0], 8, 26, { shots: [["1-prepare", 14], ["2-count", 3.5], ["3-done", -.4]] });
  await trial("6 minimized, jump in", pick[1], 42, 18, { away: true });
  const rehearsal = await home.evaluate(async song => {
    const M = Crystal.services.midnight;
    M.set(Crystal.lib.makeTrack(song), 40);
    M.rehearse();
    const began = Date.now();
    while (M.run()?.stage !== "done" && Date.now() - began < 30000) await new Promise(r => setTimeout(r, 20));
    return { took: Date.now() - began, off: Math.round((M.run()?.off ?? NaN) * 1000), lags: M.run()?.lags, plan: M.plan()?.at };
  }, pick[1]);
  say("trial", rehearsal);
  const saved = await home.evaluate(song => {
    localStorage.setItem("cf.language", JSON.stringify("ru"));
    const M = Crystal.services.midnight;
    M.set(Crystal.lib.makeTrack(song), 14);
    const goal = Math.round(M.wall() + 60000);
    M.change({ goal });
    return { goal, own: goal - (M.wall() - Date.now()) };
  }, pick[3]);
  await wait(4000);
  app.kill();
  await wait(4000);
  const second = spawn(binary, [], { stdio: "inherit" });
  say("opened again", Math.round((saved.own - Date.now()) / 1000), "seconds before");
  while (Date.now() < saved.own - 20000) await wait(100);
  await shot("5-again-prepare");
  while (Date.now() < saved.own - 2500) await wait(20);
  await shot("6-again-count");
  while (Date.now() < saved.own + 1500) await wait(20);
  await shot("7-again-done");
  const later = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const page = later.contexts()[0].pages().find(p => !p.url().includes("island"));
  const state = await page.evaluate(async goal => {
    const seen = [];
    let last = Crystal.audio.currentTime;
    while (seen.length < 6) { await new Promise(r => setTimeout(r, 5)); const at = Crystal.audio.currentTime; if (at !== last) { last = at; seen.push(Math.round((at - 14 - (Date.now() - goal) / 1000) * 1000)); } }
    return { seen, song: Crystal.player.current()?.title, volume: Crystal.audio.engine?.volume, paused: Crystal.audio.paused, plan: Crystal.services.midnight.plan(), thinks: Math.round((Crystal.services.midnight.run()?.off ?? NaN) * 1000) };
  }, saved.own);
  say("after a restart", state);
  second.kill();
};
const limit = setTimeout(() => { say("too long"); process.exit(1); }, 460000);
await main().catch(e => { say("broken", e.stack); });
clearTimeout(limit);
app.kill();
process.exit(0);

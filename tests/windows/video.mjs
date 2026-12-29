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

  const songs = [["Eminem", "Without Me"], ["ЛСП", "Терминатор"], ["Mayot", "Море"], ["Дельфин", "Месть"], ["bearWOLF", "GODZILLA"], ["Моя Мишель", "Курточка"], ["Imagine Dragons", "Thunder"], ["The Weeknd", "Blinding Lights"], ["Макс Корж", "Малый повзрослел"], ["MiyaGi & Andy Panda", "Kosandra"], ["Zivert", "Life"], ["Скриптонит", "Положение"]];
  for (const [artist, title] of songs) {
    const got = await home.evaluate(async ([artist, title]) => {
      const pick = async id => {
        const u = Crystal.registry.upgraders.find(x => x.id === id);
        return Promise.race([u.find({ artist, title, preview: true, duration: 30, source: "deezer" }).catch(() => null), new Promise(done => setTimeout(() => done(null), 20000))]);
      };
      const refs = [...new Set((await Promise.all(["youtube-clip", "youtube-channel"].map(pick))).filter(Boolean).map(x => x.ref))];
      const names = { "-1": "unstarted", 0: "ended", 1: "PLAYS", 2: "paused", 3: "buffering", 5: "cued" };
      if (!window.YT?.Player) await new Promise(done => { window.onYouTubeIframeAPIReady = done; const s = document.createElement("script"); s.src = "https://www.youtube.com/iframe_api"; document.head.appendChild(s); setTimeout(done, 9000); });
      const run = (how, ref) => new Promise(done => {
        const box = document.createElement("div");
        box.style.cssText = "position:fixed;left:300px;top:200px;width:320px;height:200px;z-index:99999";
        box.appendChild(document.createElement("div"));
        document.body.appendChild(box);
        const seen = [];
        let player = null;
        const end = () => { const at = player?.getCurrentTime?.(); try { player?.destroy(); } catch {} box.remove(); done(`${how}: ${seen.join(" ")} at ${Math.round(at || 0)}`); };
        const timer = setTimeout(end, 9000);
        const options = { width: "320", height: "200", videoId: ref, playerVars: { playsinline: 1, ...(how === "direct" ? { origin: location.origin } : {}) }, events: { onReady: () => { seen.push("ready"); player.playVideo(); }, onStateChange: e => seen.push(names[e.data] || e.data), onError: e => { seen.push(`ERROR ${e.data}`); clearTimeout(timer); setTimeout(end, 300); } } };
        player = how === "direct" ? new YT.Player(box.firstChild, options) : new Crystal.YouTubeFrame(box.firstChild, options);
      });
      const out = [];
      for (const ref of refs) out.push(ref, await run("direct", ref), await run("hosted", ref));
      return out;
    }, [artist, title]).catch(e => [e.message.slice(0, 200)]);
    say("VIDEO", artist, title, got);
  }
};

try { await main(); } catch (e) { say("BROKEN", e.stack || e.message); }
app.kill();
process.exit(0);

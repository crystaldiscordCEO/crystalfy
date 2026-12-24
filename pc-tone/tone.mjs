import { spawn } from "node:child_process";
import fs from "node:fs";
import { chromium } from "playwright-core";

const [binary, out, port = "9222"] = process.argv.slice(2);
const TONES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 12000];
const BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const CURVES = { "Ровно": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "Басы": [6, 5, 4, 2, 0, 0, 0, 0, 0, 0], own: [-12, -12, -6, 0, 0, 0, 0, 6, 12, 12] };
fs.mkdirSync(out, { recursive: true });
const lines = [];
const say = (...parts) => { const line = parts.map(p => (typeof p === "string" ? p : JSON.stringify(p))).join(" "); lines.push(line); console.log(line); fs.writeFileSync(`${out}/log.txt`, lines.join("\n") + "\n"); };
let failed = 0;
const check = (name, ok, more = "") => { if (!ok) failed++; say(ok ? "ok  " : "FAIL", name, more); };
const wait = ms => new Promise(done => setTimeout(done, ms));

const PROBE = `(() => {
  if (location.hostname !== "w.soundcloud.com" || window.probe) return;
  const probe = window.probe = { sources: [], filters: [], errors: [] };
  window.addEventListener("error", e => probe.errors.push(String(e.message)));
  const tapOf = node => { const tap = node.context.createAnalyser(); tap.fftSize = 8192; tap.smoothingTimeConstant = 0; node.connect(tap); return tap; };
  const { createMediaElementSource } = AudioContext.prototype;
  AudioContext.prototype.createMediaElementSource = function (el) {
    const node = createMediaElementSource.call(this, el);
    probe.sources.push({ el, node, tap: tapOf(node) });
    return node;
  };
  window.BiquadFilterNode = new Proxy(window.BiquadFilterNode, { construct(target, args) {
    const node = Reflect.construct(target, args);
    probe.filters.push(node);
    if (args[1].type === "highshelf") probe.last = { node, tap: tapOf(node) };
    return node;
  } });
})();`;

const child = spawn(binary, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --autoplay-policy=no-user-gesture-required` }, stdio: "inherit" });
child.on("exit", code => say("the app left", String(code)));
process.on("exit", () => { try { child.kill(); } catch {} });

process.on("uncaughtException", e => { say("uncaught", e.stack || String(e)); process.exit(1); });
process.on("unhandledRejection", e => { say("unhandled", e?.stack || String(e)); process.exit(1); });
let browser = null;
let page = null;
for (let i = 0; i < 60 && !page; i++) {
  await wait(1000);
  browser ||= await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(e => { if (i % 10 === 9) say("not yet", e.message.slice(0, 200)); return null; });
  page = browser?.contexts().flatMap(c => c.pages()).find(p => /tauri/.test(p.url())) || null;
  if (browser && !page && i % 5 === 4) {
    say("pages", browser.contexts().flatMap(c => c.pages()).map(p => p.url()));
    await browser.close().catch(() => {});
    browser = null;
  }
}
if (!page) { say("no window to talk to"); process.exit(1); }
const context = page.context();
await context.addInitScript(PROBE);
const problems = [];
page.on("pageerror", e => problems.push(e.message));
await page.waitForFunction(() => window.Crystal?.player && document.querySelector("#playBtn"), null, { timeout: 30000 });
await wait(4000);
say("open", await page.evaluate(() => [location.href, navigator.userAgent, Crystal.version]));
await page.evaluate(() => document.querySelector(".onb")?.closest(".modal")?.remove());

const frame = () => page.frames().filter(f => f.url().includes("w.soundcloud.com/player")).at(-1);
const inside = async () => frame()?.evaluate(() => ({
  sources: probe.sources.map(s => [s.el.src.slice(0, 5), s.el.currentTime, s.el.paused, s.el.volume, s.el.mediaKeys ? "keys" : "no keys", s.node.context.state]),
  filters: probe.filters.map(f => [f.type, f.frequency.value, +f.gain.value.toFixed(2)]),
  channels: probe.sources[0]?.node.context.destination.maxChannelCount,
  errors: probe.errors
})).catch(e => ({ failed: e.message.slice(0, 200) }));

const heard = async (seconds = 4) => frame().evaluate(async ({ tones, seconds }) => {
  const song = probe.sources.at(-1).tap;
  const after = probe.last.tap;
  const step = song.context.sampleRate / song.fftSize;
  const sum = [song, after].map(() => new Float64Array(tones.length));
  const buffer = new Float32Array(song.frequencyBinCount);
  const until = performance.now() + seconds * 1000;
  let n = 0;
  while (performance.now() < until) {
    await new Promise(done => setTimeout(done, 60));
    [song, after].forEach((tap, k) => {
      tap.getFloatFrequencyData(buffer);
      tones.forEach((f, i) => {
        const from = Math.max(1, Math.round(f / 1.09 / step));
        const to = Math.max(from, Math.round(f * 1.09 / step));
        for (let b = from; b <= to; b++) sum[k][i] += 10 ** (buffer[b] / 10) || 0;
      });
    });
    n++;
  }
  const level = [...sum[1]].map(x => +(10 * Math.log10(x / n)).toFixed(1));
  return { n, level, change: [...sum[1]].map((x, i) => +(10 * Math.log10(x / sum[0][i])).toFixed(1)) };
}, { tones: TONES, seconds });

const wanted = async gains => page.evaluate(({ tones, bands, gains }) => {
  const ctx = new OfflineAudioContext(1, 1, 48000);
  const total = tones.map(() => 1);
  bands.forEach((frequency, i) => {
    const f = new BiquadFilterNode(ctx, { type: i === 0 ? "lowshelf" : i === 9 ? "highshelf" : "peaking", frequency, Q: 1.1, gain: gains[i] });
    const mag = new Float32Array(tones.length);
    f.getFrequencyResponse(new Float32Array(tones), mag, new Float32Array(tones.length));
    mag.forEach((m, k) => { total[k] *= m; });
  });
  return total.map(x => +(20 * Math.log10(x)).toFixed(1));
}, { tones: TONES, bands: BANDS, gains });

const setCurve = async gains => {
  await page.evaluate(gains => document.querySelectorAll(".eq-slot input").forEach((x, i) => { x.value = gains[i]; x.dispatchEvent(new Event("input", { bubbles: true })); }), gains);
  await wait(900);
};
const compare = async (name, gains) => {
  const [is, should] = [await heard(), await wanted(gains)];
  const off = is.change.map((x, i) => Math.abs(x - should[i]));
  say("     heard", is, "should be", should);
  check(name, off.every(x => x <= 1.5) && is.level[5] > -110, `worst ${Math.max(...off).toFixed(1)} dB`);
};
const started = async () => page.waitForFunction(() => Crystal.audio.currentTime > 2 && !Crystal.audio.paused, null, { timeout: 30000 }).then(() => true, () => false);

try {
  const found = await page.evaluate(async () => {
    const list = await Crystal.registry.search.get("soundcloud").search("macan", () => {});
    return (list || []).filter(t => t.engine === "soundcloud" && !t.preview && !t.needsMatch).slice(0, 6);
  });
  say("found", found.length, found.map(t => [t.title, t.duration]));
  await page.evaluate(() => Crystal.panel.show("eq"));
  await wait(1200);
  say("window", await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio, Crystal.state.tab, !!document.querySelector(".eq")]));
  await page.evaluate(list => { Crystal.player.playList(list.map(t => Crystal.lib.makeTrack(t)), 0); }, found);
  check("a live SoundCloud song plays", await started(), await page.evaluate(() => [Crystal.player.current()?.title, Crystal.audio.currentTime, document.querySelector("#durTime")?.textContent]));
  say("inside the frame", await inside());
  check("the equalizer says nothing against it", await page.evaluate(() => !Crystal.player.deaf() && document.querySelector(".eq-note").textContent === "" && !document.querySelector(".eq").classList.contains("deaf")));
  await compare("flat bands change nothing", CURVES["Ровно"]);
  await page.click('[data-preset="Басы"]');
  await wait(900);
  await compare("the preset with more bass is heard", CURVES["Басы"]);
  await page.screenshot({ path: `${out}/bass.png` });
  await setCurve(CURVES.own);
  await compare("own sliders are heard", CURVES.own);
  await page.screenshot({ path: `${out}/own.png` });

  const before = await page.evaluate(() => Crystal.audio.currentTime);
  await page.evaluate(() => { Crystal.player.pause(); });
  await wait(1500);
  const held = await page.evaluate(() => [Crystal.audio.paused, Crystal.audio.currentTime]);
  await wait(1200);
  check("pause holds the song", held[0] && Math.abs(await page.evaluate(() => Crystal.audio.currentTime) - held[1]) < 0.3, [before, held]);
  await page.evaluate(() => { Crystal.player.seek(60); Crystal.player.play(); });
  await wait(5000);
  const later = await page.evaluate(() => [Crystal.audio.paused, Crystal.audio.currentTime]);
  check("seek and play go on", !later[0] && later[1] > 60 && later[1] < 72, later);
  await compare("after the seek the bands are still there", CURVES.own);

  await page.evaluate(() => Crystal.player.next());
  await wait(1500);
  check("the next song plays", await started(), await page.evaluate(() => [Crystal.player.current()?.title, Crystal.audio.currentTime]));
  say("inside the frame", await inside());
  await compare("the next song starts with the same bands", CURVES.own);
  await page.evaluate(() => Crystal.plugins.setEnabled("equalizer", false));
  await wait(900);
  say("switched off", await inside());
  check("without the equalizer the song goes on", await page.evaluate(async () => { const a = Crystal.audio.currentTime; await new Promise(r => setTimeout(r, 2000)); return Crystal.audio.currentTime > a + 1; }));
  await page.evaluate(() => Crystal.plugins.setEnabled("equalizer", true));
  await wait(900);
  await compare("switched on again it is heard at once", CURVES.own);
  check("no errors on the page", problems.length === 0, problems);
  say("inside the frame", await inside());
} catch (e) {
  failed++;
  say("broken", e.message);
  say("inside the frame", await inside());
  say("frames", page.frames().map(f => f.url().slice(0, 120)));
  await page.screenshot({ path: `${out}/broken.png` }).catch(() => {});
}
say(failed ? `${failed} FAILED` : "all fine");
await browser.close().catch(() => {});
child.kill();
process.exit(failed ? 1 : 0);

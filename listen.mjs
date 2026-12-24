import { spawn } from "node:child_process";
const [binary, ref = "2449690665"] = process.argv.slice(2);
const wait = ms => new Promise(done => setTimeout(done, ms));
const RATE = 16000;
const driver = spawn("WebKitWebDriver", ["--port=4466"], { env: { ...process.env, TAURI_AUTOMATION: "true", TAURI_WEBVIEW_AUTOMATION: "true" }, stdio: ["ignore", "ignore", "ignore"] });
process.on("exit", () => driver.kill());
await wait(900);
const ask = async (method, path, body) => {
  const r = await fetch("http://127.0.0.1:4466" + path, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const { value } = await r.json();
  if (!r.ok) throw new Error(path + " " + JSON.stringify(value).slice(0, 400));
  return value;
};
const { sessionId, capabilities } = await ask("POST", "/session", { capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary, args: [] } } } });
console.log("engine", capabilities.browserName, capabilities.browserVersion);
const s = "/session/" + sessionId;
await ask("POST", s + "/timeouts", { script: 30000 });
const js = (script, ...args) => ask("POST", s + "/execute/sync", { script, args });
const top = () => ask("POST", s + "/frame", { id: null });
const ear = { from: 0, parts: [] };
const listen = () => {
  const rec = spawn("parec", ["-d", "out.monitor", `--rate=${RATE}`, "--channels=1", "--format=s16le", "--latency-msec=40"], { stdio: ["ignore", "pipe", "ignore"] });
  rec.stdout.on("data", part => { if (!ear.from) ear.from = Date.now(); ear.parts.push(part); });
  process.on("exit", () => rec.kill());
  return rec;
};
const SPY = `
  if (window.seen) return "twice";
  const seen = window.seen = [];
  const note = (...words) => seen.push([Date.now(), ...words]);
  const short = x => String(x).slice(0, 70);
  const wrap = (proto, name, say) => {
    const was = proto?.[name];
    if (!was) return;
    proto[name] = function (...a) {
      let out;
      try { out = was.apply(this, a); } catch (e) { note(name, "THROWS", String(e)); throw e; }
      const words = say.call(this, a, out);
      if (words !== null) note(name, words);
      return out;
    };
  };
  const field = (proto, name, say) => {
    const d = Object.getOwnPropertyDescriptor(proto, name);
    Object.defineProperty(proto, name, { ...d, set(v) { note(name + " =", say.call(this, v)); d.set.call(this, v); } });
  };
  const media = HTMLMediaElement.prototype;
  const els = window.els = new Map();
  const known = el => { if (!els.has(el)) { els.set(el, els.size); ["seeking", "seeked", "waiting", "playing", "pause", "ended", "error", "stalled", "emptied"].forEach(x => el.addEventListener(x, () => note("event", x, els.get(el), +el.currentTime.toFixed(2)))); } return "#" + els.get(el); };
  const gains = window.gains = [];
  const contexts = window.contexts = [];
  const taps = window.taps = [];
  const Was = window.AudioContext;
  window.AudioContext = new Proxy(Was, { construct(t, a) { const c = Reflect.construct(t, a); contexts.push(c); note("new AudioContext", c.state, "rate", c.sampleRate, "channels", c.destination.maxChannelCount); c.addEventListener("statechange", () => note("context", contexts.indexOf(c), c.state)); return c; } });
  wrap(BaseAudioContext.prototype, "createGain", (a, out) => { gains.push(out); return "gain " + (gains.length - 1); });
  wrap(AudioContext.prototype, "close", () => "");
  wrap(AudioContext.prototype, "suspend", () => "");
  wrap(AudioContext.prototype, "resume", () => "");
  wrap(AudioContext.prototype, "createMediaElementSource", ([el], out) => { const t = out.context.createAnalyser(); t.fftSize = 4096; out.connect(t); taps.push(t); return known(el) + " " + short(el.src || el.querySelector("source")?.src || "no address"); });
  wrap(media, "load", function () { return [known(this), short(this.src), short(this.querySelector("source")?.src || "")]; });
  wrap(media, "play", function () { return [known(this), this.readyState, "volume", this.volume]; });
  wrap(media, "pause", function () { return [known(this)]; });
  field(media, "src", function (v) { return known(this) + " " + short(v); });
  field(media, "currentTime", function (v) { return known(this) + " " + v; });
  field(media, "volume", function (v) { return known(this) + " " + v; });
  field(media, "muted", function (v) { return known(this) + " " + v; });
  [window.MediaSource, window.ManagedMediaSource].filter(Boolean).forEach(k => wrap(k.prototype, "addSourceBuffer", ([type]) => type));
  wrap(window.SourceBuffer?.prototype, "remove", a => a.join(" "));
  wrap(window.SourceBuffer?.prototype, "abort", () => "");
  let last = "";
  const loud = t => { const x = new Float32Array(t.fftSize); t.getFloatTimeDomainData(x); return Math.round(Math.sqrt(x.reduce((s, y) => s + y * y, 0) / x.length) * 32768); };
  setInterval(() => {
    const line = [...els].map(([el, i]) => "#" + i + " " + [el.tagName, el.paused ? "paused" : "plays", el.seeking ? "SEEKING" : "", "ready " + el.readyState, "at " + el.currentTime.toFixed(2), "volume " + el.volume.toFixed(3), el.muted ? "muted" : "", "buffered " + [...Array(el.buffered.length)].map((_, j) => el.buffered.start(j).toFixed(1) + "-" + el.buffered.end(j).toFixed(1)).join("+")].filter(Boolean).join(" ")).join(" | ")
      + " || gains " + gains.map(g => g.gain.value.toFixed(3)).join(" ") + " || contexts " + contexts.map(c => c.state + " " + c.currentTime.toFixed(1)).join(", ") + " || taps " + taps.map(loud).join(" ");
    note("state", line);
  }, 500);
  return [navigator.userAgent, typeof ManagedMediaSource, typeof MediaSource, performance.getEntriesByType("resource").length];`;
const events = [];
const mark = (...words) => events.push([Date.now(), "STEP", ...words]);
try {
  await wait(6000);
  await js(`document.querySelector(".onb")?.closest(".modal")?.remove(); Crystal.audio.level = 1; return 1;`);
  listen();
  mark("play");
  await js(`Crystal.player.playList([Crystal.lib.makeTrack({ id: "sc_" + arguments[0], title: "x", artist: "y", duration: 157, engine: "soundcloud", ref: arguments[0], source: "soundcloud", provider: "soundcloud" })], 0); return 1;`, ref);
  let frame = null;
  for (let i = 0; i < 80 && !frame; i++) { [frame] = await ask("POST", s + "/elements", { using: "css selector", value: ".sc-holder iframe" }); if (!frame) await wait(40); }
  await ask("POST", s + "/frame", { id: frame });
  for (let i = 0; i < 60 && !(await js("return location.hostname")).includes("soundcloud"); i++) await wait(30);
  console.log("spy", JSON.stringify(await js(SPY)));
  await top();
  await wait(12000);
  const steps = [
    ["seek 40", `Crystal.player.seek(40)`, 7000],
    ["bands -12", `Crystal.panel.show("eq"); setTimeout(() => document.querySelectorAll(".eq [data-band]").forEach(x => { x.value = -12; x.dispatchEvent(new Event("input", { bubbles: true })); }), 200)`, 4000],
    ["seek 40", `Crystal.player.seek(40)`, 7000],
    ["bands flat", `document.querySelector(".eq [data-preset]").click()`, 4000],
    ["level 2", `Crystal.audio.level = 2`, 3000],
    ["level 0", `Crystal.audio.level = 0`, 3000],
    ["level 1", `Crystal.audio.level = 1`, 3000],
    ["seek 90", `Crystal.player.seek(90)`, 9000],
    ["pause", `Crystal.player.pause()`, 2500],
    ["play", `Crystal.player.play()`, 4000]
  ];
  for (const [name, order, rest] of steps) {
    mark(name, JSON.stringify(await js("return [Crystal.audio.volume, Crystal.audio.currentTime, Crystal.audio.paused]")));
    await js(order + "; return 1;");
    await wait(rest);
  }
  mark("end");
  console.log("note", JSON.stringify(await js(`return [document.querySelector(".eq-note")?.textContent, Crystal.audio.currentTime, Crystal.audio.paused]`)));
  await ask("POST", s + "/frame", { id: frame });
  events.push(...await js("return seen"));
} catch (e) { console.log("broken", e.message); }
const sound = Buffer.concat(ear.parts);
const wave = new Int16Array(sound.buffer.slice(sound.byteOffset, sound.byteOffset + (sound.length & ~1)));
const step = RATE / 2;
for (let i = 0; i + step <= wave.length; i += step) {
  const part = wave.subarray(i, i + step);
  events.push([ear.from + Math.round((i + step) / RATE * 1000), "LOUD", Math.round(Math.sqrt(part.reduce((sum, x) => sum + x * x, 0) / part.length))]);
}
const from = events.find(x => x[1] === "STEP")?.[0] || ear.from;
events.sort((a, b) => a[0] - b[0]).forEach(([at, ...words]) => console.log(((at - from) / 1000).toFixed(2).padStart(6), words.map(x => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")));
await ask("DELETE", s).catch(() => {});
process.exit(0);

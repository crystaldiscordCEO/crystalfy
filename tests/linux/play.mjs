import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { promisify } from "node:util";

const [binary, out, ...steps] = process.argv.slice(2);
const RATE = 16000;
const DRIVER = 4455;
const TONE = 5311;
const run = promisify(execFile);
const wait = ms => new Promise(done => setTimeout(done, ms));
const say = (...parts) => console.log(...parts.map(p => (typeof p === "string" ? p : JSON.stringify(p))));
fs.mkdirSync(out, { recursive: true });

const tone = () => {
  const samples = new Int16Array(RATE * 60).map((_, i) => Math.sin(i / RATE * 440 * 2 * Math.PI) * 9000);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + samples.byteLength, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(samples.byteLength, 40);
  return Buffer.concat([head, Buffer.from(samples.buffer)]);
};
const wave = tone();
const server = http.createServer((request, response) => {
  const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range || "");
  const from = range ? +range[1] : 0;
  const to = range?.[2] ? +range[2] : wave.length - 1;
  response.writeHead(range ? 206 : 200, {
    "access-control-allow-origin": "*",
    "content-type": "audio/wav",
    "accept-ranges": "bytes",
    "content-length": to - from + 1,
    ...(range && { "content-range": `bytes ${from}-${to}/${wave.length}` })
  });
  response.end(wave.subarray(from, to + 1));
}).listen(TONE, "127.0.0.1");

const driver = spawn("WebKitWebDriver", [`--port=${DRIVER}`], {
  env: { ...process.env, TAURI_AUTOMATION: "true", TAURI_WEBVIEW_AUTOMATION: "true" },
  stdio: ["ignore", "inherit", "inherit"]
});
process.on("exit", () => driver.kill());
await wait(800);

const send = async (method, path, body) => {
  const answer = await fetch(`http://127.0.0.1:${DRIVER}${path}`, { method, body: body && JSON.stringify(body) });
  const { value } = await answer.json();
  if (value?.error) throw new Error(`${path}: ${value.error} ${value.message}`);
  return value;
};
const { sessionId } = await send("POST", "/session", {
  capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary, args: [] } } }
});
const session = `/session/${sessionId}`;
await send("POST", `${session}/timeouts`, { script: 60000 });
const js = (fn, ...args) => send("POST", `${session}/execute/async`, {
  script: `const list = [...arguments]; const done = list.pop();
    Promise.resolve().then(() => (${fn})(...list)).then(v => done(v ?? null), e => done({ failed: String(e?.message || e) }));`,
  args
});
const shot = async name => {
  await run("import", ["-window", "root", `${out}/${name}.png`]).catch(async () => {
    fs.writeFileSync(`${out}/${name}.png`, Buffer.from(await send("GET", `${session}/screenshot`), "base64"));
  });
};

const loudness = async seconds => {
  const { stdout } = await run("bash", ["-c", `timeout ${seconds} parec -d out.monitor --rate=${RATE} --channels=1 --format=s16le || true`], { encoding: "buffer", maxBuffer: 1e8 });
  const sound = new Int16Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length & ~1)));
  return Math.round(Math.sqrt(sound.reduce((sum, x) => sum + x * x, 0) / Math.max(1, sound.length)));
};

const inside = () => js(() => {
  const video = document.querySelector("video");
  return [location.href.slice(0, 160), document.referrer, document.body.innerText.replace(/\s+/g, " ").slice(0, 300),
    video && { at: video.currentTime, paused: video.paused, ready: video.readyState, net: video.networkState, error: video.error?.message, src: String(video.currentSrc).slice(0, 60) },
    location.host.includes("youtube") && ["video/mp4; codecs=\"avc1.42E01E\"", "audio/mp4; codecs=\"mp4a.40.2\"", "video/webm; codecs=\"vp9\"", "audio/webm; codecs=\"opus\""].map(x => !!window.MediaSource?.isTypeSupported(x))];
});
const frames = async (path = []) => {
  const told = [];
  const enter = async () => {
    await send("POST", `${session}/frame`, { id: null });
    for (const i of path) {
      const list = await send("POST", `${session}/elements`, { using: "css selector", value: "iframe" });
      await send("POST", `${session}/frame`, { id: list[i] });
    }
  };
  await enter();
  if (path.length) told.push(await inside().catch(e => e.message.slice(0, 160)));
  const { length } = await send("POST", `${session}/elements`, { using: "css selector", value: "iframe" });
  if (path.length < 3) for (let i = 0; i < length; i++) told.push(...await frames([...path, i]).catch(e => [e.message.slice(0, 160)]));
  await send("POST", `${session}/frame`, { id: null });
  return told;
};

const find = (source, words) => js(async (source, words) => {
  const list = await Crystal.registry.search.get(source).search(words, () => {});
  const full = (list || []).filter(t => !t.preview && !t.needsMatch);
  return { all: list?.length || 0, first: full[0] || null };
}, source, words);

const play = track => js(async track => {
  const { audio, lib, player } = Crystal;
  player.playList([lib.makeTrack(track)], 0);
  await new Promise(done => setTimeout(done, 14000));
  return {
    at: audio.currentTime,
    of: String(audio.duration),
    shown: document.querySelector("#durTime").textContent,
    paused: audio.paused,
    said: [...document.querySelectorAll(".toast")].map(x => x.textContent)
  };
}, track);

const light = async (name, page) => {
  const spot = await js(async page => {
    Crystal.ui.navigate(page);
    await new Promise(done => setTimeout(done, 2500));
    const { width, height, left, top } = document.querySelector("#view h1").getBoundingClientRect();
    return `${Math.round(width)}x${Math.round(height)}+${Math.round(screenX + left)}+${Math.round(screenY + top)}`;
  }, page);
  await shot(name);
  const { stdout } = await run("convert", [`${out}/${name}.png`, "-crop", spot, "-format", "%[fx:maxima]", "info:"]);
  return Number(stdout);
};

const beat = () => js(async () => {
  const { Channel, invoke } = window.__TAURI__.core;
  const out = new Channel();
  let frames = 0;
  let top = 0;
  out.onmessage = bands => { frames++; top = Math.max(top, ...bands); };
  await invoke("level_start", { out });
  await new Promise(done => setTimeout(done, 3000));
  await invoke("level_stop");
  return { frames, top };
});

let failed = 0;
const volume = async second => {
  const at = async level => {
    await js((level, second) => { Crystal.audio.level = level; Crystal.player.seek(second); }, level, second);
    await wait(3000);
    const loud = await loudness(2);
    told.push(await js(() => [Crystal.audio.paused, Math.round(Crystal.audio.currentTime * 10) / 10]));
    return loud;
  };
  const told = [];
  const heard = { most: await at(2), none: await at(0), usual: await at(1), again: await at(1), told };
  const obeys = heard.most > heard.usual * 5 && heard.none < 5;
  if (!obeys) failed++;
  say("volume", obeys ? "WORKS" : "IS IGNORED", heard);
};

const equalizer = async () => {
  const at = async preset => {
    await js(async preset => {
      Crystal.panel.show("eq");
      await new Promise(done => setTimeout(done, 300));
      const el = document.querySelector(".eq");
      if (preset === null) el.querySelector("[data-preset]").click();
      else el.querySelectorAll("[data-band]").forEach(x => { x.value = preset; x.dispatchEvent(new Event("input", { bubbles: true })); });
      Crystal.player.seek(40);
      await new Promise(done => setTimeout(done, 2500));
    }, preset);
    return loudness(4);
  };
  const flat = await at(null);
  const low = await at(-12);
  const back = await at(null);
  return { flat, low, back, note: await js(() => document.querySelector(".eq-note").textContent) };
};

const take = async step => {
  const [name, source, what] = step.split("|");
  if (source === "page") {
    const seen = await light(name, what);
    if (!(seen > 0.6)) failed++;
    say(name, seen > 0.6 ? "SHOWN" : "EMPTY", seen);
    return;
  }
  let track = { id: `t_${name}`, title: name, artist: "Crystalfy", album: "", duration: 200, source, engine: source, ref: what, link: what };
  if (source === "tone") track = { ...track, source: "audius", engine: undefined, duration: 60, src: `http://127.0.0.1:${TONE}/tone.wav` };
  if (name.startsWith("find")) {
    const found = await find(source, what);
    say(name, "found", found.all ?? found, found.first ? [found.first.artist, found.first.title, found.first.duration] : "nothing");
    track = found.first;
  }
  if (!track) {
    failed++;
    return;
  }
  const state = await play(track);
  const loud = await loudness(3);
  const good = state.at > 3 && loud > 100;
  if (!good) failed++;
  say(name, good ? "PLAYS" : "SILENT", state, "loudness", loud);
  if (source === "tone") {
    const seen = await beat();
    if (!(seen.frames > 20 && seen.top > 100)) failed++;
    say("beat", seen);
    await volume(1);
  }
  if (good && source === "soundcloud") {
    const heard = await equalizer();
    const works = heard.note ? heard.back > heard.flat / 3 : heard.low < heard.flat / 2.5 && heard.back > heard.flat / 1.3;
    if (!works) failed++;
    say("equalizer", !works ? "IS SILENT" : heard.note ? "SAYS IT DOES NOT REACH THE SONG" : "WORKS", heard);
    await volume(40);
  }
  await shot(name);
  if (!good) say(name, await frames());
  await js(() => Crystal.audio.pause());
  await wait(800);
};

try {
  await wait(6000);
  say("open", await js(() => [location.href, navigator.userAgent, Crystal.version]));
  await shot("home");
  await js(() => document.querySelector(".onb")?.closest(".modal").remove());
  for (const step of steps) {
    try {
      await take(step);
    } catch (e) {
      failed++;
      say(step.split("|")[0], "BROKEN", e.message);
      await shot(`${step.split("|")[0]}-broken`).catch(() => {});
      say(await js(() => [Crystal.audio.currentTime, Crystal.audio.duration, document.querySelector("#durTime").textContent].map(String)).catch(e => e.message));
    }
  }
} catch (e) {
  failed++;
  say("broken", e.message);
  await shot("broken").catch(() => {});
}
await send("DELETE", session).catch(() => {});
driver.kill();
server.close();
say(failed ? `${failed} of ${steps.length} are broken` : `all ${steps.length} work`);
process.exit(failed ? 1 : 0);

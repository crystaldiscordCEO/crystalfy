"use strict";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const store = {
  get(k, d) { try { const v = localStorage.getItem("cf." + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("cf." + k, JSON.stringify(v)); } catch {} }
};

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const fmt = sec => {
  if (!isFinite(sec) || sec < 0) return "0:00";
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
};

const THEMES = [
  { id: "crystal", name: "Crystal Mono", note: "Фирменная, черно-белая", mono: true, c: ["#050505", "#111111", "#ffffff", "#5a5a5a"] },
  { id: "paper", name: "Paper", note: "Белая с черным", mono: true, c: ["#f2f2f2", "#ffffff", "#0a0a0a", "#9a9a9a"] },
  { id: "amethyst", name: "Amethyst", note: "Фиолетовая", c: ["#08070c", "#14121b", "#9b7bf0", "#2a6bd8"] },
  { id: "obsidian", name: "Obsidian Gold", note: "Черный и золото", c: ["#050505", "#101010", "#e8d9b0", "#3a3a3a"] },
  { id: "midnight", name: "Midnight Green", note: "В духе Spotify", c: ["#000000", "#0d0d0d", "#1ed760", "#0f5c2e"] },
  { id: "apple", name: "Cupertino", note: "В духе Apple Music", c: ["#111113", "#1c1c1e", "#fa2d48", "#3b0f4f"] },
  { id: "cloud", name: "Orange Cloud", note: "В духе SoundCloud", c: ["#0b0908", "#161210", "#ff5500", "#8a2e00"] },
  { id: "sakura", name: "Sakura", note: "Розовый вечер", c: ["#120b10", "#1e1219", "#ff8fc7", "#5a2a6a"] },
  { id: "nord", name: "Nord", note: "Холодный север", c: ["#1d222b", "#2a303b", "#88c0d0", "#a3be8c"] },
  { id: "retro", name: "Synthwave", note: "Неон 80-х", c: ["#08011a", "#150535", "#ff2fd3", "#00f0ff"] },
  { id: "light", name: "Daylight", note: "Светлая", c: ["#eceaf3", "#ffffff", "#6b4fd8", "#2a6bd8"] }
];

const DEMOS = [
  { title: "Неоновый дождь", artist: "Crystal Waves", album: "Ночной город", bpm: 100, root: 57, seed: 7, prog: [0, -4, 3, -2],
    text: ["Капли падают на стекло", "Город светится в темноте", "Я иду туда, где тепло", "Неон отражается в воде", "Ритм шагов и шум машин", "Мы с тобой опять одни", "Неоновый дождь", "Смывает все наши дни"] },
  { title: "Северное сияние", artist: "Aurora Kid", album: "Полярная ночь", bpm: 86, root: 62, seed: 21, prog: [0, 5, -3, 2],
    text: ["Небо горит зеленым", "Над замерзшей рекой", "Снег под ногами звонкий", "И в голове покой", "Северное сияние", "Танцует для нас двоих", "Тихое мерцание", "Звезд и огней живых"] },
  { title: "Полночный экспресс", artist: "Synth Rider", album: "Магистраль", bpm: 122, root: 55, seed: 3, prog: [0, 3, 5, 3],
    text: ["Фары режут темноту", "Трасса тянется вперед", "Я поймал свою волну", "Время больше не идет", "Полночный экспресс", "Мчит меня сквозь города", "Нет пути назад", "Только вперед всегда"] },
  { title: "Кристальная пыль", artist: "Lumen", album: "Призма", bpm: 110, root: 60, seed: 42, prog: [0, -5, -3, -7],
    text: ["Свет проходит сквозь кристалл", "Распадается на цвета", "Я так долго тебя искал", "Ты как музыка проста", "Кристальная пыль", "Оседает на ресницах", "Это все было", "Или мне только снится"] }
];

const events = (() => {
  const map = new Map();
  return {
    on(name, fn) { if (!map.has(name)) map.set(name, new Set()); map.get(name).add(fn); return () => map.get(name)?.delete(fn); },
    emit(name, data) { map.get(name)?.forEach(fn => { try { fn(data); } catch (e) { console.error(`[event ${name}]`, e); } }); }
  };
})();

const state = {
  tracks: [],
  queue: [],
  index: -1,
  shuffle: false,
  repeat: store.get("repeat", 0),
  liked: new Set(store.get("liked", [])),
  view: "home",
  param: null,
  tab: "lyrics",
  query: "",
  theme: store.get("theme", "crystal"),
  dynAccent: store.get("dynAccent", true),
  viz: store.get("viz", true),
  eco: store.get("eco", false),
  lyricIndex: -1
};

const audio = new Audio();
audio.preload = "metadata";
audio.volume = store.get("volume", 0.8);

const engines = new Map();
const remote = new Map();

const media = {
  engine: null,
  get el() { return this.engine || audio; },
  get currentTime() { return this.el.currentTime || 0; },
  set currentTime(v) { this.el.currentTime = v; },
  get duration() { return this.el.duration; },
  get paused() { return this.el.paused; },
  get src() { return this.engine ? "engine" : audio.getAttribute("src"); },
  get volume() { return audio.volume; },
  set volume(v) { audio.volume = v; engines.forEach(e => { e.volume = v; }); },
  get playbackRate() { return audio.playbackRate; },
  set playbackRate(v) { audio.playbackRate = v; },
  get preservesPitch() { return audio.preservesPitch; },
  set preservesPitch(v) { audio.preservesPitch = v; },
  play() { return this.el.play(); },
  pause() { return this.el.pause(); }
};

const graph = {
  ctx: null,
  source: null,
  analyser: null,
  filters: [],
  ensure() {
    if (this.ctx) return this.ctx;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "playback" });
    this.source = this.ctx.createMediaElementSource(audio);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 64;
    this.analyser.smoothingTimeConstant = 0.8;
    this.analyser.connect(this.ctx.destination);
    this.rebuild();
    events.emit("graph", this.ctx);
    return this.ctx;
  },
  addFilter(input, output = input, order = 0) {
    const f = { input, output, order };
    this.filters.push(f);
    this.filters.sort((a, b) => a.order - b.order);
    this.rebuild();
    return () => {
      this.filters = this.filters.filter(x => x !== f);
      try { f.output.disconnect(); } catch {}
      this.rebuild();
    };
  },
  rebuild() {
    if (!this.ctx) return;
    try { this.source.disconnect(); } catch {}
    this.filters.forEach(f => { try { f.output.disconnect(); } catch {} });
    let node = this.source;
    this.filters.forEach(f => { node.connect(f.input); node = f.output; });
    node.connect(this.analyser);
  }
};

const registry = {
  lyricsFinder: null,
  upgraders: [],
  search: new Map(),
  pages: new Map(),
  tabs: new Map(),
  commands: new Set(),
  playlists: new Map()
};

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

function coverFor(key) {
  const h = hash(key);
  const a = h % 360;
  const b = (a + 40 + (h >> 9) % 120) % 360;
  const ang = (h >> 3) % 360;
  return { hue: a, hue2: b, css: `linear-gradient(${ang}deg, hsl(${a} 80% 60%), hsl(${b} 75% 32%))` };
}

function makeTrack(data) {
  const id = data.id || "t" + Math.random().toString(36).slice(2, 10);
  const cover = coverFor((data.album || "") + data.artist);
  if (data.art) cover.css = `url('${String(data.art).replace(/['"\\\s<>()]/g, c => "%" + c.charCodeAt(0).toString(16).padStart(2, "0"))}') center/cover no-repeat, ${cover.css}`;
  return { peaks: null, lyrics: [], src: null, duration: 0, album: "", ...data, id, cover };
}

const PROXY_HOSTS = ["api.soundcloud.com", "secure.soundcloud.com", "soundcloud.com", "on.soundcloud.com", "open.spotify.com", "spotify.link", "music.apple.com", "musicbrainz.org"];
const native = window.__TAURI__?.core;
async function nativeFetch(url, opts) {
  const headers = Object.fromEntries(new Headers(opts.headers || {}));
  const r = await native.invoke("net_fetch", { req: { url, method: opts.method || "GET", headers, body: opts.body ? String(opts.body) : "" } });
  const res = new Response(r.status === 204 ? null : r.body, { status: r.status, headers: { "Content-Type": r.contentType || "text/plain" } });
  return Object.assign(res, { finalUrl: r.url || url });
}
async function netFetch(url, opts = {}) {
  const proxied = PROXY_HOSTS.includes(new URL(url).host);
  if (native && proxied) return nativeFetch(url, opts);
  try { return await fetch(url, opts); }
  catch (e) {
    if (!location.protocol.startsWith("http") || !proxied) throw new Error("Сервис не отвечает, проверь интернет");
    const r = await fetch("/proxy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url, method: opts.method || "GET", headers: opts.headers || {}, body: opts.body || "" }) });
    if (r.status === 404) throw new Error("Запусти Crystalfy как приложение");
    return r;
  }
}

const byId = id => state.tracks.find(t => t.id === id) || remote.get(id) || null;

const SAVE_FIELDS = ["id", "title", "artist", "album", "art", "duration", "src", "engine", "ref", "source", "link", "preview", "genre", "provider", "needsMatch"];
function saveRemoteLibrary() {
  store.set("saved", state.tracks.filter(t => t.remote).map(t => Object.fromEntries(SAVE_FIELDS.map(k => [k, t[k]]))));
}
function restoreRemoteLibrary() {
  store.get("saved", []).forEach(d => state.tracks.push(makeTrack({ ...d, remote: true })));
}

const trackKey = t => t.title + "\u0001" + t.artist;

function initDemos() {
  DEMOS.forEach(d => {
    const seconds = 48;
    const lyrics = d.text.map((text, i) => ({ t: 2 + i * ((seconds - 4) / d.text.length), text }));
    state.tracks.push(makeTrack({ title: d.title, artist: d.artist, album: d.album, duration: seconds, demo: { ...d, seconds }, lyrics, source: "demo" }));
  });
}

const midi = n => 440 * Math.pow(2, (n - 69) / 12);

async function renderDemo(spec) {
  const sr = 22050;
  const ctx = new OfflineAudioContext(1, sr * spec.seconds, sr);
  const master = ctx.createGain();
  master.gain.value = 0.55;
  master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);

  const noise = ctx.createBuffer(1, sr, sr);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

  const leadFilter = ctx.createBiquadFilter();
  leadFilter.type = "lowpass";
  leadFilter.frequency.value = 2400;
  leadFilter.connect(master);

  const r = rng(spec.seed);
  const scale = [0, 3, 5, 7, 10, 12, 15, 17];
  const patterns = Array.from({ length: 2 }, () => Array.from({ length: 16 }, () => (r() < 0.55 ? Math.floor(r() * scale.length) : -1)));
  const step = 30 / spec.bpm;
  const steps = Math.floor((spec.seconds - 1) / step);

  const env = (g, t, peak, dur, attack = 0.005) => {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  };

  const hit = (t, type, freq, q, peak, dur) => {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    env(g, t, peak, dur, 0.002);
    src.connect(f).connect(g).connect(master);
    src.start(t, r() * 0.5, dur + 0.05);
  };

  const tone = (type, freq, t, peak, dur, attack, dest = master, detune = 0) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    env(g, t, peak, dur, attack);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  };

  for (let i = 0; i < steps; i++) {
    const t = 0.05 + i * step;
    const bar = Math.floor(i / 8);
    const chord = spec.prog[Math.floor(bar / 2) % spec.prog.length];
    const intro = bar < 2;

    if (i % 4 === 0 && !intro) {
      const o = tone("sine", 130, t, 0.9, 0.22, 0.002);
      o.frequency.setValueAtTime(130, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    }
    if (i % 2 === 1 && !intro) hit(t, "highpass", 7000, 0.7, 0.12, 0.05);
    if (i % 8 === 4 && !intro) hit(t, "bandpass", 1800, 0.8, 0.4, 0.16);
    if (i % 2 === 0) tone("triangle", midi(spec.root + chord - 24), t, 0.32, step * 1.8, 0.01);
    if (i % 16 === 0) [0, 3, 7, 10].forEach(iv => tone("sine", midi(spec.root + chord + iv), t, 0.05, step * 16, 0.6, master, (r() - 0.5) * 14));

    const note = patterns[Math.floor(bar / 4) % 2][i % 16];
    if (note >= 0 && bar >= 1) tone("square", midi(spec.root + 12 + scale[note]), t, 0.07, 0.28, 0.01, leadFilter);
  }

  master.gain.setValueAtTime(0.55, spec.seconds - 2);
  master.gain.linearRampToValueAtTime(0.0001, spec.seconds - 0.1);
  return ctx.startRendering();
}

function toWav(buffer) {
  const data = buffer.getChannelData(0);
  const sr = buffer.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + data.length * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); out.setUint32(4, 36 + data.length * 2, true); w(8, "WAVE"); w(12, "fmt ");
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, sr, true); out.setUint32(28, sr * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  w(36, "data"); out.setUint32(40, data.length * 2, true);
  for (let i = 0; i < data.length; i++) {
    const v = Math.max(-1, Math.min(1, data[i]));
    out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Blob([out], { type: "audio/wav" });
}

function computePeaks(buffer, bars = 160) {
  const data = buffer.getChannelData(0);
  const size = Math.floor(data.length / bars);
  const peaks = new Float32Array(bars);
  let max = 0;
  for (let b = 0; b < bars; b++) {
    let sum = 0;
    const start = b * size;
    for (let i = 0; i < size; i += 16) sum += Math.abs(data[start + i]);
    peaks[b] = sum / (size / 16);
    if (peaks[b] > max) max = peaks[b];
  }
  for (let b = 0; b < bars; b++) peaks[b] = max ? peaks[b] / max : 0;
  return peaks;
}

async function prepare(track) {
  if (track.src || !track.demo) return;
  const buf = await renderDemo(track.demo);
  track.peaks = computePeaks(buf);
  track.src = URL.createObjectURL(toWav(buf));
}

async function analyzeFile(track) {
  if (track.peaks || !track.file) return;
  try {
    const ctx = new OfflineAudioContext(1, 1, 22050);
    const buf = await ctx.decodeAudioData(await track.file.arrayBuffer());
    track.peaks = computePeaks(buf);
    track.duration = buf.duration;
    if (current() === track) drawWave();
  } catch {}
}

function parseLrc(text) {
  const out = [];
  text.split(/\r?\n/).forEach(line => {
    const tags = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const body = line.replace(/\[[^\]]*\]/g, "").trim();
    tags.forEach(m => out.push({ t: +m[1] * 60 + +m[2], text: body || "♪" }));
  });
  return out.sort((a, b) => a.t - b.t);
}

async function addFiles(files) {
  const list = [...files];
  for (const f of list.filter(f => /\.plugin\.js$/i.test(f.name))) events.emit("plugin-file", f);
  for (const f of list.filter(f => /\.crystaltheme\.json$/i.test(f.name))) Crystal.customThemes?.importTheme(f);
  for (const f of list.filter(f => /\.(csv|txt|xml)$/i.test(f.name))) events.emit("playlist-file", f);
  const lrcs = new Map();
  for (const f of list.filter(f => /\.lrc$/i.test(f.name))) lrcs.set(f.name.replace(/\.lrc$/i, "").toLowerCase(), await f.text());
  let added = 0;
  list.filter(f => !/\.(js|json|csv|txt|xml)$/i.test(f.name) && (f.type.startsWith("audio/") || /\.(mp3|flac|ogg|opus|wav|m4a|aac)$/i.test(f.name))).forEach(f => {
    const base = f.name.replace(/\.[^.]+$/, "");
    const parts = base.split(/\s+-\s+/);
    const artist = parts.length > 1 ? parts[0].trim() : "Неизвестный артист";
    const title = (parts.length > 1 ? parts.slice(1).join(" - ") : base).trim();
    const lrc = lrcs.get(base.toLowerCase());
    const t = makeTrack({ title, artist, album: "С компьютера", file: f, src: URL.createObjectURL(f), source: "local", lyrics: lrc ? parseLrc(lrc) : [] });
    state.tracks.push(t);
    const probe = new Audio();
    probe.preload = "metadata";
    probe.src = t.src;
    probe.onloadedmetadata = () => { t.duration = probe.duration; probe.removeAttribute("src"); render(); };
    added++;
  });
  if (!added && lrcs.size && current()) {
    current().lyrics = parseLrc([...lrcs.values()][0]);
    state.lyricIndex = -1;
    renderPanel();
    renderFsLyrics();
    toast("Текст песни подключен");
  }
  if (added) {
    toast(`Добавлено треков: ${added}`);
    navigate("playlist", "local");
  }
}

const current = () => byId(state.queue[state.index]);

function tracksFor(id) {
  const custom = registry.playlists.get(id);
  if (custom) return custom.tracks();
  if (id === "liked") return state.tracks.filter(t => state.liked.has(trackKey(t)));
  if (id === "demo") return state.tracks.filter(t => t.source === "demo");
  if (id === "local") return state.tracks.filter(t => t.source === "local");
  return state.tracks;
}

const ICONS = {
  play: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.5-9.3C1.2 8.4 3.3 5 6.8 5c2 0 3.4 1.1 4.2 2.3h2C13.8 6.1 15.2 5 17.2 5c3.5 0 5.6 3.4 4.3 6.7C19.5 16.4 12 21 12 21z"/></svg>',
  heartLine: '<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.5-9.3C1.2 8.4 3.3 5 6.8 5c2 0 3.4 1.1 4.2 2.3h2C13.8 6.1 15.2 5 17.2 5c3.5 0 5.6 3.4 4.3 6.7C19.5 16.4 12 21 12 21zm0-2.4c2.3-1.6 6.3-4.6 7.6-7.6.8-2-.4-4-2.4-4-1.4 0-2.4.9-3 2.3h-4.4C9.2 7.9 8.2 7 6.8 7c-2 0-3.2 2-2.4 4 1.3 3 5.3 6 7.6 7.6z"/></svg>',
  note: '<svg viewBox="0 0 24 24"><path d="M9 3h12v12.5a3.5 3.5 0 1 1-2-3.2V7h-8v10.5A3.5 3.5 0 1 1 9 14.3z"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 5h7l2 2h9v12H3z"/></svg>',
  repeat: '<svg viewBox="0 0 24 24"><path d="M7 7h10V4l4 4-4 4V9H7v3H5V9a2 2 0 0 1 2-2zm10 10H7v3l-4-4 4-4v3h10v-3h2v3a2 2 0 0 1-2 2z"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M3 5h14v2H3zm0 6h14v2H3zm0 6h9v2H3zm16-4 4 3-4 3z"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24"><path d="M17 4l4 4-4 4V9h-2.6l-7 9H3v-2h3.4l7-9H17zM3 7h4.4l2 2.6-1.3 1.6L6.4 9H3zm12.4 8H17v-3l4 4-4 4v-3h-2.6l-2.1-2.7 1.3-1.6z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M9 3h6l1 2h4v2H4V5h4zM6 9h12l-1 12H7z"/></svg>'
};

function playlistCover(p, tracks) {
  if (p.art) return `url('${p.art.replace(/['"\\\s<>()]/g, c => "%" + c.charCodeAt(0).toString(16).padStart(2, "0"))}') center/cover`;
  const arts = tracks.filter(t => t.art).slice(0, 4);
  if (!p.icon && arts.length >= 4) return arts.map((t, i) => t.cover.css.split(" center/cover")[0] + ` ${["left top", "right top", "left bottom", "right bottom"][i]}/50% 50% no-repeat`).join(", ");
  if (!p.icon && arts.length) return arts[0].cover.css;
  return p.color;
}

function playlists() {
  const base = [
    { id: "liked", name: "Любимые треки", color: "linear-gradient(135deg, #ff4f7b, #7b2ff7)", icon: ICONS.heart, fixed: true },
    { id: "demo", name: "Демо микс", color: "linear-gradient(135deg, #3a3a3a, #8a8a8a)", icon: ICONS.note, fixed: true },
    { id: "local", name: "С компьютера", color: "linear-gradient(135deg, #2a6bd8, #0b2f6b)", icon: ICONS.folder, fixed: true }
  ];
  registry.playlists.forEach((p, id) => base.push({ ...p, id, icon: p.icon || null }));
  return base.map(p => {
    const tracks = tracksFor(p.id);
    return { ...p, n: tracks.length, coverCss: playlistCover(p, tracks), dur: tracks.reduce((a, t) => a + (t.duration || 0), 0) };
  });
}

const plCover = (p, cls = "") => `<span class="pl-cover ${cls}" style="background:${p.coverCss}">${p.icon && !p.art ? p.icon : ""}</span>`;

function shuffleArr(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function playList(list, i = 0) {
  if (!list.length) return;
  list.forEach(t => { if (!state.tracks.includes(t)) remote.set(t.id, t); });
  state.queue = list.map(t => t.id);
  if (state.shuffle) {
    const first = state.queue.splice(i, 1)[0];
    shuffleArr(state.queue).unshift(first);
    i = 0;
  }
  state.index = i;
  await load(true);
}

function dequeue(ids) {
  const drop = new Set(ids);
  const head = state.queue.slice(0, state.index + 1);
  state.queue = head.concat(state.queue.slice(state.index + 1).filter(id => !drop.has(id)));
  if (state.tab === "queue") renderPanel();
}

function enqueue(list) {
  list.forEach(t => { if (!state.tracks.includes(t)) remote.set(t.id, t); });
  state.queue.push(...list.map(t => t.id).filter(id => !state.queue.includes(id)));
  if (state.tab === "queue") renderPanel();
}

const queueInfo = () => ({ ids: [...state.queue], index: state.index });

let loadToken = 0;
async function load(autoplay) {
  const t = current();
  if (!t) return;
  const token = ++loadToken;
  state.lyricIndex = -1;
  applySavedLyrics(t);
  updateNowPlaying();
  if (!t.src && !t.engine) $("#npArtist").textContent = "Готовлю трек...";
  if ((t.preview || t.needsMatch) && registry.upgraders.length) {
    $("#npArtist").textContent = "Ищу полную версию...";
    for (const up of [...registry.upgraders].sort((a, b) => a.order - b.order)) {
      const found = await up.find(t).catch(() => null);
      if (token !== loadToken) return;
      if (found) {
        const wasPreview = t.preview || t.needsMatch;
        const oldArt = t.art;
        Object.assign(t, { preview: false, needsMatch: false }, found, { upgradedFrom: t.provider || t.source, provider: found.provider || up.id });
        if (t.art !== oldArt) t.cover = makeTrack({ ...t }).cover;
        if (t.remote) saveRemoteLibrary();
        events.emit("matched", t);
        if (wasPreview && !t.preview) toast(`Нашел полную версию: ${registry.search.get(t.provider)?.name || up.id}`);
        break;
      }
    }
  }
  if (t.needsMatch) {
    $("#npArtist").textContent = t.artist;
    toast(`Не нашел «${t.title}». Вставь ключи SoundCloud или YouTube в плагинах`);
    if (state.queue.length > 1) setTimeout(() => { if (token === loadToken) next(true); }, 1200);
    return;
  }
  await prepare(t);
  if (token !== loadToken) return;
  $("#npArtist").textContent = t.artist;
  const engine = t.engine ? engines.get(t.engine) : null;
  if (media.engine && media.engine !== engine) media.engine.stop();
  if (engine) {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    media.engine = engine;
    engine.volume = audio.volume;
    try { await engine.load(t); } catch (e) {
      console.error(e);
      toast("Не получилось загрузить трек из этого источника, включаю следующий");
      if (state.queue.length > 1) setTimeout(() => { if (token === loadToken) next(true); }, 1500);
      return;
    }
    if (token !== loadToken) return;
  } else {
    media.engine = null;
    if (/^https?:/.test(t.src)) audio.crossOrigin = "anonymous";
    else audio.removeAttribute("crossorigin");
    audio.src = t.src;
  }
  if (t.file) analyzeFile(t);
  drawWave();
  events.emit("trackchange", t);
  if (autoplay) await play();
  if (state.view === "home") refreshRows(); else render();
}

async function play() {
  if (!media.src) return playList(tracksFor("all"), 0);
  if (!media.engine) {
    const ctx = graph.ensure();
    if (ctx.state === "suspended") await ctx.resume();
  }
  let allow = true;
  events.emit("beforeplay", { prevent: () => { allow = false; } });
  if (!allow) return;
  try { await media.play(); } catch {}
}

let pauseHook = null;
function pause() {
  if (pauseHook && !media.engine) return pauseHook();
  media.pause();
}

const toggle = () => (media.paused ? play() : pause());

function next(auto) {
  if (!state.queue.length) return;
  if (auto && state.repeat === 2) { media.currentTime = 0; play(); return; }
  if (state.index < state.queue.length - 1) state.index++;
  else if (state.repeat === 1 || !auto) state.index = 0;
  else { media.pause(); return; }
  load(true);
}

function prev() {
  if (media.currentTime > 3) { media.currentTime = 0; return; }
  if (!state.queue.length) return;
  state.index = (state.index - 1 + state.queue.length) % state.queue.length;
  load(true);
}

function seek(sec) {
  if (!isFinite(media.duration) || !media.duration) return;
  media.currentTime = Math.max(0, Math.min(media.duration - 0.05, sec));
  if (media.engine) onSeeked();
}

function accentFor(t) {
  const light = state.theme === "light";
  return `hsl(${t.cover.hue} 85% ${light ? 48 : 68}%)`;
}

const isMono = () => !!THEMES.find(t => t.id === state.theme)?.mono;

function applyAccent() {
  const t = current();
  const root = document.documentElement.style;
  document.body.classList.toggle("mono", isMono());
  if (state.dynAccent && t && !isMono()) root.setProperty("--accent", accentFor(t));
  else root.setProperty("--accent", getComputedStyle(document.body).getPropertyValue("--accent-base").trim());
  events.emit("accent", getComputedStyle(document.documentElement).getPropertyValue("--accent").trim());
}

function updateNowPlaying() {
  const t = current();
  if (!t) return;
  $("#npTitle").textContent = t.title;
  $("#npArtist").textContent = t.artist;
  ["#npCover", "#fsCover", "#fsBg"].forEach(s => { $(s).style.background = t.cover.css; });
  $("#fsTitle").textContent = t.title;
  $("#fsArtist").textContent = t.artist;
  $("#likeBtn").classList.toggle("on", state.liked.has(trackKey(t)));
  $("#likeBtn").innerHTML = state.liked.has(trackKey(t)) ? ICONS.heart : ICONS.heartLine;
  $("#linkBtn").hidden = !t.link;
  document.title = `${t.title} · ${t.artist}`;
  applyAccent();
  renderPanel();
  renderFsLyrics();
  if ("mediaSession" in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album });
}

function setPlayIcon() {
  const path = media.paused ? '<path d="M7 4.5v15l13-7.5z"/>' : '<path d="M6 4h4v16H6zm8 0h4v16h-4z"/>';
  $("#playIcon").innerHTML = path;
  $$(".fs-play-ico").forEach(el => { el.innerHTML = path; });
}

function drawWave() {
  const c = $("#wave");
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(c.clientWidth * dpr);
  const h = Math.round(c.clientHeight * dpr);
  if (!w || !h) return;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext("2d");
  g.clearRect(0, 0, w, h);
  const t = current();
  const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
  const idle = getComputedStyle(document.body).getPropertyValue("--surface-2").trim();
  const dur = media.duration || t?.duration || 0;
  const p = dur ? media.currentTime / dur : 0;
  const bw = 2.5 * dpr;
  const gap = 2 * dpr;
  const count = Math.floor(w / (bw + gap));
  const r = bw / 2;
  for (let i = 0; i < count; i++) {
    const v = t?.peaks ? t.peaks[Math.floor((i / count) * t.peaks.length)] : 0.1;
    const bh = Math.max(3 * dpr, v * h * 0.92);
    g.fillStyle = i / count < p ? accent : idle;
    const x = i * (bw + gap);
    const y = (h - bh) / 2;
    if (g.roundRect) { g.beginPath(); g.roundRect(x, y, bw, bh, r); g.fill(); }
    else g.fillRect(x, y, bw, bh);
  }
  $("#fsProgress").style.width = p * 100 + "%";
}

let vizRaf = 0;
let vizLast = 0;
let vizData = null;
function vizLoop(ts) {
  vizRaf = 0;
  if (media.paused || media.engine || document.hidden || !state.viz || state.eco || !graph.analyser) { clearViz(); return; }
  vizRaf = requestAnimationFrame(vizLoop);
  const beat = Math.floor(ts / 33.4);
  if (beat === vizLast) return;
  vizLast = beat;
  const c = $("#viz");
  const g = c.getContext("2d");
  vizData ||= new Uint8Array(graph.analyser.frequencyBinCount);
  graph.analyser.getByteFrequencyData(vizData);
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
  const bars = 12;
  const bw = c.width / bars;
  for (let i = 0; i < bars; i++) {
    const bh = Math.max(2, (vizData[i + 1] / 255) * c.height);
    g.fillRect(i * bw + 1, (c.height - bh) / 2, bw - 2.5, bh);
  }
}
function clearViz() { const c = $("#viz"); c.getContext("2d").clearRect(0, 0, c.width, c.height); }
const startViz = () => { if (!vizRaf) vizRaf = requestAnimationFrame(vizLoop); };

function syncLyrics(force) {
  const t = current();
  if (!t || !t.lyrics.length || t.lyricsPlain) return;
  const time = media.currentTime + 0.15 + (t.lyricsOffset || 0);
  let idx = -1;
  for (let i = 0; i < t.lyrics.length; i++) if (t.lyrics[i].t <= time) idx = i;
  const boxes = [$("#panelBody .lyrics"), $("#fsLyrics")].filter(Boolean);
  if (idx >= 0) {
    const start = t.lyrics[idx].t;
    const end = t.lyrics[idx + 1]?.t ?? start + 4;
    const lp = Math.max(0, Math.min(100, ((time - start) / Math.max(0.3, end - start)) * 100));
    boxes.forEach(box => box.querySelectorAll("p.active").forEach(p => p.style.setProperty("--lp", lp.toFixed(1) + "%")));
  }
  if (idx === state.lyricIndex && !force) return;
  state.lyricIndex = idx;
  boxes.forEach(box => {
    const lines = $$("p", box);
    lines.forEach((p, i) => {
      p.classList.toggle("active", i === idx);
      p.classList.toggle("past", i < idx);
      if (i !== idx) p.style.removeProperty("--lp");
    });
    const el = lines[idx];
    if (el && box.offsetParent !== null) {
      const scroller = box.id === "fsLyrics" ? box : $("#panelBody");
      const sr = scroller.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      scroller.scrollTo({ top: scroller.scrollTop + er.top - sr.top - scroller.clientHeight / 2 + er.height / 2, behavior: state.eco ? "auto" : "smooth" });
    }
  });
}

function shiftLyrics(delta) {
  const t = current();
  if (!t) return;
  t.lyricsOffset = delta === 0 ? 0 : Math.round(((t.lyricsOffset || 0) + delta) * 10) / 10;
  const offs = store.get("lyricsOffsets", {});
  offs[trackKey(t)] = t.lyricsOffset;
  store.set("lyricsOffsets", offs);
  const b = $("#lyrOffset");
  if (b) b.textContent = offsetLabel(t);
  syncLyrics(true);
}

const offsetLabel = t => (t.lyricsOffset ? (t.lyricsOffset > 0 ? "+" : "") + t.lyricsOffset.toFixed(1) + "с" : "0.0с");

function pasteLyrics() {
  const t = current();
  if (!t) return;
  const modal = document.createElement("div");
  modal.className = "modal";
  modal.innerHTML = `<div class="modal-card glass" style="padding:22px;display:flex;flex-direction:column;gap:12px">
    <h2>Свой текст</h2><div class="hint">Вставь обычный текст или LRC с таймкодами вида [01:23.45]. Сохранится для этого трека</div>
    <textarea class="field" rows="12" style="resize:vertical;font:inherit">${esc(t.lyrics.map(l => l.text).join("\n"))}</textarea>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn ghost" data-x>Отмена</button><button class="btn" data-ok>Сохранить</button></div></div>`;
  document.body.appendChild(modal);
  const close = () => modal.remove();
  modal.addEventListener("click", e => {
    if (e.target === modal || e.target.closest("[data-x]")) close();
    if (e.target.closest("[data-ok]")) {
      const text = modal.querySelector("textarea").value;
      const synced = parseLrc(text);
      t.lyrics = synced.length ? synced : text.split(/\r?\n/).map(x => x.trim()).filter(Boolean).map(x => ({ t: 0, text: x }));
      t.lyricsPlain = !synced.length;
      t.lyricsSource = "твой текст";
      const own = store.get("ownLyrics", {});
      own[trackKey(t)] = text;
      store.set("ownLyrics", own);
      close();
      Crystal.ui.refreshLyrics();
      toast("Текст сохранен");
    }
  });
}

function applySavedLyrics(t) {
  const off = store.get("lyricsOffsets", {})[trackKey(t)];
  if (off) t.lyricsOffset = off;
  const own = store.get("ownLyrics", {})[trackKey(t)];
  if (own && !t.lyrics.length) {
    const synced = parseLrc(own);
    t.lyrics = synced.length ? synced : own.split(/\r?\n/).map(x => x.trim()).filter(Boolean).map(x => ({ t: 0, text: x }));
    t.lyricsPlain = !synced.length;
    t.lyricsSource = "твой текст";
  }
}

function lyricsLines(t) {
  return t.lyrics.map((l, i) => `<p data-t="${l.t}" class="${i === state.lyricIndex ? "active" : ""}">${esc(l.text)}</p>`).join("");
}

function renderFsLyrics() {
  const t = current();
  $("#fsLyrics").innerHTML = t && t.lyrics.length ? lyricsLines(t) : "";
  $("#fsLyrics").classList.toggle("plain", !!t?.lyricsPlain);
}

function coreTabs() {
  registry.tabs.set("lyrics", {
    title: "Текст",
    render(el) {
      const t = current();
      if (!t) { el.innerHTML = '<div class="empty">Включи трек, и здесь появится текст</div>'; return; }
      const bar = `<div class="lyr-bar">
        ${t.lyrics.length && !t.lyricsPlain ? `<button class="chip" data-lyr="-0.5" title="Текст раньше">−0.5с</button><span class="lyr-off" id="lyrOffset">${offsetLabel(t)}</span><button class="chip" data-lyr="0.5" title="Текст позже">+0.5с</button>` : ""}
        <span style="flex:1"></span>
        ${registry.lyricsFinder ? '<button class="chip" data-lyr="find" title="Искать текст заново">↻</button>' : ""}
        <button class="chip" data-lyr="paste" title="Вставить свой текст">✎</button></div>`;
      let body;
      if (t.lyricsStatus === "loading" && !t.lyrics.length) body = '<div class="empty">Ищу текст песни...</div>';
      else if (!t.lyrics.length) body = '<div class="empty"><b>Текст не нашелся</b><br>Нажми ✎ и вставь свой, или перетащи в окно .lrc файл</div>';
      else body = `<div class="lyrics ${t.lyricsPlain ? "plain" : ""}">${lyricsLines(t)}</div>${t.lyricsSource ? `<div class="lyr-src">Текст: ${esc(t.lyricsSource)}${t.lyricsPlain ? " · без синхронизации" : ""}</div>` : ""}`;
      el.innerHTML = bar + body;
    }
  });
  registry.tabs.set("queue", {
    title: "Очередь",
    render(el) {
      const now = current();
      const qItem = (t, i, isNow) => `<div class="q-item ${isNow ? "now" : ""}" data-qi="${i}"><div class="cover" style="background:${t.cover.css}"></div><div><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></div></div>`;
      const upcoming = state.queue.slice(state.index + 1).map(byId).filter(Boolean);
      el.innerHTML = (now ? `<div class="q-label">Сейчас играет</div>${qItem(now, state.index, true)}` : '<div class="empty">Очередь пуста</div>') +
        (upcoming.length ? '<div class="q-label" style="margin-top:20px">Далее</div>' + upcoming.map((t, i) => qItem(t, state.index + 1 + i, false)).join("") : "");
    }
  });
}

function renderPanel() {
  if (!registry.tabs.has(state.tab)) state.tab = "lyrics";
  $("#tabs").innerHTML = [...registry.tabs].map(([id, t]) => `<button class="tab ${id === state.tab ? "active" : ""}" data-tab="${id}">${esc(t.title)}</button>`).join("");
  const body = $("#panelBody");
  body.innerHTML = "";
  registry.tabs.get(state.tab).render(body);
}

const lists = {};

function badge(t) {
  const p = t.provider && registry.search.get(t.provider);
  if (!p) return "";
  return `<span class="src-badge" style="--b:${p.color || "var(--muted)"}">${esc(p.short || p.name)}${t.preview ? " · 30с" : ""}</span>`;
}

function rowPlay(t, i, playing) {
  const on = playing && !media.paused;
  const num = on ? '<span class="eq-ico"><i></i><i></i><i></i></span>' : i + 1;
  return `<button class="row-play" title="${on ? "Пауза" : "Слушать"}: ${esc(t.title)}"><span class="num">${num}</span>${on ? ICONS.pause : ICONS.play}</button>`;
}

function trackTable(list, key = "main") {
  lists[key] = list;
  if (!list.length) return '<div class="empty"><b>Здесь пока пусто</b><br>Перетащи аудиофайлы в окно или нажми «Добавить музыку»</div>';
  const cur = current();
  return `<table class="tracks" data-list="${key}"><thead><tr><th>#</th><th>Название</th><th>Альбом</th><th></th><th style="text-align:right">Время</th></tr></thead><tbody>` +
    list.map((t, i) => {
      const playing = cur && cur.id === t.id;
      return `<tr class="row ${playing ? "playing" : ""}" data-i="${i}"><td>${rowPlay(t, i, playing)}</td>
        <td><div class="t-main"><div class="cover" style="background:${t.cover.css}"></div><div><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></div></div></td>
        <td class="t-album">${badge(t)}${esc(t.album)}</td>
        <td class="like-cell"><button class="row-like ${state.liked.has(trackKey(t)) ? "on" : ""}" data-like-row="${i}" title="Нравится">${state.liked.has(trackKey(t)) ? ICONS.heart : ICONS.heartLine}</button></td><td>${fmt(t.duration)}</td></tr>`;
    }).join("") + "</tbody></table>";
}

const PLAY_SVG = '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>';
let currentList = [];

const coreViews = {
  home(view) {
    const hour = new Date().getHours();
    const hi = hour < 6 ? "Доброй ночи" : hour < 12 ? "Доброе утро" : hour < 18 ? "Добрый день" : "Добрый вечер";
    const albums = [...new Map(state.tracks.map(t => [t.album, t])).values()];
    const pick = current() || state.tracks[hash(new Date().toDateString()) % state.tracks.length];
    currentList = tracksFor("all");
    view.innerHTML = `<h1>${hi}</h1><div class="sub">Подборка на сегодня собрана из твоей медиатеки</div>
      <div class="hero"><div class="hero-bg" style="background:${pick.cover.css}"></div>
        <div class="cover" style="background:${pick.cover.css}"></div>
        <div><small>${current() ? "Сейчас играет" : "Трек дня"}</small><h2>${esc(pick.title)}</h2><p>${esc(pick.artist)} · ${esc(pick.album)}</p>
        <button class="btn" data-play-id="${pick.id}">${PLAY_SVG}Слушать</button> <button class="btn ghost" data-view-go="plugins">Плагины</button></div></div>
      <div id="homeExtra"></div>
      <h3>Твои плейлисты</h3>
      <div class="quick" style="margin-top:0">${playlists().map(p => `<button class="quick-item" data-pl="${p.id}">${plCover(p)}${esc(p.name)}</button>`).join("")}</div>
      <h3>Альбомы для тебя</h3>
      <div class="cards">${albums.map(a => `<button class="card" data-album="${esc(a.album)}"><div class="cover" style="background:${a.cover.css}"></div><b>${esc(a.album)}</b><span>${esc(a.artist)}</span><span class="fab">${PLAY_SVG}</span></button>`).join("")}</div>
      <h3>Все треки</h3>${trackTable(currentList)}`;
  },
  search(view) {
    const q = state.query.trim().toLowerCase();
    currentList = q ? state.tracks.filter(t => (t.title + " " + t.artist + " " + t.album).toLowerCase().includes(q)) : [];
    const sources = [...registry.search.values()];
    view.innerHTML = `<h1>Поиск</h1><div class="sub">${q ? `Ищу «${esc(state.query)}»` : sources.length ? "Впиши артиста или песню и выбери, где искать" : "Включи плагины поиска, чтобы искать треки в интернете"}</div>
      ${currentList.length ? `<h3>В медиатеке</h3>${trackTable(currentList, "local")}` : ""}
      <div id="onlineResults"></div>`;
    renderOnline();
  },
  library(view) {
    currentList = tracksFor("all");
    view.innerHTML = `<h1>Медиатека</h1><div class="sub">${currentList.length} треков</div>${trackTable(currentList)}`;
  },
  playlist(view) {
    const p = playlists().find(x => x.id === state.param) || playlists()[0];
    currentList = tracksFor(p.id);
    const mins = Math.round(p.dur / 60);
    const pr = registry.playlists.get(p.id);
    view.innerHTML = `<div class="pl-hero"><div class="hero-bg" style="background:${p.coverCss}"></div>${plCover(p, "big")}
      <div><small>${esc(p.source ? "Плейлист · из " + p.source : "Плейлист")}</small><h2 class="${p.name.length > 32 ? "long" : ""}">${esc(p.name)}</h2>
      <p>${p.n} ${p.n % 10 === 1 && p.n % 100 !== 11 ? "трек" : [2, 3, 4].includes(p.n % 10) && ![12, 13, 14].includes(p.n % 100) ? "трека" : "треков"}${mins ? ` · ${mins >= 60 ? Math.floor(mins / 60) + " ч " + (mins % 60) + " мин" : mins + " мин"}` : ""}</p>
      <div class="pl-actions">${p.n ? `<button class="btn" data-play-list="1">${PLAY_SVG}Слушать</button><button class="btn ghost" data-play-shuffle>${ICONS.shuffle}Перемешать</button>` : ""}${pr?.onDelete ? `<button class="icon" data-pl-delete="${esc(p.id)}" title="Удалить плейлист">${ICONS.trash}</button>` : ""}</div></div></div>
      ${trackTable(currentList)}`;
  },
  album(view) {
    currentList = state.tracks.filter(t => t.album === state.param);
    const a = currentList[0];
    view.innerHTML = `<div class="hero"><div class="hero-bg" style="background:${a.cover.css}"></div><div class="cover" style="background:${a.cover.css}"></div>
      <div><small>Альбом</small><h2>${esc(a.album)}</h2><p>${esc(a.artist)} · ${currentList.length} трек.</p><button class="btn" data-play-list="1">${PLAY_SVG}Слушать</button></div></div>
      <h3>Треки</h3>${trackTable(currentList)}`;
  },
  plugins(view) {
    Crystal.ui.pluginsView(view);
  },
  themes(view) {
    view.innerHTML = `<h1>Оформление</h1><div class="sub">Темы применяются мгновенно и сохраняются</div>
      <div class="theme-grid">${THEMES.filter(t => !t.custom).map(t => `<button class="theme-card ${t.id === state.theme ? "active" : ""}" data-theme="${t.id}" style="background:${t.c[1]};color:${t.id === "light" ? "#111" : "#fff"}">
        <div class="mock" style="background:${t.c[0]}"><i style="background:${t.c[1]}"></i><i style="background:linear-gradient(135deg, ${t.c[2]}, ${t.c[3]})"></i></div><b>${t.name}</b><small>${t.note}</small></button>`).join("")}</div>
      <div id="customThemes"></div>
      <h3>Настройки</h3>
      <div class="settings-list">
        ${settingRow("dynAccent", "Акцент из обложки", "Цвет интерфейса подстраивается под трек. В черно-белых темах не действует")}
        ${settingRow("viz", "Визуализатор", "Маленький спектр рядом с громкостью")}
        ${settingRow("eco", "Эко-режим", "Выключает анимации, размытие и визуализатор. Для слабых ПК")}
      </div>`;
    events.emit("themes-view", $("#customThemes"));
  }
};

const ALIASES = {
  "фараон": "PHARAOH", "кизару": "kizaru", "мияги": "Miyagi", "моргенштерн": "MORGENSHTERN", "макан": "MACAN",
  "биг бейби тейп": "Big Baby Tape", "оксимирон": "Oxxxymiron", "оксксимирон": "Oxxxymiron", "джони": "JONY",
  "ог буда": "OG Buda", "майот": "MAYOT", "буда": "OG Buda", "инстасамка": "INSTASAMKA", "бульвар депо": "Boulevard Depo",
  "тревис скотт": "Travis Scott", "травис скотт": "Travis Scott", "трэвис скотт": "Travis Scott", "дрейк": "Drake", "эминем": "Eminem", "канье вест": "Kanye West",
  "кендрик ламар": "Kendrick Lamar", "плейбой карти": "Playboi Carti", "лил пип": "Lil Peep", "лил памп": "Lil Pump",
  "викенд": "The Weeknd", "уикнд": "The Weeknd", "билли айлиш": "Billie Eilish", "дуа липа": "Dua Lipa", "рианна": "Rihanna",
  "скриллекс": "Skrillex", "рамштайн": "Rammstein", "металлика": "Metallica", "нирвана": "Nirvana", "линкин парк": "Linkin Park"
};
const aliasOf = q => {
  const text = ` ${q.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  const name = Object.keys(ALIASES).sort((a, b) => b.length - a.length).find(k => text.includes(` ${k} `));
  if (!name) return null;
  const rest = text.replace(` ${name} `, " ").trim();
  return { artist: ALIASES[name], full: `${ALIASES[name]} ${rest}`.trim() };
};

const online = { q: "", results: new Map(), filter: store.get("searchSource", "all"), timer: 0, token: 0 };
const searchMemo = new Map();

function searchIn(id, q, onPart) {
  const provider = registry.search.get(id);
  if (!provider || provider.locked?.()) return Promise.resolve([]);
  const key = id + "|" + q.trim().toLowerCase();
  const known = searchMemo.get(key);
  if (known && Date.now() - known.at < 10 * 60 * 1000) return known.job;
  if (searchMemo.size > 120) searchMemo.delete(searchMemo.keys().next().value);
  const job = Promise.resolve().then(() => provider.search(q, onPart));
  searchMemo.set(key, { at: Date.now(), job });
  job.catch(() => searchMemo.delete(key));
  return job;
}

const activeSource = () => registry.search.has(online.filter) ? online.filter : "all";

function searchSources() {
  const { q, token } = online;
  const picked = activeSource();
  registry.search.forEach((p, id) => {
    if (online.results.has(id) || p.locked?.() || (picked !== "all" && picked !== id)) return;
    online.results.set(id, { status: "loading", items: [] });
    const ready = items => items.map(t => makeTrack({ ...t, provider: id }));
    const settle = result => {
      if (token !== online.token) return;
      online.results.set(id, result);
      renderOnline();
    };
    new Promise(r => setTimeout(r, picked === "all" ? p.pause || 0 : 0))
      .then(() => token === online.token ? searchIn(id, q, items => settle({ status: "loading", items: ready(items) })) : [])
      .then(items => settle({ status: "ok", items: ready(items) }))
      .catch(e => settle({ status: "error", items: [], error: e?.message || "Ошибка" }));
  });
}

function pickSource(id) {
  online.filter = id;
  store.set("searchSource", id);
  if (online.q) searchSources();
  renderOnline();
  $("#search").focus({ preventScroll: true });
}

function searchAgain() {
  online.results = new Map();
  online.token++;
  if (online.q) searchSources();
  renderOnline();
}

function renderSources() {
  const box = $("#sources");
  const picked = activeSource();
  const list = [["all", { name: "Везде", icon: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.9 6h-2.8a15 15 0 0 0-1.3-3.3A8 8 0 0 1 18.9 8zM12 4.1c.8 1.1 1.5 2.4 1.9 3.9h-3.8c.4-1.5 1.1-2.8 1.9-3.9zM4.3 14a8 8 0 0 1 0-4h3.3a17 17 0 0 0 0 4zm.8 2h2.8a15 15 0 0 0 1.3 3.3A8 8 0 0 1 5.1 16zm2.8-8H5.1a8 8 0 0 1 4.1-3.3A15 15 0 0 0 7.9 8zM12 19.9c-.8-1.1-1.5-2.4-1.9-3.9h3.8a12 12 0 0 1-1.9 3.9zM14.3 14H9.7a15 15 0 0 1 0-4h4.6a15 15 0 0 1 0 4zm.5 5.3a15 15 0 0 0 1.3-3.3h2.8a8 8 0 0 1-4.1 3.3zm1.6-5.3a17 17 0 0 0 0-4h3.3a8 8 0 0 1 0 4z"/></svg>' }],
    ...[...registry.search].sort((a, b) => (a[1].priority || 0) - (b[1].priority || 0))];
  const shape = list.map(([id]) => id).join();
  if (box.dataset.shape !== shape) {
    box.dataset.shape = shape;
    box.innerHTML = '<i class="src-pill"></i>' + list.map(([id, p]) => `<button class="src-tab" data-online-filter="${esc(id)}" aria-pressed="false">${p.icon || ""}<span>${esc(p.short || p.name)}</span><em></em></button>`).join("");
  }
  list.forEach(([id, p]) => {
    const tab = box.querySelector(`[data-online-filter="${CSS.escape(id)}"]`);
    const r = online.q ? online.results.get(id) : null;
    const locked = !!p.locked?.();
    tab.classList.toggle("active", id === picked);
    tab.classList.toggle("loading", r?.status === "loading");
    tab.classList.toggle("locked", locked);
    tab.setAttribute("aria-pressed", id === picked);
    tab.title = locked ? `${p.name}: нужен бесплатный ключ` : id === "all" ? "Искать на всех площадках" : `Искать только в ${p.name}`;
    tab.querySelector("em").textContent = locked ? "ключ" : r?.items.length || r?.status === "ok" ? r.items.length : r?.status === "error" ? "!" : "";
  });
  const on = box.querySelector(".src-tab.active");
  const pill = box.querySelector(".src-pill");
  if (on.offsetWidth) {
    pill.style.width = on.offsetWidth + "px";
    pill.style.transform = `translateX(${on.offsetLeft}px)`;
    if (on.offsetLeft < box.scrollLeft || on.offsetLeft + on.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollTo({ left: on.offsetLeft - 60, behavior: "smooth" });
  }
}

function runOnlineSearch(q) {
  clearTimeout(online.timer);
  q = q.trim();
  if (q === online.q) return;
  online.timer = setTimeout(() => {
    online.q = q;
    online.results = new Map();
    online.token++;
    if (q) searchSources();
    renderOnline();
  }, 450);
}

function mergeResults() {
  const picked = activeSource();
  const strip = s => s.toLowerCase().replace(/ё/g, "е").replace(/(?<=\p{L})!(?=\p{L})/gu, "i").replace(/\$/g, "s").replace(/\s*[([](official|music|lyric|audio|video|hd|4k|клип)[^)\]]*[)\]]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  if (picked !== "all") return online.results.get(picked)?.items || [];
  const words = [...new Set(strip(aliasOf(online.q)?.full || online.q).split(" ").filter(Boolean))];
  const scored = [...online.results].flatMap(([id, r]) => {
    const p = registry.search.get(id);
    return r.items.map((t, i) => {
      const text = ` ${strip(t.artist)} ${strip(t.title)} `;
      const hit = words.filter(w => text.includes(" " + w)).length / (words.length || 1);
      const rest = strip(t.title).replace(strip(t.artist) + " ", "").split(" ").filter(w => !words.includes(w)).length;
      const own = ` ${words.join(" ")} `.includes(` ${strip(t.artist)} `) ? 2 : 0;
      return { t, key: strip(t.artist) + "|" + strip(t.title), score: hit * 4 + own + (p?.trust || 0) + (t.preview ? 0 : 1) - (t.loose ? 1.5 : 0) - Math.min(rest, 5) * 0.25 - i * 0.05 };
    });
  });
  const best = new Map();
  scored.forEach(x => {
    const old = best.get(x.key);
    if (!old) { best.set(x.key, x); return; }
    const lead = old.t.preview && !x.t.preview ? x : !old.t.preview && x.t.preview ? old : x.score > old.score ? x : old;
    best.set(x.key, { ...lead, score: Math.max(old.score, x.score) });
  });
  return [...best.values()].sort((a, b) => b.score - a.score).map(x => x.t);
}

function renderOnline() {
  renderSources();
  const box = $("#onlineResults");
  if (!box) return;
  const picked = activeSource();
  const provider = registry.search.get(picked);
  if (provider?.locked?.()) {
    if (box.querySelector(".src-setup")) return;
    box.innerHTML = `<div class="src-setup"><b>${esc(provider.name)} без ключа не дает искать</b><div></div></div>`;
    provider.setup?.(box.querySelector(".src-setup div"));
    return;
  }
  if (!online.q || !registry.search.size) { box.innerHTML = ""; return; }
  const wanted = [...online.results].filter(([id]) => picked === "all" || picked === id);
  const errors = wanted.filter(([, r]) => r.status === "error").map(([id, r]) => `${esc(registry.search.get(id)?.name)}: ${esc(r.error)}`);
  const loading = wanted.some(([, r]) => r.status === "loading");
  const items = mergeResults();
  const empty = provider?.empty || "Ничего не нашлось";
  box.innerHTML = `<h3>${provider ? esc(provider.name) : "На всех площадках"}</h3>
    ${errors.length ? `<div class="sub" style="font-size:13px">${errors.join("<br>")}</div>` : ""}
    ${items.length ? trackTable(items, "online") : loading ? '<div class="empty">Ищу...</div>' : `<div class="empty">${esc(empty)}</div>`}`;
}

function settingRow(key, title, hint) {
  return `<label class="row-set"><span><b>${title}</b><small>${hint}</small></span><span class="switch"><input type="checkbox" data-setting="${key}" ${state[key] ? "checked" : ""}><i></i></span></label>`;
}

function render() {
  const view = $("#view");
  document.body.classList.toggle("searching", state.view === "search");
  $$(".nav-item[data-view]").forEach(b => b.classList.toggle("active", b.dataset.view === state.view));
  $$(".nav-item[data-page]").forEach(b => b.classList.toggle("active", state.view === "page" && b.dataset.page === state.param));
  $("#playlists").innerHTML = playlists().map(p => `<button class="pl-item ${state.view === "playlist" && state.param === p.id ? "active" : ""}" data-pl="${p.id}">${plCover(p)}<span>${esc(p.name)}<small>${p.source ? esc(p.source) + " · " : "Плейлист · "}${p.n}</small></span></button>`).join("");
  const pages = [...registry.pages].filter(([, p]) => !p.hidden);
  $("#pluginPagesTitle").hidden = !pages.length;
  $("#pluginPages").innerHTML = pages.map(([id, p]) => `<button class="nav-item ${state.view === "page" && state.param === id ? "active" : ""}" data-page="${id}">${p.icon || ""}<span>${esc(p.title)}</span></button>`).join("");
  if (state.view === "page") {
    const page = registry.pages.get(state.param);
    if (page) { view.innerHTML = ""; page.render(view); }
    else { state.view = "home"; coreViews.home(view); }
  } else (coreViews[state.view] || coreViews.home)(view);
  if (state.view === "home" && $("#homeExtra")) events.emit("home", $("#homeExtra"));
  renderPanel();
  events.emit("render", state.view);
}

function navigate(viewName, param = null) {
  const same = state.view === viewName && state.param === param;
  state.view = viewName;
  state.param = param;
  if (same || state.eco || !document.startViewTransition) { render(); return; }
  document.startViewTransition(() => { render(); $("#view").scrollTop = 0; }).ready.catch(() => {});
}

function toast(text, icon = "") {
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `${icon}<span>${esc(text)}</span>`;
  $("#toasts").appendChild(el);
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 300); }, 2600);
}

let openPop = null;
function popover(anchor, items, title) {
  closePopover();
  const el = document.createElement("div");
  el.className = "popover glass";
  el.innerHTML = (title ? `<div class="pop-title">${esc(title)}</div>` : "") + items.map((it, i) => `<button data-i="${i}" class="${it.active ? "active" : ""}"><span>${esc(it.label)}</span><span style="color:var(--muted)">${esc(it.hint || "")}</span></button>`).join("");
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  const pr = el.getBoundingClientRect();
  el.style.left = Math.min(window.innerWidth - pr.width - 12, Math.max(12, r.left + r.width / 2 - pr.width / 2)) + "px";
  el.style.top = Math.max(12, r.top - pr.height - 10) + "px";
  el.addEventListener("click", e => {
    const b = e.target.closest("button[data-i]");
    if (!b) return;
    items[+b.dataset.i].run();
    closePopover();
  });
  setTimeout(() => { openPop = el; });
  return el;
}
function closePopover() { openPop?.remove(); openPop = null; }

function confirmInline(btn) {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = "1";
  btn.classList.add("armed");
  toast("Нажми еще раз, чтобы удалить");
  setTimeout(() => { delete btn.dataset.armed; btn.classList.remove("armed"); }, 3000);
  return false;
}

function setTheme(id) {
  state.theme = id;
  document.body.dataset.theme = id;
  store.set("theme", id);
  applyAccent();
  events.emit("theme", id);
  drawWave();
  if (state.view === "themes") render();
}

function setSetting(key, value) {
  state[key] = value;
  store.set(key, value);
  if (key === "eco") document.body.classList.toggle("eco", value);
  if (key === "dynAccent") { applyAccent(); drawWave(); }
  startViz();
  events.emit("setting", { key, value });
}

function setVolumeUi() {
  const v = $("#volume");
  v.value = media.volume;
  v.style.setProperty("--p", media.volume * 100 + "%");
}

function toggleLike(track) {
  const t = track || current();
  if (!t) return;
  const k = trackKey(t);
  state.liked.has(k) ? state.liked.delete(k) : state.liked.add(k);
  store.set("liked", [...state.liked]);
  if (state.liked.has(k) && !state.tracks.includes(t)) {
    t.remote = true;
    state.tracks.push(t);
    remote.delete(t.id);
    toast("Добавлено в медиатеку");
  }
  if (t.remote) saveRemoteLibrary();
  const b = $("#likeBtn");
  const isOn = !!current() && state.liked.has(trackKey(current()));
  b.classList.toggle("on", isOn);
  b.innerHTML = isOn ? ICONS.heart : ICONS.heartLine;
  b.classList.remove("pop");
  void b.offsetWidth;
  b.classList.add("pop");
  events.emit("like", { track: t, liked: state.liked.has(k) });
  render();
}

function morph(from, to, change) {
  if (state.eco || !document.startViewTransition) { change(); return; }
  $(from).style.viewTransitionName = "np-cover";
  const vt = document.startViewTransition(() => {
    $(from).style.viewTransitionName = "";
    change();
    $(to).style.viewTransitionName = "np-cover";
  });
  vt.finished.finally(() => { $(to).style.viewTransitionName = ""; });
}

function openFullscreen() {
  if ($("#fullscreen").classList.contains("open")) return;
  morph("#npCover", "#fsCover", () => { renderFsLyrics(); $("#fullscreen").classList.add("open"); state.lyricIndex = -1; syncLyrics(true); });
}

function closeFullscreen() {
  if (!$("#fullscreen").classList.contains("open")) return;
  morph("#fsCover", "#npCover", () => $("#fullscreen").classList.remove("open"));
}

function updateStats() {
  const m = performance.memory;
  const n = state.tracks.length;
  $("#stats").innerHTML = m ? `<b>●</b> ${(m.usedJSHeapSize / 1048576).toFixed(1)} МБ · ${n} треков` : `${n} треков`;
}

function refreshRows() {
  const cur = current();
  $$("table.tracks[data-list]").forEach(table => {
    const list = lists[table.dataset.list] || [];
    $$("tr.row", table).forEach(row => {
      const t = list[+row.dataset.i];
      const on = !!cur && !!t && t.id === cur.id;
      row.classList.toggle("playing", on);
      row.firstElementChild.innerHTML = t ? rowPlay(t, +row.dataset.i, on) : "";
    });
  });
  renderPanel();
  syncLyrics(true);
}

function onSeeked() { drawWave(); syncLyrics(true); }

const mediaHandlers = {
  timeupdate() { $("#curTime").textContent = fmt(media.currentTime); drawWave(); syncLyrics(); events.emit("time", media.currentTime); },
  seeked: onSeeked,
  loadedmetadata() {
    $("#durTime").textContent = fmt(media.duration);
    const t = current();
    if (t && (!t.duration || t.preview)) { t.duration = media.duration; render(); }
  },
  play() { setPlayIcon(); startViz(); refreshRows(); events.emit("play"); },
  pause() { setPlayIcon(); refreshRows(); events.emit("pause"); },
  ended() { events.emit("ended", current()); next(true); },
  error() {
    const t = current();
    if (!t) return;
    if (!media.engine && audio.crossOrigin && !graph.ctx && /^https?:/.test(t.src || "") && !t.corsRetry) {
      t.corsRetry = true;
      audio.removeAttribute("crossorigin");
      audio.src = t.src;
      play();
      return;
    }
    toast(`Не получилось включить «${t.title}», включаю следующий`);
    const token = loadToken;
    if (state.queue.length > 1) setTimeout(() => { if (token === loadToken) next(true); }, 1500);
  }
};

function dispatchMedia(engine, name) {
  if (media.engine === engine) mediaHandlers[name]?.();
}

function bindCore() {
  document.addEventListener("click", e => {
    if (openPop && !openPop.contains(e.target)) closePopover();
    const t = e.target;
    const nav = t.closest("[data-view]");
    if (nav) { navigate(nav.dataset.view); if (nav.dataset.view === "search") $("#search").focus(); return; }
    const go = t.closest("[data-view-go]");
    if (go) { navigate(go.dataset.viewGo); return; }
    const pg = t.closest("[data-page]");
    if (pg) { navigate("page", pg.dataset.page); return; }
    const pl = t.closest("[data-pl]");
    if (pl) { navigate("playlist", pl.dataset.pl); return; }
    const pid = t.closest("[data-play-id]");
    if (pid) { const tr = state.tracks.find(x => x.id === pid.dataset.playId); if (current() === tr) toggle(); else playList([tr], 0); return; }
    if (t.closest("[data-play-list]")) { playList(currentList, 0); return; }
    if (t.closest("[data-play-shuffle]")) { if (!state.shuffle) $("#shuffleBtn").click(); playList(currentList, Math.floor(Math.random() * currentList.length)); return; }
    const pd = t.closest("[data-pl-delete]");
    if (pd) { const pr = registry.playlists.get(pd.dataset.plDelete); if (pr?.onDelete && confirmInline(pd)) { pr.onDelete(); navigate("home"); } return; }
    const lr = t.closest("[data-like-row]");
    if (lr) {
      const list = lists[lr.closest("table").dataset.list] || currentList;
      const tr = list[+lr.dataset.likeRow];
      if (tr) { toggleLike(tr); }
      return;
    }
    const album = t.closest("[data-album]");
    if (album) {
      if (t.closest(".fab")) { playList(state.tracks.filter(x => x.album === album.dataset.album), 0); return; }
      navigate("album", album.dataset.album); return;
    }
    const of = t.closest("[data-online-filter]");
    if (of) { pickSource(of.dataset.onlineFilter); return; }
    const row = t.closest("tr.row");
    if (row) {
      const list = lists[row.closest("table").dataset.list] || currentList;
      const tr = list[+row.dataset.i];
      if (current()?.id === tr.id) toggle(); else playList(list, +row.dataset.i);
      return;
    }
    const q = t.closest("[data-qi]");
    if (q) { state.index = +q.dataset.qi; load(true); return; }
    const ly = t.closest("[data-lyr]");
    if (ly) {
      const v = ly.dataset.lyr;
      if (v === "paste") pasteLyrics();
      else if (v === "find") registry.lyricsFinder?.(current(), true);
      else shiftLyrics(+v);
      return;
    }
    const lp = t.closest(".lyrics p[data-t]");
    if (lp) { if (current()?.lyricsPlain) return; seek(+lp.dataset.t); if (media.paused) play(); return; }
    const tab = t.closest(".tab");
    if (tab) { state.tab = tab.dataset.tab; renderPanel(); syncLyrics(true); return; }
    const th = t.closest(".theme-card[data-theme], .theme-hit[data-theme]");
    if (th) { setTheme(th.dataset.theme); return; }
    const act = t.closest("[data-act]");
    if (act) { ({ prev, next: () => next(false), toggle })[act.dataset.act](); }
  });

  document.addEventListener("change", e => {
    const s = e.target.closest("[data-setting]");
    if (s) setSetting(s.dataset.setting, s.checked);
  });

  $("#playBtn").onclick = toggle;
  $("#nextBtn").onclick = () => next(false);
  $("#prevBtn").onclick = prev;
  $("#shuffleBtn").onclick = () => {
    state.shuffle = !state.shuffle;
    $("#shuffleBtn").classList.toggle("on", state.shuffle);
    if (state.shuffle && state.queue.length) {
      const cur = state.queue.splice(state.index, 1)[0];
      shuffleArr(state.queue).unshift(cur);
      state.index = 0;
      renderPanel();
    }
    toast(state.shuffle ? "Перемешивание включено" : "Перемешивание выключено");
  };
  const repeatUi = () => {
    const b = $("#repeatBtn");
    b.classList.toggle("on", state.repeat > 0);
    b.title = ["Повтор выключен", "Повтор очереди", "Повтор трека"][state.repeat];
    b.dataset.one = state.repeat === 2 ? "1" : "";
  };
  $("#repeatBtn").insertAdjacentHTML("beforeend", '<b class="one">1</b>');
  $("#repeatBtn").onclick = () => { state.repeat = (state.repeat + 1) % 3; store.set("repeat", state.repeat); repeatUi(); toast($("#repeatBtn").title); };
  repeatUi();
  $("#likeBtn").onclick = () => toggleLike();
  $("#linkBtn").onclick = () => { const t = current(); if (t?.link) window.open(t.link, "_blank", "noopener"); };

  $("#volume").oninput = e => { media.volume = +e.target.value; setVolumeUi(); store.set("volume", media.volume); };
  $("#volume").addEventListener("wheel", e => { e.preventDefault(); media.volume = Math.max(0, Math.min(1, media.volume - Math.sign(e.deltaY) * 0.05)); setVolumeUi(); store.set("volume", media.volume); }, { passive: false });

  const wave = $("#waveWrap");
  const seekTo = e => {
    const r = wave.getBoundingClientRect();
    seek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (media.duration || 0));
  };
  let dragging = false;
  wave.onpointerdown = e => {
    if (e.button !== 0) return;
    let allow = true;
    events.emit("wavepointer", { event: e, prevent: () => { allow = false; } });
    if (!allow) return;
    dragging = true;
    wave.setPointerCapture(e.pointerId);
    seekTo(e);
  };
  wave.onpointermove = e => { if (dragging) seekTo(e); };
  wave.onpointerup = () => { dragging = false; };

  Object.entries(mediaHandlers).forEach(([name, fn]) => audio.addEventListener(name, () => { if (!media.engine) fn(); }));
  audio.addEventListener("error", () => {
    if (media.engine || !audio.getAttribute("src")) return;
    if (audio.crossOrigin && !graph.ctx) {
      const src = audio.src;
      audio.removeAttribute("crossorigin");
      audio.src = src;
      play();
      return;
    }
    toast("Этот трек не загрузился, пробую следующий");
    setTimeout(() => next(true), 800);
  });

  $("#addMusic").onclick = () => $("#fileInput").click();
  $("#fileInput").onchange = e => { addFiles(e.target.files); e.target.value = ""; };

  let dragDepth = 0;
  window.addEventListener("dragenter", e => { e.preventDefault(); dragDepth++; $("#drop").classList.add("show"); });
  window.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; $("#drop").classList.remove("show"); } });
  window.addEventListener("dragover", e => e.preventDefault());
  window.addEventListener("drop", e => { e.preventDefault(); dragDepth = 0; $("#drop").classList.remove("show"); addFiles(e.dataTransfer.files); });

  $("#search").oninput = e => {
    state.query = e.target.value;
    if (state.view !== "search") navigate("search"); else coreViews.search($("#view"));
    runOnlineSearch(state.query);
  };
  $("#search").onfocus = () => { if (state.view !== "search") navigate("search"); };
  $("#sources").onmousedown = e => e.preventDefault();
  addEventListener("resize", () => { if (state.view === "search") renderSources(); });
  $("#search").onkeydown = e => { if (e.key === "Enter") { searchMemo.clear(); online.q = null; runOnlineSearch(state.query); } };

  $("#fullBtn").onclick = openFullscreen;
  $("#npCover").onclick = openFullscreen;
  $("#fsClose").onclick = closeFullscreen;

  document.addEventListener("keydown", e => {
    if (e.defaultPrevented) return;
    const typing = (e.target.tagName === "INPUT" && e.target.type !== "range" && e.target.type !== "checkbox") || e.target.tagName === "TEXTAREA";
    if (typing) { if (e.code === "Escape") e.target.blur(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === "Space") { e.preventDefault(); toggle(); }
    else if (e.code === "ArrowRight") e.shiftKey ? next(false) : seek(media.currentTime + 5);
    else if (e.code === "ArrowLeft") e.shiftKey ? prev() : seek(media.currentTime - 5);
    else if (e.code === "ArrowUp") { e.preventDefault(); media.volume = Math.min(1, media.volume + 0.05); setVolumeUi(); }
    else if (e.code === "ArrowDown") { e.preventDefault(); media.volume = Math.max(0, media.volume - 0.05); setVolumeUi(); }
    else if (e.code === "KeyF") openFullscreen();
    else if (e.code === "KeyL") toggleLike();
    else if (e.code === "Escape") { closeFullscreen(); closePopover(); }
  });

  document.addEventListener("visibilitychange", () => { if (!document.hidden) { drawWave(); startViz(); } });
  let rt = 0;
  window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(drawWave, 120); });

  if ("mediaSession" in navigator) {
    navigator.mediaSession.setActionHandler("play", play);
    navigator.mediaSession.setActionHandler("pause", pause);
    navigator.mediaSession.setActionHandler("nexttrack", () => next(false));
    navigator.mediaSession.setActionHandler("previoustrack", prev);
  }
}

function addCommand(cmd) { registry.commands.add(cmd); return () => registry.commands.delete(cmd); }

function coreCommands() {
  [
    { title: "Играть или пауза", hint: "Пробел", run: toggle },
    { title: "Следующий трек", hint: "Shift →", run: () => next(false) },
    { title: "Предыдущий трек", hint: "Shift ←", run: prev },
    { title: "Мне нравится", hint: "L", run: toggleLike },
    { title: "Полноэкранный режим", hint: "F", run: openFullscreen },
    { title: "Перемешать очередь", run: () => $("#shuffleBtn").click() },
    { title: "Открыть плагины", run: () => navigate("plugins") },
    { title: "Открыть оформление", run: () => navigate("themes") },
    { title: "Добавить музыку с компьютера", run: () => $("#fileInput").click() },
    { title: "Эко-режим вкл/выкл", run: () => { setSetting("eco", !state.eco); toast(state.eco ? "Эко-режим включен" : "Эко-режим выключен"); } },
    ...THEMES.map(t => ({ title: `Тема: ${t.name}`, hint: t.note, run: () => setTheme(t.id) }))
  ].forEach(addCommand);
}

window.Crystal = {
  version: "0.7.1",
  state, audio: media, audioElement: audio, graph, events, registry, store,
  engines: {
    register(name, engine) { engines.set(name, engine); return () => { if (media.engine === engine) { engine.stop(); media.engine = null; } engines.delete(name); }; },
    dispatch: dispatchMedia
  },
  player: { toggleLike, play, pause, toggle, next: () => next(false), prev, seek, current, playList, enqueue, dequeue, queue: queueInfo, isLiked: t => state.liked.has(trackKey(t)), load, setPauseHook: fn => { pauseHook = fn; return () => { if (pauseHook === fn) pauseHook = null; }; } },
  icons: ICONS,
  ui: { searchAgain, confirmInline, pasteLyrics, shiftLyrics, refreshLyrics: () => { state.lyricIndex = -1; if (state.tab === "lyrics") renderPanel(); renderFsLyrics(); syncLyrics(true); }, renderOnline, render, navigate, toast, popover, closePopover, renderPanel, drawWave, setTheme, setSetting, openFullscreen, addCommand, $, $$, esc, fmt },
  lib: { netFetch, searchIn, aliasOf, makeTrack, parseLrc, byId, saveRemoteLibrary, isMono, tracksFor, playlists, trackKey, coverFor, addFiles, accentFor },
  THEMES,
  _boot() {
    initDemos();
    restoreRemoteLibrary();
    coreTabs();
    coreCommands();
    document.body.dataset.theme = state.theme;
    document.body.classList.toggle("eco", state.eco);
    bindCore();
    setVolumeUi();
    applyAccent();
    render();
    drawWave();
    updateStats();
    setInterval(updateStats, 3000);
  }
};

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const SCRIPT = fs.readFileSync(new URL("../app/js/soundcloud-frame.js", import.meta.url), "utf8");
const FLAT = [{ type: "lowshelf", frequency: 32, Q: 1.1, gain: 0 }, { type: "highshelf", frequency: 16000, Q: 1.1, gain: 0 }];
const BASS = [{ type: "lowshelf", frequency: 32, Q: 1.1, gain: 6 }, { type: "highshelf", frequency: 16000, Q: 1.1, gain: -3 }];

class AudioNode {
  constructor(context) {
    this.context = context;
    this.to = new Set();
  }
  connect(node) {
    this.to.add(node);
    return node;
  }
  disconnect(node) {
    if (!node) this.to.clear();
    else if (!this.to.delete(node)) throw new Error("the given destination is not connected");
  }
}
class AudioDestinationNode extends AudioNode {}
class GainNode extends AudioNode {
  gain = { value: 1 };
}
class MediaElementAudioSourceNode extends AudioNode {
  constructor(context, element) {
    super(context);
    if (element.owner) throw new Error("already connected to a different source node");
    element.owner = this;
  }
}
class BiquadFilterNode extends AudioNode {
  constructor(context, { type, frequency, Q, gain }) {
    super(context);
    Object.assign(this, { type, frequency: { value: frequency }, Q: { value: Q } });
    this.gain = { value: gain, setTargetAtTime(to) { this.value = to; } };
  }
}

const WINDOWS = { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0", vendor: "Google Inc." };
const WEBKIT = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/60.5 Safari/605.1.15", vendor: "Apple Computer, Inc.", platform: "iPhone" };
const WEBKIT_AS_CHROME = { ...WEBKIT, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Chrome/300.0.0.0 Safari/605.1.15" };

const world = ({ host = "w.soundcloud.com", framed = true, navigator = WINDOWS, broken = false } = {}) => {
  const heard = [];
  const told = [];
  const home = { postMessage: (data, to) => told.push({ data: structuredClone(data), to }) };
  class AudioContext {
    constructor() {
      if (broken) throw new Error("no sound card");
      this.currentTime = 0;
      this.destination = new AudioDestinationNode(this);
    }
    createGain() { return new GainNode(this); }
    createMediaElementSource(element) { return new MediaElementAudioSourceNode(this, element); }
  }
  class HTMLMediaElement {
    constructor() {
      Object.assign(this, { url: "", tag: null, volume: 1, muted: false, ears: [], loads: [] });
    }
    get src() { return this.url; }
    set src(url) { this.url = url; }
    querySelector(name) { return name === "source" ? this.tag : null; }
    load() { this.loads.push(this.owner ? "led" : "alone"); }
    addEventListener(name, fn) { if (name === "volumechange") this.ears.push(fn); }
    hush(change) {
      Object.assign(this, change);
      this.ears.forEach(fn => fn());
    }
  }
  class Audio extends HTMLMediaElement {}
  const window = { addEventListener: (_, fn) => heard.push(fn) };
  window.parent = framed ? home : window;
  const own = { connect: AudioNode.prototype.connect, disconnect: AudioNode.prototype.disconnect };
  vm.runInNewContext(SCRIPT, { window, location: { hostname: host }, AudioNode, AudioDestinationNode, GainNode, BiquadFilterNode, AudioContext, HTMLMediaElement, navigator, console: { warn() {} } });
  const restore = () => Object.assign(AudioNode.prototype, own);
  const send = (data, source = home) => {
    let stopped = false;
    heard.forEach(fn => fn({ source, data, stopImmediatePropagation: () => { stopped = true; } }));
    return stopped;
  };
  return { AudioContext, Audio, told, send, restore, heard, touched: AudioNode.prototype.connect !== own.connect };
};

const ways = (from, to) => [...from.to].flatMap(next => (next === to ? [[]] : ways(next, to).map(way => [next, ...way])));
const filters = way => way.filter(x => x instanceof BiquadFilterNode).map(x => [x.type, x.frequency.value, x.gain.value]);

const inside = (name, options, run) => test(name, async () => {
  const w = world(options);
  try { await run(w); } finally { w.restore(); }
});

const player = w => {
  const context = new w.AudioContext();
  const [fade, seek, last] = [context.createGain(), context.createGain(), context.createGain()];
  fade.connect(seek);
  seek.connect(last);
  const answer = last.connect(context.destination);
  return { context, fade, last, answer };
};

inside("the sound of the widget passes every band exactly once", {}, w => {
  const { context, fade } = player(w);
  w.send({ crystalfy: "tone", bands: BASS });
  const all = ways(fade, context.destination);
  assert.equal(all.length, 1);
  assert.deepEqual(filters(all[0]), [["lowshelf", 32, 6], ["highshelf", 16000, -3]]);
});

inside("bands that came before the first song are not lost", {}, w => {
  w.send({ crystalfy: "tone", bands: BASS });
  const { context, fade } = player(w);
  assert.deepEqual(filters(ways(fade, context.destination)[0]), [["lowshelf", 32, 6], ["highshelf", 16000, -3]]);
});

inside("a moved slider turns the same filters and does not cut the sound", {}, w => {
  const { context, fade } = player(w);
  w.send({ crystalfy: "tone", bands: FLAT });
  const before = ways(fade, context.destination)[0];
  w.send({ crystalfy: "tone", bands: BASS });
  const after = ways(fade, context.destination)[0];
  assert.deepEqual(after, before);
  assert.deepEqual(filters(after), [["lowshelf", 32, 6], ["highshelf", 16000, -3]]);
});

inside("without bands the sound goes straight on", {}, w => {
  const { context, fade } = player(w);
  assert.deepEqual(filters(ways(fade, context.destination)[0]), []);
  w.send({ crystalfy: "tone", bands: BASS });
  w.send({ crystalfy: "tone", bands: [] });
  const all = ways(fade, context.destination);
  assert.equal(all.length, 1);
  assert.deepEqual(filters(all[0]), []);
});

inside("the widget takes its sound away the way it always does", {}, w => {
  const { context, fade, last, answer } = player(w);
  assert.equal(answer, context.destination);
  last.disconnect(context.destination);
  assert.deepEqual(ways(fade, context.destination), []);
});

inside("the player hears when it may send bands and when they reach the sound", {}, w => {
  assert.deepEqual(w.told, [{ data: { crystalfy: "tone", caught: false }, to: "*" }]);
  player(w);
  player(w);
  assert.deepEqual(w.told.map(x => x.data.caught), [false, true, true]);
});

inside("only the window of the player sets the bands", {}, w => {
  const { context, fade } = player(w);
  assert.equal(w.send({ crystalfy: "tone", bands: BASS }, {}), false);
  assert.equal(w.send(JSON.stringify({ method: "play" })), false);
  assert.equal(w.send(null), false);
  assert.deepEqual(filters(ways(fade, context.destination)[0]), []);
  assert.equal(w.send({ crystalfy: "tone", bands: BASS }), true);
});

inside("bands nobody can build leave the sound as it was", {}, w => {
  const { context, fade } = player(w);
  w.send({ crystalfy: "tone", bands: BASS });
  for (const bands of [[null], undefined, "loud"]) {
    w.send({ crystalfy: "tone", bands });
    assert.deepEqual(filters(ways(fade, context.destination)[0]), [["lowshelf", 32, 6], ["highshelf", 16000, -3]]);
    const next = player(w);
    assert.equal(ways(next.fade, next.context.destination).length, 1);
  }
});

const loudness = way => way.filter(x => x instanceof GainNode).reduce((all, x) => all * x.gain.value, 1);

inside("on Linux the song keeps its own path, a seek there would leave it silent", { navigator: { ...WEBKIT, platform: "Linux x86_64" } }, w => {
  const song = new w.Audio();
  song.src = "blob:https://w.soundcloud.com/1";
  assert.equal(song.src, "blob:https://w.soundcloud.com/1");
  assert.equal(song.owner, undefined);
});

inside("on WebKit, where the widget has no sound path of its own, a song gets one", { navigator: WEBKIT }, w => {
  const song = new w.Audio();
  w.send({ crystalfy: "tone", bands: BASS });
  song.src = "blob:https://w.soundcloud.com/1";
  assert.equal(song.src, "blob:https://w.soundcloud.com/1");
  const { context } = song.owner;
  const all = ways(song.owner, context.destination);
  assert.equal(all.length, 1);
  assert.deepEqual(filters(all[0]), [["lowshelf", 32, 6], ["highshelf", 16000, -3]]);
  assert.deepEqual(w.told.map(x => x.data.caught), [false, true]);
});

inside("WebKit calls itself Chrome for SoundCloud, the song gets its path anyway", { navigator: WEBKIT_AS_CHROME }, w => {
  const song = new w.Audio();
  song.src = "blob:https://w.soundcloud.com/1";
  assert.equal(ways(song.owner, song.owner.context.destination).length, 1);
  assert.deepEqual(w.told.map(x => x.data.caught), [false, true]);
});

inside("a song that comes in a source tag gets its path before it loads", { navigator: WEBKIT }, w => {
  const song = new w.Audio();
  w.send({ crystalfy: "tone", bands: BASS });
  song.load();
  song.tag = { src: "blob:https://w.soundcloud.com/1" };
  song.load();
  song.tag = { src: "blob:https://w.soundcloud.com/2" };
  song.load();
  assert.deepEqual(song.loads, ["alone", "led", "led"]);
  const all = ways(song.owner, song.owner.context.destination);
  assert.equal(all.length, 1);
  assert.deepEqual(filters(all[0]), [["lowshelf", 32, 6], ["highshelf", 16000, -3]]);
  assert.deepEqual(w.told.map(x => x.data.caught), [false, true]);
});

inside("WebKit forgets the volume on that path, the script does not", { navigator: WEBKIT }, w => {
  const song = new w.Audio();
  song.volume = 0.1;
  song.src = "blob:https://w.soundcloud.com/1";
  const heard = () => loudness(ways(song.owner, song.owner.context.destination)[0]);
  assert.equal(heard(), 0.1);
  song.hush({ volume: 0.4 });
  assert.equal(heard(), 0.4);
  song.hush({ muted: true });
  assert.equal(heard(), 0);
});

inside("the same player takes the next piece and a second player joins it", { navigator: WEBKIT }, w => {
  const [song, other] = [new w.Audio(), new w.Audio()];
  song.src = "blob:https://w.soundcloud.com/1";
  const { owner } = song;
  song.src = "blob:https://w.soundcloud.com/2";
  other.src = "blob:https://w.soundcloud.com/3";
  assert.equal(song.owner, owner);
  assert.equal(other.owner.context, owner.context);
  assert.equal(song.src, "blob:https://w.soundcloud.com/2");
});

inside("a song the widget leads itself is left to it, whatever the engine", { navigator: WEBKIT }, w => {
  const { context, fade } = player(w);
  const song = new w.Audio();
  song.src = "blob:https://w.soundcloud.com/1";
  context.createMediaElementSource(song).connect(fade);
  assert.equal(ways(song.owner, context.destination).length, 1);
});

inside("in Windows and Android the script leaves the players alone", {}, w => {
  const song = new w.Audio();
  song.src = "blob:https://w.soundcloud.com/1";
  song.tag = { src: "blob:https://w.soundcloud.com/2" };
  song.load();
  assert.equal(song.owner, undefined);
});

inside("a song from another server is not touched, it would fall silent", { navigator: WEBKIT }, w => {
  const song = new w.Audio();
  song.src = "https://cf-media.sndcdn.com/song.mp3";
  song.load();
  song.tag = { src: "https://cf-media.sndcdn.com/song.mp3" };
  song.load();
  assert.equal(song.owner, undefined);
  assert.equal(song.src, "https://cf-media.sndcdn.com/song.mp3");
});

inside("without a sound card the song still gets its address", { navigator: WEBKIT, broken: true }, w => {
  const song = new w.Audio();
  song.src = "blob:https://w.soundcloud.com/1";
  song.tag = { src: "blob:https://w.soundcloud.com/2" };
  song.load();
  assert.equal(song.src, "blob:https://w.soundcloud.com/1");
  assert.deepEqual(song.loads, ["alone"]);
});

for (const [name, options] of [["another page", { host: "www.youtube.com" }], ["the widget opened on its own", { framed: false }]]) {
  inside(`${name} stays as it is`, options, w => {
    assert.equal(w.touched, false);
    assert.equal(w.told.length, 0);
    assert.equal(w.heard.length, 0);
  });
}

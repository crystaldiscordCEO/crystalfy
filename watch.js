(() => {
  if (location.hostname !== "w.soundcloud.com" || top === window || window.watched) return;
  window.watched = true;
  const born = performance.now();
  const send = (...words) => top.postMessage({ probe: `frame ${Math.round(performance.now() - born)} ms ` + words.join(" ") }, "*");
  const short = url => String(url).slice(0, 120);
  send("agent", navigator.userAgent, "| vendor", navigator.vendor, "| managed", typeof ManagedMediaSource, "| media source", typeof MediaSource, "| audio", typeof AudioContext, "| decoder", typeof AudioDecoder, "| capture", typeof HTMLMediaElement.prototype.captureStream, "| session", navigator.audioSession?.type);
  const media = HTMLMediaElement.prototype;
  const elements = new Set();
  const wrap = (proto, name, note) => {
    const was = proto[name];
    if (!was) return;
    proto[name] = function (...args) {
      note.call(this, args);
      return was.apply(this, args);
    };
  };
  const field = (proto, name, note) => {
    const was = Object.getOwnPropertyDescriptor(proto, name);
    Object.defineProperty(proto, name, { ...was, set(value) { note.call(this, value); was.set.call(this, value); } });
  };
  field(media, "src", function (url) { elements.add(this); send("src =", this.tagName, short(url)); });
  field(media, "srcObject", function (what) { elements.add(this); send("srcObject =", this.tagName, String(what)); });
  field(HTMLSourceElement.prototype, "src", function (url) { send("source.src =", short(url)); });
  wrap(media, "load", function () { elements.add(this); send("load", this.tagName, short(this.src), short(this.querySelector("source")?.src)); });
  wrap(media, "play", function () { elements.add(this); send("play", this.tagName, "ready", this.readyState); });
  wrap(media, "canPlayType", ([type]) => send("can play?", type));
  [window.MediaSource, window.ManagedMediaSource].filter(Boolean).forEach(kind => wrap(kind.prototype, "addSourceBuffer", ([type]) => send("source buffer", type)));
  wrap(AudioContext.prototype, "createMediaElementSource", function ([element]) { elements.add(element); send("taken into web audio", element.tagName, short(element.src), this.state); });
  const { connect } = AudioNode.prototype;
  const ears = [];
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode) {
      const ear = this.context.createAnalyser();
      ear.fftSize = 8192;
      connect.call(this, ear);
      ears.push(ear);
      send("reaches the speakers", this.constructor.name, this.context.state);
      this.context.addEventListener("statechange", () => send("context is", this.context.state, "hidden", document.hidden));
    }
    return connect.call(this, to, ...rest);
  };
  const loud = ear => {
    const wave = new Float32Array(ear.fftSize);
    ear.getFloatTimeDomainData(wave);
    const power = wave.reduce((sum, x) => sum + x * x, 0) / wave.length;
    return power ? (10 * Math.log10(power)).toFixed(1) + " dB" : "SILENT";
  };
  setInterval(() => {
    if (!elements.size) return;
    send("hears", ears.map(ear => `${loud(ear)} ${ear.context.state} ${ear.context.currentTime.toFixed(1)}`).join(", ") || "nothing taken", "|", [...elements].map(x => `${x.tagName} ${x.paused ? "paused" : "plays"} ${x.currentTime.toFixed(1)} volume ${x.volume}${x.muted ? " muted" : ""}`).join(", "), "| hidden", document.hidden, "session", navigator.audioSession?.type);
  }, 2000);
})();

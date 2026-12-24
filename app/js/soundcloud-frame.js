"use strict";

(() => {
  const home = window.parent;
  if (location.hostname !== "w.soundcloud.com" || home === window) return;

  const { connect, disconnect } = AudioNode.prototype;
  const doors = new Map();
  let bands = [];

  const say = caught => home.postMessage({ crystalfy: "tone", caught }, "*");

  const build = door => {
    const { context } = door.entry;
    const filters = bands.map(band => new BiquadFilterNode(context, band));
    [door.entry, ...door.filters].forEach(node => disconnect.call(node));
    [door.entry, ...filters, context.destination].reduce((from, to) => connect.call(from, to));
    door.filters = filters;
  };

  const tune = door => {
    try {
      if (door.filters.length !== bands.length) build(door);
      else door.filters.forEach((filter, i) => filter.gain.setTargetAtTime(bands[i].gain, filter.context.currentTime, 0.05));
    } catch (e) { console.warn("[equalizer]", e.message); }
  };

  const entryTo = ({ context }) => {
    if (!doors.has(context)) {
      const door = { entry: context.createGain(), filters: [] };
      connect.call(door.entry, context.destination);
      doors.set(context, door);
      tune(door);
      say(true);
    }
    return doors.get(context).entry;
  };

  const through = method => function (to, ...rest) {
    if (!(to instanceof AudioDestinationNode)) return method.apply(this, arguments);
    return method.call(this, entryTo(to), ...rest) && to;
  };
  AudioNode.prototype.connect = through(connect);
  AudioNode.prototype.disconnect = through(disconnect);

  const leadPlayers = () => {
    const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src");
    const led = new WeakSet();
    let own = null;
    const lead = element => {
      own ||= new AudioContext({ latencyHint: "playback" });
      const volume = own.createGain();
      const follow = () => { volume.gain.value = element.muted ? 0 : element.volume; };
      led.add(element);
      element.addEventListener("volumechange", follow);
      follow();
      own.createMediaElementSource(element).connect(volume).connect(own.destination);
    };
    Object.defineProperty(HTMLMediaElement.prototype, "src", {
      ...src,
      set(url) {
        try {
          if (!led.has(this) && (own || !doors.size) && String(url).startsWith("blob:")) lead(this);
        } catch (e) { console.warn("[equalizer]", e.message); }
        src.set.call(this, url);
      }
    });
  };
  if (!navigator.userAgent.includes("Chrome")) leadPlayers();

  window.addEventListener("message", e => {
    if (e.source !== home || e.data?.crystalfy !== "tone") return;
    e.stopImmediatePropagation();
    bands = e.data.bands;
    doors.forEach(tune);
  });
  say(false);
})();

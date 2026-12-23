"use strict";

(() => {
  const { audio: media, events, phone, player } = Crystal;
  const card = navigator.mediaSession;
  if (!phone.safari || !card) return;

  const LINGER = 20000;
  const DRIFT = 1.5;

  const silence = () => {
    const rate = 8000;
    const size = rate * 10;
    const head = new DataView(new ArrayBuffer(44));
    ["RIFF", 36 + size, "WAVE", "fmt ", 16, 0x00010001, rate, rate, 0x00080001, "data", size].forEach((part, i) => {
      if (typeof part === "number") head.setUint32(i * 4, part, true);
      else [...part].forEach((c, n) => head.setUint8(i * 4 + n, c.charCodeAt(0)));
    });
    return URL.createObjectURL(new Blob([head, new Uint8Array(size).fill(128)], { type: "audio/wav" }));
  };

  const files = { mp3: "quiet/quiet.mp3", m4a: "quiet/quiet.m4a" };
  const hush = window.HUSH_ELEMENT = new Audio(files[window.HUSH] || silence());
  hush.loop = window.HUSH !== "again";
  if (window.HUSH === "again") hush.addEventListener("ended", () => { hush.currentTime = 0; hush.play().catch(() => {}); });

  let told = { at: 0, time: 0, duration: 0 };
  let resting = 0;
  let idle = 0;

  const wanted = () => !media.paused && player.playing()?.engine !== "youtube";
  const length = () => media.duration || player.playing()?.duration || 0;

  const buttons = {
    play: player.play,
    pause: player.pause,
    nexttrack: player.next,
    previoustrack: player.prev,
    seekto: e => { player.seek(e.seekTime); tell(); },
    seekforward: null,
    seekbackward: null
  };

  const tell = () => {
    const { currentTime: time, paused, engine, playbackRate } = media;
    const duration = length();
    Object.entries(buttons).forEach(([name, press]) => card.setActionHandler(name, press));
    card.playbackState = paused ? "paused" : "playing";
    told = { at: Date.now(), time, duration };
    if (duration > 0 && isFinite(duration)) card.setPositionState({ duration, position: Math.min(duration, time), playbackRate: engine ? 1 : playbackRate });
  };

  const sound = on => {
    if (on) hush.play().catch(() => {});
    else hush.pause();
    tell();
  };

  hush.addEventListener("timeupdate", () => {
    if (wanted()) idle = 0;
    else if (!idle) idle = Date.now();
    else if (Date.now() - idle > LINGER) hush.pause();
  });

  document.addEventListener("click", () => {
    if (!hush.readyState) hush.load();
    [300, 600, 900].forEach(ms => setTimeout(() => sound(wanted() || !hush.paused), ms));
  }, true);

  events.on("play", () => { clearTimeout(resting); sound(wanted()); });
  events.on("pause", () => { tell(); clearTimeout(resting); resting = setTimeout(() => hush.pause(), 300); });
  events.on("ended", () => clearTimeout(resting));
  events.on("time", time => {
    const passed = media.paused ? 0 : (Date.now() - told.at) / 1000;
    if (Math.abs(time - told.time - passed) > DRIFT || Math.abs(length() - told.duration) > DRIFT) tell();
  });
})();

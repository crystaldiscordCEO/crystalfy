(() => {
  const rule = localStorage.rule || "now";
  const send = playing => window.webkit.messageHandlers.crystal.postMessage({ cmd: "playing", args: { playing } }).catch(() => {});
  const RULES = {
    now: () => true,
    none: () => false,
    early: () => false,
    old: () => false,
    late: args => {
      if (args.playing === window.wanted) return window.settled;
      window.wanted = args.playing;
      window.settled = false;
      clearTimeout(window.soon);
      window.soon = setTimeout(() => { window.settled = true; send(window.wanted); }, 3000);
      return false;
    },
    hidden: args => {
      window.wanted = args.playing;
      return document.hidden;
    }
  };
  window.gate = args => RULES[rule](args);
  if (rule === "early") send(true);
  if (rule === "hidden") document.addEventListener("visibilitychange", () => send(document.hidden && !!window.wanted));
  if (rule === "old") addEventListener("load", () => {
    let soon = 0;
    const tell = () => send(!Crystal.audio.paused);
    const later = () => { clearTimeout(soon); soon = setTimeout(tell, 150); };
    ["nowplaying", "trackchange", "play", "pause", "matched", "seeked"].forEach(name => Crystal.events.on(name, later));
    setInterval(() => { if (!Crystal.audio.paused) tell(); }, 5000);
  });
})();

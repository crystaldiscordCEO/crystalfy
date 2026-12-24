(() => {
  const send = text => fetch("http://localhost:8099/log", { method: "POST", mode: "no-cors", body: "app " + text }).catch(() => {});
  addEventListener("error", e => send("error " + e.message + " " + e.filename + ":" + e.lineno));
  addEventListener("unhandledrejection", e => send("refused " + (e.reason?.message || e.reason)));
  const Real = window.AudioContext;
  window.AudioContext = class extends Real {
    constructor(...args) {
      super(...args);
      send("chime made " + this.state + " hidden " + document.hidden);
      this.addEventListener("statechange", () => send("chime is " + this.state + " hidden " + document.hidden));
    }
  };
  setInterval(() => { if (document.hidden && !localStorage.rule) send("chime ring " + Crystal.chime.ring("message")); }, 15000);
  ["trackchange", "play", "pause", "ended"].forEach(name => Crystal.events.on(name, () => send("event " + name)));
  window.spot = (selector, words = "") => {
    const has = x => x.textContent.toLowerCase().includes(words.toLowerCase());
    const found = [...document.querySelectorAll(selector)].find(x => x.getBoundingClientRect().width && has(x) && (!words || ![...x.children].some(has)));
    if (!found) return "none";
    let r = found.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) {
      found.scrollIntoView({ block: "center", behavior: "instant" });
      r = found.getBoundingClientRect();
    }
    return [r.left + r.width / 2, r.top + r.height / 2].map(Math.round).join(" ");
  };
  window.calm = () => {
    Crystal.state.eco = true;
    document.body.classList.add("eco");
    return "calm";
  };
  window.song = async words => {
    document.querySelectorAll(".modal").forEach(m => m.remove());
    const found = await Crystal.registry.search.get("soundcloud").search(words);
    const list = found.slice(0, 6).map(t => Crystal.lib.makeTrack({ ...t, remote: true }));
    Crystal.player.playList(list, 0);
    return list.map(t => t.title).join(" | ");
  };
  addEventListener("message", e => { if (e.data?.probe) send(e.data.probe); });
  window.own = async words => {
    navigator.audioSession.type = "playback";
    Crystal.graph.ensure();
    const { ctx, analyser } = Crystal.graph;
    const found = await Crystal.registry.search.get("audius").search(words);
    const list = found.slice(0, 6).map(t => Crystal.lib.makeTrack({ ...t, remote: true }));
    Crystal.player.playList(list, 0);
    const wave = new Float32Array(analyser.fftSize);
    ctx.addEventListener("statechange", () => send(`own context is ${ctx.state} hidden ${document.hidden}`));
    setInterval(() => {
      analyser.getFloatTimeDomainData(wave);
      const power = wave.reduce((sum, x) => sum + x * x, 0) / wave.length;
      const { paused, currentTime, crossOrigin } = Crystal.audioElement;
      send(`own hears ${power ? (10 * Math.log10(power)).toFixed(1) + " dB" : "SILENT"} ${ctx.state} ${ctx.currentTime.toFixed(1)} | ${paused ? "paused" : "plays"} ${currentTime.toFixed(1)} from ${crossOrigin} | hidden ${document.hidden} session ${navigator.audioSession.type}`);
    }, 2000);
    return list.map(t => t.title).join(" | ");
  };
  let done = "";
  let asking = false;
  setInterval(async () => {
    if (asking) return;
    asking = true;
    const order = await fetch("http://localhost:8099/order").then(r => r.text()).catch(() => "");
    asking = false;
    if (!order || order === done) return;
    done = order;
    const name = order.split(" ")[0];
    try {
      send(`answer ${name} ${await (0, eval)(order.slice(name.length + 1))}`);
    } catch (e) {
      send(`answer ${name} trouble ${e.message}`);
    }
  }, 300);
  setInterval(() => {
    const at = Date.now();
    window.CrystalShell.call("device").then(() => send("bridge " + (Date.now() - at) + " ms hidden " + document.hidden));
  }, 5000);
  let last = "";
  let sending = false;
  setInterval(() => {
    if (sending) return;
    const port = visualViewport;
    const box = name => { const r = document.querySelector(name)?.getBoundingClientRect(); return r ? [r.left, r.top, r.right, r.bottom].map(Math.round).join(" ") : ""; };
    const text = JSON.stringify({
      version: Crystal.version, paused: Crystal.audio.paused, time: Math.round(Crystal.audio.currentTime), song: Crystal.player.current()?.title || "", engine: Crystal.player.playing()?.engine || "",
      view: Crystal.state.view, place: document.body.dataset.place, card: Crystal.card.isOpen(), panel: Crystal.panel.isOpen(), menu: document.body.classList.contains("more-open"),
      modal: document.querySelectorAll(".modal").length, typing: document.body.classList.contains("typing"), keys: document.documentElement.style.getPropertyValue("--keys"),
      port: [innerWidth, innerHeight, document.documentElement.clientHeight, Math.round(port.height), Math.round(port.offsetTop), port.scale].join(" "), scroll: scrollY, top: Math.round(document.querySelector("#view").scrollTop),
      field: document.activeElement?.matches("input, textarea") ? (r => [r.top, r.bottom].map(Math.round).join(" "))(document.activeElement.getBoundingClientRect()) : "", mini: box(".player"), dock: box(".dock"), hidden: document.hidden
    });
    if (text === last) return;
    sending = true;
    send(last = text).finally(() => { sending = false; });
  }, 500);
  const short = url => url.replace(/^https?:\/\//, "").slice(0, 90);
  const missing = () => {
    const done = new Set(performance.getEntriesByType("resource").map(r => r.name));
    const covers = [...document.querySelectorAll("[style*='url(']")].flatMap(x => [...x.getAttribute("style").matchAll(/url\(['"]?([^'")]+)/g)].map(m => m[1])).filter(url => url.startsWith("http") && !done.has(url));
    const images = [...document.images].filter(x => !x.complete).map(x => x.src);
    const frames = [...document.querySelectorAll("iframe")].map(x => "frame " + x.src);
    return [...new Set([...covers, ...images, ...frames])].map(short).join(" , ");
  };
  [3, 15, 40, 80].forEach(s => setTimeout(() => { if (document.readyState !== "complete") send(`still loading ${Math.round(performance.now() / 1000)} s: ${missing()}`); }, s * 1000));
  const loaded = () => send(`page loaded at ${Math.round(performance.timing.loadEventStart - performance.timing.navigationStart)} ms, slowest ${performance.getEntriesByType("resource").sort((a, b) => b.duration - a.duration).slice(0, 4).map(r => short(r.name) + " " + Math.round(r.duration)).join(" , ")}`);
  if (document.readyState === "complete") loaded();
  else addEventListener("load", () => setTimeout(loaded, 0));
  send("agent " + navigator.userAgent + " phone " + Crystal.phone.small() + " hover " + [...document.styleSheets].some(s => [...s.cssRules].some(r => r.selectorText?.includes(":hover"))));
})();

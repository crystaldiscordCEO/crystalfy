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
  setInterval(() => { if (document.hidden) send("chime ring " + Crystal.chime.ring("message")); }, 15000);
  ["trackchange", "play", "pause", "ended"].forEach(name => Crystal.events.on(name, () => send("event " + name)));
  let last = "";
  setInterval(() => {
    const port = visualViewport;
    const box = name => { const r = document.querySelector(name)?.getBoundingClientRect(); return r ? [r.left, r.top, r.right, r.bottom].map(Math.round).join(" ") : ""; };
    const text = JSON.stringify({
      version: Crystal.version, paused: Crystal.audio.paused, time: Math.round(Crystal.audio.currentTime), song: Crystal.player.current()?.title || "", engine: Crystal.player.playing()?.engine || "",
      view: Crystal.state.view, place: document.body.dataset.place, card: Crystal.card.isOpen(), panel: Crystal.panel.isOpen(), menu: document.body.classList.contains("more-open"),
      modal: document.querySelectorAll(".modal").length, typing: document.body.classList.contains("typing"), keys: document.documentElement.style.getPropertyValue("--keys"),
      port: [innerWidth, innerHeight, document.documentElement.clientHeight, Math.round(port.height), Math.round(port.offsetTop), port.scale].join(" "), scroll: scrollY, top: Math.round(document.querySelector("#view").scrollTop),
      field: document.activeElement?.matches("input, textarea") ? (r => [r.top, r.bottom].map(Math.round).join(" "))(document.activeElement.getBoundingClientRect()) : "", mini: box(".player"), dock: box(".dock"), hidden: document.hidden
    });
    if (text !== last) send(last = text);
  }, 500);
  send("agent " + navigator.userAgent + " phone " + Crystal.phone.small() + " hover " + [...document.styleSheets].some(s => [...s.cssRules].some(r => r.selectorText?.includes(":hover"))));
})();

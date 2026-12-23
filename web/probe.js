(() => {
  const mode = navigator.standalone ? "home" : "tab";
  const plain = window.fetch;
  const log = text => plain("/log", { method: "POST", body: `${mode} ${text}`, keepalive: true }).catch(() => {});
  const wait = ms => new Promise(done => setTimeout(done, ms));
  addEventListener("error", e => log(`error ${e.message} ${e.filename}:${e.lineno}`));
  addEventListener("unhandledrejection", e => log(`rejection ${e.reason?.name} ${e.reason?.message || e.reason}`));
  log("start " + JSON.stringify({ agent: navigator.userAgent, standalone: navigator.standalone, touch: navigator.maxTouchPoints, w: innerWidth, h: innerHeight }));
  const state = () => JSON.stringify({ time: +Crystal.audio.currentTime.toFixed(1), of: +(Crystal.audio.duration || 0).toFixed(1), paused: Crystal.audio.paused, hidden: document.hidden, engine: Crystal.player.current()?.engine || "page", frames: document.querySelectorAll(".sc-holder iframe").length, n: Crystal.state.index, song: Crystal.player.current()?.title?.slice(0, 30) });
  const button = (name, top, run) => {
    const b = document.createElement("button");
    b.textContent = name;
    b.style.cssText = `position:fixed;z-index:2147483647;left:20px;top:${top}px;height:120px;width:280px;font-size:22px;background:#fff;color:#000`;
    b.onclick = () => { log("tap " + name); run(); };
    document.body.append(b);
  };
  let near = 6;
  let real;
  window.SC = Object.defineProperty({}, "Widget", {
    configurable: true,
    get: () => real,
    set(Widget) {
      real = Object.assign(frame => {
        const w = Widget(frame);
        const ref = decodeURIComponent(frame.src).match(/tracks\/(\d+)/)?.[1] || "page";
        const { play, pause, bind } = w;
        w.play = () => { log(`> play ${ref} from ${new Error().stack.split("\n").slice(1, 5).map(l => l.replace(location.origin, "").trim()).join(" < ")}`); return play.call(w); };
        w.pause = () => { log(`> pause ${ref}`); return pause.call(w); };
        w.bind = (name, fn) => bind.call(w, name, e => { if (!/progress/i.test(name)) log(`< ${name} ${ref}`); fn(e); });
        return w;
      }, Widget);
    }
  });
  const show = document.createElement("style");
  show.textContent = ".sc-holder { opacity: 1 !important; z-index: 2147483646 !important; top: auto !important; bottom: 0 !important; width: 390px !important; }";
  document.head.append(show);
  const go = async () => {
    for (let i = 0; i < 80 && !(window.Crystal?.phone && Crystal.registry.search.has("soundcloud") && Crystal.registry.search.has("audius")); i++) await wait(250);
    await wait(1200);
    setInterval(() => document.querySelectorAll(".modal").forEach(m => m.remove()), 400);
    new MutationObserver(() => log(`ask ${!document.querySelector(".sc-ask").hidden} ${state()}`)).observe(document.querySelector(".sc-ask"), { attributes: true, attributeFilter: ["hidden"] });
    ["trackchange", "play", "pause", "ended"].forEach(name => Crystal.events.on(name, () => log(`event ${name} ${state()}`)));
    const find = async (id, words) => {
      const list = await Crystal.registry.search.get(id).search(words).catch(e => { log(`search ${id} ${e.message}`); return []; });
      return (list || []).slice(0, 8).map(t => Crystal.lib.makeTrack({ ...t, remote: true }));
    };
    const [cloud, audius] = await Promise.all([find("soundcloud", "The Weeknd Blinding Lights"), find("audius", "lofi")]);
    log(`found safari=${Crystal.phone.safari} platform=${Crystal.phone.platform} soundcloud=${cloud.length} audius=${audius.length}`);
    button("PROBE CLOUD", 150, () => Crystal.player.playList(cloud, 0));
    button("PROBE AUDIUS", 290, () => Crystal.player.playList(audius, 0));
    const tube = [["dQw4w9WgXcQ", "Never Gonna Give You Up"], ["9bZkp7q19f0", "Gangnam Style"], ["kJQP7kiw5Fk", "Despacito"]].map(([ref, title]) => Crystal.lib.makeTrack({ id: "yt_" + ref, title, artist: "Probe", engine: "youtube", ref, source: "youtube", provider: "youtube", duration: 200, remote: true }));
    button("PROBE YOUTUBE", 570, () => Crystal.player.playList(tube, 0));
    button("PROBE TOGGLE", 430, () => { log(`toggle ${state()}`); Crystal.player.play(); });
    await wait(400);
    log("ready");
    setInterval(() => log("tick " + state()), 2000);
    let hop = 0;
    setInterval(() => {
      const { currentTime, duration, paused } = Crystal.audio;
      if (Crystal.player.current()?.engine === "youtube" && !paused && currentTime > 4 && duration - currentTime > near + 2) { log("near the end of the video"); Crystal.player.seek(duration - near); }
    }, 3000);
    document.addEventListener("visibilitychange", () => {
      log("visibility " + document.visibilityState);
      clearInterval(hop);
      if (document.hidden) hop = setInterval(() => {
        const { currentTime, duration, paused } = Crystal.audio;
        if (!paused && currentTime > 4 && duration - currentTime > near + 2) { log("near the end"); Crystal.player.seek(duration - near); }
      }, 3000);
    });
  };
  go().catch(e => log("probe " + e.message));
})();

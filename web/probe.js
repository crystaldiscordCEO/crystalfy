(() => {
  const mode = navigator.standalone ? "home" : "tab";
  const log = text => fetch("/log", { method: "POST", body: `${mode} ${text}`, keepalive: true }).catch(() => {});
  const wait = ms => new Promise(done => setTimeout(done, ms));
  addEventListener("error", e => log(`error ${e.message} ${e.filename}:${e.lineno}`));
  addEventListener("unhandledrejection", e => log(`rejection ${e.reason?.name} ${e.reason?.message || e.reason}`));
  log("start " + JSON.stringify({ agent: navigator.userAgent, standalone: navigator.standalone, touch: navigator.maxTouchPoints, w: innerWidth, h: innerHeight, top: getComputedStyle(document.documentElement).getPropertyValue("--top") }));
  const state = () => JSON.stringify({ time: +Crystal.audio.currentTime.toFixed(1), paused: Crystal.audio.paused, hidden: document.hidden, engine: Crystal.player.current()?.engine, song: Crystal.player.current()?.title?.slice(0, 40) });
  const button = (name, top, run) => {
    const b = document.createElement("button");
    b.textContent = name;
    b.style.cssText = `position:fixed;z-index:2147483647;left:20px;top:${top}px;height:120px;width:280px;font-size:22px;background:#fff;color:#000`;
    b.onclick = () => { log("tap " + name); run(); };
    document.body.append(b);
  };
  const go = async () => {
    for (let i = 0; i < 80 && !(window.Crystal?.phone && Crystal.registry.search.has("soundcloud") && Crystal.registry.search.has("audius")); i++) await wait(250);
    await wait(1500);
    document.querySelectorAll(".modal").forEach(m => m.remove());
    ["trackchange", "play", "pause", "ended"].forEach(name => Crystal.events.on(name, () => log(`event ${name} ${state()}`)));
    const find = async (id, words) => {
      const list = await Crystal.registry.search.get(id).search(words).catch(e => { log(`search ${id} ${e.message}`); return []; });
      return (list || []).slice(0, 6).map(t => Crystal.lib.makeTrack({ ...t, remote: true }));
    };
    const [cloud, audius] = await Promise.all([find("soundcloud", "The Weeknd Blinding Lights"), find("audius", "lofi")]);
    await wait(300);
    setTimeout(() => log("ready"), 100);
    log(`found platform=${Crystal.phone.platform} soundcloud=${cloud.length} audius=${audius.length}`);
    button("PROBE CLOUD", 150, () => Crystal.player.playList(cloud, 0));
    button("PROBE AUDIUS", 290, () => Crystal.player.playList(audius, 0));
    button("PROBE TOGGLE", 430, () => (Crystal.audio.paused ? Crystal.player.play() : log("already playing")));
    setInterval(() => log("tick " + state()), 2000);
    document.addEventListener("visibilitychange", () => {
      log("visibility " + document.visibilityState);
      if (document.hidden) setTimeout(() => { log("near the end"); Crystal.player.seek(Crystal.audio.duration - 6); }, 6000);
    });
  };
  go().catch(e => log("probe " + e.message));
})();

Crystal.plugin({
  id: "dancer",
  name: "Танцующий кристалл",
  icon: "💎",
  description: "Кристалл над плеером качается в ритм. Если звук идет через SoundCloud или YouTube, танцует в ровном темпе. Клик прячет его до следующей песни",
  inspired: "Cat Jam для Spicetify",
  tags: ["Веселье"],
  defaultEnabled: false,
  start(api) {
    api.ui.css(".dancer { position: fixed; right: 40px; bottom: 122px; width: 92px; height: 92px; z-index: 20; cursor: pointer; transform-origin: 50% 100%; will-change: transform; filter: drop-shadow(0 14px 22px #0009); transition: opacity .4s; } .dancer.off { opacity: 0; pointer-events: none; }");
    const el = api.ui.element('<img class="dancer off" src="assets/crystal.png" alt="" title="Спрятать до следующей песни">');
    let hidden = false;
    let data = null;
    let level = 0;
    let calm = 0;
    const bass = () => {
      const { analyser } = Crystal.graph;
      if (!analyser || Crystal.audio.engine) return null;
      data ||= new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(data);
      const now = (data[0] + data[1] + data[2] + data[3]) / 1020;
      calm += (now - calm) * 0.02;
      return Math.max(0, Math.min(1, (now - calm) * 4));
    };
    api.on("frame", time => {
      if (hidden) return;
      const steady = Math.abs(Math.sin(time * Math.PI * 1.9)) ** 2;
      const hit = bass() ?? steady;
      level += (hit - level) * (hit > level ? 0.5 : 0.14);
      el.style.transform = `translateY(${(-level * 14).toFixed(1)}px) rotate(${(Math.sin(time * Math.PI * 0.95) * 9).toFixed(1)}deg) scale(${(1 + level * 0.09).toFixed(3)}, ${(1 - level * 0.05).toFixed(3)})`;
    });
    const sync = () => el.classList.toggle("off", hidden || api.audio.paused);
    el.addEventListener("click", () => { hidden = true; sync(); });
    api.on("trackchange", () => { hidden = false; sync(); });
    api.on("play", sync);
    api.on("pause", sync);
    sync();
  }
});

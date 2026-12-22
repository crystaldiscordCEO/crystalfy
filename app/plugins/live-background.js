Crystal.plugin({
  id: "live-background",
  name: "Живой фон",
  icon: "🌈",
  description: "Фон окна медленно переливается цветами обложки, а когда музыка на паузе, замирает. Движется на видеокарте и только пока играет музыка, поэтому не тормозит интерфейс",
  inspired: "Apple Music и Beautiful Lyrics",
  tags: ["Интерфейс"],
  defaultEnabled: true,
  start(api) {
    api.ui.css(`
      .live-bg { position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 0; opacity: .55; transition: opacity 1s; }
      body[data-theme="light"] .live-bg { opacity: .35; }
      .live-bg i { position: absolute; width: 70vmax; height: 70vmax; border-radius: 50%; will-change: transform; transition: background 1.2s; }
      .live-bg i:nth-child(1) { left: -20vmax; top: -25vmax; }
      .live-bg i:nth-child(2) { right: -25vmax; bottom: -30vmax; }
      .live-bg i:nth-child(3) { left: 30vw; top: 20vh; width: 45vmax; height: 45vmax; }
      .backdrop { opacity: .4; }
      .app { z-index: 1; }
    `);
    const el = api.ui.element('<div class="live-bg"><i></i><i></i><i></i></div>');
    document.body.insertBefore(el, document.body.firstChild);

    const paint = () => {
      const t = api.player.current();
      const h1 = t ? t.cover.hue : 260;
      const h2 = t ? t.cover.hue2 : 220;
      const sat = api.lib.isMono() ? 0 : 80;
      const blobs = el.children;
      if (api.lib.isThemed()) {
        [["--glow-1", 60], ["--glow-2", 60], ["--accent-base", 14]].forEach(([name, share], i) => {
          blobs[i].style.background = `radial-gradient(closest-side, color-mix(in srgb, var(${name}) ${share}%, transparent), transparent)`;
        });
        return;
      }
      blobs[0].style.background = `radial-gradient(closest-side, hsl(${h1} ${sat}% 45% / .55), transparent)`;
      blobs[1].style.background = `radial-gradient(closest-side, hsl(${h2} ${sat}% 40% / .5), transparent)`;
      blobs[2].style.background = `radial-gradient(closest-side, hsl(${(h1 + 60) % 360} ${sat}% 50% / .25), transparent)`;
    };
    const MOTION = [[26, 8, 6, 0], [32, -7, 8, 2], [40, 6, -9, 4]];
    const STEPS = 24;
    const moves = [...el.children].map((b, i) => {
      const [period, dx, dy, phase] = MOTION[i];
      const frames = Array.from({ length: STEPS + 1 }, (_, n) => {
        const a = (n / STEPS) * Math.PI * 2 + phase;
        return { transform: `translate3d(${(Math.sin(a) * dx).toFixed(2)}vw, ${(Math.cos(a) * dy).toFixed(2)}vh, 0) scale(${(1 + Math.sin(a * 2) * 0.08).toFixed(3)})` };
      });
      const move = b.animate(frames, { duration: period * 1000, iterations: Infinity });
      move.pause();
      return move;
    });
    const sync = () => {
      const run = !api.audio.paused && !document.hidden && !api.state.eco && !document.body.classList.contains("lite");
      moves.forEach(m => run ? m.play() : m.pause());
    };
    api.onDispose(() => moves.forEach(m => m.cancel()));

    paint();
    api.on("trackchange", paint);
    api.on("theme", paint);
    api.on("play", sync);
    api.on("pause", sync);
    api.on("lite", sync);
    const vis = () => sync();
    document.addEventListener("visibilitychange", vis);
    api.onDispose(() => document.removeEventListener("visibilitychange", vis));
  }
});

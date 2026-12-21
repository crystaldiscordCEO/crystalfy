Crystal.plugin({
  id: "live-background",
  name: "Живой фон",
  icon: "🌈",
  description: "Фон окна медленно переливается цветами обложки, а когда музыка на паузе, замирает. Сделано на CSS-градиентах без размытия, поэтому почти бесплатно для видеокарты",
  inspired: "Apple Music и Beautiful Lyrics",
  tags: ["Интерфейс"],
  defaultEnabled: true,
  start(api) {
    api.ui.css(`
      .live-bg { position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 0; opacity: .55; transition: opacity 1s; }
      body[data-theme="light"] .live-bg { opacity: .35; }
      .live-bg i { position: absolute; width: 70vmax; height: 70vmax; border-radius: 50%; animation: lb 26s ease-in-out infinite alternate; will-change: transform; transition: background 1.2s; }
      .live-bg i:nth-child(1) { left: -20vmax; top: -25vmax; }
      .live-bg i:nth-child(2) { right: -25vmax; bottom: -30vmax; animation-duration: 32s; animation-direction: alternate-reverse; }
      .live-bg i:nth-child(3) { left: 30vw; top: 20vh; width: 45vmax; height: 45vmax; animation-duration: 40s; }
      .live-bg.paused i { animation-play-state: paused; }
      @keyframes lb { 50% { transform: translate(8vw, 6vh) scale(1.15); } 100% { transform: translate(-6vw, 10vh) scale(.95); } }
      .backdrop { opacity: .4; }
      .app { z-index: 1; }
    `);
    const el = api.ui.element('<div class="live-bg paused"><i></i><i></i><i></i></div>');
    document.body.insertBefore(el, document.body.firstChild);

    const paint = () => {
      const t = api.player.current();
      const h1 = t ? t.cover.hue : 260;
      const h2 = t ? t.cover.hue2 : 220;
      const sat = api.lib.isMono() ? 0 : 80;
      const blobs = el.children;
      blobs[0].style.background = `radial-gradient(closest-side, hsl(${h1} ${sat}% 45% / .55), transparent)`;
      blobs[1].style.background = `radial-gradient(closest-side, hsl(${h2} ${sat}% 40% / .5), transparent)`;
      blobs[2].style.background = `radial-gradient(closest-side, hsl(${(h1 + 60) % 360} ${sat}% 50% / .25), transparent)`;
    };
    const sync = () => el.classList.toggle("paused", api.audio.paused || document.hidden);

    paint();
    api.on("trackchange", paint);
    api.on("theme", paint);
    api.on("play", sync);
    api.on("pause", sync);
    const vis = () => sync();
    document.addEventListener("visibilitychange", vis);
    api.onDispose(() => document.removeEventListener("visibilitychange", vis));
  }
});

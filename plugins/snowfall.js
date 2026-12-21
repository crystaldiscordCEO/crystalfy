Crystal.plugin({
  id: "snowfall",
  name: "Новогодний снег",
  icon: "❄️",
  description: "Легкий снегопад поверх интерфейса. Сам включается в декабре и январе, 30 кадров в секунду и пауза в свернутом окне",
  inspired: "Новогодний режим CrystalDiscord",
  tags: ["Веселье"],
  defaultEnabled: [11, 0].includes(new Date().getMonth()),
  start(api) {
    const c = api.ui.element('<canvas style="position:fixed;inset:0;pointer-events:none;z-index:45"></canvas>');
    const g = c.getContext("2d");
    let flakes = [];
    let raf = 0;
    let last = 0;

    const resize = () => {
      c.width = innerWidth;
      c.height = innerHeight;
      const n = Math.round((innerWidth * innerHeight) / 22000);
      flakes = Array.from({ length: n }, () => ({ x: Math.random() * c.width, y: Math.random() * c.height, r: 0.8 + Math.random() * 2.2, s: 0.3 + Math.random() * 0.9, d: Math.random() * Math.PI * 2 }));
    };

    const loop = ts => {
      raf = requestAnimationFrame(loop);
      if (ts - last < 33) return;
      last = ts;
      g.clearRect(0, 0, c.width, c.height);
      g.fillStyle = "rgba(255,255,255,.75)";
      g.beginPath();
      for (const f of flakes) {
        f.d += 0.01;
        f.y += f.s;
        f.x += Math.sin(f.d) * 0.4;
        if (f.y > c.height + 5) { f.y = -5; f.x = Math.random() * c.width; }
        g.moveTo(f.x, f.y);
        g.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      }
      g.fill();
    };

    const sync = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      if (!document.hidden && !api.state.eco) raf = requestAnimationFrame(loop);
      else g.clearRect(0, 0, c.width, c.height);
    };

    resize();
    sync();
    addEventListener("resize", resize);
    document.addEventListener("visibilitychange", sync);
    api.on("setting", sync);
    api.onDispose(() => {
      cancelAnimationFrame(raf);
      removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", sync);
    });
  }
});

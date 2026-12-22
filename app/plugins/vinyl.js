Crystal.plugin({
  id: "vinyl",
  name: "Виниловая пластинка",
  icon: "💿",
  description: "Обложка превращается в пластинку и крутится, пока играет музыка. На паузе плавно замирает",
  inspired: "тема Turntable для Spicetify",
  tags: ["Интерфейс"],
  defaultEnabled: false,
  start(api) {
    api.ui.css(`
      .np-cover, .fs-cover { border-radius: 50% !important; }
      .fs-cover::before, .np-cover::before { content: ""; position: absolute; inset: 0; border-radius: 50%; background: radial-gradient(circle, var(--bg) 0 7%, #fff6 7.4% 8%, transparent 8.4%), repeating-radial-gradient(circle, transparent 0 3px, #0003 3px 4px); }
      .np-cover { position: relative; }
      .fs-cover::after { border-radius: 50%; }
    `);
    const discs = ["#npCover", "#fsCover"].map(s => api.ui.$(s)).filter(Boolean);
    const spins = discs.map(el => {
      const spin = el.animate([{ rotate: "0deg" }, { rotate: "360deg" }], { duration: 9000, iterations: Infinity });
      spin.pause();
      return spin;
    });
    let raf = 0;
    let speed = 0;
    const ease = () => {
      raf = 0;
      const target = api.audio.paused || api.state.eco ? 0 : 1;
      speed += (target - speed) * 0.06;
      if (Math.abs(target - speed) < 0.01) speed = target;
      spins.forEach(s => {
        if (!speed) { s.pause(); return; }
        s.playbackRate = speed;
        if (s.playState !== "running") s.play();
      });
      if (speed !== target) raf = requestAnimationFrame(ease);
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(ease); };
    api.on("play", kick);
    api.on("pause", kick);
    api.onDispose(() => { cancelAnimationFrame(raf); spins.forEach(s => s.cancel()); });
    kick();
  }
});

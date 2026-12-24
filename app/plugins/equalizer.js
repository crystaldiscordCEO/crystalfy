Crystal.plugin({
  id: "equalizer",
  name: "Эквалайзер",
  icon: "🎚️",
  description: "10-полосный эквалайзер с пресетами: басы, вокал, электроника, наушники. Действует на песни из SoundCloud и Audius. На YouTube нет: его правила запрещают менять звук",
  inspired: "Equalizer для Spicetify",
  tags: ["Звук"],
  defaultEnabled: true,
  start(api) {
    const FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
    const PRESETS = {
      "Ровно": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      "Басы": [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
      "Вокал": [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1],
      "Электроника": [5, 4, 1, 0, -2, 1, 1, 2, 4, 5],
      "Рок": [4, 3, 2, 0, -1, -1, 1, 3, 4, 4],
      "Наушники": [3, 2, 0, -1, 0, 1, 2, 3, 3, 2],
      "Тихо ночью": [-3, -2, 0, 1, 2, 2, 1, -1, -3, -4]
    };
    const RULES = "Эта песня играет через YouTube, а его правила запрещают приложениям менять звук.";
    const SILENT = {
      YouTube: `${RULES} Могу играть такие песни с SoundCloud, когда они там есть: видео свернется, а эквалайзер заработает.`,
      missing: `${RULES} На SoundCloud ее не нашлось.`,
      SoundCloud: "До этой песни эквалайзер не достает: она играет в плеере SoundCloud. Поставь последнюю версию приложения Crystalfy, в ней он работает и на таких песнях."
    };
    let gains = [...api.storage.get("gains", PRESETS["Ровно"])];
    let preset = api.storage.get("preset", "Ровно");
    let filters = [];
    const { $$ } = api.ui;

    const bands = () => FREQS.map((frequency, i) => ({
      type: i === 0 ? "lowshelf" : i === FREQS.length - 1 ? "highshelf" : "peaking",
      frequency,
      Q: 1.1,
      gain: gains[i]
    }));

    const tune = () => {
      filters.forEach((filter, i) => filter.gain.setTargetAtTime(gains[i], filter.context.currentTime, 0.05));
      api.audioGraph.tone(bands());
    };

    api.audioGraph.ready(ctx => {
      filters = bands().map(band => new BiquadFilterNode(ctx, band));
      filters.reduce((from, to) => from.connect(to));
      api.audioGraph.addFilter(filters[0], filters[filters.length - 1], 10);
    });
    api.audioGraph.tone(bands());
    api.onDispose(() => api.audioGraph.tone([]));

    const apply = () => {
      tune();
      api.storage.set("gains", gains);
      api.storage.set("preset", preset);
    };

    api.storage.watch("gains", next => {
      if (next?.length !== FREQS.length) return;
      gains = next;
      preset = api.storage.get("preset", "Свой");
      tune();
    });

    api.ui.css(`
      .eq { display: flex; flex-direction: column; gap: 14px; }
      .eq-bands { display: grid; grid-template-columns: repeat(10, 1fr); gap: 4px; height: 170px; }
      .eq-band { display: flex; flex-direction: column; align-items: center; gap: 6px; font-size: 10px; color: var(--muted); font-family: var(--mono); }
      .eq-slot { position: relative; width: 24px; height: 130px; }
      .eq-slot input { position: absolute; left: 50%; top: 50%; width: 130px; transform: translate(-50%, -50%) rotate(-90deg); }
      .eq-band input { background: var(--surface-2) !important; }
      .eq-band input::-webkit-slider-thumb { transform: scale(1); background: var(--accent); }
      .eq .seg, .eq-bands { transition: opacity .3s var(--ease); }
      .eq.deaf .seg, .eq.deaf .eq-bands { opacity: .4; }
      .eq-note { padding: 12px 14px; border-radius: 14px; background: var(--surface-2); font-size: 13px; line-height: 1.45; }
      .eq-note:empty, .eq-move[hidden] { display: none; }
      .eq-move { align-self: flex-start; }
    `);

    const explain = () => {
      const name = api.player.deaf() ? api.player.outside() : "";
      const video = name === "YouTube" ? Crystal.services?.youtube : null;
      const missing = !!video?.missing(api.player.current());
      const why = name && (SILENT[missing ? "missing" : name] || `Эквалайзер на эту песню не действует: она играет в плеере ${name}, а он менять звук не дает.`);
      $$(".eq").forEach(el => {
        el.classList.toggle("deaf", !!why);
        el.querySelector(".eq-note").textContent = why;
        Object.assign(el.querySelector(".eq-move"), { hidden: !video || missing, disabled: false, textContent: "Играть с SoundCloud" });
      });
    };

    const move = async button => {
      Object.assign(button, { disabled: true, textContent: "Ищу на SoundCloud..." });
      const moved = await Crystal.services.youtube.fold(true);
      if (moved && api.audio.paused) await api.player.play();
      explain();
    };
    api.on("nowplaying", explain);
    api.on("tonechange", explain);

    const render = el => {
      const label = f => (f >= 1000 ? f / 1000 + "k" : f);
      el.innerHTML = `<div class="eq">
        <p class="eq-note"></p>
        <button class="btn eq-move" hidden></button>
        <div class="seg">${Object.keys(PRESETS).map(p => `<button data-preset="${p}" class="${p === preset ? "active" : ""}">${p}</button>`).join("")}</div>
        <div class="eq-bands">${FREQS.map((f, i) => `<div class="eq-band"><span>${gains[i] > 0 ? "+" : ""}${gains[i]}</span><div class="eq-slot"><input type="range" min="-12" max="12" step="1" value="${gains[i]}" data-band="${i}"></div><span>${label(f)}</span></div>`).join("")}</div>
      </div>`;
      explain();
      el.onclick = e => {
        const button = e.target.closest(".eq-move");
        if (button) return move(button);
        const b = e.target.closest("[data-preset]");
        if (!b) return;
        preset = b.dataset.preset;
        gains = [...PRESETS[preset]];
        apply();
        render(el);
      };
      el.oninput = e => {
        const i = e.target.dataset.band;
        if (i === undefined) return;
        gains[i] = +e.target.value;
        preset = "Свой";
        e.target.closest(".eq-band").firstElementChild.textContent = (gains[i] > 0 ? "+" : "") + gains[i];
        $$("[data-preset]", el).forEach(x => x.classList.remove("active"));
        apply();
      };
    };
    this.settings = render;
    api.ui.addTab({ id: "eq", title: "Эквалайзер", render });
  }
});

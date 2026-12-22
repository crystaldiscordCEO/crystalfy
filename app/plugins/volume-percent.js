Crystal.plugin({
  id: "volume-percent",
  name: "Точная громкость",
  icon: "🔊",
  description: "Показывает громкость в процентах. Колесо мыши над плеером меняет ее на 2%, а клик по цифре выключает звук и включает обратно",
  inspired: "Volume Percentage для Spicetify",
  tags: ["Звук"],
  defaultEnabled: true,
  start(api) {
    api.ui.css(".vol-num { min-width: 40px; font-size: 12px; font-weight: 700; color: var(--muted); text-align: right; font-variant-numeric: tabular-nums; } .vol-num:hover { color: var(--text); }");
    const slider = api.ui.$("#volume");
    const el = api.ui.element('<button class="vol-num" title="Выключить звук"></button>', slider.parentElement);
    let before = 0.8;
    const paint = () => {
      const text = `${Math.round(+slider.value * 100)}%`;
      if (el.textContent !== text) el.textContent = text;
    };
    const set = v => {
      slider.value = Math.max(0, Math.min(1, v));
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      paint();
    };
    el.addEventListener("click", () => {
      if (+slider.value > 0) { before = +slider.value; set(0); } else set(before);
    });
    const bar = document.querySelector("footer.player");
    const onWheel = e => {
      if (e.target === slider) { requestAnimationFrame(paint); return; }
      e.preventDefault();
      set(Math.round(+slider.value * 50 - Math.sign(e.deltaY)) / 50);
    };
    slider.addEventListener("input", paint);
    bar.addEventListener("wheel", onWheel, { passive: false });
    api.onDispose(() => { slider.removeEventListener("input", paint); bar.removeEventListener("wheel", onWheel); });
    paint();
  }
});

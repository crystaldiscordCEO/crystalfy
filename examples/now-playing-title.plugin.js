Crystal.plugin({
  id: "now-playing-title",
  name: "Бегущая строка в заголовке",
  icon: "📜",
  description: "Пример своего плагина: название трека бежит в заголовке вкладки, а в командной палитре появляется новая команда",
  author: "Пример",
  tags: ["Интерфейс"],
  start(api) {
    let text = "";
    let pos = 0;
    api.on("trackchange", t => { text = `${t.title} · ${t.artist}   ♪   `; pos = 0; });
    api.interval(() => {
      if (!text || api.audio.paused) return;
      pos = (pos + 1) % text.length;
      document.title = text.slice(pos) + text.slice(0, pos);
    }, 300);
    api.ui.addCommand({ title: "Сказать привет", hint: "из примера", run: () => api.ui.toast("Привет из своего плагина 👋") });
    api.onDispose(() => { document.title = "Crystalfy"; });
  }
});

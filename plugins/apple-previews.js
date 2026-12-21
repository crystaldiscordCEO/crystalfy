Crystal.plugin({
  id: "apple-previews",
  name: "Apple Music: каталог и превью",
  icon: "🍎",
  description: "Ищет по всему каталогу Apple Music с настоящими обложками. Если включены YouTube или SoundCloud, при запуске плеер сам находит полную версию, иначе играет 30 секунд. Ключ не нужен",
  inspired: "iTunes Search API",
  tags: ["Поиск"],
  defaultEnabled: true,
  start(api) {
    const jsonp = url => new Promise((resolve, reject) => {
      const cb = "cfjp" + Math.random().toString(36).slice(2);
      const s = document.createElement("script");
      const cleanup = () => { clearTimeout(timer); delete window[cb]; s.remove(); };
      const timer = setTimeout(() => { cleanup(); reject(new Error("нет ответа")); }, 9000);
      window[cb] = d => { cleanup(); resolve(d); };
      s.onerror = () => { cleanup(); reject(new Error("сеть недоступна")); };
      s.src = url + "&callback=" + cb;
      document.head.appendChild(s);
    });

    api.addSearchProvider({
      id: "apple",
      name: "Apple Music",
      short: "Apple",
      color: "#fa2d48",
      priority: 9,
      async search(q) {
        const country = api.storage.get("country", "US");
        const d = await jsonp(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=15&country=${country}`);
        return (d.results || []).filter(t => t.previewUrl).map(t => ({
          id: "it_" + t.trackId,
          title: t.trackName,
          artist: t.artistName,
          album: t.collectionName || "",
          genre: t.primaryGenreName || "",
          art: (t.artworkUrl100 || "").replace("100x100bb", "600x600bb"),
          duration: 30,
          preview: true,
          src: t.previewUrl,
          link: t.trackViewUrl || "",
          source: "apple"
        }));
      }
    });

    api.addUpgrader({
      id: "apple",
      order: 9,
      async find(t) {
        if (!t.needsMatch) return null;
        const country = api.storage.get("country", "US");
        const norm = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
        const d = await jsonp(`https://itunes.apple.com/search?term=${encodeURIComponent(t.artist + " " + t.title)}&media=music&entity=song&limit=5&country=${country}`);
        const hit = (d.results || []).find(x => x.previewUrl && norm(x.trackName).includes(norm(t.title).split(" ")[0] || ""));
        if (!hit) return null;
        return { src: hit.previewUrl, preview: true, needsMatch: false, duration: 30, art: t.art || (hit.artworkUrl100 || "").replace("100x100bb", "600x600bb"), link: t.link || hit.trackViewUrl, provider: "apple" };
      }
    });

    this.settings = el => {
      const c = api.storage.get("country", "US");
      el.innerHTML = `<div class="row-set"><span>Регион каталога</span><div class="seg">${["US", "RU", "KZ", "UA", "DE", "GB"].map(x => `<button data-c="${x}" class="${x === c ? "active" : ""}">${x}</button>`).join("")}</div></div>`;
      el.onclick = e => {
        const b = e.target.closest("[data-c]");
        if (!b) return;
        api.storage.set("country", b.dataset.c);
        el.querySelectorAll("[data-c]").forEach(x => x.classList.toggle("active", x === b));
      };
    };
  }
});

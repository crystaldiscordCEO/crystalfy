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

    const REGIONS = ["US", "UA", "RU", "KZ", "DE", "GB"];
    const guessRegion = () => {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      const lang = (navigator.language || "").toLowerCase();
      if (/Kiev|Kyiv/.test(zone) || lang.startsWith("uk")) return "UA";
      if (/Almaty|Qyzylorda|Aqtau|Aqtobe|Atyrau|Oral|Qostanay/.test(zone) || lang.startsWith("kk")) return "KZ";
      if (lang.startsWith("ru")) return "RU";
      if (lang.startsWith("de")) return "DE";
      if (lang === "en-gb") return "GB";
      return "US";
    };
    const region = () => api.storage.get("country", null) || guessRegion();

    const MAX_PARALLEL = 4;
    const RETRY_DELAY = 2500;
    const waiting = [];
    let running = 0;
    const pump = () => {
      while (running < MAX_PARALLEL && waiting.length) {
        const { url, resolve, reject } = waiting.shift();
        running++;
        jsonp(url)
          .catch(() => new Promise(r => setTimeout(r, RETRY_DELAY)).then(() => jsonp(url)))
          .then(resolve, reject)
          .finally(() => { running--; pump(); });
      }
    };
    const request = url => new Promise((resolve, reject) => { waiting.push({ url, resolve, reject }); pump(); });

    const search = async q => {
      const alias = api.lib.aliasOf(q);
      if (!alias) return songs(q, 15);
      const queries = [...new Set([alias.full, alias.artist, q])];
      const lists = await Promise.allSettled(queries.map(x => songs(x, 15)));
      if (lists.every(l => l.status === "rejected")) throw lists[0].reason;
      const seen = new Set();
      return lists.flatMap(l => l.value || []).filter(t => !seen.has(t.trackId) && seen.add(t.trackId)).slice(0, 20);
    };

    const found = new Map();
    const songs = (q, limit) => {
      const key = [region(), limit, q.trim().toLowerCase()].join("|");
      if (!found.has(key)) {
        if (found.size > 150) found.delete(found.keys().next().value);
        found.set(key, lookup(q, limit).catch(e => { found.delete(key); throw e; }));
      }
      return found.get(key);
    };

    const lookup = async (q, limit) => {
      const main = region();
      const order = /[а-яёіїєґ]/i.test(q) ? [...new Set([main, "UA", "RU"])] : [main];
      for (const country of order) {
        const d = await request(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=${limit}&country=${country}`);
        const list = (d.results || []).filter(t => t.previewUrl);
        if (list.length) return list;
      }
      return [];
    };

    api.addSearchProvider({
      id: "apple",
      name: "Apple Music",
      short: "Apple",
      color: "#fa2d48",
      icon: '<svg viewBox="0 0 24 24"><path d="M16.4 12.6c0-2.5 2-3.6 2.1-3.7-1.2-1.7-3-1.9-3.6-2-1.5-.2-3 .9-3.8.9-.8 0-2-.9-3.3-.8a4.9 4.9 0 0 0-4.1 2.5c-1.8 3.1-.5 7.6 1.2 10.1.8 1.2 1.8 2.6 3.1 2.5 1.3 0 1.7-.8 3.3-.8s2 .8 3.3.8c1.4 0 2.2-1.2 3-2.4a10 10 0 0 0 1.4-2.8c-.1 0-2.6-1-2.6-4.3zM14 5.2A3.9 3.9 0 0 0 14.9 2a4 4 0 0 0-2.6 1.4 3.7 3.7 0 0 0-.9 3.1c1 .1 2-.5 2.6-1.3z"/></svg>',
      priority: 9,
      trust: 2,
      async search(q) {
        return (await search(q)).map(t => ({
          id: "it_" + t.trackId,
          title: t.trackName,
          artist: t.artistName,
          album: t.collectionName || "",
          genre: t.primaryGenreName || "",
          art: (t.artworkUrl100 || "").replace("100x100bb", "600x600bb"),
          duration: 30,
          full: (t.trackTimeMillis || 0) / 1000,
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
        const norm = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
        const list = await songs(`${t.artist} ${t.title}`, 5);
        const hit = list.find(x => norm(x.trackName).includes(norm(t.title).split(" ")[0] || ""));
        if (!hit) return null;
        return { src: hit.previewUrl, preview: true, needsMatch: false, duration: 30, art: t.art || (hit.artworkUrl100 || "").replace("100x100bb", "600x600bb"), link: t.link || hit.trackViewUrl, provider: "apple" };
      }
    });

    this.settings = el => {
      const c = region();
      el.innerHTML = `<div class="row-set"><span>Регион каталога</span><div class="seg">${REGIONS.map(x => `<button data-c="${x}" class="${x === c ? "active" : ""}">${x}</button>`).join("")}</div></div>`;
      el.onclick = e => {
        const b = e.target.closest("[data-c]");
        if (!b) return;
        api.storage.set("country", b.dataset.c);
        el.querySelectorAll("[data-c]").forEach(x => x.classList.toggle("active", x === b));
      };
    };
  }
});

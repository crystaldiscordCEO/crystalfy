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

    const ALIASES = {
      "фараон": "PHARAOH", "кизару": "kizaru", "мияги": "Miyagi", "моргенштерн": "MORGENSHTERN", "макан": "MACAN",
      "биг бейби тейп": "Big Baby Tape", "оксимирон": "Oxxxymiron", "оксксимирон": "Oxxxymiron", "джони": "JONY",
      "ог буда": "OG Buda", "майот": "MAYOT", "буда": "OG Buda", "инстасамка": "INSTASAMKA", "бульвар депо": "Boulevard Depo",
      "тревис скотт": "Travis Scott", "трэвис скотт": "Travis Scott", "дрейк": "Drake", "эминем": "Eminem", "канье вест": "Kanye West",
      "кендрик ламар": "Kendrick Lamar", "плейбой карти": "Playboi Carti", "лил пип": "Lil Peep", "лил памп": "Lil Pump",
      "викенд": "The Weeknd", "уикнд": "The Weeknd", "билли айлиш": "Billie Eilish", "дуа липа": "Dua Lipa", "рианна": "Rihanna",
      "скриллекс": "Skrillex", "рамштайн": "Rammstein", "металлика": "Metallica", "нирвана": "Nirvana", "линкин парк": "Linkin Park"
    };
    const aliasOf = q => {
      const text = ` ${q.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
      const name = Object.keys(ALIASES).sort((a, b) => b.length - a.length).find(k => text.includes(` ${k} `));
      if (!name) return null;
      const rest = text.replace(` ${name} `, " ").trim();
      return { artist: ALIASES[name], full: `${ALIASES[name]} ${rest}`.trim() };
    };

    const search = async q => {
      const alias = aliasOf(q);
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
      priority: 9,
      async search(q) {
        return (await search(q)).map(t => ({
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

Crystal.plugin({
  id: "deezer",
  name: "Deezer: каталог",
  icon: "💜",
  description: "Поиск по каталогу Deezer: почти те же релизы, что в Spotify. Ключ не нужен. Сам Deezer дает послушать 30 секунд, а полную версию плеер ищет при запуске",
  inspired: "Deezer API",
  tags: ["Поиск"],
  defaultEnabled: true,
  start(api) {
    const jsonp = path => new Promise((resolve, reject) => {
      const cb = "cfdz" + Math.random().toString(36).slice(2);
      const s = document.createElement("script");
      const cleanup = () => { clearTimeout(timer); delete window[cb]; s.remove(); };
      const timer = setTimeout(() => { cleanup(); reject(new Error("Deezer не отвечает")); }, 9000);
      window[cb] = d => { cleanup(); d?.error ? reject(new Error("Deezer просит подождать")) : resolve(d); };
      s.onerror = () => { cleanup(); reject(new Error("Deezer недоступен")); };
      s.src = `https://api.deezer.com/${path}${path.includes("?") ? "&" : "?"}output=jsonp&callback=${cb}`;
      document.head.appendChild(s);
    });

    const toTrack = t => ({
      id: "dz_" + t.id,
      title: t.title,
      artist: t.artist?.name || "Неизвестный артист",
      album: t.album?.title || "",
      art: t.album?.cover_xl || t.album?.cover_big || "",
      duration: 30,
      full: t.duration || 0,
      preview: true,
      src: t.preview,
      ref: String(t.id),
      link: t.link || "",
      source: "deezer",
      provider: "deezer"
    });

    const artistId = async artist => (await jsonp(`search/artist?q=${encodeURIComponent(Crystal.artists.lead(artist))}&limit=1`)).data?.[0]?.id;
    const similar = {
      mood: async q => {
        const lists = (await jsonp(`search/playlist?q=${encodeURIComponent(q)}&limit=5`)).data || [];
        const songs = await Promise.all(lists.map(p => jsonp(`playlist/${p.id}/tracks?limit=60`).then(r => r.data || [], () => [])));
        const count = new Map();
        songs.flat().forEach(t => { const name = t.artist?.name; if (name) count.set(name, (count.get(name) || 0) + 1); });
        return [...count].sort((a, b) => b[1] - a[1]).map(x => x[0]).slice(0, 60);
      },
      artists: async artist => {
        const id = await artistId(artist);
        return id ? ((await jsonp(`artist/${id}/related?limit=12`)).data || []).map(a => a.name) : [];
      },
      tracks: async artist => {
        const id = await artistId(artist);
        return id ? ((await jsonp(`artist/${id}/radio`)).data || []).filter(t => t.preview).map(toTrack) : [];
      }
    };
    Crystal.services = Crystal.services || {};
    Crystal.services.similar = similar;
    api.onDispose(() => { delete Crystal.services.similar; });

    api.addSearchProvider({
      id: "deezer",
      name: "Deezer",
      short: "Deezer",
      color: "#a238ff",
      icon: '<svg viewBox="0 0 24 24"><path d="M3 17h4v2H3zm5 0h4v2H8zm5 0h4v2h-4zm5 0h4v2h-4zm-5-3h4v2h-4zm5 0h4v2h-4zm-10 0h4v2H8zm10-3h4v2h-4zm-5 0h4v2h-4zm5-3h4v2h-4zm0-3h4v2h-4z"/></svg>',
      priority: 5,
      trust: 2,
      more: t => similar.tracks(t.artist),
      async search(q) {
        const alias = api.lib.aliasOf(q);
        const lists = await Promise.all([...new Set(alias ? [alias.full, alias.artist] : [q])].map(x => jsonp(`search?q=${encodeURIComponent(x)}&limit=25`)));
        const seen = new Set();
        return lists.flatMap(d => d.data || []).filter(t => t.preview && !seen.has(t.id) && seen.add(t.id)).slice(0, 25).map(toTrack);
      }
    });

    api.addUpgrader({
      id: "deezer",
      order: 8,
      async find(t) {
        if (!t.preview || !t.id.startsWith("dz_")) return null;
        const d = await jsonp(`track/${t.id.slice(3)}`);
        return d.preview ? { src: d.preview, preview: true, provider: "deezer" } : null;
      }
    });
  }
});

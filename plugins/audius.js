Crystal.plugin({
  id: "audius",
  name: "Audius",
  icon: "🎧",
  description: "Поиск и полные треки с Audius бесплатно и легально, без ключей и регистрации. Там в основном независимые артисты: электроника, хип-хоп, ремиксы, лоу-фай",
  inspired: "Audius API",
  tags: ["Поиск"],
  defaultEnabled: true,
  start(api) {
    let host = null;

    const getHost = async () => {
      if (host) return host;
      const r = await fetch("https://api.audius.co");
      if (!r.ok) throw new Error("Audius сейчас недоступен");
      const list = (await r.json()).data || [];
      if (!list.length) throw new Error("Audius сейчас недоступен");
      host = list[Math.floor(Math.random() * list.length)];
      return host;
    };

    api.addSearchProvider({
      id: "audius",
      name: "Audius",
      short: "Audius",
      color: "#cc0fe0",
      priority: 2,
      async search(q) {
        const h = await getHost();
        const r = await fetch(`${h}/v1/tracks/search?query=${encodeURIComponent(q)}&app_name=Crystalfy&limit=20`);
        if (!r.ok) { host = null; throw new Error(`сервер ответил ${r.status}`); }
        const data = (await r.json()).data || [];
        return data.filter(t => t.is_streamable !== false).map(t => ({
          id: "au_" + t.id,
          title: t.title,
          artist: t.user?.name || "Audius",
          album: t.genre || "Audius",
          genre: t.genre || "",
          mood: t.mood || "",
          art: t.artwork?.["480x480"] || t.artwork?.["150x150"] || "",
          duration: t.duration || 0,
          src: `${h}/v1/tracks/${t.id}/stream?app_name=Crystalfy`,
          link: t.permalink ? "https://audius.co" + t.permalink : "",
          source: "audius"
        }));
      }
    });
  }
});

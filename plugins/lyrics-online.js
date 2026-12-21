Crystal.plugin({
  id: "lyrics-online",
  name: "Тексты песен из интернета",
  icon: "🎤",
  description: "Сам находит текст для любого трека, у которого его нет, и синхронизирует построчно. Берет из открытой базы LRCLIB, ключ не нужен",
  inspired: "Lyrics Plus для Spicetify",
  tags: ["Поиск", "Интерфейс"],
  defaultEnabled: true,
  start(api) {
    const cache = new Map();
    const clean = s => s.replace(/\s*[([][^)\]]*[)\]]/g, "").replace(/\s+(feat|ft)\.?\s.*$/i, "").trim();

    const find = async t => {
      const params = new URLSearchParams({ track_name: clean(t.title), artist_name: clean(t.artist) });
      const r = await fetch(`https://lrclib.net/api/search?${params}`);
      if (!r.ok) return null;
      const list = await r.json();
      if (!list.length) return null;
      const dur = t.preview ? 0 : t.duration;
      const score = x => (x.syncedLyrics ? 0 : 1000) + (dur ? Math.abs((x.duration || 0) - dur) : 0);
      return list.sort((a, b) => score(a) - score(b))[0];
    };

    api.on("trackchange", async t => {
      if (t.lyrics.length || t.demo) return;
      const k = api.lib.trackKey(t);
      let hit = cache.get(k);
      if (hit === undefined) {
        hit = await find(t).catch(() => null);
        cache.set(k, hit);
      }
      if (!hit || api.player.current() !== t) return;
      if (hit.syncedLyrics && !t.preview) {
        t.lyrics = api.lib.parseLrc(hit.syncedLyrics);
        t.lyricsPlain = false;
      } else {
        const text = hit.plainLyrics || (hit.syncedLyrics || "").replace(/\[[^\]]*\]/g, "");
        t.lyrics = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(text => ({ t: 0, text }));
        t.lyricsPlain = true;
      }
      api.ui.refreshLyrics();
    });
  }
});

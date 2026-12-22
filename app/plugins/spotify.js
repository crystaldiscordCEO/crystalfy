Crystal.plugin({
  id: "spotify",
  name: "Spotify: поиск",
  icon: "🟢",
  description: "Поиск самого Spotify прямо в плеере, вход не нужен. Нажми на песню, и Crystalfy найдет ее полную версию на YouTube, SoundCloud или Audius и дальше будет играть похожее",
  inspired: "Spotify",
  tags: ["Поиск"],
  defaultEnabled: true,
  start(api) {
    if (!window.__TAURI__?.core) return;
    const site = Crystal.dock.attach({
      id: "spotify",
      name: "Spotify",
      search: q => `https://open.spotify.com/search/${encodeURIComponent(q)}/tracks`,
      page: url => url.pathname.match(/^\/(?:intl-\w+\/)?track\/(\w+)/)?.[1] || null,
      pick: async id => {
        api.ui.toast("Ищу полную версию этой песни");
        try {
          const found = await Crystal.services.spotify?.track(id);
          if (!found) throw new Error("Spotify не отдал название песни");
          const track = api.lib.makeTrack({ ...found, id: "sp_" + id, needsMatch: true, source: "spotify", provider: "spotify" });
          await api.player.playList([track], 0, { source: "spotify" });
        } catch (e) {
          api.ui.toast(`Не получилось включить: ${e.message}`);
        }
      }
    });
    api.onDispose(site.detach);

    api.addSearchProvider({
      id: "spotify",
      name: "Spotify",
      short: "Spotify",
      color: "#1ed760",
      icon: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.6 14.4a.6.6 0 0 1-.9.2c-2.4-1.5-5.4-1.8-9-1a.6.6 0 1 1-.2-1.2c3.9-.9 7.3-.5 10 1.1.3.2.4.6.1.9zm1.2-2.7a.8.8 0 0 1-1 .3c-2.7-1.7-6.9-2.2-10.2-1.2a.8.8 0 1 1-.4-1.5c3.7-1.1 8.3-.6 11.4 1.4.3.2.4.7.2 1zm.1-2.8C14.6 9 9.3 8.8 6.2 9.7a.9.9 0 1 1-.5-1.8c3.5-1 9.3-.8 13.1 1.4a.9.9 0 0 1-.9 1.6z"/></svg>',
      priority: 1.5,
      picker: true,
      whole: site.whole,
      more: t => Crystal.services.spotify?.more(t),
      search: async () => []
    });
  }
});

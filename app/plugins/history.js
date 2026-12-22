Crystal.plugin({
  id: "history",
  name: "История",
  icon: "🕘",
  description: "Плейлист «Недавно слушал» слева: все, что играло дольше 15 секунд, самое свежее сверху. Хранит 200 последних песен",
  inspired: "History in Sidebar для Spicetify",
  tags: ["Удобство"],
  defaultEnabled: true,
  start(api) {
    let list = api.storage.get("list", []);
    let counted = null;
    const track = x => api.lib.byId(x.id) || api.lib.makeTrack({ ...x });
    api.on("time", now => {
      const t = api.player.current();
      if (!t || now < 15 || counted === t.id) return;
      counted = t.id;
      list = [api.lib.packTrack(t), ...list.filter(x => x.id !== t.id)].slice(0, 200);
      api.storage.set("list", list);
    });
    api.on("trackchange", () => { counted = null; });
    api.ui.addPlaylist({
      id: "history",
      name: "Недавно слушал",
      color: "linear-gradient(135deg, #8e8e8e, #2b2b2b)",
      tracks: () => list.map(track),
      onDelete: () => { list = []; api.storage.set("list", list); api.ui.toast("История очищена"); api.ui.navigate("home"); }
    });
  }
});

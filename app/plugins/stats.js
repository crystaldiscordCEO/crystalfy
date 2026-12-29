Crystal.plugin({
  id: "stats",
  name: "Статистика прослушиваний",
  icon: "📊",
  description: "Считает, сколько ты слушаешь: топ треков и артистов, минуты за неделю, серия дней подряд. Добавляет плейлист «На повторе». Все хранится только у тебя",
  inspired: "Spicetify Stats и Spotify Wrapped",
  tags: ["Интерфейс"],
  defaultEnabled: true,
  start(api) {
    const { esc } = api.ui;
    let data = api.storage.get("data", { tracks: {}, artists: {}, days: {} });
    api.storage.watch("data", next => { data = next; dirty = false; });
    [["Неоновый дождь", "Crystal Waves"], ["Северное сияние", "Aurora Kid"], ["Полночный экспресс", "Synth Rider"], ["Кристальная пыль", "Lumen"]].forEach(([title, artist]) => {
      const key = api.lib.trackKey({ title, artist });
      const old = data.tracks[key];
      if (!old) return;
      delete data.tracks[key];
      data.artists[artist] = (data.artists[artist] || 0) - old.sec;
      if (data.artists[artist] < 1) delete data.artists[artist];
    });
    let last = null;
    let dirty = false;

    const two = n => String(n).padStart(2, "0");
    const day = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

    const squeeze = m => {
      const best = (list, n, weight) => Object.fromEntries(Object.entries(list).sort((a, b) => weight(b[1]) - weight(a[1])).slice(0, n));
      m.songs = m.songs || Object.keys(m.tracks).length;
      m.people = m.people || Object.keys(m.artists).length;
      m.tracks = best(m.tracks, 40, v => v[0]);
      m.artists = best(m.artists, 20, v => v);
    };
    const month = () => {
      const id = day().slice(0, 7);
      if (data.months?.[id]) return data.months[id];
      const first = !data.months;
      data.months ||= {};
      Object.values(data.months).forEach(squeeze);
      const made = data.months[id] = { sec: 0, plays: 0, tracks: {}, artists: {}, hours: Array(24).fill(0) };
      const days = Object.keys(data.days);
      if (first && days.length && days.every(d => d.startsWith(id))) {
        made.sec = Object.values(data.days).reduce((a, b) => a + b, 0);
        made.artists = { ...data.artists };
        Object.entries(data.tracks).forEach(([k, r]) => { made.tracks[k] = [r.sec, r.plays]; made.plays += r.plays; });
      }
      return made;
    };
    month();

    api.on("time", now => {
      const t = api.player.current();
      if (!t || api.audio.paused) { last = now; return; }
      const delta = last === null ? 0 : now - last;
      last = now;
      if (delta <= 0 || delta > 2) return;
      const k = api.lib.trackKey(t);
      const m = month();
      (m.tracks[k] ||= [0, 0])[0] += delta;
      m.artists[t.artist] = (m.artists[t.artist] || 0) + delta;
      m.hours[new Date().getHours()] += delta;
      m.sec += delta;
      const rec = data.tracks[k] ||= { title: t.title, artist: t.artist, sec: 0, plays: 0 };
      rec.sec += delta;
      data.artists[t.artist] = (data.artists[t.artist] || 0) + delta;
      data.days[day()] = (data.days[day()] || 0) + delta;
      dirty = true;
    });
    api.on("trackchange", t => {
      last = null;
      const k = api.lib.trackKey(t);
      const m = month();
      (m.tracks[k] ||= [0, 0])[1]++;
      m.plays++;
      const rec = data.tracks[k] ||= { title: t.title, artist: t.artist, sec: 0, plays: 0 };
      rec.plays++;
      rec.at = Date.now();
      dirty = true;
    });
    const save = () => { if (dirty) { api.storage.set("data", data); dirty = false; } };
    api.interval(save, 10000);
    api.on("flush", save);
    api.onDispose(save);

    const streak = () => {
      let n = 0;
      const d = new Date();
      while (data.days[day(d)] > 30) { n++; d.setDate(d.getDate() - 1); }
      return n;
    };

    const top = () => Object.values(data.tracks).sort((a, b) => b.sec - a.sec);

    api.ui.addPlaylist({
      id: "on-repeat",
      name: "На повторе",
      color: "linear-gradient(135deg, #ff6b6b, #f7b733)",
      tracks: () => top().slice(0, 10).map(r => api.state.tracks.find(t => t.title === r.title && t.artist === r.artist)).filter(Boolean)
    });

    api.ui.addPage({
      id: "stats",
      title: "Статистика",
      icon: '<svg viewBox="0 0 24 24"><path d="M4 20V10h3v10zm6.5 0V4h3v16zM17 20v-7h3v7z"/></svg>',
      render(view) {
        save();
        const total = Object.values(data.days).reduce((a, b) => a + b, 0);
        const tracks = top().slice(0, 8);
        const maxT = tracks[0]?.sec || 1;
        const artists = Object.entries(data.artists).sort((a, b) => b[1] - a[1]).slice(0, 6);
        const maxA = artists[0]?.[1] || 1;
        const week = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return { label: d.toLocaleDateString(Crystal.lang.locale, { weekday: "short" }), v: data.days[day(d)] || 0 }; });
        const maxW = Math.max(60, ...week.map(w => w.v));
        const rows = list => `<div class="tally">${list.map(([name, sec, note, max]) => `<div style="--p:${(sec / max * 100).toFixed(1)}%"><b translate="no">${esc(name)}</b><span>${Math.round(sec / 60)} мин</span>${note ? `<small translate="no">${esc(note)}</small>` : ""}<i></i></div>`).join("")}</div>`;
        const fact = (value, name) => `<div><b>${value}</b><small>${name}</small></div>`;
        const best = Math.max(...week.map(w => w.v));
        view.innerHTML = `<div class="stat-head"><div><h1>Статистика</h1><div class="sub">Считается на этом компьютере</div></div><button class="btn" data-recap>Итоги месяца</button></div>
          <div class="facts">${fact(total < 600 ? (total / 60).toFixed(1) : Math.round(total / 60), "Минут прослушано")}${fact(Object.keys(data.tracks).length, "Разных треков")}${fact(streak(), "Дней подряд")}</div>
          <h3>Эта неделя</h3>
          <div class="week">${week.map(w => `<div class="${w.v && w.v === best ? "top" : ""}" style="--p:${(w.v / maxW * 100).toFixed(1)}%"><i></i><b>${Math.round(w.v / 60)}</b><span>${w.label}</span></div>`).join("")}</div>
          <div class="halves">
            <section><h3>Топ треков</h3>${tracks.length ? rows(tracks.map(t => [t.title, t.sec, t.artist, maxT])) : '<div class="empty">Включи любую песню, и она появится здесь</div>'}</section>
            <section><h3>Топ артистов</h3>${artists.length ? rows(artists.map(([a, s]) => [a, s, "", maxA])) : '<div class="empty">Пока пусто</div>'}</section>
          </div>`;
        view.querySelector("[data-recap]").onclick = () => api.ui.navigate("page", "recap");
      }
    });
  }
});

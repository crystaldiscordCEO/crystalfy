Crystal.plugin({
  id: "advice",
  name: "Crystalfy советует",
  icon: "💿",
  description: "Песни от Crystalfy на главной странице. Меняются сами, обновлять плеер для этого не нужно",
  inspired: "рекомендации редакции в музыкальных сервисах",
  tags: ["Интерфейс"],
  defaultEnabled: true,
  start(api) {
    const SOURCE = "https://raw.githubusercontent.com/crystaldiscordCEO/crystalfy/main/home.json";
    const HOUR = 60 * 60 * 1000;
    const PLAY = '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg>';
    const PAUSE = '<svg viewBox="0 0 24 24"><path d="M7 5h3.6v14H7zm6.4 0H17v14h-3.6z"/></svg>';
    const { esc, fmt } = api.ui;
    const box = document.createElement("section");
    box.className = "advices";
    box.hidden = true;
    let songs = [];
    let asked = 0;

    api.ui.css(`
      .advices { display: flex; flex-wrap: wrap; gap: 8px; }
      .advices[hidden] { display: none; }
      .advice { position: relative; display: grid; grid-template-columns: 64px minmax(0, 1fr) 40px; flex: 1.5 1 340px; min-width: 0; gap: 16px; align-items: center; padding: 9px 16px 9px 9px; border: 1px solid var(--line); border-radius: var(--r-l); background: var(--surface); text-align: left; transition: background var(--fast); }
      .advice:hover { background: var(--surface-2); }
      .advice .cover { width: 64px; height: 64px; border-radius: 8px; }
      .advice small { display: block; color: var(--muted); font-size: 13px; }
      .advice b { display: block; font-size: 16px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .advice p { color: var(--muted); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .advice i { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; background: var(--surface-2); }
      .advice.on i { background: var(--text); color: var(--bg); }
      .advice.also { flex: 1 1 250px; }
    `);

    const own = (address, start) => (String(address).startsWith(start) ? address : "");
    const read = song => {
      const { ref, title, artist, duration, art, link } = song || {};
      if (!/^\d+$/.test(ref) || !title || !artist) return null;
      return api.lib.byId(`sc_${ref}`) || api.lib.makeTrack({
        id: `sc_${ref}`,
        ref,
        title: String(title),
        artist: String(artist),
        album: "SoundCloud",
        duration: Number(duration) || 0,
        art: own(art, "https://i1.sndcdn.com/"),
        link: own(link, "https://soundcloud.com/"),
        engine: "soundcloud",
        source: "soundcloud",
        provider: "soundcloud"
      });
    };

    const chosen = song => api.player.current()?.id === song.id;
    const paint = () => songs.forEach((song, i) => {
      const card = box.children[i];
      const sounds = chosen(song) && !api.audio.paused;
      card.classList.toggle("on", chosen(song));
      card.setAttribute("aria-label", `${sounds ? "Пауза" : "Слушать"}: ${song.title}, ${song.artist}`);
      card.innerHTML = `<div class="cover" style="background:${song.cover.tile}"></div>
        <div>${i ? "" : "<small>Crystalfy советует</small>"}<b translate="no">${esc(song.title)}</b><p>${esc(song.artist)}${song.duration ? ` · ${fmt(song.duration)}` : ""}</p></div>
        <i>${sounds ? PAUSE : PLAY}</i>`;
    });

    const cardOf = (song, i) => {
      const card = document.createElement("button");
      card.className = i ? "advice also" : "advice";
      card.addEventListener("click", () => { chosen(song) ? api.player.toggle() : api.player.playList(songs, i); });
      return card;
    };
    const show = file => {
      songs = [file?.song].concat(file?.more).map(read).filter(Boolean);
      box.replaceChildren(...songs.map(cardOf));
      box.hidden = !songs.length;
      paint();
    };
    const ask = async () => {
      if (Date.now() - asked < HOUR) return;
      asked = Date.now();
      try {
        const answer = await fetch(SOURCE, { cache: "no-cache" });
        if (!answer.ok) throw new Error(answer.status);
        const file = await answer.json();
        api.storage.set("file", file);
        show(file);
      } catch (e) {
        asked = 0;
        console.warn("[advice]", e.message);
      }
    };

    ["play", "pause", "trackchange"].forEach(name => api.on(name, paint));
    api.on("home", () => {
      api.ui.$("#homeTop").append(box);
      ask();
    });
    api.onDispose(() => box.remove());
    show(api.storage.get("file", null));
    ask();
  }
});

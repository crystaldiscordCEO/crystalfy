Crystal.plugin({
  id: "wave",
  name: "Моя волна",
  icon: "🌊",
  description: "Бесконечное радио по твоему вкусу. Само подбирает следующие треки, учится на лайках и пропусках, а ты выбираешь, откуда брать музыку и какой у волны характер",
  inspired: "Моя волна в Яндекс Музыке и Spotify Radio",
  tags: ["Поиск", "Удобство"],
  defaultEnabled: true,
  start(api) {
    const { esc } = api.ui;
    const ICON = {
      play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg>',
      pause: '<svg viewBox="0 0 24 24"><path d="M7 5h3.5v14H7zm6.5 0H17v14h-3.5z"/></svg>',
      gear: '<svg viewBox="0 0 24 24"><path d="m19.4 13 .1-1-.1-1 2.1-1.6-2-3.5-2.5 1a7 7 0 0 0-1.7-1L15 3.3h-4l-.4 2.6a7 7 0 0 0-1.7 1l-2.5-1-2 3.5L6.5 11l-.1 1 .1 1-2.1 1.6 2 3.5 2.5-1c.5.4 1.1.7 1.7 1l.4 2.6h4l.4-2.6c.6-.3 1.2-.6 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg>',
      ban: '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 2a7 7 0 0 1 5.6 11.2L7.8 6.4A7 7 0 0 1 12 5zM6.4 7.8l9.8 9.8A7 7 0 0 1 6.4 7.8z"/></svg>'
    };
    const SOURCES = [
      { id: "soundcloud", name: "SoundCloud", hint: "полные треки, нужны ключи" },
      { id: "audius", name: "Audius", hint: "полные треки" },
      { id: "deezer", name: "Deezer", hint: "умные похожие артисты" },
      { id: "lastfm", name: "Last.fm", hint: "похожие артисты, нужен ключ" },
      { id: "youtube", name: "YouTube", hint: "тратит квоту ключа" }
    ];
    const MOODS = [
      { id: "mix", name: "Всё сразу" },
      { id: "favorite", name: "Любимое" },
      { id: "discover", name: "Незнакомое" },
      { id: "popular", name: "Популярное" }
    ];
    const FALLBACK_GENRES = ["pop", "rap", "electronic"];

    const sources = () => api.storage.get("sources", ["soundcloud", "audius", "deezer"]);
    const mood = () => api.storage.get("mood", "mix");
    const played = new Set(api.storage.get("played", []));
    const banned = new Set(api.storage.get("banned", []));
    const waveIds = new Set();
    let active = false;
    let loading = false;
    let filling = null;
    let settingsOpen = false;
    let banBtn = null;

    const taste = () => Crystal.services?.taste;
    const keyOf = t => api.lib.trackKey(t);
    const pick = (arr, n) => [...arr].sort(() => Math.random() - 0.5).slice(0, n);

    const jsonp = url => new Promise((resolve, reject) => {
      const cb = "cfwv" + Math.random().toString(36).slice(2);
      const s = document.createElement("script");
      const cleanup = () => { clearTimeout(timer); delete window[cb]; s.remove(); };
      const timer = setTimeout(() => { cleanup(); reject(new Error("нет ответа")); }, 9000);
      window[cb] = d => { cleanup(); resolve(d); };
      s.onerror = () => { cleanup(); reject(new Error("сеть недоступна")); };
      s.src = url + (url.includes("?") ? "&" : "?") + "output=jsonp&callback=" + cb;
      document.head.appendChild(s);
    });

    const deezerTrack = t => ({
      id: "dz_" + t.id,
      title: t.title_short || t.title,
      artist: t.artist?.name || "",
      album: t.album?.title || "",
      art: t.album?.cover_xl || t.album?.cover_big || "",
      duration: t.duration || 0,
      src: t.preview || null,
      preview: true,
      link: t.link,
      provider: "deezer",
      source: "deezer"
    });

    const deezer = async (seed, discover) => {
      const base = "https://api.deezer.com";
      if (seed.kind === "query") {
        const d = await jsonp(`${base}/search?q=${encodeURIComponent(seed.value)}&limit=25`);
        return pick(d.data || [], 4).map(deezerTrack);
      }
      const a = await jsonp(`${base}/search/artist?q=${encodeURIComponent(seed.value)}&limit=1`);
      const artist = a.data?.[0];
      if (!artist) return [];
      let ids = [artist.id];
      if (discover) {
        const rel = await jsonp(`${base}/artist/${artist.id}/related?limit=12`);
        ids = pick((rel.data || []).map(r => r.id), 2);
      }
      const tops = await Promise.all(ids.map(id => jsonp(`${base}/artist/${id}/top?limit=10`).catch(() => ({ data: [] }))));
      return tops.flatMap(d => pick(d.data || [], 2)).map(deezerTrack);
    };

    const lastfm = async seed => {
      const key = api.storage.get("lastfmKey", "");
      if (!key || seed.kind !== "artist") return [];
      const base = `https://ws.audioscrobbler.com/2.0/?format=json&api_key=${encodeURIComponent(key)}`;
      const sim = await (await fetch(`${base}&method=artist.getsimilar&limit=15&artist=${encodeURIComponent(seed.value)}`)).json();
      const names = pick((sim.similarartists?.artist || []).map(a => a.name), 2);
      const tops = await Promise.all(names.map(n => fetch(`${base}&method=artist.gettoptracks&limit=10&artist=${encodeURIComponent(n)}`).then(r => r.json()).catch(() => ({}))));
      return tops.flatMap(d => pick(d.toptracks?.track || [], 2)).map(t => ({
        id: "lf_" + (t.mbid || (t.artist?.name + "_" + t.name)).replace(/\W+/g, "_"),
        title: t.name,
        artist: t.artist?.name || "",
        needsMatch: true,
        link: t.url,
        source: "lastfm"
      }));
    };

    const catalog = async (id, seed) => {
      const p = Crystal.registry.search.get(id);
      if (!p) return [];
      const list = p.suggest ? await p.suggest(seed.value) : await p.search(seed.value);
      return pick(list.slice(0, 12), seed.kind === "artist" ? 3 : 4).map(t => ({ ...t, provider: id }));
    };

    const seeds = () => {
      const tz = taste();
      const prof = tz?.profile() || { genres: {}, artists: {} };
      const gs = tz ? tz.top(prof.genres, 4).map(([g]) => g) : [];
      const genres = (gs.length ? gs : FALLBACK_GENRES).filter(g => tz?.byId[g]);
      const known = tz ? tz.top(prof.artists, 15).map(([a]) => a) : [];
      const fresh = genres.flatMap(g => tz.byId[g].artists).filter(a => !(a in (prof.artists || {})));
      const queries = genres.flatMap(g => tz.byId[g].q);
      const A = list => list.map(value => ({ kind: "artist", value }));
      const Q = list => list.map(value => ({ kind: "query", value }));
      const m = mood();
      if (m === "favorite") return pick(A(known.length ? known : fresh), 4);
      if (m === "discover") return [...pick(A(fresh), 3), ...pick(A(known), 1).map(s => ({ ...s, related: true }))];
      if (m === "popular") return pick(Q(queries), 3);
      return [...pick(A(known), 2), ...pick(A(fresh), 2), ...pick(Q(queries), 1)];
    };

    const candidates = async (relaxed = false) => {
      const on = sources();
      const list = relaxed ? [...seeds(), ...pick(seeds(), 2)] : seeds();
      const jobs = list.flatMap(seed => on.map(src => {
        if (src === "deezer") return deezer(seed, seed.related || mood() === "discover");
        if (src === "lastfm") return lastfm(seed);
        return catalog(src, seed);
      }));
      const lists = await Promise.all(jobs.map(j => j.catch(() => [])));
      const perArtist = {};
      const seen = new Set();
      const out = [];
      for (const raw of pick(lists.flat(), 999)) {
        if (!raw?.title) continue;
        const t = api.lib.makeTrack(raw);
        const k = keyOf(t);
        const a = (t.artist || "").toLowerCase();
        if (seen.has(k) || banned.has(k) || (!relaxed && played.has(k))) continue;
        if (relaxed && played.has(k) && Math.random() < 0.5) continue;
        if ((perArtist[a] = (perArtist[a] || 0) + 1) > 2) continue;
        seen.add(k);
        out.push(t);
      }
      if (!out.length && !relaxed) return candidates(true);
      return out.slice(0, 10);
    };

    const remember = t => {
      played.add(keyOf(t));
      api.storage.set("played", [...played].slice(-400));
    };

    const upcoming = () => {
      const { ids, index } = api.player.queue();
      return ids.slice(index + 1).filter(id => waveIds.has(id)).map(id => api.lib.byId(id)).filter(Boolean);
    };

    const refill = async () => {
      if (filling || upcoming().length > 3) return filling;
      filling = candidates().then(list => {
        const queued = new Set(api.player.queue().ids);
        list = list.filter(t => !queued.has(t.id));
        list.forEach(t => waveIds.add(t.id));
        api.player.enqueue(list);
        paint();
      }).finally(() => { filling = null; });
      return filling;
    };

    const start = async () => {
      if (active) { api.player.toggle(); return; }
      if (loading) return;
      if (!sources().length) { api.ui.toast("Выбери, откуда брать треки"); settingsOpen = true; paint(); return; }
      loading = true;
      paint();
      try {
        const list = await candidates();
        if (!list.length) { api.ui.toast("Не нашлось треков. Добавь источник или проверь интернет"); return; }
        waveIds.clear();
        list.forEach(t => waveIds.add(t.id));
        active = true;
        await api.player.playList(list, 0);
      } finally {
        loading = false;
        paint();
      }
    };

    Crystal.services = Crystal.services || {};
    Crystal.services.wave = { start };
    api.onDispose(() => { delete Crystal.services.wave; });

    const card = api.ui.element(`<section class="wave-hero" hidden>
      <canvas class="wave-canvas"></canvas>
      <button class="wave-gear" data-wave-gear title="Настроить волну">${ICON.gear}</button>
      <div class="wave-core">
        <button class="wave-play" data-wave-play></button>
        <div class="wave-title"><h2>Моя волна</h2><p data-wave-sub></p></div>
      </div>
      <div class="wave-settings" data-wave-settings></div>
      <div class="wave-list" data-wave-list></div>
    </section>`);
    const canvas = card.querySelector("canvas");
    const ctx = canvas.getContext("2d");

    const paint = () => {
      kick();
      if (banBtn) banBtn.hidden = !active;
      const playing = active && !api.audio.paused;
      card.classList.toggle("live", playing);
      card.classList.toggle("loading", loading);
      card.querySelector("[data-wave-play]").innerHTML = playing ? ICON.pause : ICON.play;
      const cur = active && api.player.current();
      card.querySelector("[data-wave-sub]").textContent = loading ? "Подбираю музыку под тебя…" : cur ? `${cur.artist} · ${cur.title}` : "Музыка по твоему вкусу без конца";
      const set = card.querySelector("[data-wave-settings]");
      set.classList.toggle("open", settingsOpen);
      set.innerHTML = `<div><div class="wave-label">Характер</div>
        <div class="seg">${MOODS.map(m => `<button class="${mood() === m.id ? "active" : ""}" data-wave-mood="${m.id}">${m.name}</button>`).join("")}</div>
        <div class="wave-label">Откуда брать треки</div>
        <div class="wave-src">${SOURCES.map(s => `<button class="chip ${sources().includes(s.id) ? "active" : ""}" data-wave-src="${s.id}" title="${esc(s.hint)}"><i></i>${s.name}</button>`).join("")}</div>
        ${sources().includes("lastfm") ? `<div class="key-field"><input class="field" data-wave-lastfm placeholder="Last.fm API key" value="${esc(api.storage.get("lastfmKey", ""))}"></div>` : ""}</div>`;
      const ups = active ? upcoming().slice(0, 5) : [];
      card.querySelector("[data-wave-list]").innerHTML = ups.length ? `<div class="wave-label">В волне</div>${ups.map(t => `<div class="wave-row" data-wave-go="${esc(t.id)}">
          <div class="cover" style="background:${t.cover.css}"></div>
          <div class="wave-meta"><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></div>
          <button class="icon ${api.player.isLiked(t) ? "on" : ""}" data-wave-like="${esc(t.id)}" title="Нравится">${api.player.isLiked(t) ? Crystal.icons.heart : Crystal.icons.heartLine}</button>
          <button class="icon" data-wave-ban="${esc(t.id)}" title="Не предлагать">${ICON.ban}</button>
        </div>`).join("")}` : "";
    };

    let raf = 0;
    let lastFrame = 0;
    let energy = 0.25;
    const draw = now => {
      raf = 0;
      if (document.hidden || !card.isConnected) return;
      const idle = !(active && !api.audio.paused) && !loading && Math.abs(energy - 0.25) < 0.01;
      if (!idle || !lastFrame) raf = requestAnimationFrame(draw);
      const beat = Math.floor(now / 33.4);
      if (beat === lastFrame) return;
      lastFrame = beat;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const dpr = Math.min(devicePixelRatio, 2);
      if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const target = active && !api.audio.paused ? 1 : loading ? 0.6 : 0.25;
      energy += (target - energy) * 0.05;
      const t = now / 1000;
      const color = getComputedStyle(card).getPropertyValue("--wave").trim() || "#ffffff";
      const lines = 7;
      for (let i = 0; i < lines; i++) {
        const k = i / (lines - 1);
        ctx.beginPath();
        ctx.lineWidth = i === 3 ? 2 : 1;
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.12 + (1 - Math.abs(k - 0.5) * 2) * 0.55;
        for (let x = 0; x <= w; x += 6) {
          const u = x / w;
          const env = Math.sin(Math.PI * u) ** 2;
          const pulse = 1 + 0.25 * Math.sin(t * 4.2) * energy;
          const y = h / 2 + env * pulse * energy * h * 0.32 * (Math.sin(u * 7 + t * (0.9 + k) + k * 2.2) * 0.7 + Math.sin(u * 13 - t * 1.6 + k) * 0.3) * (0.4 + k * 0.6);
          x ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };
    function kick() { if (!raf) raf = requestAnimationFrame(draw); }
    kick();
    document.addEventListener("visibilitychange", kick);
    api.onDispose(() => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", kick);
    });

    api.on("home", el => {
      card.hidden = false;
      const hero = el.parentNode.querySelector(":scope > .hero");
      (hero || el).before(card);
      paint();
    });

    api.on("trackchange", t => {
      if (!t) return;
      if (waveIds.has(t.id)) {
        active = true;
        remember(t);
        refill();
      } else active = false;
      paint();
    });
    api.on("play", paint);
    api.on("pause", paint);
    api.on("matched", paint);
    api.on("like", paint);

    const onClick = e => {
      const el = e.target;
      if (!card.contains(el)) return;
      if (el.closest("[data-wave-play]")) { start(); return; }
      if (el.closest("[data-wave-gear]")) { settingsOpen = !settingsOpen; paint(); return; }
      const m = el.closest("[data-wave-mood]");
      if (m) {
        api.storage.set("mood", m.dataset.waveMood);
        if (active) {
          const ids = upcoming().map(t => t.id);
          ids.forEach(id => waveIds.delete(id));
          api.player.dequeue(ids);
          refill();
        }
        paint();
        return;
      }
      const s = el.closest("[data-wave-src]");
      if (s) {
        const set = new Set(sources());
        set.has(s.dataset.waveSrc) ? set.delete(s.dataset.waveSrc) : set.add(s.dataset.waveSrc);
        api.storage.set("sources", [...set]);
        paint();
        return;
      }
      const like = el.closest("[data-wave-like]");
      if (like) { const t = api.lib.byId(like.dataset.waveLike); if (t) api.player.toggleLike(t); return; }
      const ban = el.closest("[data-wave-ban]");
      if (ban) {
        const t = api.lib.byId(ban.dataset.waveBan);
        if (!t) return;
        banned.add(keyOf(t));
        api.storage.set("banned", [...banned].slice(-500));
        waveIds.delete(t.id);
        api.player.dequeue([t.id]);
        taste()?.bump(t, -4);
        api.ui.toast("Больше не предложу этот трек");
        refill().then(paint);
        paint();
        return;
      }
      const go = el.closest("[data-wave-go]");
      if (go) {
        const list = upcoming();
        const i = list.findIndex(t => t.id === go.dataset.waveGo);
        if (i >= 0) api.player.playList(list, i);
      }
    };
    const onInput = e => {
      if (e.target.matches("[data-wave-lastfm]")) api.storage.set("lastfmKey", e.target.value.trim());
    };
    document.addEventListener("click", onClick);
    document.addEventListener("change", onInput);
    api.onDispose(() => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("change", onInput);
      card.remove();
    });

    banBtn = api.ui.addPlayerButton({
      title: "Не предлагать этот трек",
      icon: ICON.ban,
      onClick: () => {
        const t = api.player.current();
        if (!t || !active) return;
        banned.add(keyOf(t));
        api.storage.set("banned", [...banned].slice(-500));
        taste()?.bump(t, -4);
        api.player.next();
      }
    });
    api.ui.addCommand({ title: "Включить мою волну", run: () => { if (!active) start(); else api.player.play(); } });
  }
});

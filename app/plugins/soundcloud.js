Crystal.plugin({
  id: "soundcloud",
  name: "SoundCloud",
  icon: "☁️",
  description: "Поиск по SoundCloud и полные треки через официальный плеер SoundCloud. Там много русского рэпа, андеграунда и ремиксов. Нужны бесплатные ключи приложения SoundCloud",
  inspired: "SoundCloud API и Widget API",
  tags: ["Поиск"],
  defaultEnabled: true,
  start(api) {
    const { esc } = api.ui;
    let token = api.storage.get("token", null);
    let widget = null;
    let iframe = null;
    let paused = true;
    let cur = 0;
    let dur = 0;
    let volume = api.audio.volume;
    let apiReady = null;

    const card = api.ui.element('<div class="yt-card sc-card" hidden></div>');
    api.ui.css(".sc-card { height: 166px; }");

    const scFetch = (url, opts = {}) => api.lib.netFetch(url, opts);

    const getToken = async () => {
      if (token && token.exp > Date.now() + 60000) return token.value;
      const id = api.storage.get("clientId", "");
      const secret = api.storage.get("clientSecret", "");
      if (!id || !secret) throw Object.assign(new Error("вставь Client ID и Client Secret в настройках плагина SoundCloud"), { needsKey: true });
      const r = await scFetch("https://secure.soundcloud.com/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json; charset=utf-8", Authorization: "Basic " + btoa(id + ":" + secret) },
        body: "grant_type=client_credentials"
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.access_token) throw new Error("SoundCloud не принял ключи, проверь их");
      token = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
      api.storage.set("token", token);
      return token.value;
    };

    const mapTrack = x => ({
      id: "sc_" + x.id,
      title: x.title,
      artist: x.user?.username || "SoundCloud",
      album: x.genre || "SoundCloud",
      genre: x.genre || "",
      art: (x.artwork_url || x.user?.avatar_url || "").replace("-large", "-t500x500"),
      duration: (x.duration || 0) / 1000,
      engine: "soundcloud",
      ref: String(x.id),
      link: x.permalink_url || "",
      source: "soundcloud",
      provider: "soundcloud"
    });

    const collect = async (url, total, onProgress) => {
      await loadScript();
      const frame = document.createElement("iframe");
      frame.style.cssText = "position:fixed;left:0;top:0;width:300px;height:150px;opacity:0;pointer-events:none;z-index:-1";
      frame.src = `https://w.soundcloud.com/player/?auto_play=false&url=${encodeURIComponent(url)}`;
      document.body.appendChild(frame);
      try {
        const w = SC.Widget(frame);
        const wait = ms => new Promise(r => setTimeout(r, ms));
        const ready = await Promise.race([new Promise(r => w.bind(SC.Widget.Events.READY, () => r(true))), wait(20000)]);
        if (!ready) throw new Error("SoundCloud не отвечает, попробуй еще раз");
        const read = () => Promise.race([new Promise(r => w.getSounds(r)), wait(5000).then(() => [])]);
        let best = [];
        let quiet = Date.now();
        while (Date.now() - quiet < 5000 && best.length < 5000) {
          const list = (await read()).filter(x => x?.title);
          if (list.length > best.length) {
            best = list;
            quiet = Date.now();
            onProgress(best.length);
          }
          if (total && best.length >= total) break;
          await wait(500);
        }
        return best.map(x => {
          const t = mapTrack(x);
          if (x.full_duration) t.duration = x.full_duration / 1000;
          if (x.policy === "SNIP") t.preview = true;
          if (x.policy === "BLOCK") Object.assign(t, { engine: undefined, ref: undefined, needsMatch: true });
          return t;
        });
      } finally {
        frame.remove();
      }
    };

    Crystal.services = Crystal.services || {};
    Crystal.services.soundcloud = {
      collect
    };
    api.onDispose(() => { delete Crystal.services.soundcloud; });

    const searchSC = async (q, limit = 20) => {
      const t = await getToken();
      const r = await scFetch(`https://api.soundcloud.com/tracks?q=${encodeURIComponent(q)}&limit=${limit}&access=playable&linked_partitioning=true`, { headers: { Authorization: "OAuth " + t, Accept: "application/json; charset=utf-8" } });
      if (r.status === 401) { token = null; api.storage.set("token", null); throw new Error("ключ устарел, попробуй еще раз"); }
      if (!r.ok) throw new Error(`ошибка ${r.status}`);
      const j = await r.json();
      return (j.collection || j || []).map(mapTrack);
    };

    api.addSearchProvider({ id: "soundcloud", name: "SoundCloud", short: "SoundCloud", color: "#ff5500", priority: 0, search: q => searchSC(q) });

    api.addUpgrader({
      id: "soundcloud",
      order: 1,
      async find(t) {
        if (!api.storage.get("clientId", "")) return null;
        const norm = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
        const list = await searchSC(`${t.artist} ${t.title}`, 8);
        const hit = list.find(x => x.duration > 60 && norm(x.title).includes(norm(t.title)));
        if (!hit) return null;
        return { engine: "soundcloud", ref: hit.ref, link: hit.link, duration: hit.duration, src: null, provider: "soundcloud" };
      }
    });

    const trackUrl = ref => `https://w.soundcloud.com/player/?url=${encodeURIComponent("https://api.soundcloud.com/tracks/" + ref)}&auto_play=false&visual=true&show_comments=false&show_reposts=false&hide_related=true&show_teaser=false`;

    const loadScript = () => apiReady ||= new Promise((resolve, reject) => {
      if (window.SC?.Widget) { resolve(); return; }
      const s = document.createElement("script");
      s.src = "https://w.soundcloud.com/player/api.js";
      s.onload = resolve;
      s.onerror = () => { apiReady = null; reject(new Error("SoundCloud недоступен")); };
      document.head.appendChild(s);
    });

    const bind = () => {
      const E = SC.Widget.Events;
      widget.bind(E.PLAY, () => {
        paused = false;
        widget.getDuration(ms => { dur = ms / 1000; emit("loadedmetadata"); });
        emit("play");
      });
      widget.bind(E.PAUSE, () => { paused = true; emit("pause"); });
      widget.bind(E.FINISH, () => { paused = true; emit("ended"); });
      widget.bind(E.PLAY_PROGRESS, e => { cur = e.currentPosition / 1000; emit("timeupdate"); });
      widget.bind(E.ERROR, () => emit("error"));
    };

    const engine = {
      get currentTime() { return cur; },
      set currentTime(v) { cur = v; widget?.seekTo(v * 1000); },
      get duration() { return dur; },
      get paused() { return paused; },
      get volume() { return volume; },
      set volume(v) { volume = v; widget?.setVolume(Math.round(v * 100)); },
      async load(t) {
        card.hidden = false;
        cur = 0;
        dur = t.duration || 0;
        paused = true;
        await loadScript();
        if (!widget) {
          iframe = document.createElement("iframe");
          iframe.allow = "autoplay";
          iframe.src = trackUrl(t.ref);
          card.appendChild(iframe);
          widget = SC.Widget(iframe);
          await new Promise(r => widget.bind(SC.Widget.Events.READY, r));
          bind();
        } else {
          await new Promise(r => widget.load("https://api.soundcloud.com/tracks/" + t.ref, { auto_play: false, visual: true, show_comments: false, hide_related: true, callback: r }));
        }
        widget.setVolume(Math.round(volume * 100));
      },
      play() { widget?.play(); return Promise.resolve(); },
      pause() { widget?.pause(); },
      stop() { paused = true; widget?.pause(); card.hidden = true; }
    };

    const emit = api.addEngine("soundcloud", engine);

    this.settings = el => {
      el.innerHTML = `<div class="key-field"><input class="field" data-k="clientId" placeholder="Client ID" value="${esc(api.storage.get("clientId", ""))}"></div>
        <div class="key-field"><input class="field" type="password" data-k="clientSecret" placeholder="Client Secret" value="${esc(api.storage.get("clientSecret", ""))}"><button class="btn ghost">Сохранить</button></div>
        <div class="hint">Ключи бесплатные: войди на <a href="https://soundcloud.com/you/apps" target="_blank" rel="noopener">soundcloud.com/you/apps</a>, нажми Register a new application и скопируй Client ID и Client Secret. Хранятся только у тебя на компьютере.</div>`;
      el.querySelector("button").onclick = () => {
        el.querySelectorAll("[data-k]").forEach(i => api.storage.set(i.dataset.k, i.value.trim()));
        token = null;
        api.storage.set("token", null);
        api.ui.toast("Ключи SoundCloud сохранены");
      };
    };
  }
});

Crystal.plugin({
  id: "youtube",
  name: "YouTube",
  icon: "▶️",
  description: "Полные треки почти любых артистов. Официальные клипы находит без ключа по открытой базе Wikidata, с бесплатным ключом от Google ищет по всему YouTube. Играет через официальный плеер, который по правилам YouTube должен оставаться видимым",
  inspired: "YouTube IFrame API",
  tags: ["Поиск"],
  defaultEnabled: true,
  start(api) {
    const { esc } = api.ui;
    let player = null;
    let active = null;
    let ready = null;
    let paused = true;
    let volume = api.audio.volume;
    let timer = 0;
    let pending = null;

    const card = api.ui.element('<div class="yt-card" hidden><div id="ytMount"></div></div>');

    const decode = s => { const t = document.createElement("textarea"); t.innerHTML = s; return t.value; };

    const iso = d => {
      const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(d || "") || [];
      return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
    };

    const split = (title, channel) => {
      const clean = title.replace(/\s*[([](official|music|lyric|audio|video|hd|4k|клип|премьера)[^)\]]*[)\]]/gi, "").trim();
      const m = clean.split(/\s+[-–]\s+/);
      if (m.length > 1) return { artist: m[0].trim(), title: m.slice(1).join(" - ").trim() };
      return { artist: channel.replace(/\s*-\s*Topic$/i, "").replace(/VEVO$/i, "").trim(), title: clean };
    };

    const searchYouTube = async (q, limit = 15) => {
        const key = api.storage.get("key", "");
        if (!key) throw Object.assign(new Error("вставь бесплатный API ключ в настройках плагина YouTube"), { needsKey: true });
        const base = "https://www.googleapis.com/youtube/v3";
        const r = await fetch(`${base}/search?part=snippet&type=video&videoEmbeddable=true&videoCategoryId=10&maxResults=${limit}&q=${encodeURIComponent(q)}&key=${encodeURIComponent(key)}`);
        const j = await r.json();
        if (!r.ok) throw new Error(j.error?.message || `ошибка ${r.status}`);
        const items = j.items || [];
        const ids = items.map(i => i.id.videoId).join(",");
        const durations = {};
        if (ids) {
          const d = await fetch(`${base}/videos?part=contentDetails&id=${ids}&key=${encodeURIComponent(key)}`).then(x => x.json()).catch(() => ({}));
          (d.items || []).forEach(v => { durations[v.id] = iso(v.contentDetails?.duration); });
        }
        return items.map(i => {
          const sn = i.snippet;
          const names = split(decode(sn.title), decode(sn.channelTitle));
          return {
            id: "yt_" + i.id.videoId,
            title: names.title,
            artist: names.artist,
            album: "YouTube",
            art: sn.thumbnails?.high?.url || sn.thumbnails?.medium?.url || "",
            duration: durations[i.id.videoId] || 0,
            engine: "youtube",
            ref: i.id.videoId,
            link: "https://www.youtube.com/watch?v=" + i.id.videoId,
            source: "youtube"
          };
        }).filter(t => !t.duration || t.duration < 1200);
    };

    api.addSearchProvider({
      id: "youtube",
      name: "YouTube",
      short: "YouTube",
      color: "#ff3b30",
      icon: '<svg viewBox="0 0 24 24"><path d="M21.6 7.2a2.6 2.6 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4a2.6 2.6 0 0 0-1.8 1.8A27 27 0 0 0 2 12a27 27 0 0 0 .4 4.8 2.6 2.6 0 0 0 1.8 1.8c1.6.4 7.8.4 7.8.4s6.2 0 7.8-.4a2.6 2.6 0 0 0 1.8-1.8A27 27 0 0 0 22 12a27 27 0 0 0-.4-4.8zM10 15V9l5.2 3z"/></svg>',
      priority: 1,
      trust: 2,
      pause: 900,
      locked: () => !api.storage.get("key", ""),
      setup: el => this.settings(el),
      search: q => searchYouTube(q)
    });

    api.addUpgrader({
      id: "youtube",
      order: 6,
      costly: true,
      ready: () => !!api.storage.get("key", ""),
      async find(t) {
        const list = await searchYouTube(`${t.artist} ${t.title}`, 5);
        const hit = list.find(x => x.duration > 60) || list[0];
        if (!hit) return null;
        return { engine: "youtube", ref: hit.ref, link: hit.link, duration: hit.duration, src: null, provider: "youtube" };
      }
    });

    const wikidata = async (artist, title) => {
      const text = s => JSON.stringify(s);
      const query = `SELECT ?s ?v (GROUP_CONCAT(DISTINCT ?name; separator="\\n") AS ?names) WHERE {
        SERVICE wikibase:mwapi { bd:serviceParam wikibase:endpoint "www.wikidata.org"; wikibase:api "Search"; mwapi:srsearch ${text(`${title.replace(/["\\:]/g, " ")} haswbstatement:P1651`)}; mwapi:srlimit "20". ?s wikibase:apiOutputItem mwapi:title. }
        ?s wdt:P1651 ?v; wdt:P175 ?p; wdt:P31 ?kind. ?p rdfs:label|skos:altLabel ?who. FILTER(LCASE(STR(?who)) = ${text(artist.toLowerCase())}) FILTER(?kind != wd:Q482994)
        ?s rdfs:label|skos:altLabel ?name } GROUP BY ?s ?v LIMIT 20`;
      const r = await api.lib.netFetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`);
      if (!r.ok) throw new Error(`Wikidata: ${r.status}`);
      return (await r.json()).results.bindings.map(x => ({ video: x.v.value, names: x.names.value.split("\n") }));
    };

    api.addUpgrader({
      id: "youtube-clip",
      order: 5,
      async find(t) {
        if (!t.artist || !t.title || t.source === "youtube") return null;
        const artist = t.artist.split(/,\s|\s&\s|\sfeat/i)[0];
        const want = api.lib.songNames(t.title, t.artist);
        const hits = (await wikidata(artist, want[0] || t.title)).filter(x => !t.badRefs?.includes(x.video) && x.names.some(n => api.lib.songNames(n, t.artist).some(y => want.includes(y))));
        const alive = await Promise.all(hits.slice(0, 4).map(x => api.lib.netFetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${x.video}`)}`).then(r => r.ok, () => false)));
        const hit = hits.find((x, i) => alive[i]);
        return hit ? { engine: "youtube", ref: hit.video, link: `https://www.youtube.com/watch?v=${hit.video}`, duration: t.full || t.duration, src: null, provider: "youtube" } : null;
      }
    });

    const loadApi = () => {
      if (ready) return ready;
      ready = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("YouTube не отвечает")), 12000);
        if (location.protocol === "file:") {
          api.ui.toast("YouTube не играет из файла. Открой Crystalfy как приложение");
        }
        const done = () => {
          player = new YT.Player("ytMount", {
            width: "356",
            height: "200",
            videoId: active,
            playerVars: { playsinline: 1, rel: 0, modestbranding: 1, ...(location.protocol.startsWith("http") ? { origin: location.origin } : {}) },
            events: {
              onReady: () => { clearTimeout(timer); player.setVolume(Math.round(volume * 100)); resolve(); },
              onStateChange: onState,
              onError: onError
            }
          });
        };
        if (window.YT?.Player) { done(); return; }
        const prev = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => { prev?.(); done(); };
        const s = document.createElement("script");
        s.src = "https://www.youtube.com/iframe_api";
        s.onerror = () => { ready = null; reject(new Error("YouTube недоступен")); };
        document.head.appendChild(s);
      });
      ready.catch(() => { ready = null; });
      return ready;
    };

    const tick = () => emit("timeupdate");
    const onState = e => {
      if (e.data === 1) {
        paused = false;
        clearInterval(timer);
        timer = setInterval(tick, 250);
        emit("loadedmetadata");
        emit("play");
        pending?.();
        pending = null;
      } else if (e.data === 2) {
        paused = true;
        clearInterval(timer);
        emit("pause");
      } else if (e.data === 0) {
        paused = true;
        clearInterval(timer);
        emit("ended");
      }
    };

    const onError = e => {
      const msg = { 2: "неверная ссылка", 5: "ошибка плеера", 100: "видео удалено", 101: "автор запретил встраивание", 150: "автор запретил встраивание", 153: "нужен запуск как приложение" }[e.data] || "ошибка " + e.data;
      paused = true;
      clearInterval(timer);
      if (!active) return;
      active = null;
      console.warn("youtube", msg);
      emit("error");
    };

    const engine = {
      get currentTime() { return player?.getCurrentTime?.() || 0; },
      set currentTime(v) { player?.seekTo?.(v, true); },
      get duration() { return player?.getDuration?.() || 0; },
      get paused() { return paused; },
      get volume() { return volume; },
      set volume(v) { volume = v; player?.setVolume?.(Math.round(v * 100)); },
      async load(t) {
        card.hidden = false;
        active = t.ref;
        await loadApi();
        paused = true;
        if (active) player.cueVideoById(active);
      },
      play() {
        if (!player) return Promise.resolve();
        player.playVideo();
        return new Promise(r => { pending = r; setTimeout(r, 3000); });
      },
      pause() { player?.pauseVideo?.(); },
      stop() {
        clearInterval(timer);
        paused = true;
        active = null;
        player?.stopVideo?.();
        card.hidden = true;
      }
    };

    const emit = api.addEngine("youtube", engine);
    api.onDispose(() => { clearInterval(timer); player?.destroy?.(); });

    this.settings = el => {
      const key = api.storage.get("key", "");
      el.innerHTML = `<div class="key-field"><input class="field" type="password" placeholder="YouTube Data API ключ" value="${esc(key)}"><button class="btn ghost">Сохранить</button></div>
        <div class="hint">Как получить ключ за 2 минуты: зайди в <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noopener">Google Cloud Console</a>, включи YouTube Data API v3, затем Credentials, Create credentials, API key. Бесплатно хватает примерно на 100 поисков в день. Ключ хранится только у тебя на компьютере.</div>`;
      el.querySelector("button").onclick = () => {
        api.storage.set("key", el.querySelector("input").value.trim());
        api.ui.toast("Ключ сохранен");
        Crystal.ui.searchAgain();
      };
    };
  }
});

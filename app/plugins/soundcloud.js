Crystal.plugin({
  id: "soundcloud",
  name: "SoundCloud",
  icon: "☁️",
  description: "Полные треки через официальный плеер SoundCloud. Без ключей находит песни на страницах самих артистов, а страницы берет из открытых баз Wikidata и MusicBrainz. С ключами разработчика ищет по всему SoundCloud, включая ремиксы и каверы",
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

    const mapSound = x => {
      const t = { ...mapTrack(x), plays: x.playback_count || 0 };
      if (x.full_duration) t.duration = x.full_duration / 1000;
      if (x.policy === "SNIP") t.preview = true;
      if (x.policy === "BLOCK") Object.assign(t, { engine: undefined, ref: undefined, needsMatch: true });
      return t;
    };

    const collect = async (url, { total = 0, quiet: calm = 5000, max = 240000, onProgress = () => {}, until = () => false } = {}) => {
      await loadScript();
      const frame = document.createElement("iframe");
      frame.style.cssText = "position:fixed;left:0;top:0;width:300px;height:150px;opacity:0;pointer-events:none;z-index:-1";
      frame.src = `https://w.soundcloud.com/player/?auto_play=false&url=${encodeURIComponent(url)}`;
      document.body.appendChild(frame);
      try {
        const w = SC.Widget(frame);
        const wait = ms => new Promise(r => setTimeout(r, ms));
        const ready = await Promise.race([new Promise(r => w.bind(SC.Widget.Events.READY, () => r(true))), wait(9000)]);
        if (!ready) throw new Error("SoundCloud не отвечает, попробуй еще раз");
        const read = () => Promise.race([new Promise(r => w.getSounds(r)), wait(5000).then(() => [])]);
        let best = [];
        const started = Date.now();
        let quiet = started;
        while (Date.now() - quiet < calm && Date.now() - started < max && best.length < 5000) {
          const list = (await read()).filter(x => x?.title);
          if (list.length > best.length) {
            best = list;
            quiet = Date.now();
            onProgress(best.length, best.map(mapSound));
          }
          if (total && best.length >= total || until(best)) break;
          await wait(250);
        }
        return best.map(mapSound);
      } finally {
        frame.remove();
      }
    };

    Crystal.services = Crystal.services || {};
    Crystal.services.soundcloud = {
      collect
    };
    api.onDispose(() => { delete Crystal.services.soundcloud; });

    const norm = s => (s || "").toLowerCase().replace(/ё/g, "е").replace(/(?<=\p{L})!(?=\p{L})/gu, "i").replace(/\$/g, "s").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    const hasKeys = () => !!(api.storage.get("clientId", "") && api.storage.get("clientSecret", ""));
    const MONTH = 30 * 24 * 60 * 60 * 1000;
    const profiles = api.storage.get("profiles", {});
    const catalogs = new Map();
    const mbQueue = [];
    let mbBusy = false;

    const mbNext = async () => {
      if (mbBusy || !mbQueue.length) return;
      mbBusy = true;
      const { path, resolve, reject } = mbQueue.pop();
      try {
        const load = () => api.lib.netFetch(`https://musicbrainz.org/ws/2/${path}&fmt=json`);
        let r = await load();
        if (r.status === 503) {
          await new Promise(done => setTimeout(done, 1200));
          r = await load();
        }
        if (!r.ok) throw new Error(`MusicBrainz: ${r.status}`);
        resolve(await r.json());
      } catch (e) { reject(e); }
      setTimeout(() => { mbBusy = false; mbNext(); }, 1100);
    };

    const musicBrainz = path => new Promise((resolve, reject) => {
      mbQueue.push({ path, resolve, reject });
      if (mbQueue.length > 3) mbQueue.shift().reject(new Error("MusicBrainz: устаревший запрос"));
      mbNext();
    });

    let directory = null;
    const artistsMap = () => directory ||= fetch("data/artists.txt").then(r => r.text()).then(text => {
      const map = new Map();
      text.split("\n").forEach(line => {
        const [name, slugs, aliases] = line.split("|");
        const urls = slugs.split(",").map(x => "https://soundcloud.com/" + x);
        [name, ...(aliases || "").split(",")].forEach(n => { const k = norm(n); if (k && !map.has(k)) map.set(k, urls); });
      });
      return map;
    }).catch(() => { directory = null; return new Map(); });

    const knownProfiles = async artist => {
      const key = norm(artist);
      const near = (await artistsMap()).get(key);
      if (near) return near;
      const known = profiles[key];
      return known && Date.now() - known.at < MONTH ? known.urls : null;
    };

    const profilesOf = async artist => {
      const known = await knownProfiles(artist);
      if (known) return known;
      const key = norm(artist);
      const found = await musicBrainz(`artist?query=${encodeURIComponent(`artist:"${artist.replace(/["\\]/g, " ")}"`)}&limit=6`);
      const same = (found.artists || []).filter(a => [a.name, a["sort-name"], ...(a.aliases || []).map(x => x.name)].some(n => norm(n) === key)).slice(0, 2);
      let urls = [];
      for (const a of same) {
        const full = await musicBrainz(`artist/${a.id}?inc=url-rels`);
        urls = (full.relations || []).filter(x => !x.ended).map(x => x.url?.resource || "").filter(u => /^https?:\/\/(www\.)?soundcloud\.com\/[^/]+\/?$/.test(u)).slice(0, 2).map(u => u.replace(/^http:/, "https:").replace("//www.", "//").replace(/\/$/, ""));
        if (urls.length) break;
      }
      profiles[key] = { at: Date.now(), urls };
      api.storage.set("profiles", profiles);
      return urls;
    };

    const catalogOf = (url, onPart) => {
      let entry = catalogs.get(url);
      if (!entry) {
        if (catalogs.size > 40) catalogs.delete(catalogs.keys().next().value);
        entry = { watch: new Set() };
        entry.job = collect(url, { quiet: 2500, max: 14000, onProgress: (n, list) => entry.watch.forEach(fn => fn(list)) }).finally(() => entry.watch.clear());
        entry.job.then(list => { if (!list.length) catalogs.delete(url); }, () => catalogs.delete(url));
        catalogs.set(url, entry);
      }
      if (onPart) entry.watch.add(onPart);
      return entry.job;
    };

    const sameSong = (list, title, artist, seconds) => {
      const want = norm(title.replace(/[([](feat|ft|prod|with)\b[^)\]]*[)\]]/gi, ""));
      if (!want) return null;
      const who = norm(artist);
      return list.find(x => {
        const have = norm(x.title.replace(/[([](feat|ft|prod|with)\b[^)\]]*[)\]]/gi, "")).replace(who + " ", "");
        return x.engine && !x.preview && have === want && (!seconds || Math.abs(x.duration - seconds) < 12);
      }) || null;
    };

    const namedIn = async words => {
      const map = await artistsMap();
      const out = [];
      for (let size = Math.min(4, words.length); size; size--) {
        for (let i = 0; i + size <= words.length; i++) {
          const urls = map.get(words.slice(i, i + size).join(" "));
          if (urls) out.push({ urls, rest: words.filter((_, n) => n < i || n >= i + size) });
        }
      }
      return out.slice(0, 3);
    };

    const searchArtists = async (q, onPart = () => {}) => {
      const words = norm(api.lib.aliasOf(q)?.full || q).split(" ").filter(Boolean);
      const found = new Map();
      const has = (t, w) => ` ${norm(t.title)} ${norm(t.artist)}`.includes(" " + w);
      const ranked = () => [...found.values()].sort((a, b) => a.rank - b.rank || b.track.plays - a.track.plays).slice(0, 40).map(x => x.track);
      const add = (list, rest, titles) => {
        list.filter(t => t.engine).forEach(t => {
          const exact = rest.every(w => has(t, w));
          if (!exact && !titles.some(x => x.length > 2 && norm(t.title).includes(x))) return;
          const extra = rest.length ? norm(t.title).split(" ").filter(w => !words.includes(w)).length : 0;
          found.set(t.id, { track: t, rank: (exact ? 0 : 100) + extra });
        });
        return ranked();
      };
      const pull = (urls, rest, titles) => Promise.all(urls.map(url => catalogOf(url, list => {
        const now = add(list, rest, titles);
        if (now.length) onPart(now);
      }).then(list => add(list, rest, titles)).catch(e => console.warn("soundcloud", e.message))));
      const named = await namedIn(words);
      const direct = Promise.all(named.map(x => pull(x.urls, x.rest, [])));
      await Promise.race([direct, new Promise(r => setTimeout(r, 3500))]);
      if (found.size || api.lib.aliasOf(q)) await direct;
      if (!found.size && named.length && api.lib.aliasOf(q)) {
        await pull(named[0].urls, [], []);
        return ranked().map(t => ({ ...t, loose: true }));
      }
      if (!found.size && words.join("").length > 2) {
        const lists = await Promise.allSettled(["deezer", "apple"].map(id => api.lib.searchIn(id, q)));
        const catalog = lists.flatMap(l => l.value || []).filter(t => words.every(w => has(t, w)));
        const artists = [...new Map(catalog.map(t => t.artist.split(/,\s|\s&\s|\sfeat/i)[0]).map(a => [norm(a), a])).values()].slice(0, 10);
        const known = await Promise.all(artists.map(async artist => ({ artist, urls: await knownProfiles(artist) })));
        const pullArtist = (artist, urls) => {
          const who = norm(artist).split(" ");
          const titles = catalog.filter(t => norm(t.artist).startsWith(norm(artist))).map(t => norm(t.title));
          return pull(urls.slice(0, 1), words.filter(w => !who.includes(w)), titles);
        };
        const near = known.filter(x => x.urls?.length).slice(0, 4);
        const far = known.filter(x => !x.urls).slice(0, near.length ? 1 : 2);
        await Promise.all([
          ...near.map(x => pullArtist(x.artist, x.urls)),
          ...far.map(async x => pullArtist(x.artist, await profilesOf(x.artist).catch(() => [])))
        ]);
      }
      return ranked();
    };

    const suggest = async q => {
      const urls = (await artistsMap()).get(norm(q));
      return urls ? (await catalogOf(urls[0])).filter(t => t.engine && !t.preview).slice(0, 12) : [];
    };

    const searchSC = async (q, limit = 20) => {
      const t = await getToken();
      const r = await scFetch(`https://api.soundcloud.com/tracks?q=${encodeURIComponent(q)}&limit=${limit}&access=playable&linked_partitioning=true`, { headers: { Authorization: "OAuth " + t, Accept: "application/json; charset=utf-8" } });
      if (r.status === 401) { token = null; api.storage.set("token", null); throw new Error("ключ устарел, попробуй еще раз"); }
      if (!r.ok) throw new Error(`ошибка ${r.status}`);
      const j = await r.json();
      return (j.collection || j || []).map(mapTrack);
    };

    api.addSearchProvider({
      id: "soundcloud",
      name: "SoundCloud",
      short: "SoundCloud",
      color: "#ff5500",
      icon: '<svg viewBox="0 0 24 24"><path d="M2 15.5h1v-4H2zm2 1h1v-6H4zm2 0h1V9H6zm2 0h1V8.5H8zm2 0h1V7.5h-1zm2 0h7.5a3 3 0 0 0 0-6 3.4 3.4 0 0 0-1 .2A5 5 0 0 0 12 6.8z"/></svg>',
      priority: 0,
      trust: 2,
      pause: 400,
      empty: "Не нашел на страницах артистов в SoundCloud. Попробуй написать имя артиста вместе с названием",
      slow: () => !hasKeys(),
      suggest: q => hasKeys() ? searchSC(q) : suggest(q),
      search: (q, onPart) => hasKeys() ? searchSC(q) : searchArtists(q, onPart)
    });

    api.addUpgrader({
      id: "soundcloud",
      order: 1,
      async find(t) {
        if (!hasKeys()) return null;
        const list = await searchSC(`${t.artist} ${t.title}`, 8);
        const hit = list.find(x => x.duration > 60 && norm(x.title).includes(norm(t.title)));
        if (!hit) return null;
        return { engine: "soundcloud", ref: hit.ref, link: hit.link, duration: hit.duration, src: null, provider: "soundcloud" };
      }
    });

    api.addUpgrader({
      id: "soundcloud-artist",
      order: 3,
      async find(t) {
        if (hasKeys() || !t.artist || t.source === "soundcloud") return null;
        const seconds = t.full || (t.duration > 31 ? t.duration : 0);
        const look = async () => {
          const urls = await profilesOf(t.artist.split(/,\s|\s&\s|\sfeat/i)[0]);
          const hit = await new Promise(done => {
            const check = list => { const x = sameSong(list, t.title, t.artist, seconds); if (x) done(x); };
            Promise.allSettled(urls.map(url => catalogOf(url, check).then(check))).then(() => done(null));
          });
          return hit && { engine: "soundcloud", ref: hit.ref, link: hit.link, duration: hit.duration, src: null, provider: "soundcloud" };
        };
        return Promise.race([look(), new Promise(r => setTimeout(() => r(null), 10000))]);
      }
    });

    const trackUrl = ref => `https://w.soundcloud.com/player/?url=${encodeURIComponent("https://api.soundcloud.com/tracks/" + ref)}&auto_play=false&visual=true&show_comments=false&show_reposts=false&hide_related=true&show_teaser=false`;

    const loadScript = () => apiReady ||= new Promise((resolve, reject) => {
      if (window.SC?.Widget) { resolve(); return; }
      const s = document.createElement("script");
      const fail = () => { clearTimeout(timer); apiReady = null; s.remove(); reject(new Error("SoundCloud недоступен, проверь интернет или VPN")); };
      const timer = setTimeout(fail, 7000);
      s.src = "https://w.soundcloud.com/player/api.js";
      s.onload = () => { clearTimeout(timer); resolve(); };
      s.onerror = fail;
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
          iframe.allow = "autoplay; encrypted-media";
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
        <div class="hint">Ключи не обязательны: без них ищу на страницах артистов. С ключами ищу по всему SoundCloud, но их дают только с подпиской Artist Pro. Если она есть, войди на <a href="https://soundcloud.com/you/apps" target="_blank" rel="noopener">soundcloud.com/you/apps</a>, нажми Register a new application и скопируй Client ID и Client Secret. Хранятся только у тебя на компьютере.</div>`;
      el.querySelector("button").onclick = () => {
        el.querySelectorAll("[data-k]").forEach(i => api.storage.set(i.dataset.k, i.value.trim()));
        token = null;
        api.storage.set("token", null);
        api.ui.toast("Ключи SoundCloud сохранены");
        Crystal.ui.searchAgain();
      };
    };
  }
});

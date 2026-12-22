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

    const holder = api.ui.element('<div class="sc-holder" aria-hidden="true"></div>');
    api.ui.css(".sc-holder { position: fixed; left: 0; top: 0; width: 300px; height: 166px; opacity: 0; pointer-events: none; z-index: -1; }");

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
      tags: x.tag_list || "",
      plays: x.playback_count || 0,
      art: (x.artwork_url || x.user?.avatar_url || "").replace("-large", "-t500x500"),
      duration: (x.duration || 0) / 1000,
      engine: "soundcloud",
      ref: String(x.id),
      link: x.permalink_url || "",
      source: "soundcloud",
      provider: "soundcloud"
    });

    const mapSound = x => {
      const t = mapTrack(x);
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
        const list = best.map(mapSound);
        keepSeen(list);
        return list;
      } finally {
        frame.remove();
      }
    };

    Crystal.services = Crystal.services || {};
    Crystal.services.soundcloud = {
      collect
    };
    api.onDispose(() => { delete Crystal.services.soundcloud; });

    const { norm, latin, lead, links, directory, finder, wider } = Crystal.artists;
    const hasKeys = () => !!(api.storage.get("clientId", "") && api.storage.get("clientSecret", ""));
    const MONTH = 30 * 24 * 60 * 60 * 1000;
    const profiles = api.storage.get("profiles", {});
    const catalogs = new Map();

    const artistsMap = directory("data/artists.txt", slug => "https://soundcloud.com/" + slug);

    const knownProfiles = async artist => {
      const key = norm(artist);
      const known = profiles[key];
      if (known?.picked) return known.urls;
      const near = (await artistsMap()).get(key);
      if (near) return near;
      return known && Date.now() - known.at < MONTH ? known.urls : null;
    };

    const guessProfiles = async artist => {
      const name = latin(artist);
      const joined = name.replace(/ /g, "");
      const dashed = name.replace(/ /g, "-");
      const slugs = [...new Set([joined, dashed, joined + "music", dashed + "-music", joined + "official", dashed + "-official"])].filter(x => /^[a-z0-9-]{3,40}$/.test(x));
      const hits = await Promise.all(slugs.map(async slug => {
        const url = `https://soundcloud.com/${slug}`;
        const r = await api.lib.netFetch(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(url)}`).catch(() => null);
        const j = r?.ok ? await r.json().catch(() => null) : null;
        return j && latin(j.title) === name ? url : null;
      }));
      return hits.filter(Boolean).slice(0, 3);
    };

    const profilesOf = async artist => {
      const known = await knownProfiles(artist);
      if (known) return known;
      const key = norm(artist);
      const guessed = await guessProfiles(artist);
      if (guessed.length) {
        profiles[key] = { at: Date.now(), urls: guessed };
        api.storage.set("profiles", profiles);
        return guessed;
      }
      const urls = (await links(artist)).map(u => u.replace("//www.", "//")).filter(u => /^https:\/\/soundcloud\.com\/[^/]+$/.test(u)).slice(0, 2);
      profiles[key] = { at: Date.now(), urls };
      api.storage.set("profiles", profiles);
      return urls;
    };

    const catalogOf = (url, onPart) => {
      let entry = catalogs.get(url);
      if (!entry) {
        if (catalogs.size > 40) catalogs.delete(catalogs.keys().next().value);
        entry = { watch: new Set() };
        entry.job = collect(url, { quiet: 2500, max: 24000, onProgress: (n, list) => entry.watch.forEach(fn => fn(list)) }).finally(() => entry.watch.clear());
        entry.job.then(list => { if (!list.length) catalogs.delete(url); }, () => catalogs.delete(url));
        catalogs.set(url, entry);
      }
      if (onPart) entry.watch.add(onPart);
      return entry.job;
    };

    const sameSong = (list, title, artist, seconds) => {
      const want = api.lib.songNames(title, artist);
      return list.find(x => x.engine && !x.preview && (!seconds || Math.abs(x.duration - seconds) < 12) && api.lib.songNames(x.title, artist).some(n => want.includes(n))) || null;
    };

    const slugOf = title => latin(title.replace(/\s*[([].*$/, "")).replace(/ /g, "-");
    const guessTrack = async (track, page) => {
      const link = `${page}/${slugOf(track.title)}`;
      const r = await api.lib.netFetch(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(link)}`);
      const j = r.ok ? await r.json() : null;
      const ref = j?.html?.match(/tracks(?:%2F|\/)(\d+)/)?.[1];
      if (!ref) return null;
      return { id: "sc_" + ref, title: track.title, artist: track.artist, album: "SoundCloud", art: j.thumbnail_url || track.art, duration: track.full || track.duration, engine: "soundcloud", ref, link, source: "soundcloud", provider: "soundcloud", plays: 0 };
    };

    const SEEN_LIMIT = 30000;
    const seen = new Map(api.storage.get("picks", []).map(t => [t.id, t]));
    const shelf = () => new Promise((resolve, reject) => {
      const r = indexedDB.open("crystalfy-soundcloud", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("seen");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const shelfDo = async (mode, run) => {
      const db = await shelf();
      try {
        return await new Promise((resolve, reject) => {
          const job = run(db.transaction("seen", mode).objectStore("seen"));
          job.onsuccess = () => resolve(job.result);
          job.onerror = () => reject(job.error);
        });
      } finally { db.close(); }
    };
    const seenReady = shelfDo("readonly", box => box.get("tracks")).then(list => (list || []).forEach(t => { if (!seen.has(t.id)) seen.set(t.id, t); }), () => {});
    let keeping = 0;
    const keepSeen = list => {
      const before = seen.size;
      list.forEach(t => { if (t.engine === "soundcloud" && t.ref && !t.preview && !seen.has(t.id)) seen.set(t.id, t); });
      if (seen.size === before) return;
      clearTimeout(keeping);
      keeping = setTimeout(async () => {
        await seenReady;
        for (const id of seen.keys()) { if (seen.size <= SEEN_LIMIT) break; seen.delete(id); }
        shelfDo("readwrite", box => box.put([...seen.values()], "tracks")).catch(e => console.warn("soundcloud", e.message));
      }, 4000);
    };
    const nicks = new Map();
    const nickPages = name => {
      if (!nicks.has(name)) nicks.set(name, (async () => {
        const plainName = latin(name);
        const slugs = [...new Set([plainName.replace(/ /g, ""), plainName.replace(/ /g, "-"), plainName.replace(/ /g, "_")])].filter(x => /^[a-z0-9_-]{3,25}$/.test(x));
        const pages = await Promise.all(slugs.map(async slug => {
          const url = `https://soundcloud.com/${slug}`;
          const r = await api.lib.netFetch(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(url)}`).catch(() => null);
          return r?.ok ? url : null;
        }));
        return pages.filter(Boolean);
      })());
      return nicks.get(name);
    };
    const LINK = /^https?:\/\/(?:www\.|m\.)?soundcloud\.com\/([\w-]+)(?:\/([\w-]+))?/i;
    const find = finder({
      id: "soundcloud",
      directory: artistsMap,
      picked: name => profiles[name]?.picked ? profiles[name].urls : null,
      saved: () => [...seen.values()],
      nick: nickPages,
      known: knownProfiles,
      resolve: profilesOf,
      catalog: catalogOf,
      guess: guessTrack
    });
    const around = wider({ known: async artist => (await artistsMap()).get(norm(artist)) || null, catalog: catalogOf });
    const searchArtists = async (q, onPart = () => {}) => {
      const link = q.trim().match(LINK);
      if (!link) { await seenReady; return find(q, onPart); }
      const url = `https://soundcloud.com/${link[1]}${link[2] ? "/" + q.trim().split(/[?#]/)[0].split("/").slice(4).join("/") : ""}`;
      const found = await collect(url, { quiet: 2500, max: 14000, onProgress: (n, list) => onPart(list) });
      if (link[2] && found.length) catalogOf(`https://soundcloud.com/${link[1]}`).catch(() => {});
      return found;
    };

    const more = async track => {
      const page = track.link?.match(/^https:\/\/soundcloud\.com\/[\w-]+/)?.[0];
      const near = await Crystal.services.similar?.artists(track.artist).catch(() => []) || [];
      const pages = (await Promise.all(near.map(knownProfiles))).filter(u => u?.length).slice(0, 4).map(u => u[0]);
      const lists = await Promise.all([page, ...pages].filter(Boolean).map(url => catalogOf(url).catch(() => [])));
      const [own, ...others] = lists.map(list => list.filter(t => t.engine && !t.preview).sort((a, b) => b.plays - a.plays).slice(0, 14).sort(() => Math.random() - .5));
      const rest = others.flatMap(list => list.slice(0, 4)).sort(() => Math.random() - .5);
      const out = [];
      while (out.length < 24 && (own?.length || rest.length)) out.push(...(own || []).splice(0, 1), ...rest.splice(0, 1));
      return out;
    };

    const suggest = async q => {
      const urls = (await artistsMap()).get(norm(q));
      return urls ? (await catalogOf(urls[0])).filter(t => t.engine && !t.preview).slice(0, 12) : [];
    };

    const nextPages = new Map();
    const askSC = async url => {
      const t = await getToken();
      const r = await scFetch(url, { headers: { Authorization: "OAuth " + t, Accept: "application/json; charset=utf-8" } });
      if (r.status === 401) { token = null; api.storage.set("token", null); throw new Error("ключ устарел, попробуй еще раз"); }
      if (!r.ok) throw new Error(`ошибка ${r.status}`);
      return r.json();
    };
    const searchSC = async (q, limit = 200) => {
      const j = await askSC(`https://api.soundcloud.com/tracks?q=${encodeURIComponent(q)}&limit=${limit}&access=playable&linked_partitioning=true`);
      nextPages.set(q, j.next_href || null);
      const list = (j.collection || j || []).map(mapTrack);
      keepSeen(list);
      return list;
    };
    const nextSC = async q => {
      const url = nextPages.get(q);
      if (!url || new URL(url).host !== "api.soundcloud.com") return null;
      const j = await askSC(url);
      nextPages.set(q, j.next_href || null);
      return (j.collection || []).map(mapTrack);
    };

    const CLOUD = '<svg viewBox="0 0 24 24"><path d="M2 15.5h1v-4H2zm2 1h1v-6H4zm2 0h1V9H6zm2 0h1V8.5H8zm2 0h1V7.5h-1zm2 0h7.5a3 3 0 0 0 0-6 3.4 3.4 0 0 0-1 .2A5 5 0 0 0 12 6.8z"/></svg>';

    api.addSearchProvider({
      id: "soundcloud",
      name: "SoundCloud",
      short: "SoundCloud",
      color: "#ff5500",
      icon: CLOUD,
      outside: q => `https://soundcloud.com/search/sounds?q=${encodeURIComponent(q)}`,
      pure: true,
      more,
      priority: 0,
      trust: 2.8,
      pause: 400,
      empty: "Не нашел такого в SoundCloud. Если у тебя есть ссылка на трек, вставь ее в поиск",
      slow: () => !hasKeys(),
      suggest: q => hasKeys() ? searchSC(q) : suggest(q),
      search: (q, onPart) => hasKeys() && !LINK.test(q.trim()) ? searchSC(q) : searchArtists(q, onPart),
      pages: () => hasKeys() ? 5 : 4,
      page: (q, n) => LINK.test(q.trim()) ? null : hasKeys() ? nextSC(q) : around(q, n)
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
        const urls = await profilesOf(lead(t.artist));
        const hit = await new Promise(done => {
          const check = list => { const x = sameSong(list, t.title, t.artist, seconds); if (x) done(x); };
          Promise.allSettled(urls.map(url => catalogOf(url, check).then(check))).then(() => done(null));
        });
        return hit && { engine: "soundcloud", ref: hit.ref, link: hit.link, duration: hit.duration, src: null, provider: "soundcloud" };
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
        cur = 0;
        dur = t.duration || 0;
        paused = true;
        await loadScript();
        if (!widget) {
          iframe = document.createElement("iframe");
          iframe.allow = "autoplay; encrypted-media";
          iframe.src = trackUrl(t.ref);
          iframe.tabIndex = -1;
          iframe.style.cssText = "width:100%;height:100%;border:0";
          holder.appendChild(iframe);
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
      stop() { paused = true; widget?.pause(); }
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

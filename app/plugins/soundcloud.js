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
      const known = profiles[key];
      if (known?.picked) return known.urls;
      const near = (await artistsMap()).get(key);
      if (near) return near;
      return known && Date.now() - known.at < MONTH ? known.urls : null;
    };

    const LATIN = { а: "a", б: "b", в: "v", г: "g", ґ: "g", д: "d", е: "e", є: "e", ж: "zh", з: "z", и: "i", і: "i", ї: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya" };
    const latin = s => norm(s).replace(/[а-яіїєґ]/g, c => LATIN[c] ?? c);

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

    const namedIn = async words => {
      const map = await artistsMap();
      const out = [];
      for (let size = Math.min(4, words.length); size; size--) {
        for (let i = 0; i + size <= words.length; i++) {
          const name = words.slice(i, i + size).join(" ");
          const urls = profiles[name]?.picked ? profiles[name].urls : map.get(name);
          if (urls) out.push({ urls, rest: words.filter((_, n) => n < i || n >= i + size) });
        }
      }
      if (!out.length) {
        const aliases = Object.entries(api.lib.aliases).map(([name, full]) => [name, map.get(norm(full))]).filter(x => x[1]);
        for (let i = 0; i < words.length && !out.length; i++) {
          const start = words.slice(i).join(" ");
          if (start.length < 3) break;
          const seen = new Set();
          for (const [name, urls] of [...aliases, ...map]) {
            if (!name.startsWith(start) || seen.has(urls[0])) continue;
            seen.add(urls[0]);
            out.push({ urls, rest: words.slice(0, i) });
            if (out.length === 3) break;
          }
        }
      }
      return out.slice(0, 3);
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

    let picks = api.storage.get("picks", []);
    const remember = (track, url) => {
      picks = [track, ...picks.filter(t => t.id !== track.id)].slice(0, 300);
      api.storage.set("picks", picks);
      const key = norm(track.artist);
      const page = url.split("/").slice(0, 4).join("/");
      const urls = [page, ...(profiles[key]?.urls || []).filter(u => u !== page)].slice(0, 2);
      profiles[key] = { at: Date.now(), urls, picked: true };
      api.storage.set("profiles", profiles);
    };

    const LINK = /^https?:\/\/(?:www\.|m\.)?soundcloud\.com\/([\w-]+)(?:\/([\w-]+))?/i;
    const searchArtists = async (q, onPart = () => {}) => {
      const link = q.trim().match(LINK);
      if (link) {
        const url = `https://soundcloud.com/${link[1]}${link[2] ? "/" + q.trim().split(/[?#]/)[0].split("/").slice(4).join("/") : ""}`;
        return collect(url, { quiet: 2500, max: 14000, onProgress: (n, list) => onPart(list) });
      }
      const words = norm(api.lib.aliasOf(q)?.full || q).split(" ").filter(Boolean);
      const found = new Map();
      const has = (t, w) => ` ${norm(t.title)} ${norm(t.artist)}`.includes(" " + w);
      const saved = picks.filter(t => words.length && words.every(w => has(t, w)));
      const ranked = () => {
        const list = [...found.values()].sort((a, b) => a.rank - b.rank || b.track.plays - a.track.plays).slice(0, 40).map(x => x.track);
        return [...saved, ...list.filter(t => !saved.some(s => s.id === t.id))];
      };
      if (saved.length) onPart(saved);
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
      await Promise.race([direct, new Promise(r => setTimeout(r, 1500))]);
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
          const rest = words.filter(w => !who.includes(w));
          catalog.filter(t => norm(t.artist).startsWith(norm(artist))).slice(0, 2).forEach(async t => {
            const hit = await guessTrack(t, urls[0]).catch(() => null);
            if (!hit || found.has(hit.id)) return;
            const list = add([hit], rest, titles);
            if (list.length) onPart(list);
          });
          return pull(urls.slice(0, 2), rest, titles);
        };
        const near = known.filter(x => x.urls?.length).slice(0, 4);
        const far = known.filter(x => !x.urls).slice(0, 4);
        await Promise.all([
          ...near.map(x => pullArtist(x.artist, x.urls)),
          ...far.map(async x => pullArtist(x.artist, await profilesOf(x.artist).catch(() => [])))
        ]);
      }
      if (!found.size && named.length) {
        await pull(named[0].urls, [], []);
        return ranked().map(t => ({ ...t, loose: true }));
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

    const native = window.__TAURI__?.core;
    const RESERVED = ["search", "discover", "you", "stream", "feed", "upload", "settings", "messages", "notifications", "charts", "pages", "tags", "people", "signin", "logout", "terms-of-use", "imprint", "jobs", "pro", "go", "download", "popular", "company"];
    const SECTIONS = ["sets", "tracks", "albums", "popular-tracks", "reposts", "likes", "followers", "following", "comments", "spotlight"];
    const trackPage = href => {
      const m = (href || "").match(/^https:\/\/soundcloud\.com\/([\w-]+)\/([\w-]+)\/?(?:[?#].*)?$/);
      return m && !RESERVED.includes(m[1]) && !SECTIONS.includes(m[2]) ? `https://soundcloud.com/${m[1]}/${m[2]}` : null;
    };

    const HINT = "Нажми на название трека, и он включится в Crystalfy";
    let whole = api.storage.get("whole", false);
    let site = null;

    const searchPage = q => `https://soundcloud.com/search/sounds?q=${encodeURIComponent(q)}`;
    const areaOf = el => {
      const r = el.getBoundingClientRect();
      const box = $view().getBoundingClientRect();
      const y = Math.max(r.top, box.top);
      return { x: Math.round(r.left), y: Math.round(y), width: Math.round(r.width), height: Math.round(Math.min(r.bottom, box.bottom) - y) };
    };
    const $view = () => document.querySelector("#view");
    const uncovered = (el, a) => [[.5, .5], [.04, .08], [.96, .08], [.04, .92], [.96, .92]].every(([x, y]) => el.contains(document.elementFromPoint(a.x + a.width * x, a.y + a.height * y)));

    const closeSite = () => {
      site = null;
      native?.invoke("site_close").catch(() => {});
    };

    const tick = async () => {
      const el = document.querySelector("[data-sc-dock]");
      const q = document.querySelector("#search")?.value.trim();
      const area = el && areaOf(el);
      const shown = !!el && !document.hidden && area.height > 80 && uncovered(el, area);
      if (!site) {
        if (!shown || !q) return;
        site = { q, area: JSON.stringify(area), shown: true, typed: Date.now(), left: 0 };
        await native.invoke("site_open", { url: searchPage(q), title: "SoundCloud", area });
        return;
      }
      if (!shown) {
        site.left ||= Date.now();
        if (site.shown) { site.shown = false; await native.invoke("site_place", { area: null }); }
        else if (Date.now() - site.left > 60000) closeSite();
        return;
      }
      site.left = 0;
      if (!site.shown || site.area !== JSON.stringify(area)) {
        Object.assign(site, { shown: true, area: JSON.stringify(area) });
        await native.invoke("site_place", { area });
      }
      if (q && q !== site.want) Object.assign(site, { want: q, typed: Date.now() });
      if (q && q !== site.q && Date.now() - site.typed > 350) {
        site.q = q;
        await native.invoke("site_open", { url: searchPage(q), title: "SoundCloud", area });
        return;
      }
      const now = await native.invoke("site_url");
      if (!now) { site = null; return; }
      const page = trackPage(now);
      if (page && page !== site.page) {
        site.page = page;
        await native.invoke("site_open", { url: searchPage(site.q), title: "SoundCloud", area });
        pickFrom(page);
      } else if (!page) site.page = null;
    };

    let ticking = false;
    const clock = native && setInterval(async () => {
      if (ticking || !site && !document.querySelector("[data-sc-dock]")) return;
      ticking = true;
      try { await tick(); } catch (e) {
        console.warn("soundcloud", e);
        setWhole(false);
        api.ui.toast(`Не получилось открыть SoundCloud: ${e.message || e}`);
      }
      ticking = false;
    }, 120);

    const setWhole = on => {
      whole = on;
      api.storage.set("whole", on);
      if (!on) closeSite();
      Crystal.ui.searchAgain();
    };

    const pickFrom = async page => {
      api.ui.toast("Включаю трек из SoundCloud");
      try {
        const [sound] = await collect(page, { until: list => list.length > 0 });
        if (!sound?.engine) throw new Error("автор закрыл этот трек для других плееров");
        const track = api.lib.makeTrack({ ...sound, link: page });
        remember({ ...sound, link: page }, page);
        await api.player.playList([track], 0);
      } catch (e) {
        api.ui.toast(`Не получилось включить: ${e.message}`);
      }
    };

    const onSite = e => {
      const b = e.target.closest("[data-sc-site]");
      if (b && native) setWhole(true);
      else if (b) window.open(searchPage(b.dataset.scSite), "_blank", "noopener");
      else if (e.target.closest("[data-sc-back]")) setWhole(false);
    };
    document.addEventListener("click", onSite);
    api.onDispose(() => {
      document.removeEventListener("click", onSite);
      clearInterval(clock);
      closeSite();
    });
    const wholeView = () => `<div data-whole><div class="sc-head"><b>Весь SoundCloud</b><span>${HINT}</span><button class="chip" data-sc-back>Вернуть список</button></div><div class="sc-dock" data-sc-dock><i class="pl-spin"></i></div></div>`;
    api.ui.css(`.sc-head { display: flex; align-items: center; gap: 12px; margin: 14px 0 10px; }
      .sc-head span { flex: 1; color: var(--muted); font-size: 13px; }
      .sc-dock { display: grid; place-items: center; height: max(320px, calc(100vh - 390px)); border-radius: 14px; background: var(--surface); }`);
    api.ui.css(`.sc-site { display: grid; grid-template-columns: 40px 1fr 20px; gap: 14px; align-items: center; width: 100%; padding: 14px 18px; margin: 4px 0 14px; text-align: left; border-radius: 18px; background: var(--surface); border: 1px solid var(--line); transition: transform .3s var(--spring), background .3s; }
      .sc-site:hover { background: var(--surface-2); transform: translateY(-1px); }
      .sc-site:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
      .sc-site svg { width: 30px; height: 30px; fill: var(--text); }
      .sc-site svg:last-child { width: 18px; height: 18px; fill: var(--muted); }
      .sc-site b { display: block; font-size: 15px; }
      .sc-site small { color: var(--muted); font-size: 13px; }`);
    const CLOUD = '<svg viewBox="0 0 24 24"><path d="M2 15.5h1v-4H2zm2 1h1v-6H4zm2 0h1V9H6zm2 0h1V8.5H8zm2 0h1V7.5h-1zm2 0h7.5a3 3 0 0 0 0-6 3.4 3.4 0 0 0-1 .2A5 5 0 0 0 12 6.8z"/></svg>';

    api.addSearchProvider({
      id: "soundcloud",
      name: "SoundCloud",
      short: "SoundCloud",
      color: "#ff5500",
      icon: CLOUD,
      extra: q => hasKeys() ? "" : `<button class="sc-site" data-sc-site="${esc(q)}">${CLOUD}<span><b>Искать «${esc(q)}» на всем SoundCloud</b><small>Поиск самого SoundCloud откроется прямо здесь и будет искать, пока ты печатаешь</small></span><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7-1.4-1.4L13.2 12 7.6 6.4z"/></svg></button>`,
      whole: () => whole && native && !hasKeys() ? wholeView() : "",
      priority: 0,
      trust: 2,
      pause: 400,
      empty: "Не нашел на страницах артистов в SoundCloud. Нажми кнопку выше, чтобы искать на всем SoundCloud",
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
        const urls = await profilesOf(t.artist.split(/,\s|\s&\s|\sfeat/i)[0]);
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

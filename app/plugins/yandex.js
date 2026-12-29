Crystal.plugin({
  id: "yandex",
  name: "Яндекс Музыка",
  icon: "🟡",
  description: "Поиск по Яндекс Музыке прямо в плеере, без ключей и входа. Полную версию песни плеер находит на SoundCloud, YouTube или Audius. Если Яндекс закрыт в твоей стране, показывает общий каталог релизов из Deezer",
  inspired: "Яндекс Музыка",
  tags: ["Поиск"],
  defaultEnabled: true,
  start(api) {
    const HOSTS = new Set(["music.yandex.ru", "music.yandex.com", "music.yandex.kz", "music.yandex.by", "music.yandex.uz", "music.yandex.kg"]);
    const NUMBER = "[1-9]\\d{0,14}";
    const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
    const TRACK = new RegExp(`^/album/(${NUMBER})/track/(${NUMBER})/?$`);
    const EMBED = new RegExp(`^#track/(${NUMBER})/(${NUMBER})/?$`);
    const SINGLE = new RegExp(`^/track/(${NUMBER})/?$`);
    const ALBUM = new RegExp(`^/album/(${NUMBER})/?$`);
    const SHARED = new RegExp(`^/playlists/((?:[a-z]{2}\\.)?${UUID})/?$`, "i");
    const OWNED = new RegExp(`^/users/([A-Za-z0-9._-]{1,80})/playlists/(${NUMBER})/?$`);

    const pickLink = raw => {
      if (/^<iframe\b/i.test(raw)) {
        const tag = raw.slice(0, raw.indexOf(">") + 1);
        const found = [...tag.matchAll(/(?:^|\s)src\s*=\s*(["'])(https:\/\/music\.yandex\.[a-z]+\/[^"']+)\1/gi)];
        return found.length === 1 ? found[0][2].replace(/&amp;/g, "&") : "";
      }
      const text = raw.startsWith("<") && raw.endsWith(">") ? raw.slice(1, -1).trim() : raw;
      if (/^(?:https?:\/\/|music\.yandex\.)/i.test(text)) return text;
      const found = [...text.matchAll(/https:\/\/music\.yandex\.[a-z]+\/[^\s<>"']+/gi)];
      return found.length === 1 ? found[0][0].replace(/[),.;]+$/, "") : "";
    };

    const parse = raw => {
      if (typeof raw !== "string" || raw.length > 8192) return null;
      let text = pickLink(raw.trim());
      if (/^music\.yandex\.[a-z]+(?:\/|$)/i.test(text)) text = "https://" + text;
      if (text.length > 2048 || !/^https:\/\//i.test(text)) return null;
      let url;
      try { url = new URL(text); } catch { return null; }
      if (!HOSTS.has(url.hostname) || url.username || url.password || url.port) return null;
      const { origin, pathname, hash } = url;
      const pair = TRACK.exec(pathname) || (/^\/iframe\/?$/.test(pathname) ? EMBED.exec(hash) : null);
      if (pair) return { kind: "track", albumId: pair[1], trackId: pair[2], url: `${origin}/album/${pair[1]}/track/${pair[2]}`, embed: `${origin}/iframe/#track/${pair[1]}/${pair[2]}` };
      const single = SINGLE.exec(pathname);
      if (single) return { kind: "track", trackId: single[1], url: `${origin}/track/${single[1]}`, embed: null };
      const album = ALBUM.exec(pathname);
      if (album) return { kind: "album", albumId: album[1], url: `${origin}/album/${album[1]}`, embed: null, path: `albums/${album[1]}/with-tracks` };
      const shared = SHARED.exec(pathname)?.[1].toLowerCase();
      if (shared) return { kind: "playlist", url: `${origin}/playlists/${shared}`, embed: null, path: `playlist/${shared}` };
      const owned = OWNED.exec(pathname);
      if (owned) return { kind: "playlist", url: `${origin}/users/${owned[1]}/playlists/${owned[2]}`, embed: null, path: `users/${owned[1]}/playlists/${owned[2]}` };
      return null;
    };

    const QUICK = 6000;
    const PART = 200;
    const PROBLEMS = {
      401: "Этот плейлист закрыт. Открой его в Яндекс Музыке, включи доступ по ссылке и попробуй еще раз",
      403: "Этот плейлист закрыт. Открой его в Яндекс Музыке, включи доступ по ссылке и попробуй еще раз",
      404: "Яндекс Музыка не нашла такой плейлист. Проверь ссылку и что доступ по ссылке открыт",
      451: "Яндекс Музыка закрыта в твоей стране"
    };
    const ask = async (path, opts) => {
      const r = await api.lib.netFetch(`https://api.music.yandex.net/${path}`, opts);
      if (!r.ok) throw Object.assign(new Error(PROBLEMS[r.status] || `Яндекс Музыка ответила ошибкой ${r.status}, попробуй чуть позже`), { status: r.status });
      return (await r.json()).result;
    };

    const image = uri => uri ? "https://" + uri.replace(/^(https?:)?\/\//, "").replace("%%", "400x400") : "";
    const toTrack = t => ({
      id: "ya_" + t.id,
      title: t.version ? `${t.title} (${t.version})` : t.title,
      artist: (t.artists || []).map(a => a.name).filter(Boolean).slice(0, 2).join(", ") || "Неизвестный артист",
      album: t.albums?.[0]?.title || "",
      art: image(t.coverUri || t.ogImage),
      duration: (t.durationMs || 0) / 1000,
      genre: t.albums?.[0]?.genre || "",
      link: t.albums?.[0]?.id ? `https://music.yandex.ru/album/${t.albums[0].id}/track/${t.id}` : `https://music.yandex.ru/track/${t.id}`,
      ref: String(t.id),
      source: "yandex",
      provider: "yandex",
      needsMatch: true
    });
    const toTracks = list => (list || []).filter(t => t?.id && t.title).map(toTrack);

    const DOORS = [
      async (q, n) => toTracks((await ask(`search/instant/mixed?type=track&page=${n}&pageSize=36&nocorrect=false&withBestResults=false&text=${encodeURIComponent(q)}`, { timeoutMs: QUICK }))?.results?.map(x => x.track)),
      async (q, n) => toTracks((await ask(`search?type=track&page=${n}&nocorrect=false&text=${encodeURIComponent(q)}`, { timeoutMs: QUICK }))?.tracks?.results)
    ];
    const doors = new Map();
    const find = async q => {
      doors.delete(q);
      let fault = null;
      for (const door of DOORS) {
        try {
          const list = await door(q, 0);
          if (list.length) {
            doors.set(q, door);
            return list;
          }
          fault = null;
        } catch (e) {
          fault = e;
          if (e.kind || e.status === 451) break;
        }
      }
      if (fault) throw fault;
      return [];
    };
    const similar = async id => toTracks((await ask(`tracks/${id}/similar`, { timeoutMs: QUICK }))?.similarTracks);
    const byIds = async (ids, onPart = () => {}) => {
      const found = [];
      for (let at = 0; at < ids.length; at += PART) {
        const body = `track-ids=${encodeURIComponent(ids.slice(at, at + PART).join(","))}`;
        found.push(...await ask("tracks", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body }) || []);
        onPart(Math.min(at + PART, ids.length), ids.length);
      }
      return found;
    };
    const collection = async (link, onPart) => {
      const page = await ask(link.path);
      if (link.kind === "album") {
        const tracks = toTracks(page?.volumes?.flat());
        return { title: page?.title || "", art: image(page?.coverUri), tracks, total: Math.max(page?.trackCount || 0, tracks.length) };
      }
      const rows = page?.tracks || [];
      const missing = rows.filter(r => !r.track?.title).map(r => String(r.id));
      const extra = new Map((await byIds(missing, onPart)).map(t => [String(t.id), t]));
      return {
        title: page?.title || "",
        art: image(page?.cover?.uri || page?.cover?.itemsUri?.[0] || page?.ogImage),
        tracks: toTracks(rows.map(r => r.track?.title ? r.track : extra.get(String(r.id)))),
        total: Math.max(page?.trackCount || 0, rows.length)
      };
    };

    let dialog = null;
    const closeOfficial = () => {
      const own = dialog;
      dialog = null;
      if (own?.open) own.close();
      own?.remove();
    };
    const linkOf = t => parse(t?.home) || parse(t?.link);
    const openOfficial = t => {
      const link = linkOf(t);
      if (!link) return false;
      closeOfficial();
      const own = dialog = document.createElement("dialog");
      own.className = "cf-yandex-playback";
      own.innerHTML = '<header><strong>Яндекс Музыка</strong><button class="chip" aria-label="Закрыть">×</button></header><p data-ym-info></p><div data-ym-frame></div><p data-ym-status role="status"></p><a class="chip" target="_blank" rel="noopener noreferrer">Открыть официальный плеер на сайте</a>';
      own.querySelector("button").onclick = closeOfficial;
      own.querySelector("a").href = link.url;
      own.querySelector("[data-ym-info]").textContent = "Воспроизведение управляется официальным плеером Яндекса. Для полного трека может понадобиться вход в свой аккаунт и подписка.";
      const status = own.querySelector("[data-ym-status]");
      const say = text => { if (dialog === own) status.textContent = text; };
      let timer = 0;
      let frame = null;
      if (link.embed) {
        frame = document.createElement("iframe");
        frame.title = "Официальный плеер Яндекс Музыки";
        frame.allow = "autoplay; encrypted-media";
        frame.referrerPolicy = "strict-origin-when-cross-origin";
        say("Открывается виджет…");
        timer = setTimeout(say, 8000, "Виджет не ответил вовремя. Открой официальный плеер на сайте.");
        frame.addEventListener("load", () => { clearTimeout(timer); say("Нажми Play в виджете. Если он не отображается или доступна только часть трека, открой официальный сайт."); });
        frame.addEventListener("error", () => { clearTimeout(timer); say("Виджет не загрузился. Открой официальный сайт."); });
        frame.src = link.embed;
        own.querySelector("[data-ym-frame]").appendChild(frame);
      } else say(link.kind === "track" ? "Для ссылки без альбома открой официальный сайт: у виджета необходим идентификатор альбома." : "Открой официальную страницу альбома или плейлиста.");
      own.addEventListener("close", () => {
        clearTimeout(timer);
        frame?.remove();
        own.remove();
        if (dialog === own) dialog = null;
      }, { once: true });
      document.body.appendChild(own);
      own.showModal();
      return true;
    };

    Crystal.services ||= {};
    Crystal.services.yandex = { collection };
    Crystal.services.yandexPlayback = { open: openOfficial, close: closeOfficial, link: linkOf, parse };
    api.onDispose(() => {
      closeOfficial();
      delete Crystal.services.yandex;
      delete Crystal.services.yandexPlayback;
    });
    api.ui.css(`
      .cf-yandex-playback { color: var(--text); background: var(--surface); border: 1px solid var(--line); border-radius: 20px; padding: 20px; width: min(510px, calc(100vw - 32px)); max-width: 100%; box-shadow: 0 12px 50px #0008; }
      .cf-yandex-playback::backdrop { background: #0008; }
      .cf-yandex-playback header { display: flex; justify-content: space-between; align-items: center; }
      .cf-yandex-playback p, .cf-yandex-playback [data-ym-frame] { font-size: 13px; color: var(--muted); line-height: 1.55; }
      .cf-yandex-playback iframe { width: 100%; height: 220px; border: 0; border-radius: 12px; }
      .cf-yandex-playback a { display: inline-block; margin-top: 12px; }
      .cf-yandex-search-link { display: inline-flex !important; margin: 10px 0 12px; align-items: center; gap: 8px; }
    `);

    const excuse = e => e.status === 451
      ? "Яндекс Музыка не отвечает из твоей страны, поэтому здесь общий каталог релизов из Deezer"
      : `Яндекс Музыка сейчас не отвечает (${e.status || e.kind || e.name}), поэтому здесь общий каталог релизов из Deezer`;
    const KINDS = { track: "Трек Яндекс Музыки", album: "Альбом Яндекс Музыки", playlist: "Плейлист Яндекс Музыки" };
    const REST = 10 * 60 * 1000;
    let refusal = null;
    let refused = 0;
    const deezer = () => Crystal.registry.search.get("deezer");
    const linkRow = link => ({ id: "ya_link_" + encodeURIComponent(link.url), title: KINDS[link.kind], artist: "Официальный плеер", link: link.url, source: "yandex", provider: "yandex", ref: link.trackId || link.albumId || "", needsMatch: false });
    const fromLink = async link => {
      try {
        const tracks = link.path ? (await collection(link)).tracks : toTracks(await byIds([link.trackId]));
        if (tracks.length) return tracks;
      } catch (e) { console.warn("[yandex]", e.message); }
      return [linkRow(link)];
    };

    api.addSearchProvider({
      id: "yandex",
      name: "Яндекс Музыка",
      short: "Яндекс",
      color: "#fc3f1d",
      icon: '<svg viewBox="0 0 24 24"><path d="M12 1.5l2 6.6 6.2-3.1-3.2 6.5 5.9 3.3-6.5 1.8 3.3 6.5-6.3-3.1-1.6 6.3-2-6.5-6.3 3.2 3.3-6.5-6.5-1.8 5.9-3.3L3.8 5l6.5 3.1z"/></svg>',
      priority: 1.7,
      trust: 2,
      mixed: true,
      get solo() { return !!refusal && Date.now() - refused < REST; },
      note: items => refusal && items.some(t => String(t.id).startsWith("dz_")) ? excuse(refusal) : "",
      outside: q => parse(q)?.url || `https://music.yandex.ru/search?text=${encodeURIComponent(String(q).slice(0, 200))}&type=tracks`,
      async more(t) {
        const id = /^ya_(\d+)$/.exec(t.id)?.[1];
        const near = id ? await similar(id).catch(() => []) : [];
        return near.length ? near : Crystal.services.similar?.tracks(t.artist);
      },
      pages: q => parse(q) ? 0 : 6,
      async page(q, n) {
        const list = await doors.get(q)?.(q, n);
        return list?.length ? list : null;
      },
      async search(q) {
        const link = parse(q);
        if (link) return fromLink(link);
        if (/^https?:/i.test(q)) return [];
        try {
          const list = await find(q);
          refusal = null;
          return list;
        } catch (e) {
          console.warn("[yandex]", e.message);
          refusal = e;
          refused = Date.now();
          doors.set(q, async (text, n) => deezer()?.page(text, n));
          return api.lib.searchIn("deezer", q);
        }
      }
    });
  }
});

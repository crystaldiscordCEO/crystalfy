Crystal.plugin({
  id: "playlist-import",
  name: "Перенос плейлистов",
  icon: "📥",
  description: "Переносит плейлисты из Spotify, SoundCloud и Apple Music. Треки из Spotify и Apple при запуске сами находятся в полной версии на SoundCloud или YouTube",
  inspired: "Soundiiz и TuneMyMusic",
  tags: ["Поиск", "Удобство"],
  defaultEnabled: true,
  start(api) {
    const { esc } = api.ui;
    const SRC = {
      spotify: { name: "Spotify", color: "#1ed760", icon: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.6 14.4a.6.6 0 0 1-.9.2c-2.4-1.5-5.4-1.8-9-1a.6.6 0 1 1-.2-1.2c3.9-.9 7.3-.5 10 1.1.3.2.4.6.1.9zm1.2-2.7a.8.8 0 0 1-1 .3c-2.7-1.7-6.9-2.2-10.2-1.2a.8.8 0 1 1-.4-1.5c3.7-1.1 8.3-.6 11.4 1.4.3.2.4.7.2 1zm.1-2.8C14.6 9 9.3 8.8 6.2 9.7a.9.9 0 1 1-.5-1.8c3.5-1 9.3-.8 13.1 1.4a.9.9 0 0 1-.9 1.6z"/></svg>' },
      soundcloud: { name: "SoundCloud", color: "#ff5500", icon: '<svg viewBox="0 0 24 24"><path d="M2 15.5h1v-4H2zm2 1h1v-6H4zm2 0h1V9H6zm2 0h1V8.5H8zm2 0h1V7.5h-1zm2 0h7.5a3 3 0 0 0 0-6 3.4 3.4 0 0 0-1 .2A5 5 0 0 0 12 6.8z"/></svg>' },
      apple: { name: "Apple Music", color: "#fa2d48", icon: '<svg viewBox="0 0 24 24"><path d="M16.4 12.6c0-2.5 2-3.6 2.1-3.7-1.2-1.7-3-1.9-3.6-2-1.5-.2-3 .9-3.8.9-.8 0-2-.9-3.3-.8a4.9 4.9 0 0 0-4.1 2.5c-1.8 3.1-.5 7.6 1.2 10.1.8 1.2 1.8 2.6 3.1 2.5 1.3 0 1.7-.8 3.3-.8s2 .8 3.3.8c1.4 0 2.2-1.2 3-2.4a10 10 0 0 0 1.4-2.8c-.1 0-2.6-1-2.6-4.3zM14 5.2A3.9 3.9 0 0 0 14.9 2a4 4 0 0 0-2.6 1.4 3.7 3.7 0 0 0-.9 3.1c1 .1 2-.5 2.6-1.3z"/></svg>' },
      text: { name: "Списком", color: "#888888", icon: '<svg viewBox="0 0 24 24"><path d="M3 5h14v2H3zm0 6h14v2H3zm0 6h9v2H3zm16-4 4 3-4 3z"/></svg>' }
    };

    let saved = api.storage.get("playlists", []);
    const objects = new Map();
    let saveTimer = 0;

    const persist = () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        saved = saved.map(p => ({ ...p, tracks: (objects.get(p.id) || []).map(t => ({ title: t.title, artist: t.artist, album: t.album, art: t.art, duration: t.duration, link: t.link, needsMatch: t.needsMatch, preview: t.preview, engine: t.engine, ref: t.ref, src: t.src, provider: t.provider, source: t.source })) }));
        try { api.storage.set("playlists", saved); } catch { api.ui.toast("Не хватает места для плейлистов"); }
      }, 800);
    };

    const register = p => {
      const tracks = p.tracks.map((t, i) => api.lib.makeTrack({ ...t, id: `im_${p.id}_${i}`, importId: p.id }));
      objects.set(p.id, tracks);
      api.ui.addPlaylist({
        id: p.id,
        name: p.name,
        art: p.art || "",
        color: `linear-gradient(135deg, ${SRC[p.source]?.color || "#888"}, #111)`,
        icon: p.art ? null : SRC[p.source]?.icon,
        source: SRC[p.source]?.name,
        tracks: () => objects.get(p.id) || [],
        onDelete: () => {
          saved = saved.filter(x => x.id !== p.id);
          objects.delete(p.id);
          Crystal.registry.playlists.delete(p.id);
          api.storage.set("playlists", saved);
          api.ui.toast(`Плейлист «${p.name}» удален`);
        }
      });
    };

    saved.forEach(register);
    api.on("matched", t => { if (t.importId) persist(); });

    const create = (name, source, tracks, art = "") => {
      if (!tracks.length) throw new Error("В плейлисте не нашлось треков");
      const p = { id: "pl_" + Date.now().toString(36), name: name || "Плейлист", source, art, tracks: tracks.map(t => ({ needsMatch: !t.engine && !t.src, ...t, source: t.source || source })) };
      saved.push(p);
      api.storage.set("playlists", saved);
      register(p);
      api.ui.toast(`Перенесено: «${p.name}», ${p.tracks.length} треков`);
      api.ui.navigate("playlist", p.id);
      return p;
    };

    const parseCsv = text => {
      const rows = [];
      let row = [];
      let cell = "";
      let q = false;
      for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (q) {
          if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
          else if (c === '"') q = false;
          else cell += c;
        } else if (c === '"') q = true;
        else if (c === "," || c === ";" && !text.slice(0, 400).includes(",")) { row.push(cell); cell = ""; }
        else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
        else cell += c;
      }
      if (cell || row.length) { row.push(cell); rows.push(row); }
      return rows.filter(r => r.some(x => x.trim()));
    };

    const pickCol = (head, names) => head.findIndex(h => names.includes(h.trim().toLowerCase()));

    const fromTable = rows => {
      const head = rows[0].map(h => h.toLowerCase());
      const ti = pickCol(head, ["track name", "track_name", "title", "name", "song", "track", "song name", "название"]);
      const ai = pickCol(head, ["artist name(s)", "artist name", "artist", "artists", "artist_name", "исполнитель"]);
      const al = pickCol(head, ["album name", "album", "album_name", "альбом"]);
      const di = pickCol(head, ["duration (ms)", "track duration (ms)", "duration_ms"]);
      const tm = pickCol(head, ["time", "duration", "длительность"]);
      const im = pickCol(head, ["album image url", "artwork url", "image"]);
      if (ti < 0) throw new Error("Не нашел колонку с названием трека");
      return rows.slice(1).map(r => {
        const artists = (ai >= 0 ? r[ai] : "").split(/\s*[,;]\s*/).filter(Boolean);
        const time = tm >= 0 ? r[tm] : "";
        const secs = di >= 0 ? +r[di] / 1000 : /^\d+:\d+$/.test(time) ? +time.split(":")[0] * 60 + +time.split(":")[1] : +time || 0;
        return { title: (r[ti] || "").trim(), artist: artists.slice(0, 2).join(", ") || "Неизвестный артист", album: al >= 0 ? r[al] || "" : "", duration: secs || 0, art: im >= 0 ? r[im] || "" : "" };
      }).filter(t => t.title);
    };

    const fromAppleXml = text => {
      const doc = new DOMParser().parseFromString(text, "application/xml");
      const dictToObj = dict => {
        const o = {};
        const kids = [...dict.children];
        for (let i = 0; i < kids.length; i += 2) {
          const k = kids[i]?.textContent;
          const v = kids[i + 1];
          if (!v) continue;
          o[k] = v.tagName === "dict" ? v : v.tagName === "array" ? v : v.tagName === "true" ? true : v.tagName === "false" ? false : v.textContent;
        }
        return o;
      };
      const root = dictToObj(doc.querySelector("plist > dict"));
      const tracksDict = root.Tracks ? dictToObj(root.Tracks) : {};
      const byId = {};
      Object.entries(tracksDict).forEach(([id, d]) => {
        const o = dictToObj(d);
        byId[id] = { title: o.Name || "", artist: o.Artist || o["Album Artist"] || "Неизвестный артист", album: o.Album || "", duration: (+o["Total Time"] || 0) / 1000 };
      });
      const lists = root.Playlists ? [...root.Playlists.children].map(dictToObj).filter(p => !p.Master && !p["Distinguished Kind"] && p["Playlist Items"]) : [];
      const pl = lists[lists.length - 1];
      const ids = pl ? [...pl["Playlist Items"].children].map(d => dictToObj(d)["Track ID"]) : Object.keys(byId);
      return { name: pl?.Name, tracks: ids.map(id => byId[id]).filter(t => t?.title) };
    };

    const decode = buf => {
      const b = new Uint8Array(buf);
      if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(buf);
      if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(buf);
      return new TextDecoder("utf-8").decode(buf);
    };

    const fromText = text => text.split(/\r?\n/).map(l => l.replace(/^\s*\d+[.)]\s*/, "").trim()).filter(Boolean).map(l => {
      const m = l.split(/\s+[-–—]\s+|\t/);
      return m.length > 1 ? { artist: m[0].trim(), title: m.slice(1).join(" - ").trim(), album: "" } : { artist: "", title: l, album: "" };
    }).map(t => ({ ...t, artist: t.artist || "Неизвестный артист" }));

    const importFile = async file => {
      const base = file.name.replace(/\.(csv|txt|xml)$/i, "");
      const text = decode(await file.arrayBuffer());
      if (/\.xml$/i.test(file.name) || text.trimStart().startsWith("<?xml")) {
        const r = fromAppleXml(text);
        return create(r.name || base, "apple", r.tracks);
      }
      if (/\.txt$/i.test(file.name) && text.split(/\r?\n/)[0].includes("\t")) {
        return create(base, "apple", fromTable(text.split(/\r?\n/).filter(Boolean).map(l => l.split("\t"))));
      }
      if (/\.csv$/i.test(file.name)) return create(base, "spotify", fromTable(parseCsv(text)));
      return create(base, "text", fromText(text));
    };

    api.on("playlist-file", f => importFile(f).catch(e => api.ui.toast(e.message)));

    let spToken = null;
    const spGet = async url => {
      if (!spToken || spToken.exp < Date.now()) {
        const id = api.storage.get("spId", "");
        const secret = api.storage.get("spSecret", "");
        if (!id || !secret) throw new Error("Вставь Client ID и Client Secret от Spotify ниже");
        const r = await api.lib.netFetch("https://accounts.spotify.com/api/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: "Basic " + btoa(id + ":" + secret) }, body: "grant_type=client_credentials" });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.access_token) throw new Error("Spotify не принял ключи, проверь их");
        spToken = { value: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
      }
      const r = await api.lib.netFetch(url, { headers: { Authorization: "Bearer " + spToken.value } });
      if (r.status === 404) throw new Error("Spotify не отдает этот плейлист. Свои подборки вроде Daily Mix и чартов он закрыл для сторонних приложений. Сохрани их как свой плейлист или выгрузи CSV через exportify.app");
      if (!r.ok) throw new Error(`Spotify: ошибка ${r.status}`);
      return r.json();
    };

    const spMap = (tr, albumOverride) => ({
      title: tr.name,
      artist: (tr.artists || []).map(a => a.name).slice(0, 2).join(", "),
      album: albumOverride?.name || tr.album?.name || "",
      art: (albumOverride?.images || tr.album?.images || [])[0]?.url || "",
      duration: (tr.duration_ms || 0) / 1000,
      link: tr.external_urls?.spotify || ""
    });

    const importSpotify = async url => {
      const m = /(playlist|album)[/:]([A-Za-z0-9]{10,})/.exec(url);
      if (!m) throw new Error("Это не ссылка на плейлист или альбом Spotify");
      const [, kind, id] = m;
      if (kind === "album") {
        const a = await spGet(`https://api.spotify.com/v1/albums/${id}`);
        return create(a.name, "spotify", (a.tracks?.items || []).map(t => spMap(t, a)), a.images?.[0]?.url);
      }
      const meta = await spGet(`https://api.spotify.com/v1/playlists/${id}?fields=name,images`);
      let next = `https://api.spotify.com/v1/playlists/${id}/tracks?limit=100&fields=next,items(track(name,duration_ms,artists(name),album(name,images),external_urls))`;
      const tracks = [];
      while (next && tracks.length < 2000) {
        const page = await spGet(next);
        (page.items || []).forEach(i => { if (i.track?.name) tracks.push(spMap(i.track)); });
        next = page.next;
        status(`Загружено треков: ${tracks.length}`);
      }
      return create(meta.name, "spotify", tracks, meta.images?.[0]?.url);
    };

    const importSoundCloud = async url => {
      const sc = Crystal.services?.soundcloud;
      if (!sc) throw new Error("Включи плагин SoundCloud и вставь в него ключи");
      const p = await sc.playlist(url);
      return create(p.name, "soundcloud", p.tracks, p.art);
    };

    let status = () => {};

    const card = (id, title, body) => `<div class="imp-card"><div class="imp-head"><span class="imp-ico" style="background:${SRC[id].color}">${SRC[id].icon}</span><b>${title}</b></div>${body}</div>`;

    api.ui.addPage({
      id: "import",
      title: "Перенос плейлистов",
      icon: '<svg viewBox="0 0 24 24"><path d="M11 4h2v9l3.5-3.5 1.4 1.4L12 16.8l-5.9-5.9 1.4-1.4L11 13zM5 18h14v2H5z"/></svg>',
      render(view) {
        view.innerHTML = `<h1>Перенос плейлистов</h1><div class="sub">Забери свою музыку из других сервисов. Можно просто перетащить файл в окно</div>
          <div class="imp-status" id="impStatus" hidden></div>
          <div class="imp-grid">
            ${card("spotify", "Spotify", `<div class="key-field"><input class="field" data-url="spotify" placeholder="Ссылка на плейлист или альбом"><button class="btn" data-go="spotify">Перенести</button></div>
              <details><summary>Ключи Spotify ${api.storage.get("spId", "") ? "✓" : "(нужны для ссылок)"}</summary>
                <div class="key-field"><input class="field" data-key="spId" placeholder="Client ID" value="${esc(api.storage.get("spId", ""))}"></div>
                <div class="key-field"><input class="field" type="password" data-key="spSecret" placeholder="Client Secret" value="${esc(api.storage.get("spSecret", ""))}"><button class="btn ghost" data-savekeys>Сохранить</button></div>
                <div class="hint">Бесплатно: <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">developer.spotify.com/dashboard</a>, Create app, в Redirect URI впиши http://127.0.0.1:5178/, отметь Web API и скопируй Client ID и Client Secret.</div></details>
              <div class="hint">Без ключей: выгрузи плейлист в CSV на <a href="https://exportify.app" target="_blank" rel="noopener">exportify.app</a> и загрузи файл.</div>
              <button class="btn ghost" data-file>Загрузить CSV</button>`)}
            ${card("soundcloud", "SoundCloud", `<div class="key-field"><input class="field" data-url="soundcloud" placeholder="Ссылка на плейлист или альбом SoundCloud"><button class="btn" data-go="soundcloud">Перенести</button></div>
              <div class="hint">Использует ключи из плагина SoundCloud. Треки сразу играют целиком.</div>`)}
            ${card("apple", "Apple Music", `<div class="hint">Apple не дает читать плейлисты по ссылке без платного аккаунта разработчика, поэтому через экспорт:<br>1. Открой приложение Apple Music или iTunes на компьютере.<br>2. Выбери плейлист, затем Файл → Медиатека → Экспортировать плейлист.<br>3. Сохрани как .txt или .xml и загрузи сюда.</div>
              <button class="btn ghost" data-file>Загрузить .txt или .xml</button>`)}
            ${card("text", "Любой сервис списком", `<textarea class="field" rows="5" data-text placeholder="Артист - Название&#10;PHARAOH - Дико, например&#10;Daft Punk - Get Lucky" style="width:100%;resize:vertical;font:inherit"></textarea>
              <div class="key-field"><input class="field" data-name placeholder="Название плейлиста"><button class="btn" data-go="text">Создать</button></div>`)}
          </div>
          <input type="file" id="impFile" accept=".csv,.txt,.xml" hidden>`;
        const st = view.querySelector("#impStatus");
        status = msg => { st.hidden = !msg; st.textContent = msg; };
        view.querySelectorAll("[data-file]").forEach(b => { b.onclick = () => view.querySelector("#impFile").click(); });
        view.querySelector("#impFile").onchange = e => { const f = e.target.files[0]; if (f) importFile(f).catch(err => { status(""); api.ui.toast(err.message); }); };
        view.querySelector("[data-savekeys]").onclick = () => {
          view.querySelectorAll("[data-key]").forEach(i => api.storage.set(i.dataset.key, i.value.trim()));
          spToken = null;
          api.ui.toast("Ключи Spotify сохранены");
        };
        view.querySelectorAll("[data-go]").forEach(b => {
          b.onclick = async () => {
            const kind = b.dataset.go;
            b.disabled = true;
            status("Переношу...");
            try {
              if (kind === "spotify") await importSpotify(view.querySelector('[data-url="spotify"]').value.trim());
              else if (kind === "soundcloud") await importSoundCloud(view.querySelector('[data-url="soundcloud"]').value.trim());
              else create(view.querySelector("[data-name]").value.trim() || "Мой плейлист", "text", fromText(view.querySelector("[data-text]").value));
            } catch (e) {
              status("");
              api.ui.toast(e.message);
            }
            b.disabled = false;
          };
        });
      }
    });

    api.ui.addCommand({ title: "Перенести плейлист", hint: "Spotify, SoundCloud, Apple", run: () => api.ui.navigate("page", "import") });
  }
});

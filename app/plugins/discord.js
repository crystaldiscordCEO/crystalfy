Crystal.plugin({
  id: "discord",
  name: "Статус в Discord",
  icon: "🎮",
  description: "Показывает в профиле Discord, что ты слушаешь: трек, артиста, обложку, полосу времени и откуда играет музыка. Работает в приложении Crystalfy, когда Discord открыт",
  inspired: "Spotify в Discord",
  tags: ["Интерфейс"],
  defaultEnabled: true,
  start(api) {
    const { esc } = api.ui;
    const native = window.__TAURI__?.core;
    const SOURCES = {
      soundcloud: "SoundCloud",
      youtube: "YouTube",
      audius: "Audius",
      apple: "Apple Music",
      deezer: "Deezer",
      lastfm: "Last.fm"
    };
    let timer = 0;
    let idle = 0;
    let lastSent = "";
    let lastPos = 0;

    const appId = () => api.storage.get("appId", "").trim();
    const sourceOf = t => {
      const key = t.provider || t.source || (t.remote ? "" : "local");
      return { key: SOURCES[key] ? key : "local", name: SOURCES[key] || "Мои файлы" };
    };

    const push = presence => {
      const body = JSON.stringify(presence);
      if (body === lastSent || !native) return;
      lastSent = body;
      native.invoke("discord_update", { presence }).catch(() => {});
    };

    const build = () => {
      const t = api.player.current();
      if (!t || !appId() || !api.storage.get("enabled", true)) return null;
      const src = sourceOf(t);
      const paused = api.audio.paused;
      const dur = api.audio.duration || t.duration || 0;
      const now = Date.now();
      const start = Math.round(now - api.audio.currentTime * 1000);
      return {
        appId: appId(),
        title: t.title || "Без названия",
        artist: t.artist || "Неизвестный артист",
        source: paused ? `${src.name} · пауза` : src.name,
        sourceKey: src.key,
        art: /^https:\/\//.test(t.art || "") ? t.art : null,
        link: api.storage.get("showLink", true) && /^https:\/\//.test(t.link || "") ? t.link : null,
        startMs: paused || !dur ? null : Math.round(start / 1000) * 1000,
        endMs: paused || !dur ? null : Math.round((start + dur * 1000) / 1000) * 1000
      };
    };

    const sync = (delay = 400) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        clearTimeout(idle);
        const p = build();
        push(p);
        if (p && api.audio.paused) idle = setTimeout(() => push(null), 5 * 60 * 1000);
      }, delay);
    };

    api.on("trackchange", () => sync(600));
    api.on("play", () => sync());
    api.on("pause", () => sync());
    api.on("ended", () => sync());
    api.on("matched", () => sync());
    api.on("time", now => {
      if (Math.abs(now - lastPos) > 3) sync(250);
      lastPos = now;
    });
    api.onDispose(() => {
      clearTimeout(timer);
      clearTimeout(idle);
      lastSent = "";
      if (native) native.invoke("discord_update", { presence: null }).catch(() => {});
    });
    sync();

    this.settings = el => {
      el.innerHTML = `${native ? "" : `<div class="hint">Статус работает только в установленном приложении Crystalfy, в браузере Discord его не видит.</div>`}
        <div class="key-field"><input class="field" data-k="appId" inputmode="numeric" placeholder="Application ID" value="${esc(appId())}"><button class="btn ghost">Сохранить</button></div>
        <label class="row-toggle"><span>Кнопка «Открыть трек» в профиле</span><span class="switch"><input type="checkbox" data-flag="showLink" ${api.storage.get("showLink", true) ? "checked" : ""}><i></i></span></label>
        <div class="hint">Один раз за минуту: открой <a href="https://discord.com/developers/applications" target="_blank" rel="noopener">discord.com/developers/applications</a>, нажми New Application, назови его Crystalfy и скопируй Application ID сюда. Иконки источников можно загрузить во вкладке Rich Presence, Art Assets, файлы лежат в папке <b>discord-assets</b>.</div>`;
      el.querySelector("button").onclick = () => {
        const v = el.querySelector("[data-k]").value.replace(/\D/g, "");
        api.storage.set("appId", v);
        lastSent = "";
        sync(0);
        api.ui.toast(v ? "Discord подключён. Включи трек и посмотри в профиль" : "Application ID удалён");
      };
      el.querySelector("[data-flag]").onchange = e => {
        api.storage.set("showLink", e.target.checked);
        lastSent = "";
        sync(0);
      };
    };
  }
});

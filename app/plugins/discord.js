Crystal.plugin({
  id: "discord",
  name: "Статус в Discord",
  icon: "🎮",
  description: "Показывает в профиле Discord, что ты слушаешь: песню, артиста, обложку, строку текста прямо сейчас, полосу времени и площадку. Работает в приложении Crystalfy, когда Discord открыт",
  inspired: "Spotify в Discord",
  tags: ["Интерфейс"],
  defaultEnabled: true,
  start(api) {
    const { esc } = api.ui;
    const native = window.__TAURI__?.core;
    const ICONS = "https://raw.githubusercontent.com/crystaldiscordCEO/crystalfy/main/discord-assets/";
    const WITH_ICON = ["soundcloud", "youtube", "audius", "apple", "deezer"];
    const GAP = 4500;
    let timer = 0;
    let idle = 0;
    let last = "";
    let sentAt = 0;
    let lastPos = 0;
    let line = "";
    let start = 0;

    const ownId = () => api.storage.get("appId", "").trim();
    const appId = () => ownId() || window.CRYSTALFY_CONFIG?.discordAppId || "";
    const flag = name => api.storage.get(name, true);
    const web = url => /^https:\/\//.test(url || "") ? url : null;

    const push = presence => {
      const body = JSON.stringify(presence);
      if (body === last || !native) return;
      last = body;
      sentAt = Date.now();
      native.invoke("discord_update", { presence }).catch(() => {});
    };

    const build = () => {
      const t = api.player.current();
      if (!t || !appId() || !flag("enabled")) return null;
      const paused = api.audio.paused;
      const dur = api.audio.duration || t.duration || 0;
      const began = Date.now() - api.audio.currentTime * 1000;
      if (Math.abs(began - start) > 1500) start = Math.round(began / 1000) * 1000;
      const key = t.provider || t.source;
      return {
        appId: appId(),
        title: t.title || "Без названия",
        artist: t.artist || "Неизвестный артист",
        line: flag("showLyrics") && !paused && line && line !== "♪" ? line : null,
        source: Crystal.ui.sourceName(t),
        sourceArt: WITH_ICON.includes(key) ? `${ICONS}${key}.png` : null,
        paused,
        art: web(t.art),
        link: flag("showLink") ? web(t.link) : null,
        join: flag("showJoin") ? web(window.CRYSTALFY_CONFIG?.siteUrl) : null,
        startMs: paused || !dur ? null : start,
        endMs: paused || !dur ? null : start + Math.round(dur) * 1000
      };
    };

    const sync = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = 0;
        clearTimeout(idle);
        const p = build();
        push(p);
        if (p?.paused) idle = setTimeout(() => push(null), 5 * 60 * 1000);
      }, Math.max(300, GAP - (Date.now() - sentAt)));
    };

    api.on("trackchange", () => { line = ""; sync(); });
    ["play", "pause", "ended", "matched"].forEach(name => api.on(name, sync));
    api.on("lyric", text => { line = text; sync(); });
    api.on("time", now => {
      if (Math.abs(now - lastPos) > 3) sync();
      lastPos = now;
    });
    api.onDispose(() => {
      clearTimeout(timer);
      clearTimeout(idle);
      if (native) native.invoke("discord_update", { presence: null }).catch(() => {});
    });
    sync();

    const STATE = {
      online: "Подключено: статус виден в твоем профиле Discord",
      offline: "Не вижу Discord. Открой приложение Discord на этом компьютере, версия в браузере не подойдет",
      idle: "Включи трек, и статус появится в профиле"
    };

    this.settings = el => {
      const toggle = (key, text) => `<label class="row-toggle"><span>${text}</span><span class="switch"><input type="checkbox" data-flag="${key}" ${flag(key) ? "checked" : ""}><i></i></span></label>`;
      el.innerHTML = `<div class="hint" data-state role="status">${native ? "" : "Статус работает только в установленном приложении Crystalfy, в браузере Discord его не видит."}</div>
        ${toggle("enabled", "Показывать, что я слушаю")}
        ${toggle("showLyrics", "Строка текста прямо сейчас")}
        ${toggle("showJoin", "Кнопка «Присоединиться» на сайт Crystal")}
        ${toggle("showLink", "Кнопка «Открыть трек» для друзей")}
        <div class="key-field"><input class="field" data-k="appId" inputmode="numeric" placeholder="Свой Application ID, если хочешь другое имя" value="${esc(ownId())}"><button class="btn ghost">Сохранить</button></div>
        <div class="hint">${window.CRYSTALFY_CONFIG?.discordAppId ? "Поле можно не трогать, статус работает и без него." : 'Нужен один раз: открой <a href="https://discord.com/developers/applications" target="_blank" rel="noopener">discord.com/developers/applications</a>, нажми New Application, назови Crystalfy и вставь Application ID сюда.'}</div>`;
      const info = el.querySelector("[data-state]");
      const check = async () => {
        if (!native || !info.isConnected) return;
        const now = await native.invoke("discord_state").catch(() => "idle");
        info.textContent = !appId() ? "Осталось вставить Application ID" : !flag("enabled") ? "Статус выключен" : STATE[now] || STATE.idle;
        setTimeout(check, 2000);
      };
      setTimeout(check);
      el.querySelector("button").onclick = () => {
        const v = el.querySelector("[data-k]").value.replace(/\D/g, "");
        api.storage.set("appId", v);
        sync();
        api.ui.toast(v ? "Сохранил. Включи трек и посмотри в профиль Discord" : "Свой Application ID убран");
      };
      el.querySelectorAll("[data-flag]").forEach(box => {
        box.onchange = () => { api.storage.set(box.dataset.flag, box.checked); sync(); };
      });
    };
  }
});

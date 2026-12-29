"use strict";

(() => {
  const { store, events, graph, registry, ui } = Crystal;
  const { $, esc } = ui;

  const WHOLE = "plugins.whole";
  const plugins = new Map();
  const running = new Map();
  let enabled = store.get("plugins.enabled", null);
  let whole = store.get(WHOLE, true);
  let customCode = store.get("plugins.custom", []);
  let installing = null;
  let filter = { q: "", tag: "Все" };

  const TAGS = ["Все", "Поиск", "Звук", "Интерфейс", "Удобство", "Веселье", "Свои"];

  function isEnabled(p) {
    if (enabled && p.id in enabled) return enabled[p.id];
    return !!p.defaultEnabled;
  }

  const isOn = id => running.get(id)?.api.quiet === false;
  const onCount = () => [...running.keys()].filter(isOn).length;

  function saveEnabled() { store.set("plugins.enabled", enabled); }

  function makeApi(p, quiet) {
    const disposers = [];
    const keep = fn => { disposers.push(fn); return fn; };
    const prefix = `plugin.${p.id}.`;
    const api = {
      id: p.id,
      quiet,
      player: Crystal.player,
      audio: Crystal.audio,
      state: Crystal.state,
      lib: Crystal.lib,
      storage: {
        get: (k, d) => store.get(prefix + k, d),
        set: (k, v) => store.set(prefix + k, v),
        watch: (k, fn) => keep(events.on("restored", keys => { if (keys.has(prefix + k)) fn(store.get(prefix + k)); }))
      },
      on(name, fn) { return keep(events.on(name, fn)); },
      onDispose(fn) { keep(fn); },
      addSearchProvider(provider) {
        const place = quiet ? registry.quiet : registry.search;
        place.set(provider.id, provider);
        keep(() => { place.delete(provider.id); });
      },
      addUpgrader(up) {
        const u = { order: 0, ...up };
        registry.upgraders.push(u);
        keep(() => { registry.upgraders = registry.upgraders.filter(x => x !== u); });
      },
      addEngine(name, engine) {
        const off = Crystal.engines.register(name, engine);
        keep(off);
        return (event) => Crystal.engines.dispatch(engine, event);
      },
      interval(fn, ms) { const id = setInterval(fn, ms); keep(() => clearInterval(id)); return id; },
      timeout(fn, ms) { const id = setTimeout(fn, ms); keep(() => clearTimeout(id)); return id; },
      audioGraph: {
        ready(fn) {
          if (graph.ctx) fn(graph.ctx);
          else keep(events.on("graph", fn));
        },
        addFilter(input, output, order) { return keep(graph.addFilter(input, output, order)); },
        tone(bands) { Crystal.engines.tone(bands); }
      },
      ui: {
        toast: ui.toast,
        refreshLyrics: ui.refreshLyrics,
        syncLyrics: ui.syncLyrics,
        popover: ui.popover,
        navigate: ui.navigate,
        render: ui.render,
        $, $$: ui.$$, esc, fmt: ui.fmt,
        css(text) {
          const el = document.createElement("style");
          el.dataset.plugin = p.id;
          el.textContent = text;
          document.head.appendChild(el);
          keep(() => el.remove());
          return el;
        },
        element(html, parent = document.body) {
          const tpl = document.createElement("template");
          tpl.innerHTML = html.trim();
          const el = tpl.content.firstElementChild;
          parent.appendChild(el);
          keep(() => el.remove());
          return el;
        },
        addPlayerButton({ icon, title, name = title, pinned = false, onClick }) {
          const b = document.createElement("button");
          b.className = "icon";
          b.title = title;
          b.setAttribute("aria-label", name);
          b.dataset.plugin = p.id;
          if (pinned) b.dataset.pinned = "";
          b.innerHTML = icon;
          b.addEventListener("click", e => onClick($("#pluginButtons").classList.contains("open") ? $("#toolsBtn") : b, e));
          $("#pluginButtons").appendChild(b);
          keep(() => b.remove());
          return b;
        },
        addPage(page) {
          registry.pages.set(page.id, page);
          keep(() => {
            registry.pages.delete(page.id);
            if (Crystal.state.view === "page" && Crystal.state.param === page.id) Crystal.state.view = "home";
            ui.render();
          });
          ui.render();
        },
        addTab(tab) {
          registry.tabs.set(tab.id, tab);
          keep(() => { registry.tabs.delete(tab.id); ui.renderPanel(); });
          ui.renderPanel();
        },
        addCommand(cmd) { return keep(ui.addCommand(cmd)); },
        addPlaylist(pl) {
          registry.playlists.set(pl.id, pl);
          keep(() => { registry.playlists.delete(pl.id); ui.render(); });
          ui.render();
        }
      }
    };
    return { api, dispose: () => { while (disposers.length) { try { disposers.pop()(); } catch (e) { console.error(e); } } } };
  }

  function start(p, quiet) {
    const ctx = makeApi(p, quiet);
    try {
      p.start?.(ctx.api);
      running.set(p.id, ctx);
    } catch (e) {
      ctx.dispose();
      console.error(`[plugin ${p.id}]`, e);
      ui.toast(`Плагин «${p.name}» упал при запуске`);
    }
  }

  function stop(p) {
    const ctx = running.get(p.id);
    if (!ctx) return;
    try { p.stop?.(ctx.api); } catch (e) { console.error(e); }
    ctx.dispose();
    running.delete(p.id);
  }

  function settle(p) {
    const on = isEnabled(p);
    const wanted = on || !!p.whole && whole;
    if (running.has(p.id) && (!wanted || isOn(p.id) !== on)) stop(p);
    if (wanted && !running.has(p.id)) start(p, !on);
  }

  function setWhole(on) {
    whole = on;
    store.set(WHOLE, on);
    plugins.forEach(settle);
    refreshCount();
  }

  function setEnabled(id, on) {
    const p = plugins.get(id);
    if (!p) return;
    enabled = { ...(enabled || {}), [id]: on };
    saveEnabled();
    settle(p);
    refreshCount();
  }

  function register(def) {
    if (!def || !def.id || !def.name) { console.error("Плагину нужны id и name", def); return; }
    const p = { tags: [], icon: "🧩", author: "Crystalfy", ...def, custom: !!installing || def.custom };
    if (plugins.has(p.id)) stop(plugins.get(p.id));
    plugins.set(p.id, p);
    if (booted) settle(p);
    refreshCount();
    if (installing) installing.resolve(p);
  }

  function refreshCount() {
    const el = document.getElementById("pluginCount");
    if (el) el.textContent = onCount();
    if (Crystal.state.view === "plugins") renderPage($("#view"));
  }

  function runCustom(code) {
    return new Promise((resolve, reject) => {
      const blob = new Blob([code], { type: "text/javascript" });
      const url = URL.createObjectURL(blob);
      const s = document.createElement("script");
      installing = { resolve };
      s.src = url;
      s.onload = () => { URL.revokeObjectURL(url); s.remove(); installing = null; resolve(null); };
      s.onerror = () => { URL.revokeObjectURL(url); s.remove(); installing = null; reject(new Error("load")); };
      document.head.appendChild(s);
    });
  }

  async function installFile(file) {
    const code = await file.text();
    const p = await runCustom(code).catch(() => null);
    if (!p) { ui.toast("Не получилось загрузить плагин. Он должен вызывать Crystal.plugin({...})"); return; }
    customCode = customCode.filter(c => c.id !== p.id).concat({ id: p.id, code });
    store.set("plugins.custom", customCode);
    setEnabled(p.id, true);
    ui.toast(`Плагин «${p.name}» установлен`);
    ui.navigate("plugins");
  }

  function uninstall(id) {
    const p = plugins.get(id);
    if (!p) return;
    stop(p);
    plugins.delete(id);
    customCode = customCode.filter(c => c.id !== id);
    store.set("plugins.custom", customCode);
    ui.toast(`Плагин «${p.name}» удален`);
    refreshCount();
  }

  function renderPage(view) {
    const all = [...plugins.values()];
    const on = onCount();
    const q = filter.q.toLowerCase();
    const list = all.filter(p => {
      if (filter.tag === "Свои" && !p.custom) return false;
      if (filter.tag !== "Все" && filter.tag !== "Свои" && !p.tags.includes(filter.tag)) return false;
      return !q || [p.name, p.description, ...p.tags].map(Crystal.lang.both).join(" ").toLowerCase().includes(q);
    });
    view.innerHTML = `<h1>Плагины</h1><div class="sub">Включено ${on} из ${all.length}. Работают сразу, без перезапуска. Свой плагин перетащи в окно</div>
      <div class="toolbar">
        <input class="field" id="pluginSearch" placeholder="Поиск по плагинам..." value="${esc(filter.q)}">
        <button class="btn ghost" id="pluginInstall"><svg viewBox="0 0 24 24"><path d="M11 4h2v9l3.5-3.5 1.4 1.4L12 16.8l-5.9-5.9 1.4-1.4L11 13zM5 18h14v2H5z"/></svg>Установить из файла</button>
        <button class="btn ghost" id="pluginTemplate">Шаблон плагина</button>
      </div>
      <div class="settings-list"><label class="row-set"><span><b>Полные версии песен</b><small>Deezer и Spotify дают только 30 секунд. Если SoundCloud, YouTube или Audius выключены, плеер все равно возьмет из них целую песню. Их вкладок и результатов в поиске не будет</small></span><span class="switch"><input type="checkbox" data-plugins-whole ${whole ? "checked" : ""}><i></i></span></label></div>
      <div class="chips">${TAGS.map(t => `<button class="chip ${filter.tag === t ? "active" : ""}" data-chip="${t}">${t}</button>`).join("")}</div>
      <div class="plugin-grid">${list.map(card).join("") || '<div class="empty"><b>Ничего не нашлось</b><br>Попробуй другое слово или сбрось раздел на «Все»</div>'}</div>
      <input type="file" id="pluginFile" accept=".js" hidden>`;

    list.forEach(p => {
      if (!isOn(p.id) || !p.settings) return;
      const box = view.querySelector(`[data-settings="${CSS.escape(p.id)}"]`);
      if (box) p.settings(box, running.get(p.id).api);
    });

    const search = $("#pluginSearch", view);
    search.oninput = e => {
      filter.q = e.target.value;
      const pos = e.target.selectionStart;
      renderPage(view);
      const s = $("#pluginSearch", view);
      s.focus();
      s.setSelectionRange(pos, pos);
    };
    $("#pluginInstall", view).onclick = () => $("#pluginFile", view).click();
    $("#pluginFile", view).onchange = e => { if (e.target.files[0]) installFile(e.target.files[0]); };
    $("#pluginTemplate", view).onclick = () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([TEMPLATE], { type: "text/javascript" }));
      a.download = "my-first.plugin.js";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    view.onclick = e => {
      const chip = e.target.closest("[data-chip]");
      if (chip) { filter.tag = chip.dataset.chip; renderPage(view); return; }
      const del = e.target.closest("[data-uninstall]");
      if (del) { uninstall(del.dataset.uninstall); }
    };
    view.onchange = e => {
      const sw = e.target.closest("[data-plugin-toggle]");
      if (sw) setEnabled(sw.dataset.pluginToggle, sw.checked);
      if (e.target.matches("[data-plugins-whole]")) setWhole(e.target.checked);
    };
  }

  function card(p) {
    const on = isOn(p.id);
    return `<div class="plugin ${on ? "on" : ""}">
      <div class="plugin-head">
        <div class="plugin-name"><b>${esc(p.name)} ${p.custom ? '<span class="tag custom">свой</span>' : ""}</b></div>
        <label class="switch"><input type="checkbox" data-plugin-toggle="${esc(p.id)}" aria-label="${esc(p.name)}" ${on ? "checked" : ""}><i></i></label>
      </div>
      <p>${esc(p.description)}</p>
      <div class="plugin-foot">${!on && running.has(p.id) ? "<span>Ищет полные версии</span>" : ""}${p.tags.map(t => `<span>${esc(t)}</span>`).join("")}${p.inspired ? `<span>${esc(p.author)} · идея из ${esc(p.inspired)}</span>` : p.custom ? `<span>${esc(p.author)}</span>` : ""}${p.custom ? `<button data-uninstall="${esc(p.id)}">Удалить</button>` : ""}</div>
      ${on && p.settings ? `<div class="plugin-settings" data-settings="${esc(p.id)}"></div>` : ""}
    </div>`;
  }

  const TEMPLATE = `Crystal.plugin({
  id: "my-first",
  name: "Мой первый плагин",
  icon: "✨",
  description: "Показывает уведомление при смене трека и добавляет кнопку в плеер",
  author: "Ты",
  tags: ["Удобство"],
  start(api) {
    api.on("trackchange", track => api.ui.toast("Сейчас играет: " + track.title));
    api.ui.addPlayerButton({
      title: "Привет",
      icon: '<svg viewBox="0 0 24 24"><path d="M12 2 15 9l7 .6-5.3 4.6L18.2 21 12 17.3 5.8 21l1.5-6.8L2 9.6 9 9z"/></svg>',
      onClick: () => api.ui.toast("Привет из плагина!")
    });
  }
});
`;

  function open(id) {
    if (!plugins.has(id)) return;
    filter.q = "";
    filter.tag = "Все";
    if (!isOn(id)) setEnabled(id, true);
    ui.navigate("plugins").then(() => document.querySelector(`[data-settings="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center" }));
  }

  let booted = false;

  Crystal.plugin = register;
  const tools = $("#toolsBtn");
  const tray = $("#pluginButtons");
  const reveal = open => {
    tray.classList.toggle("open", open);
    tools.classList.toggle("on", open);
    tools.setAttribute("aria-expanded", open);
  };
  tools.addEventListener("click", () => {
    reveal(!tray.classList.contains("open"));
    tray.querySelector(".open > .icon:not([hidden])")?.focus({ preventScroll: true });
  });
  tray.addEventListener("click", e => { if (e.target.closest(".icon")) reveal(false); });
  tray.addEventListener("wheel", e => { if (tray.classList.contains("open")) e.stopPropagation(); }, { passive: true });
  document.addEventListener("pointerdown", e => { if (!e.target.closest("#pluginButtons, #toolsBtn")) reveal(false); });
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape" || !tray.classList.contains("open")) return;
    e.preventDefault();
    reveal(false);
    tools.focus();
  }, true);

  Crystal.plugins = {
    list: () => [...plugins.values()],
    isRunning: isOn,
    open,
    setEnabled,
    installFile,
    async boot() {
      for (const c of customCode) await runCustom(c.code).catch(() => null);
      booted = true;
      plugins.forEach(settle);
      refreshCount();
    }
  };

  events.on("plugin-file", installFile);
  events.on("restored", keys => {
    if (!keys.has("plugins.enabled") && !keys.has(WHOLE)) return;
    enabled = store.get("plugins.enabled", null);
    whole = store.get(WHOLE, true);
    plugins.forEach(settle);
    refreshCount();
  });
  Crystal.ui.pluginsView = renderPage;
})();

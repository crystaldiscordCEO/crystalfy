"use strict";
(() => {
  const native = window.__TAURI__?.core;
  if (!native || !navigator.userAgent.includes("Windows")) return;
  const toggle = document.getElementById("desktopWidgetToggle");
  const nav = document.getElementById("desktopWidgetNav");
  if (!toggle || !nav) return;
  const crystal = window.Crystal;
  let active = false;
  let busy = false;
  const updateNav = () => {
    const {view, param} = crystal.state;
    const selected = view === "page" && param === "account" ? "profile" : view;
    nav.querySelectorAll("button[data-widget-view]").forEach(b => {
      const current = b.dataset.widgetView === selected;
      b.classList.toggle("active", current);
      b.setAttribute("aria-current", current ? "page" : "false");
    });
  };
  const openView = async name => {
    if (name === "profile") {
      await crystal.ui.navigate("page", "account");
    } else {
      await crystal.ui.navigate(name);
      if (name === "search") document.getElementById("search")?.focus();
    }
    updateNav();
  };
  const set = async on => {
    if (busy || (active === on)) return;
    busy = true;
    toggle.disabled = true;
    try {
      await native.invoke("desktop_widget_set", {enabled: on});
      active = on;
      document.body.classList.toggle("desktop-widget", on);
      nav.hidden = !on;
      toggle.textContent = crystal.lang.say(on ? "Полный плеер" : "Виджет");
      toggle.title = crystal.lang.say(on ? "Вернуться к полному плееру" : "Режим рабочего стола");
      toggle.setAttribute("aria-pressed", String(on));
      if (on) await openView("library");
      else crystal.ui.render();
      requestAnimationFrame(() => crystal.ui.drawWave());
    } catch (e) {
      crystal.ui.toast("Не удалось переключить режим рабочего стола");
    } finally { busy = false; toggle.disabled = false; }
  };
  toggle.hidden = false;
  toggle.addEventListener("click", () => set(!active));
  nav.addEventListener("click", e => {
    const id = e.target.closest("[data-widget-view]")?.dataset.widgetView;
    if (active && ["library", "search", "profile", "home"].includes(id)) openView(id);
  });
  const consume = async () => {
    try { if (await native.invoke("desktop_widget_request")) await set(true); } catch {}
  };
  crystal.events.on("render", updateNav);
  // A second launch with --desktop-widget asks the same instance to open the view.
  // Subscribe before consuming the startup flag so early requests are retained.
  const listen = window.__TAURI__?.event?.listen;
  if (listen) {
    listen("desktop-widget-open", consume).then(consume).catch(consume);
    listen("desktop-widget-media", async ({payload}) => {
      // Only the two supported transport actions are accepted. The existing
      // player owns queue rules, history and room synchronization.
      try {
        if (payload === "next") await crystal.player.next();
        else if (payload === "prev") await crystal.player.prev();
      } catch {
        crystal.ui.toast("Не удалось переключить трек");
      }
    }).catch(() => {});
  } else consume();
})();

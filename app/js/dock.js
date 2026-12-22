"use strict";

Crystal.dock = (() => {
  const { $, $$, esc, toast } = Crystal.ui;
  const native = window.__TAURI__?.core;
  const sites = new Map();
  let open = null;
  let ticking = false;

  const view = () => document.querySelector("#view");
  const areaOf = el => {
    const r = el.getBoundingClientRect();
    const box = view().getBoundingClientRect();
    const y = Math.max(r.top, box.top);
    return { x: Math.round(r.left), y: Math.round(y), width: Math.round(r.width), height: Math.round(Math.min(r.bottom, box.bottom) - y) };
  };
  const uncovered = (el, a) => [[.5, .5], [.04, .08], [.96, .08], [.04, .92], [.96, .92]].every(([x, y]) => el.contains(document.elementFromPoint(a.x + a.width * x, a.y + a.height * y)));

  const close = () => {
    open = null;
    native?.invoke("site_close").catch(() => {});
  };

  const go = (site, q, area) => native.invoke("site_open", { url: site.search(q), title: site.name, area });

  const tick = async () => {
    const el = document.querySelector("[data-dock]");
    const q = document.querySelector("#search")?.value.trim();
    const site = sites.get(el?.dataset.dock);
    const area = site && areaOf(el);
    const shown = !!site && !document.hidden && area.height > 80 && uncovered(el, area);
    if (!open) {
      if (!shown || !q) return;
      open = { id: site.id, q, want: q, area: JSON.stringify(area), shown: true, typed: Date.now(), left: 0 };
      await go(site, q, area);
      return;
    }
    if (!shown) {
      open.left ||= Date.now();
      if (open.shown) { open.shown = false; await native.invoke("site_place", { area: null }); }
      else if (Date.now() - open.left > 60000) close();
      return;
    }
    open.left = 0;
    const moved = open.id !== site.id;
    if (moved) {
      Object.assign(open, { id: site.id, q, want: q, page: null });
      await go(site, q, area);
    }
    if (!open.shown || open.area !== JSON.stringify(area)) {
      Object.assign(open, { shown: true, area: JSON.stringify(area) });
      await native.invoke("site_place", { area });
    }
    if (moved) return;
    if (q && q !== open.want) Object.assign(open, { want: q, typed: Date.now() });
    if (q && q !== open.q && Date.now() - open.typed > 350) {
      open.q = q;
      open.page = null;
      await go(site, q, area);
      return;
    }
    const now = await native.invoke("site_url");
    if (!now) { open = null; return; }
    const url = new URL(now);
    const picked = url.hash.startsWith("#crystalfy=") ? new URL(decodeURIComponent(url.hash.slice(11)), url.origin) : null;
    const page = site.page(picked || url);
    if (page && page !== open.page) {
      open.page = page;
      if (!picked) await go(site, open.q, area);
      site.pick(page);
    } else if (!page) open.page = null;
  };

  if (native) setInterval(async () => {
    if (ticking || !open && !document.querySelector("[data-dock]")) return;
    ticking = true;
    try { await tick(); } catch (e) {
      console.warn("dock", e);
      const id = open?.id || document.querySelector("[data-dock]")?.dataset.dock;
      close();
      if (sites.has(id)) { sites.get(id).failed = true; Crystal.ui.searchAgain(); }
      toast(`Не получилось открыть поиск площадки: ${e.message || e}`);
    }
    ticking = false;
  }, 100);

  document.addEventListener("click", e => {
    const b = e.target.closest("[data-dock-mode]");
    if (!b) return;
    const site = sites.get(b.dataset.dockSite);
    if (!native) { window.open(site.search($("#search").value.trim()), "_blank", "noopener"); return; }
    site.failed = false;
    Crystal.store.set("dock." + site.id, b.dataset.dockMode === "whole");
    Crystal.ui.searchAgain();
  });

  const modes = (site, whole) => `<div class="dock-head"><div class="seg">
      <button class="${whole ? "active" : ""}" data-dock-mode="whole" data-dock-site="${site.id}">Весь ${esc(site.name)}</button>
      ${site.list ? `<button class="${whole ? "" : "active"}" data-dock-mode="list" data-dock-site="${site.id}">Быстрый список</button>` : ""}
    </div><span>${whole ? "Нажми на песню, и она включится в Crystalfy" : "Песни со страниц артистов"}</span></div>`;

  const attach = site => {
    sites.set(site.id, site);
    const whole = () => !!native && !site.failed && (!site.list || Crystal.store.get("dock." + site.id, true)) && !site.off?.();
    return {
      whole: () => whole() ? `<div data-whole="${site.id}">${modes(site, true)}<div class="site-dock" data-dock="${site.id}"><i class="pl-spin"></i></div></div>` : "",
      extra: () => site.off?.() ? "" : modes(site, false),
      detach: () => { sites.delete(site.id); if (open?.id === site.id) close(); }
    };
  };

  return { attach };
})();

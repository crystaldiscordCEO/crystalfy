Crystal.plugin({
  id: "command-palette",
  name: "Командная палитра",
  icon: "⌘",
  description: "Ctrl+K открывает строку, где можно найти любой трек, тему или действие и выполнить его с клавиатуры. Как в редакторах кода, только для музыки",
  inspired: "VS Code и Raycast",
  tags: ["Удобство", "Интерфейс"],
  defaultEnabled: true,
  start(api) {
    const { $, esc } = api.ui;
    api.ui.css(`
      .palette { padding: 0; overflow: hidden; }
      .palette input { width: 100%; padding: 18px 20px; border: 0; border-bottom: 1px solid var(--line); outline: 0; background: none; color: var(--text); font-size: 16px; }
      .palette-list { max-height: 50vh; overflow-y: auto; padding: 6px; }
      .palette-item { display: flex; align-items: center; gap: 12px; width: 100%; padding: 8px 10px; border-radius: 8px; text-align: left; line-height: 1.35; }
      .palette-item .cover, .palette-item .pi-ico { width: 36px; height: 36px; border-radius: var(--r-s); }
      .palette-item .pi-ico { display: grid; place-items: center; background: var(--surface-2); color: var(--muted); }
      .palette-item span { flex: 1; min-width: 0; font-weight: 500; }
      .palette-item small { display: block; color: var(--muted); font-size: 13px; font-weight: 400; }
      .palette-item.sel { background: var(--surface-2); }
      .palette-foot { display: flex; gap: 14px; padding: 10px 16px; border-top: 1px solid var(--line); color: var(--muted); font-size: 12px; }
    `);

    let modal = null;
    let items = [];
    let sel = 0;

    const close = () => { modal?.remove(); modal = null; };

    const build = q => {
      q = q.trim().toLowerCase();
      const tracks = api.state.tracks
        .filter(t => !q || (t.title + " " + t.artist + " " + t.album).toLowerCase().includes(q))
        .slice(0, q ? 8 : 4)
        .map(t => ({ kind: "track", t, title: t.title, hint: t.artist, run: () => api.player.playList([t], 0) }));
      const cmds = [...Crystal.registry.commands]
        .filter(c => !q || [c.title, c.hint || ""].map(Crystal.lang.both).join(" ").toLowerCase().includes(q))
        .slice(0, 12)
        .map(c => ({ kind: "cmd", ...c }));
      return [...tracks, ...cmds];
    };

    const draw = () => {
      const list = $(".palette-list", modal);
      list.innerHTML = items.map((it, i) => `<button class="palette-item ${i === sel ? "sel" : ""}" data-pi="${i}">
        ${it.kind === "track" ? `<div class="cover" style="background:${it.t.cover.row}"></div>` : '<div class="pi-ico">›</div>'}
        <span>${it.kind === "track" ? `<b translate="no">${esc(it.title)}</b><small>Трек · <bdi translate="no">${esc(it.hint)}</bdi></small>` : `<b>${esc(it.title)}</b><small>${esc(it.hint || "Команда")}</small>`}</span></button>`).join("") || '<div class="empty">Ничего не найдено</div>';
      list.querySelector(".sel")?.scrollIntoView({ block: "nearest" });
    };

    const open = () => {
      if (modal) return close();
      modal = api.ui.element(`<div class="modal"><div class="modal-card glass palette">
        <input placeholder="Найти трек или команду..." autocomplete="off">
        <div class="palette-list"></div>
        <div class="palette-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> выбор</span><span><kbd>Enter</kbd> выполнить</span><span><kbd>Esc</kbd> закрыть</span></div>
      </div></div>`);
      const input = $("input", modal);
      items = build("");
      sel = 0;
      draw();
      input.focus();
      input.oninput = () => { items = build(input.value); sel = 0; draw(); };
      input.onkeydown = e => {
        if (e.key === "ArrowDown") { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
        else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
        else if (e.key === "Enter") { const it = items[sel]; close(); it?.run(); }
        else if (e.key === "Escape") { e.preventDefault(); close(); }
      };
      modal.addEventListener("click", e => {
        const b = e.target.closest("[data-pi]");
        if (b) { const it = items[+b.dataset.pi]; close(); it.run(); return; }
        if (e.target === modal) close();
      });
    };

    const onKey = e => {
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyK") { e.preventDefault(); open(); }
    };
    document.addEventListener("keydown", onKey, true);
    api.onDispose(() => { document.removeEventListener("keydown", onKey, true); close(); });

  }
});

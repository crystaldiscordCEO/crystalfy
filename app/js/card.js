"use strict";

(() => {
  const { ui, lib, player, events, state, audio } = Crystal;
  const { $, $$, esc, fmt } = ui;
  const box = $("#fullscreen");
  const canvas = $("#fsWave");
  const stage = $("#fsStage");
  const cover = $("#fsCover");
  let tab = "lyrics";
  let versions = { key: "", items: [], loading: false };
  let token = 0;
  let raf = 0;
  let beat = 0;
  let energy = 0.25;
  let back = null;

  const isOpen = () => box.classList.contains("open");

  const draw = now => {
    raf = 0;
    if (!isOpen() || document.hidden) return;
    const target = audio.paused ? 0.22 : 0.85;
    const still = audio.paused && Math.abs(energy - target) < 0.01;
    if (!still && !state.eco) raf = requestAnimationFrame(draw);
    const step = Math.floor(now / 33.4);
    if (step === beat && !still) return;
    beat = step;
    energy = state.eco ? target : energy + (target - energy) * 0.05;
    const t = player.current();
    const color = t && !lib.isMono() ? `hsl(${t.cover.hue} 90% 76%)` : "#ffffff";
    Crystal.waves.paint(canvas, { time: now / 1000, energy, color, height: 0.44, spread: 0.2, thick: 1.6 });
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };

  const morph = (from, to, change) => {
    if (state.eco || !from || !document.startViewTransition) { change(); return; }
    from.style.viewTransitionName = "np-cover";
    const vt = document.startViewTransition(() => {
      from.style.viewTransitionName = "";
      change();
      to.style.viewTransitionName = "np-cover";
    });
    vt.ready.catch(() => {});
    vt.finished.finally(() => { to.style.viewTransitionName = ""; });
  };

  const open = from => {
    if (isOpen()) return;
    if (!player.current()) { ui.toast("Сначала включи трек"); return; }
    back = document.activeElement;
    morph(from || $("#npCover"), cover, () => {
      box.classList.add("open");
      document.body.classList.add("card-open");
      ui.refreshLyrics();
      paintInfo();
      findVersions();
      kick();
    });
    $("#fsClose").focus({ preventScroll: true });
  };

  const close = () => {
    if (!isOpen()) return;
    tilt(0, 0);
    morph(cover, $("#npCover"), () => {
      box.classList.remove("open");
      document.body.classList.remove("card-open");
    });
    if (back?.isConnected) back.focus({ preventScroll: true });
  };

  const paintInfo = () => {
    const t = player.current();
    if (!t) return;
    const liked = player.isLiked(t);
    $("#fsLike").classList.toggle("on", liked);
    $("#fsLike").setAttribute("aria-pressed", liked);
    $("#fsLike").innerHTML = (liked ? Crystal.icons.heart : Crystal.icons.heartLine) + `<span>${liked ? "В любимых" : "Нравится"}</span>`;
    ui.paintSource($("#fsSource"), t);
    paintTime();
  };

  const paintTime = () => {
    if (!isOpen()) return;
    const dur = audio.duration || player.current()?.duration || 0;
    const p = dur ? Math.min(1, audio.currentTime / dur) : 0;
    $("#fsProgress").style.width = p * 100 + "%";
    $("#fsCur").textContent = fmt(audio.currentTime);
    $("#fsDur").textContent = fmt(dur);
    $("#fsSeek").setAttribute("aria-valuenow", Math.round(p * 100));
  };

  const setTab = id => {
    tab = id;
    $$("[data-fs-tab]").forEach(b => {
      b.classList.toggle("active", b.dataset.fsTab === id);
      b.setAttribute("aria-selected", b.dataset.fsTab === id);
    });
    $("#fsLyrics").hidden = id !== "lyrics";
    $("#fsVersions").hidden = id !== "versions";
    if (id === "lyrics") ui.refreshLyrics();
  };

  const paintVersions = () => {
    const el = $("#fsVersions");
    $("#fsVerCount").textContent = versions.items.length || "";
    const cur = player.current();
    el.innerHTML = versions.items.map((t, i) => `<div class="fs-ver ${cur && lib.sameTrack(cur, t) ? "now" : ""}" style="--i:${Math.min(i, 12)}">
        <button class="fs-ver-main" data-ver="${i}"><span class="cover" style="background:${esc(t.cover.css)}"></span><span><b>${esc(t.title)}</b><small>${esc(t.artist)} · ${esc(ui.sourceName(t))}</small></span><em>${t.preview ? "30с" : fmt(t.duration)}</em></button>
        <button class="icon" data-ver-add="${i}" title="В плейлист">${Crystal.myPlaylists.PLUS}</button></div>`).join("") +
      (versions.loading ? '<div class="fs-skel"></div><div class="fs-skel"></div><div class="fs-skel"></div>' : versions.items.length ? "" : '<div class="fs-empty"><b>Других версий не нашел</b><span>Ремиксы ищу в Deezer, Audius и на странице артиста в SoundCloud</span></div>');
  };

  const findVersions = async () => {
    const t = player.current();
    if (!t || !isOpen()) return;
    const { query, words } = lib.songOf(t);
    if (versions.key === query) { paintVersions(); return; }
    const mine = ++token;
    versions = { key: query, items: [], loading: true };
    paintVersions();
    await lib.findVersions(query, { words, sources: ["deezer", "audius", "soundcloud"], onPart: items => {
      if (mine !== token) return;
      versions.items = items.filter(x => !lib.sameTrack(x, t));
      paintVersions();
    } });
    if (mine !== token) return;
    versions.loading = false;
    paintVersions();
  };

  const tilt = (x, y) => {
    cover.style.setProperty("--rx", (-y * 14).toFixed(2) + "deg");
    cover.style.setProperty("--ry", (x * 14).toFixed(2) + "deg");
    cover.style.setProperty("--gx", (50 + x * 60).toFixed(1) + "%");
    cover.style.setProperty("--gy", (50 + y * 60).toFixed(1) + "%");
  };
  stage.addEventListener("pointermove", e => {
    if (state.eco) return;
    const r = stage.getBoundingClientRect();
    tilt((e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5);
  });
  stage.addEventListener("pointerleave", () => tilt(0, 0));

  const bar = $("#fsSeek");
  const seekTo = e => {
    const r = bar.getBoundingClientRect();
    player.seek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (audio.duration || 0));
    paintTime();
  };
  let dragging = false;
  bar.onpointerdown = e => { if (e.button) return; dragging = true; bar.setPointerCapture(e.pointerId); seekTo(e); };
  bar.onpointermove = e => { if (dragging) seekTo(e); };
  bar.onpointerup = bar.onpointercancel = () => { dragging = false; };

  box.addEventListener("click", e => {
    const pick = e.target.closest("[data-fs-tab]");
    if (pick) { setTab(pick.dataset.fsTab); return; }
    const ver = e.target.closest("[data-ver]");
    if (ver) {
      const t = versions.items[+ver.dataset.ver];
      lib.sameTrack(player.current(), t) ? player.toggle() : player.playList(versions.items, +ver.dataset.ver);
      return;
    }
    const add = e.target.closest("[data-ver-add]");
    if (add) Crystal.myPlaylists.chooser(add, versions.items[+add.dataset.verAdd]);
  });
  $("#fsClose").onclick = close;
  $("#fsLike").onclick = () => player.toggleLike();
  $("#fsAdd").onclick = e => Crystal.myPlaylists.chooser(e.currentTarget, player.current());

  events.on("nowplaying", () => {
    paintInfo();
    if (!isOpen()) return;
    if (!state.eco) {
      box.classList.remove("swap");
      void box.offsetWidth;
      box.classList.add("swap");
    }
    findVersions();
    kick();
  });
  events.on("time", paintTime);
  events.on("play", kick);
  events.on("pause", kick);
  events.on("like", paintInfo);
  events.on("trackchange", paintInfo);
  events.on("matched", paintInfo);
  document.addEventListener("visibilitychange", kick);
  addEventListener("resize", kick);

  Crystal.card = { open, close, isOpen };
})();

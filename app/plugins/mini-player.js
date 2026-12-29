if (!window.__TAURI__?.event) Crystal.plugin({
  id: "mini-player",
  name: "Мини-плеер поверх окон",
  icon: "🪟",
  description: "Открывает маленькое окно с обложкой и кнопками, которое висит поверх всех программ. Удобно, когда играешь или работаешь",
  inspired: "Picture-in-Picture в Spotify",
  tags: ["Интерфейс", "Удобство"],
  defaultEnabled: true,
  start(api) {
    let win = null;

    const html = `<style>
      * { margin: 0; box-sizing: border-box; font-family: "Segoe UI", system-ui, sans-serif; }
      body { background: #050505; color: #fff; height: 100vh; overflow: hidden; display: flex; align-items: center; gap: 14px; padding: 14px; user-select: none; }
      #bg { position: fixed; inset: -30%; filter: blur(40px); opacity: .55; z-index: -1; }
      #cover { width: 92px; height: 92px; border-radius: 12px; flex: none; box-shadow: 0 10px 30px #0009; }
      #meta { flex: 1; min-width: 0; }
      #t { font-weight: 600; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #a { opacity: .75; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #c { display: flex; gap: 8px; margin-top: 10px; align-items: center; }
      button { display: grid; place-items: center; background: none; border: 0; color: #fff; width: 34px; height: 34px; border-radius: 10px; cursor: pointer; }
      svg { width: 20px; height: 20px; fill: currentColor; }
      button:hover { background: #ffffff24; }
      button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
      #p, #p:hover { width: 40px; height: 40px; border-radius: 50%; background: #fff; color: #000; }
      #bar { height: 4px; background: #ffffff30; border-radius: 4px; margin-top: 10px; overflow: hidden; }
      #bar i { display: block; height: 100%; background: #fff; width: 0; }
    </style>
    <div id="bg"></div><div id="cover"></div>
    <div id="meta"><div id="t"></div><div id="a"></div>
      <div id="c"><button id="pr"><svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zm3.5 7L19 5v14z"/></svg></button><button id="p"></button><button id="nx"><svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM5 5l9.5 7L5 19z"/></svg></button></div>
      <div id="bar"><i></i></div></div>`;

    const update = () => {
      if (!win) return;
      const d = win.document;
      const t = api.player.current();
      d.getElementById("t").textContent = t ? t.title : Crystal.lang.say("Ничего не играет");
      d.getElementById("a").textContent = t ? t.artist : "Crystalfy";
      d.getElementById("cover").style.background = t ? t.cover.css : "#222";
      d.getElementById("bg").style.background = t ? t.cover.css : "#222";
      d.getElementById("p").innerHTML = api.audio.paused ? Crystal.icons.play : Crystal.icons.pause;
    };
    const progress = () => {
      if (!win) return;
      const d = api.audio.duration || 1;
      win.document.querySelector("#bar i").style.width = (api.audio.currentTime / d) * 100 + "%";
    };

    const open = async () => {
      if (win) { win.close(); return; }
      if (!("documentPictureInPicture" in window)) { api.ui.toast("Мини-плеер работает в Chrome и Edge 116+"); return; }
      win = await documentPictureInPicture.requestWindow({ width: 360, height: 130 });
      win.document.body.innerHTML = html;
      const d = win.document;
      d.getElementById("p").onclick = () => api.player.toggle();
      d.getElementById("pr").onclick = () => api.player.prev();
      d.getElementById("nx").onclick = () => api.player.next();
      win.addEventListener("pagehide", () => { win = null; btn.classList.remove("on"); });
      btn.classList.add("on");
      update();
      progress();
    };

    const btn = api.ui.addPlayerButton({
      title: "Мини-плеер",
      icon: '<svg viewBox="0 0 24 24"><path d="M3 5h18v14H3zm2 2v10h14V7zm6 4h7v5h-7z"/></svg>',
      onClick: open
    });

    ["trackchange", "play", "pause"].forEach(e => api.on(e, update));
    api.on("time", progress);
    api.ui.addCommand({ title: "Мини-плеер поверх окон", run: open });
    api.onDispose(() => win?.close());
  }
});

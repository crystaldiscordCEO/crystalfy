(() => {
  const tauri = window.__TAURI__;
  const call = tauri?.core?.invoke;
  if (!call || !tauri.app) return;
  const { store, ui } = Crystal;
  const btn = document.getElementById("updateBtn");
  const label = btn.querySelector("span");
  const badge = document.getElementById("appVersion");
  const PERIOD = 3 * 60 * 60 * 1000;
  let last = 0;
  let busy = false;

  const paint = (text, part = 0) => {
    label.textContent = text;
    btn.style.setProperty("--part", part);
  };

  const check = async manual => {
    if (busy) return;
    last = Date.now();
    try {
      const offer = await call("update_check");
      btn.hidden = !offer;
      if (offer) {
        paint("Обновить");
        btn.title = `Crystalfy ${offer.version}${offer.notes ? "\n" + offer.notes : ""}`;
      }
      if (manual) ui.toast(offer ? `Вышла версия ${offer.version}, нажми «Обновить» наверху` : "У тебя последняя версия");
    } catch (e) {
      console.warn("update", e);
      if (manual) ui.toast("Не получилось проверить обновления, посмотри на интернет");
    }
  };

  btn.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    btn.classList.add("busy");
    paint("Скачиваю 0%");
    const off = await tauri.event.listen("update-progress", e => {
      paint(e.payload < 1 ? `Скачиваю ${Math.floor(e.payload * 100)}%` : "Перезапускаю", e.payload);
    });
    try {
      await call("update_install");
    } catch (e) {
      console.warn("update", e);
      ui.toast(`Не получилось обновить: ${e}`);
      paint("Обновить");
      btn.classList.remove("busy");
      busy = false;
    }
    off();
  });

  tauri.app.getVersion().then(version => {
    badge.textContent = "v" + version;
    const before = store.get("appVersion", "");
    if (before && before !== version) ui.toast(`Crystalfy обновлен до ${version}`);
    store.set("appVersion", version);
  });

  ui.addCommand({ title: "Проверить обновления", hint: "Crystalfy", run: () => check(true) });
  setTimeout(check, 4000);
  setInterval(() => { if (Date.now() - last > PERIOD) check(); }, 10 * 60 * 1000);
})();

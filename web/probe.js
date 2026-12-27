(() => {
  const send = text => fetch("/log", { method: "POST", body: text }).catch(() => {});
  addEventListener("error", e => send(`error ${e.message} ${e.filename}:${e.lineno}`));
  addEventListener("unhandledrejection", e => send(`refused ${e.reason?.name} ${e.reason?.message}`));
  addEventListener("click", e => send(`click ${Math.round(e.clientX)} ${Math.round(e.clientY)} trusted=${e.isTrusted} on ${e.target.closest("tr.row, button, a")?.className || e.target.tagName}`), true);
  let beat = performance.now();
  let slow = 0;
  setInterval(() => { slow = Math.max(slow, performance.now() - beat - 100); beat = performance.now(); }, 100);
  ["touchstart", "touchend", "touchcancel", "pointerdown", "pointerup", "pointercancel", "contextmenu", "dragstart", "selectstart", "mousemove", "scroll", "blur"].forEach(name => addEventListener(name, e => {
    const at = e.changedTouches?.[0] || e;
    send(`finger ${name} ${Math.round(at.clientX)} ${Math.round(at.clientY)} on ${e.target.closest?.("tr.row, button, a")?.id || e.target.closest?.("tr.row, button, a")?.className || e.target.tagName} | seen after ${Math.round(performance.now() - e.timeStamp)} | slowest beat ${Math.round(slow)}`);
    slow = 0;
  }, { capture: true, passive: true }));
  addEventListener("change", e => {
    const [file] = e.target.files || [];
    send(`change ${e.target.tagName} ${file?.name} [${file?.type}] ${file?.size}`);
  }, true);
  const load = blob => new Promise(done => {
    const sound = new Audio();
    const from = Date.now();
    const seen = [];
    const end = word => { clearTimeout(timer); done(`${word} after ${Date.now() - from} (${seen.join(" ")})`); };
    const timer = setTimeout(() => end(`SILENT ready ${sound.readyState} net ${sound.networkState}`), 5000);
    ["loadstart", "progress", "suspend", "stalled"].forEach(name => sound.addEventListener(name, () => seen.push(name)));
    sound.preload = "metadata";
    sound.onloadedmetadata = () => end(`OK ${sound.duration.toFixed(1)}`);
    sound.onerror = () => end(`ERROR ${sound.error?.code} ${sound.error?.message}`);
    sound.src = URL.createObjectURL(blob);
  });
  window.kinds = async () => {
    for (const name of ["song.mp3", "song.m4a", "fast.m4a"]) {
      const bytes = await (await fetch(`/files/${name}`)).arrayBuffer();
      for (const type of ["", "audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/m4a", "application/octet-stream"]) await send(`kind ${name} [${type}] ${await load(new Blob([bytes], { type }))}`);
    }
    return "kinds done";
  };
  window.taken = async () => {
    const input = document.querySelector('body > input[accept^=".mp3"]');
    const from = Date.now();
    while (Date.now() - from < 25000 && !document.querySelector(".up-form")) await new Promise(r => setTimeout(r, 300));
    const [file] = input.files;
    return `CHOSEN ${JSON.stringify({ name: file?.name, type: file?.type, size: file?.size, form: document.querySelector(".up-form .field")?.value, hidden: document.hidden })} after ${Date.now() - from}`;
  };
  const { play } = HTMLMediaElement.prototype;
  HTMLMediaElement.prototype.play = function () {
    const what = (this.src || this.currentSrc || "nothing").split("?")[0].split("/").filter((part, i, all) => i === 2 || i === all.length - 1).join(" ... ").slice(0, 80);
    const job = play.call(this);
    job.then(() => what.includes("silence") || send(`plays ${what}`), e => send(`play refused ${what} ${e.name}`));
    return job;
  };
  ["trackchange", "play", "pause", "ended", "matched"].forEach(name => Crystal.events.on(name, () => send(`event ${name} at ${Math.round(performance.now() / 100) / 10}`)));
  let told = 0;
  addEventListener("message", e => {
    if (!/youtube/.test(e.origin) || told > 60) return;
    let say = e.data;
    try { say = JSON.parse(e.data); } catch {}
    const { event, info } = say;
    if (event === "infoDelivery" && info?.playerState === undefined) return;
    told++;
    send(`youtube says ${event} ${JSON.stringify(info?.playerState ?? info ?? "").slice(0, 80)}`);
  });
  new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => n.classList?.contains("toast") && send(`toast ${n.innerText} at ${Math.round(performance.now() / 100) / 10}`)))).observe(document.body, { childList: true, subtree: true });
  let last = "";
  const state = () => {
    const { player, audio } = Crystal;
    const ask = document.querySelector(".sc-ask");
    const text = `state ${player.current()?.title || "nothing"} | ${audio.paused ? "PAUSED" : "PLAYS"} ${Math.round(audio.currentTime)} of ${Math.round(audio.duration || 0)} | engine ${player.playing()?.engine || "own"} | ask ${!!ask && !ask.hidden} | card ${Crystal.card.isOpen()} | hidden ${document.hidden}`;
    if (text !== last) send(last = text);
  };
  setInterval(state, 1000);
  const lift = navigator.standalone ? screen.height - innerHeight : 0;
  const spots = only => {
    const say = (name, el) => {
      const r = el.getBoundingClientRect();
      send(`${name} ${Math.round(r.left + r.width / 2)} ${Math.round(r.top + r.height / 2 + lift)}`);
    };
    document.querySelectorAll("#view tr.row").forEach((row, i) => say(`row-${row.querySelector(".t-main b").textContent.split(" ")[0]}`, row.querySelector(".t-main b")));
    const ask = document.querySelector(".sc-ask");
    if (ask && !ask.hidden) say("askspot", ask);
    const mark = (name, el) => { if (!el || only !== name) return; el.scrollIntoView({ block: "center" }); say(name, el); };
    mark("quizspot", document.querySelector('[data-quiz="pop"]'));
    mark("cupspot", [...document.querySelectorAll("[data-cup]")].find(b => b.textContent === "Real"));
    mark("hearspot", document.querySelector("[data-hear]"));
    mark("wavespot", document.querySelector("[data-wave-play]"));
    mark("wavelike", document.querySelector("[data-wave-like]"));
    if (only === "skipspot") say("skipspot", document.querySelector("#nextBtn"));
    if (only === "barspot") say("barspot", document.querySelector("#playBtn"));
    const fresh = document.querySelector("[data-up-new]");
    if (fresh) say("newspot", fresh);
    if (Crystal.card.isOpen()) say("bigspot", document.querySelector(".fs-controls .play"));
  };
  window.spots = spots;
  let wave = "";
  setInterval(() => {
    const now = `wave ${document.querySelector("[data-wave-sub]")?.textContent} | ${document.querySelector("[data-wave-why]")?.textContent} | next ${[...document.querySelectorAll(".wave-row b")].map(b => b.textContent.slice(0, 22)).join(", ")} | hearts ${document.querySelectorAll(".wave-row .icon.on").length}`;
    if (now !== wave) send(wave = now);
  }, 500);
  let game = "";
  setInterval(() => {
    const at = document.querySelector(".quiz-top span")?.textContent || document.querySelector(".duel-top span")?.innerText;
    const now = at && `game ${at.replace(/\s+/g, " ")} | sound ${Crystal.games.snippet.busy()} | ${document.querySelector(".quiz-stage")?.className || document.querySelector("[data-hear]")?.textContent} | blocked ${!!document.querySelector("[data-sound]")}`;
    if (now && now !== game) send(game = now);
  }, 500);
  ["visibilitychange", "pagehide"].forEach(name => document.addEventListener(name, () => send(`page ${name} ${document.visibilityState}`)));
  let done = "";
  setInterval(async () => {
    const order = await fetch("/order").then(r => r.text()).catch(() => "");
    if (!order.trim() || order === done) return;
    done = order;
    try { send(`answer ${await (0, eval)(order)}`); } catch (e) { send(`answer trouble ${e.message}`); }
  }, 400);
  const begin = async () => {
    for (let i = 0; i < 60 && !Crystal.registry.playlists.has("my-tap"); i++) await new Promise(r => setTimeout(r, 250));
    document.querySelectorAll(".modal, .home-screen").forEach(m => m.remove());
    Crystal.ui.navigate("playlist", "my-tap");
    await new Promise(r => setTimeout(r, 1500));
    const view = document.querySelector("#view");
    view.style.paddingBottom = "900px";
    view.scrollTop += view.querySelector("tr.row").getBoundingClientRect().top - 150;
    await new Promise(r => setTimeout(r, 400));
    spots();
    send(`page ${navigator.standalone ? "home" : "tab"} ready rows ${document.querySelectorAll("#view tr.row").length} size ${innerWidth}x${innerHeight} screen ${screen.width}x${screen.height} safari ${Crystal.phone.safari} ${/Version\/\S+/.exec(navigator.userAgent)?.[0]} ${/OS [\d_]+/.exec(navigator.userAgent)?.[0]}`);
  };
  begin().catch(e => send(`begin ${e.message}`));
})();

Crystal.plugin({
  id: "midnight",
  name: "Дроп в полночь",
  icon: "🎆",
  description: "Отметь дроп в песне, и плеер сам включит ее так, чтобы дроп прозвучал ровно в 00:00. Время берет из интернета, а не с часов компьютера",
  tags: ["Веселье"],
  defaultEnabled: true,
  start(api) {
    const { esc, fmt } = api.ui;
    const SECOND = 1000;
    const MINUTE = 60000;
    const DAY = 24 * 60 * MINUTE;
    const PREP = 13;
    const NEAR = 100;
    const FRESH = 3 * MINUTE;
    const AGAIN = 15000;
    const STAY_UP = 2 * 60 * MINUTE;
    const LEAD = 7;
    const BIG = 10;
    const LAST = 4;
    const TOO_LATE = 5;
    const ROOM = 20;
    const REACTION = .3;
    const STEP = .2;
    const TICK = 25;
    const SETTLE = 600;
    const WATCH = 1600;
    const SPAN = 900;
    const SAMPLES = 3;
    const STALL = 900;
    const SCATTER = .35;
    const EXACT = .03;
    const CLOSE = .06;
    const FAR = .15;
    const LAG = .15;
    const LAGS = [-.3, 3];
    const TESTS = 5;
    const ENOUGH = 3;
    const TEST_TIME = 3.5;
    const FIXES = 3;
    const OPENING = 12000;
    const HUSH = 120;
    const SHARP = 60;
    const ASKS = 12;
    const SHOWN = 9000;
    const WAITS = 30000;
    const BOOT = 3000;

    let plan = null;
    let run = null;
    let step = STEP;
    let side = "";
    let lock = null;
    let closing = 0;
    let over = false;

    const wakes = new Map();
    let made = 0;
    let worker = null;
    const pause = ms => new Promise(done => {
      if (typeof Worker === "undefined") { setTimeout(done, ms); return; }
      if (!worker) {
        const link = URL.createObjectURL(new Blob(["onmessage = ({ data: [id, ms] }) => setTimeout(() => postMessage(id), ms)"], { type: "text/javascript" }));
        worker = new Worker(link);
        worker.onmessage = ({ data }) => { const wake = wakes.get(data); wakes.delete(data); wake?.(); };
      }
      wakes.set(++made, done);
      worker.postMessage([made, Math.max(0, ms)]);
    });

    const skew = () => Date.now() - performance.now();
    const clock = { base: skew(), skew: skew(), sure: false, spread: 0, at: -Infinity, tried: -Infinity, job: null };
    const wall = () => performance.now() + clock.base;

    const ask = async () => {
      const sent = performance.now();
      const answer = await fetch(`${window.CRYSTALFY_CONFIG?.supabaseUrl}/cdn-cgi/trace`, { cache: "no-store", signal: AbortSignal.timeout(4000) });
      const got = performance.now();
      const at = Number(/^ts=([\d.]+)/m.exec(await answer.text())?.[1]) * SECOND;
      if (!at) throw new Error("no time in the answer");
      return { low: at - got, high: at + (at % SECOND ? 1 : SECOND) - sent, trip: got - sent };
    };

    const measureClock = async () => {
      clock.tried = performance.now();
      try {
        await ask();
        let { low, high, trip } = await ask();
        for (let i = 0; i < ASKS && high - low > SHARP; i++) {
          const middle = (low + high) / 2;
          await pause(SECOND - (performance.now() + trip / 2 + middle) % SECOND);
          const next = await ask();
          const apart = next.low > high || next.high < low;
          low = apart ? next.low : Math.max(low, next.low);
          high = apart ? next.high : Math.min(high, next.high);
          trip = Math.min(trip, next.trip);
        }
        Object.assign(clock, { base: (low + high) / 2, spread: (high - low) / 2, sure: true, skew: skew(), at: performance.now() });
      } catch (e) {
        console.warn("[midnight]", e.message);
      }
      return clock.sure;
    };
    const sync = () => clock.job ||= measureClock().finally(() => { clock.job = null; paint(); });
    const watchClock = () => {
      const now = skew();
      if (Math.abs(now - clock.skew) < SECOND / 2) return;
      Object.assign(clock, { base: clock.base + now - clock.skew, skew: now, at: -Infinity, tried: -Infinity });
    };

    const time = at => new Date(at).toLocaleTimeString(Crystal.lang.locale, { hour: "2-digit", minute: "2-digit" });
    const hours = at => time(at) + (at - wall() > DAY ? `, ${new Date(at).toLocaleDateString(Crystal.lang.locale, { day: "numeric", month: "long" })}` : "");
    const exact = at => new Date(at).toLocaleTimeString(Crystal.lang.locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const nextGoal = (h = 0, m = 0) => {
      const goal = new Date(wall());
      goal.setHours(h, m, 0, 0);
      while (goal - wall() < ROOM * SECOND) goal.setDate(goal.getDate() + 1);
      return goal.getTime();
    };
    const newYear = at => { const day = new Date(at); return !day.getMonth() && day.getDate() === 1 && !day.getHours() && !day.getMinutes() ? day.getFullYear() : 0; };
    const season = () => { const day = new Date(wall()); return day.getMonth() === 11 && day.getDate() >= 26; };
    const party = () => new Date(new Date(wall()).getFullYear() + 1, 0, 1).getTime();
    const firstGoal = () => (season() && party() - wall() > ROOM * SECOND ? party() : nextGoal());
    const guest = () => !!Crystal.services?.rooms?.guest();

    const rate = () => (api.audio.engine ? 1 : api.audio.playbackRate || 1);
    const due = () => (run.test ? run.goal : run.goal - clock.base);
    const left = () => (due() - performance.now()) / SECOND;
    const aim = () => run.at - left() * rate();
    const wanted = () => run.at - due() / SECOND * rate();
    const alive = mine => run === mine && !over && api.player.current()?.id === mine.track.id;

    const hush = () => {
      if (!run?.muted) return;
      const { el, engine } = api.audio;
      if (engine) { if (engine.volume) engine.volume = 0; } else if (!el.muted) el.muted = true;
      run.quiet.set(el, !!engine);
    };
    const voice = mine => {
      mine.muted = false;
      mine.quiet.forEach((engine, el) => { if (engine) el.volume = api.audio.volume; else el.muted = false; });
      mine.quiet.clear();
    };

    const listen = () => {
      if (!run) return;
      const now = performance.now();
      const { currentTime, paused } = api.audio;
      const moved = currentTime !== run.place;
      if (moved) Object.assign(run, { place: currentTime, moved: now });
      if (paused || now - run.moved > STALL) { run.heard = []; return; }
      if (!moved || now < run.jumped + SETTLE) return;
      run.heard = [...run.heard.filter(x => now - x.now < WATCH), { now, line: currentTime - now / SECOND * rate() }];
    };
    const heard = () => {
      const list = run.heard;
      if (list.length < SAMPLES || list.at(-1).now - list[0].now < SPAN) return null;
      const lines = list.map(x => x.line);
      const best = Math.max(...lines);
      return best - Math.min(...lines) < SCATTER ? best : null;
    };
    const jump = to => {
      const now = performance.now();
      Object.assign(run, { jumped: now, moved: now, heard: [], from: to - now / SECOND * rate() });
      api.player.seek(to);
      run.place = api.audio.currentTime;
    };
    const learn = line => {
      const lag = Math.max(LAGS[0], Math.min(LAGS[1], run.from - line));
      run.lags = [...run.lags, lag].slice(-2);
      run.lag = run.lags.reduce((sum, x) => sum + x, 0) / run.lags.length;
      return lag;
    };

    const until = async (mine, ms, ready) => {
      const end = performance.now() + ms;
      while (alive(mine) && performance.now() < end) {
        listen();
        hush();
        face();
        const found = ready();
        if (found !== null && found !== false) return found;
        await pause(TICK);
      }
      return null;
    };

    const open = async mine => {
      const { track } = mine;
      if (api.player.current()?.id === track.id && api.audio.duration) {
        hush();
        if (api.audio.paused) await api.player.play();
      } else {
        const { ids, index, ...from } = api.player.queue();
        const rest = ids.slice(index + 1).filter(id => id !== track.id).map(id => api.lib.byId(id)).filter(Boolean);
        const song = api.lib.byId(track.id) || api.lib.makeTrack({ ...track });
        await api.player.playList([song, ...rest], 0, from.source === "on-time" ? {} : from);
      }
      const start = api.audio.currentTime;
      return until(mine, OPENING, () => api.audio.duration > 0 && !api.audio.paused && api.audio.currentTime !== start);
    };

    const tune = async mine => {
      for (let i = 0; i < TESTS && alive(mine); i++) {
        const before = mine.goal && -aim();
        if (mine.goal && (before > 0 ? before < TEST_TIME : left() < LAST)) return false;
        const { lag } = mine;
        jump(Math.max(0, mine.goal ? aim() + lag : mine.at - LEAD));
        const line = await until(mine, 4000, heard);
        if (line === null) continue;
        const real = learn(line);
        const known = i >= ENOUGH - 1;
        if (before < 0 && Math.abs(line - wanted()) < (known ? CLOSE : EXACT)) return true;
        if (known && !(before < 0) && Math.abs(real - lag) < EXACT) return false;
      }
      return false;
    };

    const perform = async (what, test) => {
      if (run || guest()) return "";
      const mine = run = { track: what.track, at: what.at, goal: test ? 0 : what.goal, test, stage: "load", muted: true, quiet: new Map(), heard: [], lags: [], lag: LAG, place: 0, moved: 0, jumped: 0, from: 0, off: null };
      clearTimeout(closing);
      face();
      try {
        if (!await open(mine)) return mine.stage;
        mine.stage = "tune";
        const ready = await tune(mine);
        if (!alive(mine)) return mine.stage;
        if (test) mine.goal = performance.now() + LEAD * SECOND;
        mine.stage = "wait";
        if (!ready) {
          await until(mine, Infinity, () => aim() + mine.lag >= 0);
          if (!alive(mine)) return mine.stage;
          if (api.audio.paused) api.player.play();
          jump(Math.max(0, aim() + mine.lag));
          await until(mine, mine.lag * SECOND + HUSH, () => false);
        }
        voice(mine);
        mine.stage = "play";
        let fixes = 0;
        while (alive(mine) && left() > 0) {
          listen();
          face();
          const line = heard();
          if (line !== null) {
            mine.off = line - wanted();
            if (Math.abs(mine.off) > (fixes < FIXES ? CLOSE : FAR) && left() > LAST) {
              fixes++;
              learn(line);
              jump(Math.max(0, aim() + mine.lag));
            }
          }
          await pause(Math.min(TICK, Math.max(1, left() * SECOND)));
        }
        if (alive(mine)) mine.stage = "done";
        face();
        return mine.stage;
      } finally {
        voice(mine);
        if (run === mine && mine.stage !== "done") { run = null; face(); }
      }
    };

    const save = next => {
      plan = next;
      api.storage.set("plan", plan);
      if (!plan) awake(false);
      paint();
    };
    const awake = async on => {
      if (!on) { lock?.release().catch(() => {}); lock = null; return; }
      if (lock && !lock.released || document.hidden) return;
      lock = await navigator.wakeLock?.request("screen").catch(() => null) || null;
    };

    const celebrate = mine => {
      const box = face();
      const shots = Crystal.sparks?.burst;
      const fire = n => {
        if (run !== mine || n > 2) return;
        shots?.(box, "fireworks");
        api.timeout(() => fire(n + 1), 3000);
      };
      fire(0);
      closing = setTimeout(() => { if (run === mine) { run = null; face(); } }, SHOWN);
    };

    const live = async mine => {
      let stage = await perform(mine, false);
      if (["load", "tune"].includes(stage) && plan === mine && !over && mine.goal - wall() > LAST * SECOND) stage = await perform(mine, false);
      if (over || plan !== mine) return;
      save(null);
      if (stage === "done") celebrate(run);
      else api.ui.toast(stage ? "Дроп отменен: песня не запустилась или включена другая" : "В комнате музыку включает хозяин");
    };

    const watch = async mine => {
      while (plan === mine && !over) {
        watchClock();
        const rest = (mine.goal - wall()) / SECOND;
        const start = rest - mine.at / rate();
        const now = performance.now();
        if (start < NEAR && now - clock.at > FRESH && now - clock.tried > AGAIN && start > PREP) sync();
        if (start <= PREP) stop();
        if (rest < TOO_LATE) { save(null); api.ui.toast("Время прошло, дроп отменен"); return; }
        if (start <= PREP) { await live(mine); return; }
        if (rest * SECOND < STAY_UP) awake(true);
        paint();
        await pause(start > NEAR ? SECOND : 200);
      }
    };

    const stop = () => {
      if (!run) return;
      const mine = run;
      run = null;
      voice(mine);
      face();
    };
    const cancel = () => {
      const had = plan;
      stop();
      save(null);
      if (had) api.ui.toast("Дроп отменен");
    };

    const allowed = () => {
      const t = api.player.current();
      if (guest()) { api.ui.toast("В комнате музыку включает хозяин"); return null; }
      if (!t || !api.audio.duration) { api.ui.toast("Сначала включи песню и найди в ней дроп"); return null; }
      if (t.preview) { api.ui.toast("Это отрывок на 30 секунд. Выбери полную песню"); return null; }
      return t;
    };
    const spot = () => Math.max(0, Math.min(api.audio.duration - 1, api.audio.currentTime - (api.audio.paused ? 0 : REACTION)));
    const set = (track, at) => {
      stop();
      step = STEP;
      side = "";
      const mine = { track: api.lib.packTrack(track), at, goal: plan?.goal > wall() + ROOM * SECOND ? plan.goal : firstGoal() };
      save(mine);
      sync();
      watch(mine);
      api.ui.toast(`Дроп на ${fmt(at)} прозвучит в ${hours(mine.goal)}`, "", { label: "Проверить", run: rehearse });
    };
    const change = more => {
      const mine = { ...plan, ...more };
      save(mine);
      watch(mine);
    };
    const move = goal => {
      if (!plan) return;
      stop();
      change({ goal });
      api.ui.toast(`Дроп прозвучит в ${hours(goal)}`);
    };
    const mark = () => { const t = allowed(); if (t) set(t, spot()); };

    const rehearse = async () => {
      if (!plan) return;
      if (guest()) { api.ui.toast("В комнате музыку включает хозяин"); return; }
      stop();
      const stage = await perform(plan, true);
      if (stage === "done") { const mine = run; closing = setTimeout(() => { if (run === mine) stop(); }, WAITS); }
      else if (!over && !run && plan) api.ui.toast("Проверка прервалась. Попробуй еще раз");
    };
    const shift = where => {
      if (!plan) return;
      if (side && side !== where) step /= 2;
      side = where;
      stop();
      change({ at: Math.max(0, plan.at + (where === "late" ? step : -step)) });
      rehearse();
    };

    api.ui.css(`.midnight { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 14px; margin: 10px 0 4px; padding: 14px 18px; border-radius: 20px; border: 1px solid var(--line); background: linear-gradient(110deg, color-mix(in srgb, var(--accent) 16%, var(--surface)), var(--surface) 62%); }
      .midnight > span { flex: 1 1 260px; min-width: 0; }
      .midnight b { display: block; font-size: 15px; overflow: hidden; text-overflow: ellipsis; }
      .midnight small { color: var(--muted); font-size: 13px; line-height: 1.4; }
      .midnight div { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .midnight input { padding: 6px 10px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface); color: var(--text); font: inherit; font-size: 13px; color-scheme: dark; }
      body.pale .midnight input { color-scheme: light; }
      .midnight-show { position: fixed; inset: 0; z-index: 890; display: grid; place-items: center; pointer-events: none; overflow: hidden; }
      .midnight-show[hidden] { display: none; }
      .midnight-show.big { background: radial-gradient(circle at center, #000e, #000c 40%, #0008); }
      .midnight-pill { position: absolute; top: 46px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 12px; max-width: calc(100vw - 32px); padding: 9px 10px 9px 18px; border-radius: 999px; border: 1px solid var(--line); background: color-mix(in srgb, var(--bg) 88%, transparent); box-shadow: 0 10px 34px #0007; color: var(--text); font-size: 14px; pointer-events: auto; }
      .midnight-pill b { font-variant-numeric: tabular-nums; }
      .midnight-word { position: relative; z-index: 6; display: grid; justify-items: center; gap: 18px; padding: 0 20px; color: #fff; text-align: center; text-shadow: 0 4px 40px #000a; }
      .midnight-word > b { font-size: clamp(40px, 9vw, 104px); line-height: 1.05; letter-spacing: -.02em; }
      .midnight-word > b.num { font-size: clamp(120px, 34vh, 340px); font-variant-numeric: tabular-nums; animation: midnight-num .9s cubic-bezier(.2, .8, .2, 1) both; }
      .midnight-word.ask > b { font-size: clamp(30px, 4.4vw, 54px); }
      .midnight-word > span { font-size: 17px; opacity: .85; }
      .midnight-word > div { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; pointer-events: auto; text-shadow: none; }
      .midnight-word .chip { padding: 9px 18px; font-size: 14px; background: #fff2; border-color: #fff3; color: #fff; }
      .midnight-word .chip.strong { background: #fff; color: #000; }
      @keyframes midnight-num { from { transform: scale(1.35); opacity: 0; } to { transform: scale(1); opacity: 1; } }
      @media (prefers-reduced-motion: reduce) { .midnight-word > b.num { animation: none; } }`);

    const show = api.ui.element('<div class="midnight-show" hidden></div>');
    let drawn = "";
    const draw = (key, big, html) => {
      if (key === drawn) return show;
      drawn = key;
      show.hidden = !key;
      show.classList.toggle("big", big);
      show.innerHTML = html;
      return show;
    };
    const pill = (key, text, count) => draw(key, false, `<div class="midnight-pill"><span>${text}</span>${count ? `<b>${count}</b>` : ""}<button class="chip" data-midnight="cancel">Отменить</button></div>`);
    const face = () => {
      if (!run) return draw("", false, "");
      const { stage, test, goal } = run;
      if (stage === "done") {
        if (test) return draw("ask", true, `<div class="midnight-word ask"><b>Дроп прозвучал</b><span>Сравни его с моментом, когда отсчет дошел до нуля</span><div><button class="chip" data-midnight="early">Раньше нуля</button><button class="chip strong" data-midnight="fine">Точно в ноль</button><button class="chip" data-midnight="late">Позже нуля</button></div></div>`);
        const year = newYear(goal);
        return draw("done", true, `<div class="midnight-word"><b>${year ? `С Новым ${year} годом!` : esc(time(goal))}</b></div>`);
      }
      const rest = goal ? left() : Infinity;
      if (goal && rest <= BIG) return draw(`n${Math.ceil(rest)}`, true, `<div class="midnight-word"><b class="num">${Math.max(1, Math.ceil(rest))}</b></div>`);
      const count = goal ? fmt(Math.ceil(rest)) : "";
      if (stage === "play") return pill(`p${count}`, "До дропа", count);
      return test ? pill("t", "Проверка: готовлю песню, пока тихо", "") : pill(`w${count}`, "Готовлю песню, пока тихо. До дропа", count);
    };
    show.addEventListener("click", e => {
      const act = e.target.closest("[data-midnight]")?.dataset.midnight;
      if (act === "cancel") run?.test ? stop() : cancel();
      if (act === "early" || act === "late") shift(act);
      if (act === "fine") { stop(); if (plan) api.ui.toast(`Запомнил. Дроп прозвучит в ${hours(plan.goal)}`); }
    });

    const card = document.createElement("section");
    card.className = "midnight";
    let shown = "";
    const paint = () => {
      const on = !!plan;
      card.hidden = !on && !season();
      const start = on ? plan.goal - plan.at / rate() * SECOND : 0;
      const far = on && newYear(plan.goal) && plan.goal - wall() > DAY;
      const other = !on || !season() || newYear(plan.goal) && !far ? "" : `<button class="chip" data-midnight="${far ? "tonight" : "party"}">${far ? "Сегодня в полночь" : "В Новый год"}</button>`;
      const key = on ? `${plan.track.id}|${plan.at}|${hours(plan.goal)}|${clock.sure}|${!!clock.job}|${other}` : "off";
      if (key === shown) return;
      shown = key;
      const doubt = clock.sure || clock.job || clock.tried < 0 ? "" : ". Сверить время с интернетом не вышло, пока иду по часам компьютера";
      card.innerHTML = on
        ? `<span><b><i translate="no" style="font-style:normal">${esc(plan.track.title)}</i></b><small>Дроп на ${fmt(plan.at)} прозвучит в ${esc(hours(plan.goal))}. Песня включится сама в ${esc(exact(start))}, не закрывай Crystalfy и не усыпляй компьютер${doubt}</small></span><div><button class="chip strong" data-midnight="test">Проверить сейчас</button><input type="time" aria-label="Во сколько прозвучит дроп" value="${new Date(plan.goal).toTimeString().slice(0, 5)}">${other}<button class="chip" data-midnight="cancel">Отменить</button></div>`
        : `<span><b>Дроп ровно в Новый год</b><small>Включи песню и нажми кнопку, когда начнется дроп. Плеер сам запустит ее так, чтобы дроп прозвучал в 00:00, 1 января</small></span><div><button class="chip strong" data-midnight="mark">Дроп здесь</button></div>`;
    };
    card.addEventListener("click", e => {
      const act = e.target.closest("[data-midnight]")?.dataset.midnight;
      if (act === "mark") mark();
      if (act === "test") rehearse();
      if (act === "tonight") move(nextGoal());
      if (act === "party") move(party());
      if (act === "cancel") cancel();
    });
    card.addEventListener("change", e => {
      const [h, m] = e.target.value.split(":").map(Number);
      if (!plan || !Number.isFinite(h) || !Number.isFinite(m)) return;
      move(nextGoal(h, m));
    });
    const place = () => {
      const top = api.ui.$("#homeTop");
      if (!top) return;
      const wave = top.querySelector(".wave-hero");
      wave ? wave.after(card) : top.prepend(card);
      paint();
    };

    api.ui.addPlayerButton({
      title: "Дроп в полночь",
      icon: '<svg viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 13V8.5M9.5 2h5M19.2 5.8l1.3-1.3"/></g></svg>',
      onClick: b => {
        if (!plan) { const t = allowed(); if (!t) return; const at = spot(); api.ui.popover(b, [{ label: "Дроп здесь", hint: fmt(at), run: () => set(t, at) }], `Прозвучит ровно в ${hours(firstGoal())}`); return; }
        const t = api.player.current();
        const at = t && api.audio.duration ? spot() : 0;
        api.ui.popover(b, [
          { label: "Проверить сейчас", hint: fmt(plan.at), active: true, run: rehearse },
          ...(at ? [{ label: "Дроп теперь здесь", hint: fmt(at), run: () => { if (allowed()) set(t, at); } }] : []),
          { label: "Отменить", run: cancel }
        ], `Дроп в ${hours(plan.goal)}`);
      }
    });
    api.ui.addCommand({ title: "Дроп в полночь: отметить это место", run: mark });

    api.on("home", place);
    api.on("trackchange", hush);
    api.on("time", () => { if (run) Crystal.services?.edges?.rest(); listen(); });
    api.on("seen", on => { if (on && plan && plan.goal - wall() < STAY_UP) awake(true); });
    api.onDispose(() => {
      over = true;
      stop();
      clearTimeout(closing);
      worker?.terminate();
      lock?.release().catch(() => {});
      card.remove();
      delete Crystal.services.midnight;
    });

    Crystal.services = Crystal.services || {};
    Crystal.services.midnight = { plan: () => plan, run: () => run, set, change, cancel, rehearse, sync, wall, clock };

    const kept = api.storage.get("plan", null);
    if (kept?.track?.id && kept.goal > Date.now() + TOO_LATE * SECOND) { plan = kept; api.timeout(() => { if (plan === kept) watch(kept); }, BOOT); }
    if (api.state.view === "home") place();
  }
});

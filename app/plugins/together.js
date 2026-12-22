Crystal.plugin({
  id: "together",
  name: "Аккаунт и комнаты",
  icon: "🎧",
  description: "Аккаунт с ником и аватаркой и совместное прослушивание: создай комнату, позови друзей по коду или нику, слушайте один трек одновременно и переписывайтесь",
  inspired: "Spotify Jam и Discord",
  tags: ["Удобство"],
  defaultEnabled: true,
  start(api) {
    const { esc } = api.ui;
    const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    const REACTIONS = ["🔥", "❤️", "😂", "💀", "🎧", "👏"];
    const DRIFT = 2.5;
    const ICON = {
      user: '<svg viewBox="0 0 24 24"><path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zm0 2c-4.4 0-8 2.4-8 5.5V21h16v-1.5c0-3.1-3.6-5.5-8-5.5z"/></svg>',
      room: '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 0 0-9 9v6a3 3 0 0 0 3 3h2v-8H5v-1a7 7 0 0 1 14 0v1h-3v8h2a3 3 0 0 0 3-3v-6a9 9 0 0 0-9-9z"/></svg>'
    };

    const config = () => ({
      url: (api.storage.get("url", "") || window.CRYSTALFY_CONFIG?.supabaseUrl || "").trim(),
      key: (api.storage.get("key", "") || window.CRYSTALFY_CONFIG?.supabaseKey || "").trim()
    });
    const configured = () => /^https:\/\//.test(config().url) && !!config().key;

    let disposed = false;
    let client = null;
    let clientReady = null;
    let me = null;
    let inbox = null;
    let room = null;
    let authMode = "login";
    let busy = false;
    let found = [];

    const accountRoot = document.createElement("div");
    const roomRoot = document.createElement("div");
    accountRoot.className = "soc";
    roomRoot.className = "soc";

    const loadClient = () => clientReady ||= new Promise((resolve, reject) => {
      const make = () => {
        const { url, key } = config();
        client = window.supabase.createClient(url, key, { auth: { storageKey: "cf.auth", persistSession: true, autoRefreshToken: true } });
        resolve(client);
      };
      if (window.supabase?.createClient) { make(); return; }
      const s = document.createElement("script");
      s.src = "vendor/supabase.js";
      s.onload = make;
      s.onerror = () => { clientReady = null; reject(new Error("Не загрузился модуль аккаунтов")); };
      document.head.appendChild(s);
    });

    const explain = err => {
      const m = String(err?.message || err);
      if (/invalid login/i.test(m)) return "Неверная почта или пароль";
      if (/already registered/i.test(m)) return "Такая почта уже зарегистрирована";
      if (/not confirmed/i.test(m)) return "Подтверди почту по ссылке из письма";
      if (/password/i.test(m)) return "Пароль слишком простой, нужно хотя бы 8 символов";
      if (/duplicate|unique/i.test(m)) return "Этот ник уже занят";
      if (/rate limit/i.test(m)) return "Слишком много попыток, подожди немного";
      if (/fetch|network/i.test(m)) return "Сервер не отвечает, проверь интернет";
      return m;
    };

    const safeUrl = u => (/^https:\/\/[^\s"'<>]+$/.test(u || "") ? u : "");
    const clip = (v, n) => String(v ?? "").slice(0, n);

    const known = new Map();
    let draft = null;
    const lookOf = p => (p?.id && p.id === me?.id ? (Crystal.plus.active() ? me.look : null) : known.get(p?.id)?.look || null);
    const movingOf = (p, look) => `${config().url}/storage/v1/object/public/avatars-plus/${p.id}/avatar.${look.moving}?v=${look.v}`;
    const picture = (p, look, size, live) => {
      const src = safeUrl(live && look?.moving ? movingOf(p, look) : p?.avatar);
      const letter = esc((clip(p?.nickname, 24).trim()[0] || "?").toUpperCase());
      return Crystal.looks.frame(`<span class="ava" style="--s:${size}px">${src ? `<img src="${esc(src)}" alt="">` : letter}</span>`, look, size);
    };
    const avatar = (p, size = 40, live = false) => picture(p, lookOf(p), size, live);
    const nameOf = p => Crystal.looks.name(clip(p?.nickname, 24), lookOf(p));

    const loadLooks = async people => {
      const fresh = people.filter(p => /^[0-9a-f-]{36}$/.test(p.id) && p.id !== me?.id && known.get(p.id)?.at !== (p.looked || 0));
      if (!fresh.length) return false;
      fresh.forEach(p => known.set(p.id, { ...known.get(p.id), at: p.looked || 0 }));
      const { data, error } = await client.rpc("looks_of", { ids: fresh.map(p => p.id) });
      if (error) { console.warn("looks", error.message); return false; }
      fresh.forEach(p => { known.get(p.id).look = null; });
      data.forEach(row => { if (known.has(row.id)) known.get(row.id).look = Crystal.looks.clean(row.look); });
      return true;
    };

    const loadMine = async () => {
      const { data, error } = await client.from("looks").select("look").eq("id", me.id).limit(1);
      if (error || !me) return;
      me.look = Crystal.looks.clean(data[0]?.look);
      paintAll();
      announce();
    };

    const saveLook = async change => {
      const look = Crystal.looks.clean({ ...me.look, ...change });
      const { error } = await client.from("looks").upsert({ id: me.id, look, updated_at: new Date().toISOString() });
      if (error) throw error;
      me.look = look;
      me.looked = Date.now();
      announce();
      paintAll();
    };

    const chip = api.ui.element('<button class="nav-item me-chip"></button>');
    document.querySelector(".side-bottom")?.prepend(chip);
    chip.onclick = () => api.ui.navigate("page", "account");
    const paintChip = () => {
      chip.innerHTML = me ? `${avatar(me, 26)}<span class="me-name">${Crystal.looks.name(me.nickname, lookOf(me), false)}</span>` : `${ICON.user}<span>Войти</span>`;
    };

    const fetchProfile = async user => {
      const { data, error } = await client.from("profiles").select("nickname, avatar_url").eq("id", user.id).single();
      if (error) throw error;
      return { id: user.id, email: user.email, nickname: data.nickname, avatar: data.avatar_url, look: Crystal.looks.clean(null), looked: Date.now() };
    };

    const tell = () => {
      Crystal.account = me ? { id: me.id, client } : null;
      Crystal.events.emit("account", Crystal.account);
    };

    const enter = async user => {
      const profile = await fetchProfile(user);
      if (disposed) return;
      me = profile;
      openInbox();
      paintAll();
      tell();
      loadMine();
    };

    const openInbox = () => {
      if (inbox) client.removeChannel(inbox);
      inbox = client.channel("inbox:" + me.id, { config: { broadcast: { self: false } } })
        .on("broadcast", { event: "invite" }, ({ payload }) => showInvite(payload))
        .subscribe();
    };

    const showInvite = p => {
      const code = cleanCode(p?.code);
      if (!code || room?.code === code) return;
      document.querySelector(".invite")?.remove();
      const from = { id: p.id, nickname: p.nickname, avatar: p.avatar };
      const el = api.ui.element('<div class="invite glass"></div>');
      const draw = () => {
        el.innerHTML = `${avatar(from, 44, true)}<div><b>${nameOf(from)}</b><span>зовет слушать вместе</span></div>
          <button class="btn" data-yes>Зайти</button><button class="btn ghost" data-no>Потом</button>`;
      };
      draw();
      loadLooks([from]).then(got => { if (got) draw(); });
      const timer = setTimeout(() => el.remove(), 30000);
      el.onclick = e => {
        if (!e.target.closest("[data-yes], [data-no]")) return;
        clearTimeout(timer);
        el.remove();
        if (e.target.closest("[data-yes]")) { join(code, false); api.ui.navigate("page", "together"); }
      };
    };

    const signOut = async () => {
      leave();
      if (inbox) { client.removeChannel(inbox); inbox = null; }
      await client.auth.signOut();
      me = null;
      paintAll();
      tell();
    };

    const submitAuth = async form => {
      const email = form.querySelector("[name=email]").value.trim();
      const password = form.querySelector("[name=password]").value;
      const nickname = form.querySelector("[name=nickname]")?.value.trim();
      if (authMode === "register" && !validNick(nickname)) { api.ui.toast("Ник от 3 до 24 символов"); return; }
      if (authMode === "register" && password.length < 8) { api.ui.toast("Пароль хотя бы 8 символов"); return; }
      busy = true;
      paintAccount();
      try {
        await loadClient();
        const res = authMode === "register"
          ? await client.auth.signUp({ email, password, options: { data: { nickname } } })
          : await client.auth.signInWithPassword({ email, password });
        if (res.error) throw res.error;
        if (!res.data.session) {
          authMode = "login";
          api.ui.toast("Письмо отправлено. Подтверди почту и войди");
        } else await enter(res.data.user);
      } catch (err) {
        api.ui.toast(explain(err));
      } finally {
        busy = false;
        paintAccount();
      }
    };

    const validNick = v => { const n = (v || "").trim().length; return n >= 3 && n <= 24; };

    const saveNick = async value => {
      const nickname = value.trim();
      if (!validNick(nickname)) { api.ui.toast("Ник от 3 до 24 символов"); return; }
      const { error } = await client.from("profiles").update({ nickname, updated_at: new Date().toISOString() }).eq("id", me.id);
      if (error) { api.ui.toast(explain(error)); return; }
      me.nickname = nickname;
      announce();
      paintAll();
      api.ui.toast("Ник сохранен");
    };

    const squareJpeg = async file => {
      const img = await createImageBitmap(file);
      const side = Math.min(img.width, img.height);
      const c = document.createElement("canvas");
      c.width = c.height = 256;
      c.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
      img.close();
      return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error("Не получилось обработать картинку"))), "image/jpeg", 0.88));
    };

    const saveAvatar = async file => {
      try {
        const blob = await squareJpeg(file);
        const path = `${me.id}/avatar.jpg`;
        const up = await client.storage.from("avatars").upload(path, blob, { upsert: true, contentType: "image/jpeg" });
        if (up.error) throw up.error;
        const url = client.storage.from("avatars").getPublicUrl(path).data.publicUrl + "?v=" + Date.now();
        const { error } = await client.from("profiles").update({ avatar_url: url, updated_at: new Date().toISOString() }).eq("id", me.id);
        if (error) throw error;
        me.avatar = url;
        const kind = await Crystal.looks.kindOf(file);
        let note = "Аватарка обновлена";
        if (kind && !Crystal.plus.active()) note = "Поставил первый кадр. Аватарка с анимацией входит в Crystalfy Plus";
        else if (kind && file.size > 2 * 1024 * 1024) note = "Поставил первый кадр: файл с анимацией должен быть до 2 МБ";
        else if (kind) {
          const moved = await client.storage.from("avatars-plus").upload(`${me.id}/avatar.${kind}`, file, { upsert: true, contentType: `image/${kind}` });
          if (moved.error) throw moved.error;
        }
        const moving = note === "Аватарка обновлена" ? kind : "";
        if (moving || me.look.moving) await saveLook({ moving, v: Date.now() });
        else { announce(); paintAll(); }
        api.ui.toast(note);
      } catch (err) {
        api.ui.toast(explain(err));
      }
    };

    const cleanCode = v => {
      const c = String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      return c.length === 8 ? c : "";
    };
    const newCode = () => [...crypto.getRandomValues(new Uint8Array(8))].map(n => CODE_CHARS[n % CODE_CHARS.length]).join("");

    const keyOf = t => api.lib.trackKey(t);
    const hostOf = r => [...r.members.values()].sort((a, b) => (b.creator - a.creator) || (a.joinedAt - b.joinedAt) || (a.id < b.id ? -1 : 1))[0]?.id;
    const isHost = () => !!room && room.host === me?.id;
    const canControl = () => isHost() || room?.mode === "all";

    const presence = () => ({ id: me.id, nickname: me.nickname, avatar: me.avatar || "", looked: me.looked, joinedAt: room.joinedAt, creator: room.creator });
    const announce = () => { if (room?.live) room.ch.track(presence()); };
    const send = (event, payload) => { if (room?.live) room.ch.send({ type: "broadcast", event, payload }); };

    const snapshot = t => ({
      title: t.title,
      artist: t.artist,
      album: t.album,
      art: safeUrl(t.art),
      duration: t.duration,
      src: /^https:\/\//.test(t.src || "") ? t.src : null,
      engine: t.engine || null,
      ref: t.ref || null,
      link: safeUrl(t.link),
      provider: t.provider || null,
      source: t.source || null,
      preview: !!t.preview,
      needsMatch: !!t.needsMatch,
      local: !t.engine && !t.needsMatch && !/^https:\/\//.test(t.src || "")
    });

    const restore = s => api.lib.makeTrack({
      id: "room_" + encodeURIComponent(`${clip(s.artist, 80)}_${clip(s.title, 80)}`).replace(/%/g, ""),
      title: clip(s.title, 200),
      artist: clip(s.artist, 200),
      album: clip(s.album, 200),
      art: safeUrl(s.art),
      duration: Number(s.duration) || 0,
      src: safeUrl(s.src) || null,
      engine: ["youtube", "soundcloud"].includes(s.engine) ? s.engine : null,
      ref: s.ref,
      link: safeUrl(s.link),
      provider: s.provider ? clip(s.provider, 20) : null,
      source: s.source ? clip(s.source, 20) : null,
      preview: !!s.preview,
      needsMatch: !!s.needsMatch
    });

    const target = s => s.position + (s.paused ? 0 : (Date.now() - s.got) / 1000);

    const localState = () => {
      const t = api.player.current();
      if (!t) return null;
      return { key: keyOf(t), track: snapshot(t), position: api.audio.currentTime || 0, paused: api.audio.paused, by: me.id };
    };

    const matches = (a, b) => a && b && a.key === b.key && a.paused === b.paused && Math.abs(a.position - target(b)) < DRIFT;

    const share = force => {
      if (!room?.live || !canControl()) return;
      const s = localState();
      if (!s || (!force && matches(s, room.state))) return;
      room.state = { ...s, got: Date.now() };
      room.follow = true;
      send("state", s);
      paintRoom();
    };

    const welcome = () => {
      if (!isHost()) return;
      send("mode", { mode: room.mode, by: me.id });
      share(true);
    };

    const apply = async () => {
      const s = room?.state;
      if (!s || !room.follow || s.by === me.id) return;
      if (s.track.local) return;
      const cur = api.player.current();
      if (!cur || keyOf(cur) !== s.key) {
        room.wantSeek = true;
        room.applying = s.key;
        const t = restore(s.track);
        room.applying = keyOf(t);
        await api.player.playList([t], 0);
        if (room?.state?.paused) api.player.pause();
        return;
      }
      if (s.paused && !api.audio.paused) api.player.pause();
      if (!s.paused && api.audio.paused) await api.player.play();
      if (Math.abs((api.audio.currentTime || 0) - target(s)) > DRIFT) api.player.seek(target(s));
    };

    const onState = p => {
      if (!room || !p?.track || typeof p.key !== "string") return;
      const sender = room.members.get(p.by);
      if (!sender || (p.by !== room.host && room.mode !== "all")) return;
      const position = Number(p.position);
      const changed = room.state?.key !== p.key;
      room.state = { key: p.key, track: p.track, position: isFinite(position) ? Math.max(0, position) : 0, paused: !!p.paused, by: p.by, got: Date.now() };
      if (changed && p.track.local) api.ui.toast("Хост включил файл со своего компьютера, его у тебя нет");
      apply();
      paintRoom();
    };

    const onPresence = () => {
      if (!room) return;
      const before = room.members;
      room.members = new Map();
      for (const list of Object.values(room.ch.presenceState())) {
        const p = list[list.length - 1];
        if (!p?.id) continue;
        room.members.set(p.id, { id: p.id, nickname: clip(p.nickname, 24), avatar: safeUrl(p.avatar), looked: Number(p.looked) || 0, joinedAt: Number(p.joinedAt) || 0, creator: p.creator ? 1 : 0 });
      }
      if (before.size) room.members.forEach((m, id) => { if (!before.has(id) && id !== me.id) api.ui.toast(`${m.nickname} теперь в комнате`); });
      const host = hostOf(room);
      const promoted = room.host && room.host !== me.id && host === me.id;
      const foundHost = host && host !== room.host && host !== me.id;
      room.host = host;
      if (foundHost) send("hello", { by: me.id });
      if (promoted) api.ui.toast("Теперь ты хост комнаты");
      welcome();
      paintRoom();
      loadLooks([...room.members.values()]).then(got => { if (got && room) { paintRoom(); paintChat(); } });
    };

    const addChat = p => {
      const from = room?.members.get(p?.by);
      const text = clip(p?.text, 300).trim();
      if (!from || !text) return;
      room.chat.push({ nickname: from.nickname, avatar: from.avatar, id: from.id, text });
      room.chat = room.chat.slice(-100);
      paintChat();
      if (from.id !== me.id && !roomRoot.isConnected) api.ui.toast(`${from.nickname}: ${clip(text, 60)}`);
    };

    const floatReaction = emoji => {
      if (!REACTIONS.includes(emoji)) return;
      const el = document.createElement("div");
      el.className = "float-react";
      el.textContent = emoji;
      el.style.left = 30 + Math.random() * 40 + "vw";
      el.onanimationend = () => el.remove();
      document.body.appendChild(el);
    };

    const join = async (code, creator) => {
      if (!me) { api.ui.toast("Сначала войди в аккаунт"); api.ui.navigate("page", "account"); return; }
      leave();
      const ch = client.channel("room:" + code, { config: { broadcast: { self: false }, presence: { key: me.id } } });
      const mine = room = { code, ch, creator: creator ? 1 : 0, joinedAt: Date.now(), live: false, members: new Map(), host: null, mode: "host", chat: [], state: null, follow: true, applying: null, wantSeek: false };
      const here = fn => msg => { if (room === mine) fn(msg?.payload); };
      ch.on("presence", { event: "sync" }, here(onPresence))
        .on("broadcast", { event: "state" }, here(onState))
        .on("broadcast", { event: "hello" }, here(welcome))
        .on("broadcast", { event: "chat" }, here(addChat))
        .on("broadcast", { event: "react" }, here(p => floatReaction(p?.emoji)))
        .on("broadcast", { event: "mode" }, here(p => {
          if (p?.by !== room.host) return;
          room.mode = p.mode === "all" ? "all" : "host";
          paintRoom();
        }))
        .subscribe(async status => {
          if (room !== mine) return;
          if (status === "SUBSCRIBED") {
            mine.live = true;
            await ch.track(presence());
            paintRoom();
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            mine.live = false;
            api.ui.toast("Связь с комнатой прервалась, переподключаюсь");
            paintRoom();
          }
        });
      paintRoom();
      if (!creator) setTimeout(() => {
        if (room === mine && mine.live && mine.members.size < 2) api.ui.toast("В комнате никого нет, проверь код");
      }, 4000);
    };

    const leave = () => {
      if (!room) return;
      const { ch } = room;
      room = null;
      client?.removeChannel(ch);
      paintRoom();
    };

    const searchPeople = async q => {
      const text = q.trim().replace(/[%_\\]/g, "\\$&");
      if (text.length < 2) { found = []; paintPeople(); return; }
      const { data, error } = await client.from("profiles").select("id, nickname, avatar_url").ilike("nickname", `%${text}%`).neq("id", me.id).limit(8);
      if (error) { api.ui.toast(explain(error)); return; }
      found = data.map(p => ({ id: p.id, nickname: p.nickname, avatar: p.avatar_url, looked: known.get(p.id)?.at }));
      paintPeople();
      if (await loadLooks(found)) paintPeople();
    };

    const invite = id => {
      const ch = client.channel("inbox:" + id, { config: { broadcast: { self: false, ack: true } } });
      const code = room.code;
      ch.subscribe(async status => {
        if (status !== "SUBSCRIBED") return;
        const res = await ch.send({ type: "broadcast", event: "invite", payload: { code, id: me.id, nickname: me.nickname, avatar: me.avatar || "" } });
        api.ui.toast(res === "ok" ? "Приглашение отправлено. Друг увидит его, если Crystalfy открыт" : "Не получилось отправить приглашение");
        client.removeChannel(ch);
      });
    };

    const setupNote = () => `<div class="empty"><b>Аккаунты еще не подключены</b><br>Владельцу программы нужно один раз создать бесплатный проект Supabase и вписать его адрес и публичный ключ. Инструкция в файле ACCOUNTS.md, поля для проверки есть в настройках плагина «Аккаунт и комнаты».</div>`;

    const paintAccount = () => {
      if (!configured()) { accountRoot.innerHTML = `<h1>Аккаунт</h1>${setupNote()}`; return; }
      if (!me) {
        const reg = authMode === "register";
        accountRoot.innerHTML = `<h1>${reg ? "Создать аккаунт" : "Вход"}</h1><div class="sub">Нужен для ника, аватарки и комнат. Слушать музыку можно и без него</div>
          <form class="soc-card auth">
            <div class="seg"><button type="button" class="${reg ? "" : "active"}" data-auth="login">Вход</button><button type="button" class="${reg ? "active" : ""}" data-auth="register">Регистрация</button></div>
            ${reg ? '<input class="field" name="nickname" placeholder="Ник" maxlength="24" autocomplete="nickname" required>' : ""}
            <input class="field" name="email" type="email" placeholder="Почта" autocomplete="email" required>
            <input class="field" name="password" type="password" placeholder="Пароль" autocomplete="${reg ? "new-password" : "current-password"}" required>
            <button class="btn" ${busy ? "disabled" : ""}>${busy ? "Секунду…" : reg ? "Создать" : "Войти"}</button>
          </form>`;
        return;
      }
      accountRoot.innerHTML = `<h1>Аккаунт</h1><div class="soc-card profile">
        <label class="ava-edit" title="Сменить аватарку">${avatar(me, 112, true)}<em>Сменить</em><input type="file" accept="image/*" hidden data-avatar></label>
        <div><div class="key-field"><input class="field" data-nick maxlength="24" value="${esc(me.nickname)}"><button class="btn" data-save-nick>Сохранить</button></div>
        <div class="hint">${esc(me.email)}. Друзья находят тебя по нику, почту никто не видит.</div>
        <div class="soc-row"><button class="btn ghost" data-go-room>Слушать вместе</button><button class="btn ghost" data-go-cloud>Облако и копии</button><button class="btn ghost" data-logout>Выйти</button></div></div></div>${lookCard()}`;
    };

    const lookCard = () => {
      const plus = Crystal.plus.active();
      const look = { ...me.look, ...(plus ? null : draft) };
      const pick = (kind, list, show) => Object.entries(list).map(([id, title]) => `<button class="look-pick ${look[kind] === id ? "active" : ""}" data-${kind === "nick" ? "nick-style" : "ring"}="${id}" title="${title}">${show(id)}<small>${title}</small></button>`).join("");
      return `<div class="soc-card looks"><div class="look-head"><div><h3>Оформление профиля ${Crystal.plus.tag}</h3><p>Так тебя видят в комнатах, в чате и в поиске людей</p></div>
          <div class="look-show">${picture(me, look, 64, plus)}<b>${Crystal.looks.name(me.nickname, look)}</b></div></div>
        <h4>Ник</h4><div class="look-list">${pick("nick", Crystal.looks.nicks, id => `<b>${Crystal.looks.name(me.nickname, { nick: id }, false)}</b>`)}</div>
        <h4>Рамка</h4><div class="look-list rings">${pick("ring", Crystal.looks.rings, id => picture(me, { ring: id }, 48))}</div>
        <p class="hint">Вместо фото можно поставить GIF или анимированный WebP до 2 МБ: нажми на аватарку выше.</p>
        ${plus ? "" : '<button class="btn" data-look-plus>Включить с Plus</button>'}</div>`;
    };

    const chooseLook = async change => {
      if (!Crystal.plus.active()) { draft = { ...draft, ...change }; paintAccount(); return; }
      try { await saveLook(change); } catch (err) { api.ui.toast(explain(err)); }
    };

    const paintPeople = () => {
      const box = roomRoot.querySelector("[data-found]");
      if (box) box.innerHTML = found.map(p => `<div class="person">${avatar(p, 34)}<b>${nameOf(p)}</b><button class="chip" data-invite="${esc(p.id)}">Позвать</button></div>`).join("");
    };

    const paintChat = () => {
      const box = roomRoot.querySelector("[data-chat]");
      if (!box) return;
      box.innerHTML = room.chat.length ? room.chat.map(m => `<div class="msg ${m.id === me.id ? "mine" : ""}">${avatar(m, 28)}<div><small>${nameOf(m)}</small><p>${esc(m.text)}</p></div></div>`).join("") : '<div class="hint">Пока тихо. Напиши первым</div>';
      box.scrollTop = box.scrollHeight;
    };

    const paintRoom = () => {
      if (!configured() || !me) {
        roomRoot.dataset.kind = "";
        roomRoot.innerHTML = `<h1>Слушать вместе</h1>${configured() ? '<div class="empty"><b>Нужен аккаунт</b><br>Чтобы друзья видели, кто ты<br><br><button class="btn" data-go-account>Войти</button></div>' : setupNote()}`;
        return;
      }
      if (!room) {
        roomRoot.dataset.kind = "";
        roomRoot.innerHTML = `<h1>Слушать вместе</h1><div class="sub">Один трек, одна секунда, все в одной комнате</div>
          <div class="soc-grid"><div class="soc-card"><h3>Создать комнату</h3><p>Ты хост: что играет у тебя, играет у всех.</p><button class="btn" data-create>Создать</button></div>
          <div class="soc-card"><h3>Зайти по коду</h3><p>Код дает тот, кто создал комнату.</p><form class="key-field" data-join><input class="field code" maxlength="9" placeholder="ABCD2345" autocomplete="off"><button class="btn">Зайти</button></form></div></div>`;
        return;
      }
      if (roomRoot.dataset.kind !== room.code) {
        roomRoot.dataset.kind = room.code;
        roomRoot.innerHTML = `<div class="room-head"><div><small>Комната</small><h1 data-copy title="Скопировать код">${room.code}</h1></div><button class="btn ghost" data-leave>Выйти</button></div>
          <div data-status></div>
          <div class="soc-grid"><div class="soc-card"><h3>В комнате</h3><div data-members></div><div data-mode></div>
            <h3>Позвать по нику</h3><input class="field" data-people placeholder="Начни вводить ник" autocomplete="off"><div data-found></div></div>
          <div class="soc-card chat"><h3>Чат</h3><div class="msgs" data-chat></div>
            <div class="reacts">${REACTIONS.map(r => `<button data-react="${r}">${r}</button>`).join("")}</div>
            <form class="key-field" data-say><input class="field" maxlength="300" placeholder="Сообщение" autocomplete="off"><button class="btn">Отправить</button></form></div></div>`;
        paintChat();
        paintPeople();
      }
      const s = room.state;
      roomRoot.querySelector("[data-status]").innerHTML = `<div class="soc-card now">${!room.live ? "<b>Подключаюсь…</b>" : s ? `<div><small>${s.paused ? "На паузе" : "Сейчас слушаете"}</small><b>${esc(clip(s.track.title, 200))}</b><span>${esc(clip(s.track.artist, 200))}</span></div>` : "<b>Включи любой трек, и он заиграет у всех</b>"}
        ${room.follow ? "" : '<button class="btn" data-follow>Вернуться к комнате</button>'}</div>`;
      roomRoot.querySelector("[data-members]").innerHTML = [...room.members.values()].map(m => `<div class="person">${avatar(m, 38, true)}<b>${nameOf(m)}</b>${m.id === room.host ? "<em>хост</em>" : ""}</div>`).join("");
      roomRoot.querySelector("[data-mode]").innerHTML = isHost()
        ? `<label class="row-toggle"><span>Музыку могут включать все</span><span class="switch"><input type="checkbox" data-all ${room.mode === "all" ? "checked" : ""}><i></i></span></label>`
        : `<div class="hint">${room.mode === "all" ? "Музыку могут включать все" : "Музыкой управляет хост"}</div>`;
    };

    const paintAll = () => { paintChip(); paintAccount(); paintRoom(); };

    const mount = root => view => {
      const focused = lastFocus?.isConnected === false && root.contains(lastFocus) ? lastFocus : null;
      view.appendChild(root);
      focused?.focus();
      if (root === roomRoot) paintChat();
    };
    let lastFocus = null;
    const trackFocus = e => { lastFocus = e.target; };
    const dropFocus = e => { if (e.target.isConnected && document.contains(e.target)) setTimeout(() => { if (e.target.isConnected && document.activeElement !== e.target && lastFocus === e.target) lastFocus = null; }); };
    [accountRoot, roomRoot].forEach(r => {
      r.addEventListener("focusin", trackFocus);
      r.addEventListener("focusout", dropFocus);
    });

    accountRoot.addEventListener("submit", e => { e.preventDefault(); if (!busy) submitAuth(e.target); });
    accountRoot.addEventListener("click", e => {
      const mode = e.target.closest("[data-auth]");
      if (mode) { authMode = mode.dataset.auth; paintAccount(); }
      else if (e.target.closest("[data-save-nick]")) saveNick(accountRoot.querySelector("[data-nick]").value);
      else if (e.target.closest("[data-go-cloud]")) api.ui.navigate("page", "cloud");
      else if (e.target.closest("[data-logout]")) signOut();
      else if (e.target.closest("[data-go-room]")) api.ui.navigate("page", "together");
      else if (e.target.closest("[data-look-plus]")) Crystal.plus.need("profile");
      else if (e.target.closest("[data-nick-style]")) chooseLook({ nick: e.target.closest("[data-nick-style]").dataset.nickStyle });
      else if (e.target.closest("[data-ring]")) chooseLook({ ring: e.target.closest("[data-ring]").dataset.ring });
    });
    accountRoot.addEventListener("change", e => { if (e.target.matches("[data-avatar]") && e.target.files[0]) saveAvatar(e.target.files[0]); });

    let peopleTimer = 0;
    roomRoot.addEventListener("input", e => {
      if (!e.target.matches("[data-people]")) return;
      clearTimeout(peopleTimer);
      const q = e.target.value;
      peopleTimer = setTimeout(() => { if (room) searchPeople(q); }, 350);
    });
    roomRoot.addEventListener("submit", e => {
      e.preventDefault();
      const input = e.target.querySelector("input");
      if (e.target.matches("[data-join]")) {
        const code = cleanCode(input.value);
        if (code) join(code, false);
        else api.ui.toast("В коде 8 букв и цифр");
      } else if (e.target.matches("[data-say]") && room && input.value.trim()) {
        const p = { by: me.id, text: input.value.trim() };
        send("chat", p);
        addChat(p);
        input.value = "";
      }
    });
    roomRoot.addEventListener("change", e => {
      if (!e.target.matches("[data-all]") || !isHost()) return;
      room.mode = e.target.checked ? "all" : "host";
      send("mode", { mode: room.mode, by: me.id });
      paintRoom();
    });
    roomRoot.addEventListener("click", async e => {
      const t = e.target;
      if (t.closest("[data-create]")) { await join(newCode(), true); return; }
      if (t.closest("[data-go-account]")) { api.ui.navigate("page", "account"); return; }
      if (t.closest("[data-leave]")) { leave(); return; }
      if (t.closest("[data-follow]")) { room.follow = true; apply(); paintRoom(); return; }
      const react = t.closest("[data-react]");
      if (react) { send("react", { emoji: react.dataset.react }); floatReaction(react.dataset.react); return; }
      const inv = t.closest("[data-invite]");
      if (inv) { invite(inv.dataset.invite); return; }
      if (t.closest("[data-copy]")) {
        await navigator.clipboard.writeText(room.code).catch(() => {});
        api.ui.toast("Код скопирован, отправь его другу");
      }
    });

    api.on("trackchange", t => {
      if (!room || !t) return;
      if (canControl()) { if (room.applying !== keyOf(t)) share(); }
      else if (room.state && keyOf(t) !== room.state.key && room.applying !== keyOf(t)) {
        room.follow = false;
        api.ui.toast("Ты включил свое. Вернуться можно на странице «Слушать вместе»");
        paintRoom();
      }
    });
    const settle = () => { if (room && canControl() && !room.wantSeek) share(); };
    api.on("play", settle);
    api.on("pause", settle);
    let lastTime = 0;
    api.on("time", now => {
      const jumped = Math.abs(now - lastTime) > 1.5;
      lastTime = now;
      if (!room) return;
      const cur = api.player.current();
      if (room.wantSeek && room.state && cur && keyOf(cur) === room.state.key && api.audio.duration > 0) {
        room.wantSeek = false;
        room.applying = null;
        if (Math.abs(now - target(room.state)) > 1) api.player.seek(target(room.state));
        return;
      }
      if (jumped) settle();
    });
    api.on("plus", () => {
      if (!me) return;
      if (Crystal.plus.active() && draft) { const chosen = draft; draft = null; chooseLook(chosen); }
      me.looked = Date.now();
      announce();
      paintAll();
    });
    api.interval(() => { if (isHost() && room.members.size > 1 && !room.wantSeek) welcome(); }, 5000);

    api.ui.addPage({ id: "together", title: "Слушать вместе", icon: ICON.room, render: mount(roomRoot) });
    api.ui.addPage({ id: "account", title: "Аккаунт", hidden: true, icon: ICON.user, render: mount(accountRoot) });
    api.ui.addCommand({ title: "Создать комнату и слушать вместе", run: () => { api.ui.navigate("page", "together"); if (me && !room) join(newCode(), true); } });

    this.settings = el => {
      el.innerHTML = `<div class="key-field"><input class="field" data-k="url" placeholder="https://xxxx.supabase.co" value="${esc(api.storage.get("url", ""))}"></div>
        <div class="key-field"><input class="field" data-k="key" placeholder="Публичный ключ (publishable или anon)" value="${esc(api.storage.get("key", ""))}"><button class="btn ghost">Сохранить</button></div>
        <div class="hint">Нужно только для проверки. Для всех пользователей адрес и ключ вписываются один раз в файл app/js/config.js. Секретный ключ service_role сюда вставлять нельзя.</div>`;
      el.querySelector("button").onclick = () => {
        el.querySelectorAll("[data-k]").forEach(i => api.storage.set(i.dataset.k, i.value.trim()));
        api.ui.toast("Сохранено, перезапускаю");
        setTimeout(() => location.reload(), 700);
      };
    };

    paintAll();
    if (configured() && localStorage.getItem("cf.auth")) {
      loadClient()
        .then(c => c.auth.getSession())
        .then(({ data }) => { if (data.session && !disposed) return enter(data.session.user); })
        .catch(err => api.ui.toast(explain(err)));
    }

    api.onDispose(() => {
      disposed = true;
      Crystal.account = null;
      leave();
      if (inbox) client.removeChannel(inbox);
      client?.auth.stopAutoRefresh();
      chip.remove();
      accountRoot.remove();
      roomRoot.remove();
      document.querySelector(".invite")?.remove();
    });
  }
});

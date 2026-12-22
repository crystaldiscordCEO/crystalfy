"use strict";

Crystal.looks = (() => {
  const { esc } = Crystal.ui;
  const NICKS = { "": "Обычный", chrome: "Хром", gold: "Золото", aurora: "Сияние", sunset: "Закат", ocean: "Океан", candy: "Сирень", fire: "Огонь", mint: "Мята" };
  const RINGS = { "": "Без рамки", chrome: "Хром", facets: "Грани", aurora: "Сияние", sunset: "Закат", halo: "Свечение", orbit: "Орбита", pulse: "Пульс", dash: "Пунктир" };
  const MOVING = ["gif", "webp"];
  const GEM = '<svg viewBox="0 0 24 24"><path d="M7 3h10l5 6-10 12L2 9z"/></svg>';
  const own = (list, key) => (typeof key === "string" && key && Object.hasOwn(list, key) ? key : "");

  const clean = look => ({
    nick: own(NICKS, look?.nick),
    ring: own(RINGS, look?.ring),
    moving: MOVING.includes(look?.moving) ? look.moving : "",
    v: Number(look?.v) || 0
  });

  const name = (nickname, look, badge = true) => {
    const text = esc(nickname);
    if (!look) return text;
    return `${look.nick ? `<span class="nick nick-${look.nick}">${text}</span>` : text}${badge ? `<i class="gem" title="Crystalfy Plus">${GEM}</i>` : ""}`;
  };

  const frame = (html, look, size) => (look?.ring ? `<span class="framed ring-${look.ring}" style="--s:${size}px">${html}</span>` : html);

  const kindOf = async file => {
    const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
    const text = String.fromCharCode(...head);
    if (text.startsWith("GIF8")) return "gif";
    return text.startsWith("RIFF") && text.slice(8, 16) === "WEBPVP8X" && head[20] & 2 ? "webp" : "";
  };

  Crystal.plus.addFeature({
    id: "profile",
    title: "Заметный профиль",
    text: "Цветной ник, рамки для аватарки, GIF вместо фото и значок Plus в комнатах и чате.",
    picture: () => `<span class="plus-people">${[["chrome", "asd"], ["aurora", "мира"], ["sunset", "kai"]].map(([k, n]) => `<span>${frame(`<span class="ava" style="--s:56px">${n[0].toUpperCase()}</span>`, { ring: k }, 56)}<span class="nick nick-${k}">${n}</span></span>`).join("")}</span>`,
    open: () => Crystal.ui.navigate("page", "account")
  });

  return { nicks: NICKS, rings: RINGS, clean, name, frame, kindOf };
})();

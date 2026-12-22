(() => {
  if (window.top !== window) return;
  const RESERVED = /^\/(search|discover|you|stream|feed|upload|settings|messages|notifications|charts|pages|tags|people|signin|logout|terms-of-use|imprint|jobs|pro|go|download|popular|company)\//;
  const SECTION = /^\/[^/]+\/(sets|tracks|albums|popular-tracks|reposts|likes|followers|following|comments|spotlight)$/;
  const SITES = {
    "soundcloud.com": u => /^\/[\w-]+\/[\w-]+\/?$/.test(u.pathname) && !RESERVED.test(u.pathname) && !SECTION.test(u.pathname.replace(/\/$/, "")) ? u.pathname : null,
    "www.youtube.com": u => u.pathname === "/watch" && u.searchParams.get("v") ? `/watch?v=${u.searchParams.get("v")}` : null,
    "open.spotify.com": u => /^\/(?:intl-\w+\/)?track\/\w+$/.test(u.pathname) ? u.pathname.replace(/^\/intl-\w+/, "") : null
  };
  const track = SITES[location.hostname];
  if (!track) return;
  const PLAY = /play|воспроиз|слуша|играть|відтвор|прослух/i;
  const trackOf = a => {
    try { return a?.href ? track(new URL(a.href)) : null; } catch { return null; }
  };
  const nearest = el => {
    for (let box = el; box && box !== document.body; box = box.parentElement) {
      const hits = [...new Set([...box.querySelectorAll("a[href]")].map(trackOf).filter(Boolean))];
      if (hits.length) return hits.length === 1 || box.matches("li, article, [role=row]") ? hits[0] : null;
    }
    return null;
  };
  let clear = 0;
  const choose = (e, path) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    clearTimeout(clear);
    history.replaceState(history.state, "", "#crystalfy=" + encodeURIComponent(path));
    clear = setTimeout(() => history.replaceState(history.state, "", location.pathname + location.search), 700);
  };
  addEventListener("click", e => {
    if (!e.isTrusted || e.button || e.ctrlKey || e.shiftKey || e.metaKey) return;
    const link = trackOf(e.target.closest?.("a[href]"));
    if (link) { choose(e, link); return; }
    const button = e.target.closest?.("button, [role=button]");
    if (!button || !PLAY.test(`${button.title} ${button.getAttribute("aria-label")} ${button.className} ${button.textContent}`)) return;
    const path = nearest(button);
    if (path) choose(e, path);
  }, true);
  addEventListener("dblclick", e => {
    const row = e.isTrusted && e.target.closest?.("[role=row]");
    const path = row && nearest(row);
    if (path) choose(e, path);
  }, true);
})();

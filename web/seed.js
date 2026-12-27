(() => {
  const base = { artist: "luna", album: "", duration: 60, source: "soundcloud", provider: "soundcloud", engine: "soundcloud" };
  const tracks = [
    { ...base, id: "yt_M7lc1UVf-VE", ref: "M7lc1UVf-VE", title: "Quick", duration: 1344, engine: "youtube", source: "youtube", provider: "youtube" },
    { ...base, id: "yt_4NRXx6U8ABQ", ref: "4NRXx6U8ABQ", title: "Tube", duration: 262, engine: "youtube", source: "youtube", provider: "youtube" },
    { ...base, id: "sc_102", ref: "102", title: "Slow answer" },
    { ...base, id: "sc_101", ref: "101", title: "Second" },
    { ...base, id: "sc_104", ref: "104", title: "Third" },
    { ...base, id: "sc_1316258221", ref: "1316258221", title: "Refused", duration: 200 },
    { ...base, id: "au_1", title: "Plain", duration: 40, engine: undefined, src: "/song/plain.m4a", source: "audius", provider: "audius" },
    { ...base, id: "dz_1", title: "Blinding Lights", artist: "The Weeknd", duration: 200, engine: undefined, needsMatch: true, source: "deezer", provider: "deezer" }
  ];
  const put = (key, value) => localStorage.setItem(key, JSON.stringify(value));
  put("cf.appVersion", "1.2.8");
  put("crystalfy.plugin.taste.profile", { done: true });
  put("cf.plugin.taste.profile", { done: true });
  put("cf.playlists", [{ id: "my-tap", name: "Tap", art: "", tracks }]);
})();

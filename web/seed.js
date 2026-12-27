(() => {
  const base = { artist: "luna", album: "", duration: 60, source: "soundcloud", provider: "soundcloud", engine: "soundcloud" };
  const tracks = [
    { ...base, id: "sc_1825320069", ref: "1825320069", title: "One", duration: 303 },
    { ...base, id: "sc_1836767436", ref: "1836767436", title: "Two", duration: 238 },
    { ...base, id: "sc_1825315365", ref: "1825315365", title: "Three", duration: 237 },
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
  put("cf.appVersion", "1.6.0");
  put("crystalfy.plugin.taste.profile", { done: true });
  put("cf.plugin.taste.profile", { done: true, created: 1, updated: 1, genres: { pop: 20, rock: 12 }, artists: { "The Weeknd": 18, "Dua Lipa": 14, "Linkin Park": 12, "Daft Punk": 10 } });
  const real = [["Blinding Lights", "The Weeknd", 200], ["Levitating", "Dua Lipa", 203], ["Numb", "Linkin Park", 187], ["One More Time", "Daft Punk", 320]].map(([title, artist, duration], i) => ({ ...base, id: `sc_90${i}`, ref: `90${i}`, title, artist, duration }));
  put("cf.plugin.stats.data", { days: {}, months: {}, artists: {}, tracks: Object.fromEntries(real.map((t, i) => [`k${i}`, { title: t.title, artist: t.artist, sec: 400 * (i + 1) ** 2, plays: 3 }])) });
  put("cf.playlists", [{ id: "my-real", name: "Real", art: "", tracks: real }, { id: "my-tap", name: "Tap", art: "", tracks: tracks.filter(t => !window.PLAIN || t.id !== "dz_1") }]);
})();

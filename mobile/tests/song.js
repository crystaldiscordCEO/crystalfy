(async () => {
  const wait = ms => new Promise(done => setTimeout(done, ms));
  const until = async (test, ms) => { for (let t = 0; t < ms; t += 250) { if (await test()) return true; await wait(250); } return false; };
  await until(() => window.Crystal?.phone && Crystal.registry.search.has("soundcloud"), 20000);
  document.querySelectorAll(".modal").forEach(m => m.remove());
  Crystal.ui.navigate("search");
  const box = document.querySelector("#search");
  box.value = "The Weeknd Blinding Lights";
  box.dispatchEvent(new Event("input", { bubbles: true }));
  const found = await Crystal.registry.search.get("soundcloud").search("The Weeknd Blinding Lights").catch(e => (console.warn(e), []));
  const list = (found || []).slice(0, 5).map(t => Crystal.lib.makeTrack({ ...t, remote: true }));
  if (list.length) Crystal.player.playList(list, 0);
  await until(() => Crystal.audio.currentTime > 2, 30000);
  return report();
  function report() {
    const t = Crystal.player.current();
    return JSON.stringify({ platform: Crystal.phone.platform, found: list.length, title: t?.title, engine: t?.engine, time: Crystal.audio.currentTime, paused: Crystal.audio.paused, hidden: document.hidden });
  }
})()

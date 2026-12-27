import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const adb = (...args) => execFileSync("adb", args, { maxBuffer: 1 << 26 });
const text = (...args) => adb(...args).toString();
const wait = ms => new Promise(done => setTimeout(done, ms));
const shots = "shots";
const app = "app.crystalfy.player";
mkdirSync(shots, { recursive: true });
const shot = name => writeFileSync(`${shots}/${name}.png`, adb("exec-out", "screencap", "-p"));
const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log(ok ? "PASS" : "FAIL", name, detail);
};

adb("install", "-r", process.argv[2]);
if (+text("shell", "getprop", "ro.build.version.sdk") >= 33) adb("shell", "pm", "grant", app, "android.permission.POST_NOTIFICATIONS");
adb("shell", "am", "start", "-n", `${app}/.MainActivity`);
await wait(12000);
const pid = text("shell", "pidof", app).trim();
adb("forward", "tcp:9333", `localabstract:webview_devtools_remote_${pid}`);
let page = null;
for (let i = 0; i < 20 && !page; i++) {
  page = (await fetch("http://127.0.0.1:9333/json").then(r => r.json())).find(p => p.url.includes("/app/index.html"));
  if (!page) await wait(1000);
}
console.log(page.url);
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(done => { socket.onopen = done; });
let turn = 0;
let over = false;
const jobs = new Map();
const frames = new Map();
socket.onclose = () => {
  if (over) return;
  console.log("FAIL the player went away", text("shell", `pidof ${app} || true`).trim() === pid ? "the app still runs" : "the app died");
  process.exit(1);
};
socket.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.method === "Runtime.executionContextCreated") frames.set(m.params.context.id, m.params.context.origin);
  if (m.method === "Runtime.executionContextDestroyed") frames.delete(m.params.executionContextId);
  if (m.method === "Runtime.executionContextsCleared") frames.clear();
  jobs.get(m.id)?.(m);
  jobs.delete(m.id);
};
const call = (method, params = {}) => new Promise(done => {
  const id = ++turn;
  jobs.set(id, done);
  socket.send(JSON.stringify({ id, method, params }));
});
const run = async (expression, contextId) => {
  const answer = await call("Runtime.evaluate", { expression, contextId, awaitPromise: true, returnByValue: true });
  if (answer.result?.exceptionDetails) throw new Error(JSON.stringify(answer.result.exceptionDetails));
  return answer.result?.result?.value;
};
const time = () => run("Crystal.audio.currentTime");
const paused = () => run("Crystal.audio.paused");

await wait(4000);
const press = selector => call("Runtime.evaluate", { expression: `document.querySelector(${JSON.stringify(selector)}).click()`, userGesture: true });
const until = async (expression, limit) => {
  for (let i = 0; i < limit * 2; i++) {
    const value = await run(expression);
    if (value) return value;
    await wait(500);
  }
  return null;
};
await run(`(() => {
  const real = [["Blinding Lights", "The Weeknd"], ["Levitating", "Dua Lipa"], ["Numb", "Linkin Park"], ["One More Time", "Daft Punk"]];
  localStorage.setItem("cf.plugin.stats.data", JSON.stringify({ days: {}, months: {}, artists: {}, tracks: Object.fromEntries(real.map(([title, artist], i) => ["k" + i, { title, artist, sec: 400 * (i + 1) ** 2, plays: 3 }])) }));
  localStorage.setItem("cf.plugin.taste.profile", JSON.stringify({ done: true, created: 1, updated: 1, genres: { pop: 20, rock: 12 }, artists: { "The Weeknd": 18, "Dua Lipa": 14, "Linkin Park": 12 } }));
  localStorage.setItem("cf.appVersion", JSON.stringify(Crystal.version));
})()`);
await call("Page.reload");
await wait(8000);
console.log("version", await run("Crystal.version"));
check("no crystals and no bridge", await run('!Crystal.registry.pages.has("crystals") && !Crystal.registry.pages.has("bridge") && Crystal.registry.pages.has("games")'));
await run('document.querySelectorAll(".modal, .home-screen, .news").forEach(m => m.remove())');
await run('void Crystal.ui.navigate("home")');
await wait(1500);
const now = '`${document.querySelector("[data-wave-sub]")?.textContent} | ${document.querySelector("[data-wave-why]")?.textContent} | ${Crystal.audio.paused ? "PAUSED" : "PLAYS"} ${Crystal.audio.currentTime.toFixed(1)} of ${Math.round(Crystal.audio.duration || 0)} | engine ${Crystal.player.playing()?.engine} | next ${[...document.querySelectorAll(".wave-row b")].map(b => b.textContent).join(", ")}`';
await run(`(() => {
  performance.setResourceTimingBufferSize(3000);
  window.beats = [];
  let last = performance.now();
  const beat = () => { const at = performance.now(); beats.push([at, at - last]); last = at; setTimeout(beat, 50); };
  beat();
  window.told = [];
  ["trackchange", "play", "pause", "matched", "ended"].forEach(name => Crystal.events.on(name, () => told.push([Math.round(performance.now()), name, Crystal.player.current()?.title?.slice(0, 20), Crystal.player.playing()?.engine || "own"].join(" "))));
  window.toasts = [];
  new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => n.classList?.contains("toast") && toasts.push(n.innerText)))).observe(document.body, { childList: true, subtree: true });
  const { warn } = console;
  console.warn = (...x) => { told.push(Math.round(performance.now()) + " warn " + x.join(" ").slice(0, 90)); warn(...x); };
  window.pressed = performance.now();
})()`);
const report = async () => {
  console.log("events", await run('told.join(" ; ")'));
  console.log("busy", await run('(() => { const x = beats.filter(b => b[0] > pressed); return JSON.stringify({ beats: x.length, seconds: Math.round((performance.now() - pressed) / 1000), late: x.filter(b => b[1] > 250).length, worst: Math.round(Math.max(...x.map(b => b[1]))) }); })()'));
  for (const line of await run('performance.getEntriesByType("resource").filter(r => r.startTime + r.duration > pressed && !/appassets/.test(r.name)).slice(0, 90).map(r => `${Math.round(r.startTime - pressed)} +${Math.round(r.duration)} ${r.name.replace(/^https:..([^/?]+)([^?]{0,48}).*/, "$1$2")}`)')) console.log("net", line);
};
const from = Date.now();
await press("[data-wave-play]");
const sounds = '!Crystal.audio.paused && Crystal.audio.currentTime > 1';
const heard = await until(sounds, 40);
const took = Date.now() - from;
check("the wave sounds soon after one press", heard && took < 25000, `${took} ms, ${await run(now)}`);
await wait(6000);
console.log("later", await run(now));
await report();
check("songs wait in the wave", await until('document.querySelectorAll(".wave-row").length > 1', 20), await run(now));
check("this is 1.7.0", await run('Crystal.version === "1.7.0"'));
check("hearts are visible in the list", await run('[...document.querySelectorAll(".wave-row .icon")].length > 2 && [...document.querySelectorAll(".wave-row .icon")].every(b => getComputedStyle(b).opacity === "1")'));
const first = await run("Crystal.player.current().id");
await press("#nextBtn");
await wait(1500);
check("the next song sounds", await until(`${sounds} && Crystal.player.current().id !== ${JSON.stringify(first)}`, 30), await run(now));
await wait(6000);
console.log("later", await run(now), await run('told.slice(-12).join(" ; ")'));
const said = await run('toasts.join(" | ")');
check("the wave never says that a song did not start", !/не получилось|не загрузился|could|couldn/i.test(said), said);
over = true;
socket.close();
process.exit(results.every(Boolean) ? 0 : 1);

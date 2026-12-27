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
  localStorage.setItem("cf.plugin.taste.profile", JSON.stringify({ done: true }));
  localStorage.setItem("cf.appVersion", JSON.stringify(Crystal.version));
})()`);
await call("Page.reload");
await wait(8000);
console.log("version", await run("Crystal.version"));
await run('document.querySelectorAll(".modal, .home-screen").forEach(m => m.remove())');
await run('void Crystal.ui.navigate("page", "games")');
await wait(1500);
await press('[data-quiz="pop"]');
const now = '`${document.querySelector(".quiz-top span")?.textContent} | ${document.querySelector(".quiz-stage")?.className} | sound ${Crystal.games.snippet.busy()}`';
check("an excerpt sounds after one press", await until('document.querySelector(".quiz-stage.live") && Crystal.games.snippet.busy()', 30), await run(now));
check("the next excerpt sounds by itself", await until('/2/.test(document.querySelector(".quiz-top span")?.textContent.split(" ")[1]) && Crystal.games.snippet.busy()', 25), await run(now));
await run('void Crystal.ui.navigate("page", "crystals")');
await wait(1500);
await press("[data-gem-save]");
const word = await until('[...document.querySelectorAll(".toast")].map(t => t.innerText).join() || ""', 10);
const [name] = text("shell", "ls", "/sdcard/Download").split("\n").filter(f => /crystal/.test(f));
let size = "";
if (name) {
  adb("pull", `/sdcard/Download/${name.trim()}`, "/tmp/crystal.png");
  const file = readFileSync("/tmp/crystal.png");
  size = `${file.readUInt32BE(16)}x${file.readUInt32BE(20)} ${file.length}`;
}
check("the picture of a crystal is in the downloads", /^1080x1350 /.test(size), `${word} ${name} ${size}`);
over = true;
socket.close();
process.exit(results.every(Boolean) ? 0 : 1);

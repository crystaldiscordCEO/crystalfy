import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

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
const FILE = "crystal-song.mp3";
let seen = "";
const press = async (...names) => {
  for (let i = 0; i < 8; i++) {
    try { adb("shell", "uiautomator", "dump", "/sdcard/ui.xml"); } catch { continue; }
    seen = text("shell", "cat", "/sdcard/ui.xml");
    console.log(new Date().toISOString().slice(11, 19), "sees", [...seen.matchAll(/ (?:text|content-desc)="([^"]+)"/g)].map(m => m[1]).join(" | ").slice(0, 300));
    for (const name of names) {
      const [, left, top, right, bottom] = seen.match(new RegExp(`(?:text|content-desc)="${name}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`))?.map(Number) || [];
      if (right) { console.log(new Date().toISOString().slice(11, 19), "press", name, left, top, right, bottom); adb("shell", "input", "tap", `${(left + right) / 2}`, `${(top + bottom) / 2}`); console.log("pressed"); return name; }
    }
    await wait(1500);
  }
  return null;
};
adb("push", fileURLToPath(new URL("phone/mobile/tests/song.mp3", import.meta.url)), `/sdcard/Download/${FILE}`);
adb("shell", "content", "call", "--uri", "content://media", "--method", "scan_volume", "--arg", "external_primary");
await run(`(() => {
  Crystal.account = { id: "11111111-1111-4111-8111-111111111111", client: { rpc: async () => ({ data: null, error: null }) } };
  Crystal.plus.need = () => true;
  Object.defineProperty(Crystal.people, "me", { get: () => ({ nickname: "luna" }) });
  Crystal.ui.navigate("page", "uploads");
})()`);
await wait(2500);
console.log(new Date().toISOString().slice(11, 19), "press the button");
await call("Runtime.evaluate", { expression: 'document.querySelector("[data-up-new]").click()', userGesture: true });
await wait(3000);
console.log(new Date().toISOString().slice(11, 19), "press waits");
if (process.argv[3] === "search") {
  await press("Search");
  await wait(1500);
  adb("shell", "input", "text", "crystal");
  adb("shell", "input", "keyevent", "66");
  await wait(2500);
  await press(FILE);
} else if (await press(FILE, "Show roots") !== FILE) {
  await wait(1500);
  await press("Downloads");
  await wait(2500);
  await press(FILE);
}
await wait(3000);
const track = await run(`(async () => {
  const [file] = document.querySelector('body > input[accept^=".mp3"]').files;
  return JSON.stringify({ title: document.querySelector(".up-form .field")?.value, size: file && (await file.arrayBuffer()).byteLength });
})()`);
check("a song from the phone is ready to upload", track === JSON.stringify({ title: "Тихий дождь", size: 28384 }), `${track} ${[...seen.matchAll(/ (?:text|content-desc)="([^"]+)"/g)].map(m => m[1]).join(" | ").slice(0, 400)}`);
over = true;
socket.close();

process.exit(results.every(Boolean) ? 0 : 1);

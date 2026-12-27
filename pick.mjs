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
const texts = xml => [...xml.matchAll(/ (?:text|content-desc)="([^"]+)"/g)].map(m => m[1]).join(" | ").slice(0, 900);
const look = name => {
  const top = text("shell", "dumpsys", "activity", "activities").split("\n").filter(l => /ResumedActivity/.test(l)).map(l => l.trim()).join(" ; ");
  console.log("LOOK", name, "|", top);
  try { console.log("dump", text("shell", "uiautomator", "dump", "/sdcard/ui.xml").trim()); } catch (e) { console.log("dump failed", String(e.stderr || e.message).slice(0, 200)); return; }
  console.log("texts", texts(text("shell", "cat", "/sdcard/ui.xml")));
};
const picture = name => {
  writeFileSync("/tmp/shot.png", adb("exec-out", "screencap", "-p"));
  execFileSync("convert", ["/tmp/shot.png", "-resize", "30%", "-quality", "50", "/tmp/shot.jpg"]);
  console.log(`PICTURE ${name}`);
  console.log(readFileSync("/tmp/shot.jpg").toString("base64").replace(/(.{180})/g, "$1\n"));
  console.log("END PICTURE");
};
const FILE = "crystal-song.mp3";
adb("push", process.argv[3], `/sdcard/Download/${FILE}`);
console.log("scan", text("shell", "content", "call", "--uri", "content://media", "--method", "scan_volume", "--arg", "external_primary").trim());
console.log("file", text("shell", "ls", "-l", "/sdcard/Download").trim());
console.log("media", text("shell", "content", "query", "--uri", "content://media/external/audio/media", "--projection", "_display_name:title:mime_type:date_modified").trim());
console.log("ready", await run(`(async () => {
  Crystal.account = { id: "11111111-1111-4111-8111-111111111111", client: { rpc: async () => ({ data: null, error: null }) } };
  Crystal.plus.need = () => true;
  Object.defineProperty(Crystal.people, "me", { get: () => ({ nickname: "luna" }) });
  await Crystal.ui.navigate("page", "uploads");
  await new Promise(r => setTimeout(r, 1500));
  return String(document.querySelector("[data-up-new]")?.innerText);
})()`));
console.log("click", JSON.stringify((await call("Runtime.evaluate", { expression: 'document.querySelector("[data-up-new]").click()', userGesture: true })).result));
await wait(3000);
look("after the click");
picture("click");
await wait(3000);
look("three seconds later");
over = true;
socket.close();
process.exit(0);

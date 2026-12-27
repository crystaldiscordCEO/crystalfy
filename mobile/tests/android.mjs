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

console.log(await run("navigator.userAgent"));
console.log(await run("JSON.stringify({w: innerWidth, h: innerHeight, phone: document.body.className})"));
await wait(4000);
shot("1-start");
await call("Runtime.enable");
await call("Page.enable");
await call("Page.addScriptToEvaluateOnNewDocument", { source: readFileSync(new URL("tap.js", import.meta.url), "utf8") });
const net = await run('Crystal.lib.netFetch("https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D4NRXx6U8ABQ").then(r => r.status)');
check("native network", net === 200, net);

const song = JSON.parse(await run(readFileSync(new URL("song.js", import.meta.url), "utf8")));
check("song plays", song.time > 2 && !song.paused, JSON.stringify(song));
await wait(1500);
shot("2-search");
const TONES = [32, 64, 500, 1000, 8000, 12000];
const CURVE = [-12, -12, -6, 0, 0, 0, 0, 6, 12, 12];
const SHOULD = [-9.9, -14.6, -0.5, 0.4, 13.6, 6.7];
const widget = async () => {
  for (const [id, origin] of [...frames].reverse()) if (origin === "https://w.soundcloud.com" && await run("!!window.tap?.after", id).catch(() => false)) return id;
  return null;
};
const heard = async curve => {
  await run(`document.querySelectorAll(".eq [data-band]").forEach((x, i) => { x.value = ${JSON.stringify(curve)}[i]; x.dispatchEvent(new Event("input", { bubbles: true })); })`);
  await wait(900);
  const id = await widget();
  return id ? (await run(`tap.change(${JSON.stringify(TONES)}, 4)`, id)).map(x => Math.round(x * 10) / 10) : null;
};
await run('Crystal.panel.show("eq")');
await wait(1500);
const flat = await heard([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
check("flat bands leave the song as it is", !!flat && flat.every(x => Math.abs(x) < 1), JSON.stringify(flat));
const curve = await heard(CURVE);
check("the equalizer changes a SoundCloud song", !!curve && curve.every((x, i) => Math.abs(x - SHOULD[i]) < 1.5), `${JSON.stringify(curve)} should be ${JSON.stringify(SHOULD)}`);
check("the equalizer has no excuses", await run('document.querySelector(".eq-note").textContent === "" && !Crystal.player.deaf()'));
shot("3-equalizer");
await run('Crystal.panel.set(false)');
await wait(800);

await run("Crystal.card.open()");
await wait(5000);
shot("3-card");

const before = await time();
adb("shell", "input", "keyevent", "KEYCODE_HOME");
await wait(20000);
const after = await time();
check("plays in background", after - before > 12, `${before} -> ${after}`);
shot("4-home");
adb("shell", "cmd", "statusbar", "expand-notifications");
await wait(2500);
shot("5-notification");
check("media session", /state=PLAYING|state=3/.test(text("shell", "dumpsys", "media_session")));
adb("shell", "cmd", "statusbar", "collapse");

adb("shell", "input", "keyevent", "KEYCODE_MEDIA_PAUSE");
await wait(2500);
check("pause from system", await paused());
adb("shell", "input", "keyevent", "KEYCODE_MEDIA_PLAY");
await wait(3500);
check("play from system", !(await paused()));
const title = await run("Crystal.player.current().id");
adb("shell", "input", "keyevent", "KEYCODE_MEDIA_NEXT");
await wait(12000);
check("next song in background", title !== await run("Crystal.player.current().id") && !(await paused()) && await time() > 1, await time());

adb("shell", "input", "keyevent", "KEYCODE_SLEEP");
const dark = await time();
await wait(20000);
check("plays with the screen off", await time() - dark > 12, `${dark} -> ${await time()}`);
await run("Crystal.player.seek(Crystal.audio.duration - 4)");
const last = await run("Crystal.player.current().id");
await wait(20000);
check("goes to the next song with the screen off", last !== await run("Crystal.player.current().id") && !(await paused()), await time());

adb("shell", "input", "keyevent", "KEYCODE_WAKEUP");
adb("shell", "wm", "dismiss-keyguard");
adb("shell", "am", "start", "-n", `${app}/.MainActivity`);
await wait(2500);
adb("shell", "input", "keyevent", "KEYCODE_BACK");
await wait(1500);
check("back closes the card", !(await run("Crystal.card.isOpen()")));
await run('Crystal.ui.navigate("home")');
await wait(1500);
shot("6-home-page");

const FILE = "crystal-song.mp3";
const press = async name => {
  for (let i = 0; i < 8; i++) {
    try { adb("shell", "uiautomator", "dump", "/sdcard/ui.xml"); } catch { continue; }
    const [, left, top, right, bottom] = text("shell", "cat", "/sdcard/ui.xml").match(new RegExp(`text="${name}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`))?.map(Number) || [];
    if (right) { adb("shell", "input", "tap", `${(left + right) / 2}`, `${(top + bottom) / 2}`); return true; }
    await wait(1500);
  }
  return false;
};
adb("push", fileURLToPath(new URL("song.mp3", import.meta.url)), `/sdcard/Download/${FILE}`);
adb("shell", "content", "call", "--uri", "content://media", "--method", "scan_volume", "--arg", "external_primary");
await run(`(() => {
  Crystal.account = { id: "11111111-1111-4111-8111-111111111111", client: { rpc: async () => ({ data: null, error: null }) } };
  Crystal.plus.need = () => true;
  Object.defineProperty(Crystal.people, "me", { get: () => ({ nickname: "luna" }) });
  Crystal.ui.navigate("page", "uploads");
})()`);
await wait(2500);
await call("Runtime.evaluate", { expression: 'document.querySelector("[data-up-new]").click()', userGesture: true });
await wait(3000);
shot("7-files");
const found = await press(FILE);
await wait(3000);
shot("8-track");
const track = await run(`(async () => {
  const [file] = document.querySelector('body > input[accept^=".mp3"]').files;
  return JSON.stringify({ title: document.querySelector(".up-form .field")?.value, size: file && (await file.arrayBuffer()).byteLength });
})()`);
check("a song from the phone is ready to upload", track === JSON.stringify({ title: "Тихий дождь", size: 28384 }), `${found} ${track}`);
over = true;
socket.close();

const speaks = async locale => {
  adb("shell", "cmd", "locale", "set-app-locales", app, "--locales", locale);
  adb("shell", "am", "force-stop", app);
  adb("shell", "am", "start", "-n", `${app}/.MainActivity`);
  await wait(10000);
  adb("forward", "tcp:9333", `localabstract:webview_devtools_remote_${text("shell", "pidof", app).trim()}`);
  const tab = (await fetch("http://127.0.0.1:9333/json").then(r => r.json())).find(p => p.url.includes("/app/index.html"));
  const line = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise(done => { line.onopen = done; });
  const answer = new Promise(done => { line.onmessage = e => done(JSON.parse(e.data).result.result.value); });
  line.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: "`${Crystal.lang.code} ${navigator.language}`" } }));
  const heard = await answer;
  line.close();
  return heard;
};
for (const [locale, code] of [["uk-UA", "ru"], ["en-US", "en"], ["ru-RU", "ru"]]) {
  const heard = await speaks(locale);
  check(`speaks as a phone in ${locale}`, heard === `${code} ${locale}`, heard);
}
if (results.includes(false)) process.exit(1);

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
socket.onclose = () => {
  if (over) return;
  console.log("FAIL the player went away", text("shell", `pidof ${app} || true`).trim() === pid ? "the app still runs" : "the app died");
  process.exit(1);
};
socket.onmessage = e => {
  const m = JSON.parse(e.data);
  jobs.get(m.id)?.(m);
  jobs.delete(m.id);
};
const run = async expression => {
  const id = ++turn;
  const answer = await new Promise(done => {
    jobs.set(id, done);
    socket.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  if (answer.result?.exceptionDetails) throw new Error(JSON.stringify(answer.result.exceptionDetails));
  return answer.result?.result?.value;
};
const time = () => run("Crystal.audio.currentTime");
const paused = () => run("Crystal.audio.paused");

console.log(await run("navigator.userAgent"));
console.log(await run("JSON.stringify({w: innerWidth, h: innerHeight, phone: document.body.className})"));
await wait(4000);
shot("1-start");
const net = await run('Crystal.lib.netFetch("https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D4NRXx6U8ABQ").then(r => r.status)');
check("native network", net === 200, net);

const song = JSON.parse(await run(readFileSync(new URL("song.js", import.meta.url), "utf8")));
check("song plays", song.time > 2 && !song.paused, JSON.stringify(song));
await wait(1500);
shot("2-search");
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
over = true;
socket.close();
if (results.includes(false)) process.exit(1);

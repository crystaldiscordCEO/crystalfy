import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import readline from "node:readline";
import { chromium } from "playwright-core";

const [binary, out] = process.argv.slice(2).map(x => path.resolve(x));
const RATE = 16000;
const TONE = 5311;
const PORT = 9333;
const wait = ms => new Promise(done => setTimeout(done, ms));
const say = (...parts) => console.log(...parts.map(x => (typeof x === "string" ? x : JSON.stringify(x))));
let failed = 0;
const check = (name, good, ...seen) => { if (!good) failed++; say(good ? "OK  " : "FAIL", name, ...seen); };
fs.mkdirSync(out, { recursive: true });

const tone = () => {
  const samples = new Int16Array(RATE * 120).map((_, i) => Math.sin(i / RATE * 440 * 2 * Math.PI) * 9000);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + samples.byteLength, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(samples.byteLength, 40);
  return Buffer.concat([head, Buffer.from(samples.buffer)]);
};
const wave = tone();
http.createServer((request, response) => {
  const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range || "");
  const from = range ? +range[1] : 0;
  const to = range?.[2] ? +range[2] : wave.length - 1;
  response.writeHead(range ? 206 : 200, { "access-control-allow-origin": "*", "content-type": "audio/wav", "accept-ranges": "bytes", "content-length": to - from + 1, ...(range && { "content-range": `bytes ${from}-${to}/${wave.length}` }) });
  response.end(wave.subarray(from, to + 1));
}).listen(TONE, "127.0.0.1");

const shell = spawn("powershell", ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(import.meta.dirname, "desk.ps1")], { stdio: ["pipe", "pipe", "inherit"] });
const queue = [];
let heard = [];
readline.createInterface({ input: shell.stdout }).on("line", line => {
  if (line !== "<<end>>") { heard.push(line); return; }
  queue.shift()?.(heard.join("\n").trim());
  heard = [];
});
const desk = line => new Promise(done => { queue.push(done); shell.stdin.write(`${line}\n`); });

for (const root of ["HKLM", "HKCU"]) {
  execFileSync("reg", ["add", `${root}\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments`, "/v", path.basename(binary), "/t", "REG_SZ", "/d", `--remote-debugging-port=${PORT}`, "/f"]);
}
const app = spawn(binary, [], { stdio: "inherit" });
let gone = false;
app.on("exit", () => { gone = true; });

const windows = async () => (await desk(`[Desk]::Windows(${app.pid})`)).split("\n").filter(Boolean).map(line => {
  const [title, x, y, w, h, style] = line.split("|");
  return { title, x: +x, y: +y, w: +w, h: +h, style: parseInt(style, 16) };
}).filter(w => w.w > 30);
const island = async () => (await windows()).find(w => w.w < 700 && w.h > 30 && w.h < 700) || null;
const shot = name => desk(`[Desk]::Shot('${out}\\${name}.png', 0, 0, $size.Width, $size.Height)`);
const memory = () => {
  const rows = execFileSync("pwsh", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'crystalfy.exe','msedgewebview2.exe' } | ForEach-Object { \"$($_.Name) $([math]::Round((Get-Process -Id $_.ProcessId).PrivateMemorySize64 / 1MB))\" }"]).toString().trim().split(/\r?\n/);
  return { processes: rows.length, megabytes: rows.reduce((sum, row) => sum + +row.split(" ")[1], 0) };
};

const main = async () => {
  say("shell", await desk("Add-Type -AssemblyName System.Windows.Forms; $size = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; \"$($size.Width)x$($size.Height)\""));
  let browser = null;
  let refused = "";
  for (let i = 0; i < 40 && !browser; i++) { await wait(500); browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(e => { refused = e.message; return null; }); }
  if (!browser) {
    say("gone", gone, "windows", await windows());
    say(await desk("Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'crystalfy.exe','msedgewebview2.exe' } | ForEach-Object { $_.CommandLine }"));
    say(await desk("Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -gt 5000 -and $_.LocalPort -lt 10000 } | ForEach-Object { \"$($_.LocalAddress):$($_.LocalPort) $($_.OwningProcess)\" }"));
    throw new Error(refused);
  }
  const pages = () => browser.contexts().flatMap(x => x.pages());
  const home = pages().find(p => !p.url().includes("island"));
  home.on("console", m => { if (m.type() === "error" || m.type() === "warning") say("console", m.text().slice(0, 200)); });
  await home.waitForFunction(() => window.Crystal?.plugins?.isRunning("island"), null, { timeout: 30000 });
  await wait(1500);
  say("version", await home.evaluate(() => [Crystal.version, navigator.userAgent, devicePixelRatio, "documentPictureInPicture" in window]));
  await home.evaluate(() => {
    document.querySelector(".onb")?.closest(".modal").remove();
    Crystal.ui.setTheme("amethyst");
    const said = ["Я тебя найду среди миллиона звёзд", "Ночь укроет город тёплым одеялом", "Только ты и я", "Музыка играет до утра"];
    const lyrics = Array.from({ length: 38 }, (_, i) => ({ t: 1 + i * 3, text: said[i % 4] }));
    const song = (id, title) => Crystal.lib.makeTrack({ id, title, artist: "Кристалл", duration: 120, src: "http://127.0.0.1:5311/tone.wav", source: "audius", lyrics });
    Crystal.player.playList([song("a", "Сиреневая луна"), song("b", "Вторая песня")], 0);
  });
  await wait(2500);
  const state = () => home.evaluate(() => ({ song: Crystal.player.current().title, paused: Crystal.audio.paused, at: Math.round(Crystal.audio.currentTime), on: Crystal.store.get("plugin.island.on"), shape: Crystal.store.get("plugin.island.shape"), scale: Crystal.store.get("plugin.island.scale"), seat: Crystal.store.get("plugin.island.seat") }));
  const before = memory();
  check("no island until asked", !await island(), await state());
  await home.evaluate(() => document.querySelector('[data-plugin="island"]').click());
  await wait(3000);
  const first = await island();
  const width = +(await desk("$size.Width"));
  check("opens in the middle of the top", first && first.w === 344 && first.h === 124 && Math.abs(first.x + 172 - width / 2) <= 1 && first.y === 10, first);
  check("is not in the taskbar and takes no focus", first && (first.style & 0x80) && !(first.style & 0x40000) && (first.style & 0x8000000) && (first.style & 8), first?.style.toString(16));
  say("memory", { before, after: memory() });
  await shot("1-mid");

  const other = "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.Text = 'Another program'; $f.StartPosition = 'Manual'; $f.SetBounds(60, 40, 900, 640); $f.BackColor = 'White'; $f.Add_Shown({ $f.Activate() }); [Windows.Forms.Application]::Run($f)";
  await desk(`$pad = Start-Process powershell -PassThru -ArgumentList '-NoProfile', '-EncodedCommand', '${Buffer.from(other, "utf16le").toString("base64")}'; Start-Sleep 4; (New-Object -ComObject WScript.Shell).AppActivate('Another program')`);
  await wait(800);
  const front = await desk("[Desk]::Front()");
  const click = async (dx, dy) => { const w = await island(); await desk(`[Desk]::Click(${w.x + dx}, ${w.y + dy})`); };
  await click(272, 38);
  await wait(700);
  const quiet = await state();
  check("a real click pauses", quiet.paused, quiet);
  check("the program in front keeps the focus", front && front === await desk("[Desk]::Front()"), front, "/", await desk("[Desk]::Front()"));
  await click(272, 38);
  await wait(700);
  check("a second click plays", !(await state()).paused);
  await click(316, 38);
  await wait(2500);
  check("next song", (await state()).song === "Вторая песня", await state());
  await shot("2-over-program");

  const spot = await island();
  const field = [spot.x - 40, 0, 424, 410].join(", ");
  say("film grow", await desk(`[Desk]::Film('${out}\\film-grow.png', ${spot.x + 285}, ${spot.y + 102}, ${field}, 32)`));
  await wait(900);
  const big = await island();
  check("plus makes it big", big?.w === 344 && big.h === 392 && big.x === spot.x, big, await state());
  await shot("3-big");
  await click(253, 370);
  await wait(1100);
  check("minus makes it smaller", (await island())?.h === 124, await island());
  say("film shrink", await desk(`[Desk]::Film('${out}\\film-shrink.png', ${spot.x + 253}, ${spot.y + 102}, ${field}, 32)`));
  await wait(900);
  const small = await island();
  check("the smallest", small?.w === 264 && small.h === 44, small);
  await desk("[Desk]::Move(20, 600)");
  await wait(400);
  await shot("4-small");
  await desk(`[Desk]::Move(${small.x + 242}, ${small.y + 22})`);
  await wait(500);
  await shot("4-small-hand");
  await click(242, 22);
  await wait(1000);
  check("the small one has a cross too", !await island() && (await state()).on === false, await state());
  await home.evaluate(() => { document.querySelector('[data-plugin="island"]').click(); });
  await wait(2500);
  check("the button brings the small one back", (await island())?.w === 264, await island());
  say("film from small", await desk(`[Desk]::Film('${out}\\film-small.png', ${small.x + 100}, ${small.y + 20}, ${field}, 32)`));
  await wait(900);
  check("a click on the small one opens it", (await island())?.h === 124, await island());

  await desk(`[Desk]::Move(${spot.x + 120}, ${spot.y + 96})`);
  for (let i = 0; i < 4; i++) { await desk("[Desk]::Wheel(120)"); await wait(150); }
  await wait(900);
  const wide = await island();
  check("the wheel makes it larger", wide?.w === 413 && wide.h === 149, wide, await state());
  for (let i = 0; i < 4; i++) { await desk("[Desk]::Wheel(-120)"); await wait(150); }
  await wait(900);
  check("and smaller again", (await island())?.w === 344, await island());

  const from = await island();
  const height = +(await desk("$size.Height"));
  await desk(`[Desk]::Drag(${from.x + 120}, ${from.y + 96}, ${from.x - 100}, ${height - 140})`);
  await wait(900);
  const low = await island();
  check("a drag moves it", low && low.x === from.x - 220 && low.y > height / 2, low, await state());
  await click(285, 102);
  await wait(1200);
  const up = await island();
  check("at the bottom it grows up", up?.h === 392 && up.y + up.h === low.y + low.h, up);
  await shot("5-low");
  await click(253, 370);
  await wait(1100);

  await home.evaluate(() => window.__TAURI__.window.getCurrentWindow().close());
  await wait(1500);
  const alone = await windows();
  check("the player is in the tray, the island stays", alone.length === 1 && alone[0].w === 344, alone);
  const early = await state();
  await wait(4000);
  check("the music goes on", (await state()).at >= early.at + 3, early.at, (await state()).at);
  const page = pages().find(p => p.url().includes("island"));
  const line = () => page.evaluate(() => [document.querySelector(".words p.on")?.dataset.line, document.getElementById("title").textContent]);
  const [one] = await line();
  await wait(4000);
  const [two, title] = await line();
  check("the words follow the song while the player is hidden", +two > +one, one, two, title);
  const now = (await state()).at;
  check("the right line is lit", Math.abs(Math.floor((now + .15 - 1) / 3) - (await line())[0]) <= 1, now, (await line())[0]);
  await shot("6-tray");
  await click(38, 38);
  await wait(1500);
  check("a click on the cover brings the player back", (await windows()).length === 2, await windows());
  await click(317, 102);
  await wait(1000);
  check("the cross hides it", !await island() && (await state()).on === false, await state());
  await home.evaluate(() => { document.querySelector('[data-plugin="island"]').click(); });
  await wait(2500);
  check("it returns to the same place", (await island())?.x === low.x && (await island())?.y === low.y, await island());
  await home.evaluate(() => { location.reload(); });
  await wait(6000);
  check("a reload of the player keeps the island", !!await island(), await island());
  await home.evaluate(() => { Crystal.plugins.setEnabled("tray", false); });
  await wait(500);
  await home.evaluate(() => { window.__TAURI__.window.getCurrentWindow().close(); }).catch(() => {});
  const left = [];
  for (let i = 0; i < 16 && !gone; i++) { await wait(500); left.push((await windows()).map(w => `${w.w}x${w.h}`).join("+")); }
  check("closing the player ends the program", gone, left);
};

try { await main(); } catch (e) { failed++; say("BROKEN", e.stack); await shot("broken"); }
if (!gone) app.kill();
say(failed ? `${failed} checks failed` : "everything works");
process.exit(failed ? 1 : 0);

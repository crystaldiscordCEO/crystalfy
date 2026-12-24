import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const plain = value => JSON.parse(JSON.stringify(value ?? null));
const SITE = "https://crystalapps.org";

const pair = ({ app = "tauri://localhost" } = {}) => {
  const listeners = { app: [], page: [] };
  const calls = [];
  const timers = [];
  const made = [];
  let clock = 1000;
  const appWindow = { addEventListener: (_, fn) => listeners.app.push(fn), removeEventListener: (_, fn) => { listeners.app = listeners.app.filter(x => x !== fn); } };
  const pageWindow = { addEventListener: (_, fn) => listeners.page.push(fn) };
  const frame = { contentWindow: pageWindow, removed: false, setAttribute() {}, remove() { this.removed = true; } };
  const deliver = (data, origin) => listeners.app.forEach(fn => fn({ data: plain(data), source: pageWindow, origin }));
  const parent = { postMessage: data => deliver(data, SITE) };
  pageWindow.postMessage = data => listeners.page.forEach(fn => fn({ data: plain(data), source: parent, origin: app }));

  const Crystal = {};
  vm.runInContext(read("app/js/youtube-frame.js"), vm.createContext({ Crystal, window: appWindow, document: { createElement: () => frame, getElementById: id => ({ id, replaceWith() {} }) }, performance: { now: () => clock } }));

  const openPage = () => {
    class Player {
      constructor(place, options) { this.options = options; this.at = 0; made.push(this); options.events.onReady(); }
      getCurrentTime() { return this.at; }
      getDuration() { return 200; }
      getPlaylist() { return this.options.playerVars.list ? ["aaaaaaaaaaa", "bbbbbbbbbbb"] : null; }
      destroy() { calls.push(["destroy"]); }
    }
    ["playVideo", "pauseVideo", "stopVideo", "seekTo", "setVolume", "cueVideoById"].forEach(name => { Player.prototype[name] = (...args) => calls.push([name, ...args]); });
    const world = vm.createContext({ window: pageWindow, parent, document: { head: { append() {} }, createElement: () => ({}) }, setInterval: fn => timers.push(fn), YT: { Player } });
    vm.runInContext(read("web/youtube-frame.js"), world);
    pageWindow.onYouTubeIframeAPIReady();
  };
  return { Crystal, frame, calls, made, openPage, deliver, pageWindow, tick: () => timers.forEach(fn => fn()), pass: ms => { clock += ms; } };
};

const start = (w, options = {}) => {
  const heard = [];
  const player = new w.Crystal.YouTubeFrame("ytMount", {
    width: "316", height: "200", videoId: "M7lc1UVf-VE", playerVars: { playsinline: 1, rel: 0 },
    events: { onReady: () => heard.push(["ready"]), onStateChange: e => heard.push(["state", e.data]), onError: e => heard.push(["error", e.data]) },
    ...options
  });
  w.openPage();
  return { player, heard };
};

test("the video opens on the site page and says when it is ready", () => {
  const w = pair();
  const { heard } = start(w);
  assert.equal(w.frame.id, "ytMount");
  assert.match(w.frame.src, /^https:\/\/crystaldiscordceo\.github\.io\/crystaldiscord\/youtube-frame\.html$/);
  assert.match(w.frame.allow, /autoplay/);
  assert.equal(w.made.length, 1);
  assert.equal(w.made[0].options.videoId, "M7lc1UVf-VE");
  assert.equal(w.made[0].options.playerVars.origin, undefined);
  assert.deepEqual(heard, [["ready"]]);
});

test("buttons reach the real player and its news come back", () => {
  const w = pair();
  const { player, heard } = start(w);
  player.setVolume(40);
  player.playVideo();
  player.seekTo(30, true);
  player.cueVideoById("bbbbbbbbbbb");
  player.pauseVideo();
  player.stopVideo();
  assert.deepEqual(plain(w.calls), [["setVolume", 40], ["playVideo"], ["seekTo", 30, true], ["cueVideoById", "bbbbbbbbbbb"], ["pauseVideo"], ["stopVideo"]]);
  w.made[0].options.events.onStateChange({ data: 1 });
  w.made[0].options.events.onError({ data: 150 });
  assert.deepEqual(heard.slice(1), [["state", 1], ["error", 150]]);
});

test("the time moves between the messages while the song plays and stands on pause", () => {
  const w = pair();
  const { player } = start(w);
  w.made[0].at = 12;
  w.made[0].options.events.onStateChange({ data: 1 });
  w.tick();
  assert.equal(player.getDuration(), 200);
  assert.equal(player.getCurrentTime(), 12);
  w.pass(500);
  assert.equal(player.getCurrentTime(), 12.5);
  w.made[0].options.events.onStateChange({ data: 2 });
  w.tick();
  w.pass(5000);
  assert.equal(player.getCurrentTime(), 12);
  player.seekTo(90, true);
  assert.equal(player.getCurrentTime(), 90);
});

test("a playlist can be read", () => {
  const w = pair();
  const { player } = start(w, { videoId: undefined, playerVars: { listType: "playlist", list: "PL123", evil: "x" } });
  w.tick();
  assert.deepEqual(plain(player.getPlaylist()), ["aaaaaaaaaaa", "bbbbbbbbbbb"]);
  assert.deepEqual(plain(w.made[0].options.playerVars), { listType: "playlist", list: "PL123" });
});

test("strangers can not use the page and other pages can not pretend to be it", () => {
  const stranger = pair({ app: "https://evil.example" });
  start(stranger);
  assert.equal(stranger.made.length, 0);

  const w = pair();
  const { player, heard } = start(w);
  w.deliver({ crystalfy: 1, event: "error", data: 5 }, "https://evil.example");
  w.pageWindow.postMessage({ crystalfy: 1, call: "destroy", args: [] });
  w.pageWindow.postMessage({ crystalfy: 1, call: "constructor", args: ["x"] });
  assert.deepEqual(heard, [["ready"]]);
  assert.deepEqual(plain(w.calls), []);
  w.deliver({ crystalfy: 1, event: "info", data: { at: "<i>", of: {}, list: ["<script>", "aaaaaaaaaaa", 5] } }, SITE);
  assert.equal(player.getCurrentTime(), 0);
  assert.deepEqual(plain(player.getPlaylist()), ["aaaaaaaaaaa"]);
  player.destroy();
  assert.ok(w.frame.removed);
  w.made[0].options.events.onStateChange({ data: 1 });
  assert.deepEqual(heard, [["ready"]]);
});

test("odd video names never reach the player", () => {
  const w = pair();
  const { player } = start(w, { videoId: "../../x" });
  assert.equal(w.made[0].options.videoId, undefined);
  player.cueVideoById("<script>");
  player.cueVideoById({ mediaContentUrl: "https://evil.example" });
  assert.deepEqual(plain(w.calls), []);
});

test("a page that is not on https is never listened to", () => {
  const w = pair();
  const heard = [];
  const player = new w.Crystal.YouTubeFrame("ytMount", { videoId: "M7lc1UVf-VE", playerVars: {}, events: { onReady: () => heard.push("ready") } });
  w.deliver({ crystalfy: 1, event: "loaded" }, "http://evil.example");
  w.deliver({ crystalfy: 1, event: "ready" }, "http://evil.example");
  player.playVideo();
  assert.deepEqual(heard, []);
  assert.deepEqual(plain(w.calls), []);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const window = {};
vm.runInContext(fs.readFileSync(new URL("../app/js/art.js", import.meta.url), "utf8"), vm.createContext({ window }));
const art = window.CRYSTALFY_ART;

const SOUND = "https://i1.sndcdn.com/artworks-9wxsmNLvoKJ0ouOW-kbcQvw";
const DEEZER = "https://cdn-images.dzcdn.net/images/cover/7c9f12f5e2a1f0c3b4d5e6f708192a3b/";
const APPLE = "https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/5c/3d/1x1/cover.jpg/";
const AUDIUS = "https://creatornode2.audius.co/content/01H6XNTBBRXBBGJ7Z9P6Y5TV0D/";
const YANDEX = "https://avatars.yandex.net/get-music-content/2359742/0f7b.a.5307396-1/";

test("a row asks SoundCloud for a hundred pixels, a tile for three hundred", () => {
  assert.equal(art(SOUND + "-t500x500.jpg", "row"), SOUND + "-large.jpg");
  assert.equal(art(SOUND + "-t500x500.png", "row"), SOUND + "-large.png");
  assert.equal(art(SOUND + "-t500x500.jpg", "tile"), SOUND + "-t300x300.jpg");
  assert.equal(art(SOUND + "-large.jpg", "tile"), SOUND + "-large.jpg");
});

test("YouTube gives a small preview to a row", () => {
  assert.equal(art("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg", "row"), "https://i.ytimg.com/vi/dQw4w9WgXcQ/default.jpg");
  assert.equal(art("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg", "tile"), "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
});

test("a Deezer cover of a thousand pixels becomes one of two hundred and fifty", () => {
  for (const size of ["row", "tile"]) {
    assert.equal(art(DEEZER + "1000x1000-000000-80-0-0.jpg", size), DEEZER + "250x250-000000-80-0-0.jpg");
    assert.equal(art(DEEZER + "56x56-000000-80-0-0.jpg", size), DEEZER + "56x56-000000-80-0-0.jpg");
  }
});

test("only the size at the end of an Apple address changes", () => {
  assert.equal(art(APPLE + "600x600bb.jpg", "row"), APPLE + "100x100bb.jpg");
  assert.equal(art(APPLE + "600x600bb.jpg", "tile"), APPLE + "300x300bb.jpg");
  assert.equal(art(APPLE + "100x100bb.jpg", "tile"), APPLE + "100x100bb.jpg");
});

test("Audius and Yandex have their own sizes", () => {
  assert.equal(art(AUDIUS + "480x480.jpg", "row"), AUDIUS + "150x150.jpg");
  assert.equal(art(AUDIUS + "1000x1000.jpg", "tile"), AUDIUS + "480x480.jpg");
  assert.equal(art(YANDEX + "400x400", "row"), YANDEX + "100x100");
  assert.equal(art(YANDEX + "400x400", "tile"), YANDEX + "300x300");
});

test("an unknown picture stays as it is", () => {
  for (const url of ["data:image/jpeg;base64,500x500", "https://example.com/500x500.jpg", "https://i.scdn.co/image/ab67616d00001e02ff", "blob:http://tauri.localhost/1", ""]) {
    assert.equal(art(url, "row"), url);
    assert.equal(art(url, "tile"), url);
  }
});

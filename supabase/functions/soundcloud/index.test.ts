import assert from "node:assert/strict";
import { boot, song, world } from "./world.ts";

Deno.test("searches every playable SoundCloud upload by the typed words", async () => {
  const it = world();
  const ask = await boot();
  const res = await ask({ q: "  рожденный в напапири " });
  assert.equal(res.status, 200);
  assert.equal(it.searches.length, 1);
  assert.deepEqual(Object.fromEntries(it.searches[0].searchParams), { q: "рожденный в напапири", access: "playable", limit: "200", linked_partitioning: "true" });
});

Deno.test("returns only the fields the player shows", async () => {
  const it = world();
  it.tracks = [song(7, { metadata_artist: "Автор" })];
  const ask = await boot();
  const { body } = await ask({ q: "песня" });
  assert.deepEqual(body.tracks, [{
    id: "7",
    title: "Песня 7",
    user: { username: "user7", avatar_url: "https://i1.sndcdn.com/avatar-large.jpg" },
    permalink_url: "https://soundcloud.com/user7/song",
    artwork_url: null,
    duration: 154000,
    genre: "Phonk",
    tag_list: "a b",
    playback_count: 10
  }]);
});

Deno.test("reads the track number from the old id field too", async () => {
  const it = world();
  it.tracks = [song(1, { urn: undefined, id: 55 })];
  const ask = await boot();
  assert.equal((await ask({ q: "песня" })).body.tracks[0].id, "55");
});

Deno.test("gives a cursor for the next page and follows it", async () => {
  const it = world();
  it.next = "https://api.soundcloud.com/tracks?q=abc&access=playable&limit=200&linked_partitioning=true&cursor=xyz&client_id=hidden&oauth_token=hidden";
  const ask = await boot();
  const first = await ask({ q: "abc" });
  assert.equal(typeof first.body.next, "string");
  assert.equal(first.text.includes("hidden"), false);
  it.next = null;
  const second = await ask({ next: first.body.next });
  assert.equal(it.searches[1].searchParams.get("cursor"), "xyz");
  assert.equal(it.searches[1].searchParams.get("q"), "abc");
  assert.equal(second.body.next, null);
});

Deno.test("a forged cursor can not leave the track search", async () => {
  const it = world();
  const ask = await boot();
  await ask({ next: "https://evil.test/steal?q=a&limit=9999&access=blocked" });
  assert.equal(it.searches.length, 1);
  assert.equal(it.searches[0].origin + it.searches[0].pathname, "https://api.soundcloud.com/tracks");
  assert.equal(it.searches[0].searchParams.get("limit"), "200");
  assert.equal(it.searches[0].searchParams.get("access"), "playable");
});

Deno.test("a cursor from another host is not handed out", async () => {
  const it = world();
  it.next = "https://evil.test/tracks?q=abc";
  const ask = await boot();
  assert.equal((await ask({ q: "abc" })).body.next, null);
});

Deno.test("finds songs close to a given one", async () => {
  const it = world();
  it.tracks = [song(8), song(9)];
  it.next = "https://api.soundcloud.com/tracks/soundcloud:tracks:77/related?cursor=xyz";
  const ask = await boot();
  const res = await ask({ like: "77" });
  assert.equal(res.status, 200);
  assert.equal(it.searches[0].origin + it.searches[0].pathname, "https://api.soundcloud.com/tracks/soundcloud:tracks:77/related");
  assert.deepEqual(Object.fromEntries(it.searches[0].searchParams), { access: "playable", limit: "50", linked_partitioning: "true" });
  assert.deepEqual(res.body.tracks.map((t: { id: string }) => t.id), ["8", "9"]);
  assert.equal(res.body.next, null);
});

Deno.test("a deleted song has nothing close to it", async () => {
  const it = world();
  it.searchStatus = 404;
  const ask = await boot();
  const res = await ask({ like: "77" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { tracks: [], next: null });
});

Deno.test("a song number can not carry a path or words", async () => {
  const it = world();
  const ask = await boot();
  for (const like of ["1/../../me", "77?x=1", "abc", " ", "9".repeat(21), 77]) assert.equal((await ask({ like })).status, 400);
  assert.equal(it.searches.length + it.logins.length, 0);
});

Deno.test("refuses callers without the app key", async () => {
  const it = world();
  const ask = await boot();
  assert.equal((await ask({ q: "abc" }, { key: "wrong" })).status, 401);
  assert.equal((await ask({ q: "abc" }, { key: "" })).status, 401);
  assert.equal(it.searches.length + it.logins.length, 0);
});

Deno.test("refuses empty, broken and oversized questions", async () => {
  const it = world();
  const ask = await boot();
  for (const body of [{ q: "  " }, {}, "not json", "null", { q: 5 }, { q: "a".repeat(201) }, { next: "a".repeat(2001) }]) assert.equal((await ask(body)).status, 400);
  assert.equal(it.searches.length + it.logins.length, 0);
});

Deno.test("lets the app window call it from another origin", async () => {
  world();
  const ask = await boot();
  const pre = await ask(null, { method: "OPTIONS", key: "" });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("Access-Control-Allow-Origin"), "*");
  assert.match(pre.headers.get("Access-Control-Allow-Headers") ?? "", /apikey/);
  assert.equal((await ask({ q: "abc" })).headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal((await ask({ q: "abc" }, { key: "wrong" })).headers.get("Access-Control-Allow-Origin"), "*");
});

Deno.test("answers only to POST", async () => {
  world();
  const ask = await boot();
  assert.equal((await ask(null, { method: "GET" })).status, 405);
});

const soon = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

Deno.test("takes one token and keeps it for every later search and every new server instance", async () => {
  const it = world();
  const ask = await boot();
  await Promise.all([ask({ q: "a1" }), ask({ q: "a2" }), ask({ q: "a3" })]);
  const later = await boot();
  assert.equal((await later({ q: "a4" })).status, 200);
  assert.deepEqual(it.logins, ["client_credentials"]);
  assert.equal(it.row?.id, "main");
  assert.ok(Date.parse(it.row?.expires_at ?? "") > Date.now() + 3000 * 1000);
});

Deno.test("renews an old token with its refresh token", async () => {
  const it = world({ row: { id: "main", access_token: "old", refresh_token: "refresh-old", expires_at: soon(20) } });
  it.refreshable.add("refresh-old");
  const ask = await boot();
  assert.equal((await ask({ q: "abc" })).status, 200);
  assert.deepEqual(it.logins, ["refresh_token"]);
  assert.equal(it.row?.access_token, "access-1");
});

Deno.test("signs in again when the refresh token is no longer valid", async () => {
  const it = world({ row: { id: "main", access_token: "old", refresh_token: "spent", expires_at: soon(-5) } });
  const ask = await boot();
  assert.equal((await ask({ q: "abc" })).status, 200);
  assert.deepEqual(it.logins, ["refresh_token", "client_credentials"]);
});

Deno.test("uses the token another instance has just saved instead of asking for one more", async () => {
  const it = world({ row: { id: "main", access_token: "old", refresh_token: "spent", expires_at: soon(-5) } });
  it.beforeRefresh = () => {
    it.live.add("neighbour");
    it.row = { id: "main", access_token: "neighbour", refresh_token: "r", expires_at: soon(3000) };
  };
  const ask = await boot();
  assert.equal((await ask({ q: "abc" })).status, 200);
  assert.deepEqual(it.logins, ["refresh_token"]);
});

Deno.test("replaces a token SoundCloud stopped accepting, once", async () => {
  const it = world({ row: { id: "main", access_token: "revoked", refresh_token: null, expires_at: soon(3000) } });
  const ask = await boot();
  assert.equal((await ask({ q: "abc" })).status, 200);
  assert.deepEqual(it.logins, ["client_credentials"]);
  it.live.clear();
  it.searchStatus = 200;
  const stuck = await ask({ q: "abd" });
  assert.equal(stuck.status, 200);
  assert.equal(it.logins.length, 2);
});

Deno.test("says there are no keys yet and does not bother SoundCloud", async () => {
  const it = world({ keys: false });
  const ask = await boot();
  const res = await ask({ q: "abc" });
  assert.equal(res.status, 503);
  assert.equal(res.body.error, "keys");
  assert.equal(it.searches.length + it.logins.length, 0);
});

Deno.test("trims spaces and line breaks around the pasted keys", async () => {
  world();
  Deno.env.set("SOUNDCLOUD_CLIENT_ID", " test-client-id\n");
  Deno.env.set("SOUNDCLOUD_CLIENT_SECRET", "test-client-secret \r\n");
  const ask = await boot();
  assert.equal((await ask({ q: "abc" })).status, 200);
});

Deno.test("wrong keys are reported and not tried on every search", async () => {
  const it = world();
  it.loginStatus = 401;
  const ask = await boot();
  const res = await ask({ q: "abc" });
  assert.equal(res.status, 502);
  assert.equal(res.body.error, "rejected");
  await ask({ q: "abd" });
  await ask({ q: "abe" });
  assert.equal(it.logins.length, 1);
});

Deno.test("stops asking for tokens when SoundCloud refuses all of them", async () => {
  const it = world();
  it.searchStatus = 401;
  const ask = await boot();
  assert.equal((await ask({ q: "abc" })).body.error, "rejected");
  const spent = it.logins.length;
  await ask({ q: "abd" });
  await ask({ q: "abe" });
  assert.equal(it.logins.length, spent);
  assert.ok(spent <= 2);
});

Deno.test("waits when the limit of new tokens is spent", async () => {
  const it = world();
  it.loginStatus = 429;
  const ask = await boot();
  assert.deepEqual((await ask({ q: "abc" })).body, { error: "busy", wait: 60 });
  await ask({ q: "abd" });
  assert.equal(it.logins.length, 1);
});

Deno.test("never shows the keys or the token in answers and logs", async () => {
  const it = world();
  it.loginStatus = 401;
  const ask = await boot();
  const bad = await ask({ q: "abc" });
  it.loginStatus = 200;
  const other = await boot();
  const good = await other({ q: "abc" });
  it.searchStatus = 500;
  const down = await other({ q: "abd" });
  assert.deepEqual([bad.status, good.status, down.status], [502, 200, 502]);
  const all = [bad.text, good.text, down.text, ...it.log].join("\n");
  for (const hidden of ["test-client-id", "test-client-secret", "access-1", "refresh-1", "sb_secret_test"]) assert.equal(all.includes(hidden), false, hidden);
});

Deno.test("passes on how long to wait when the hourly limit is spent", async () => {
  const it = world();
  it.searchStatus = 429;
  it.searchHeaders = { "Retry-After": "90" };
  const ask = await boot();
  const res = await ask({ q: "abc" });
  assert.equal(res.status, 429);
  assert.deepEqual(res.body, { error: "busy", wait: 90 });
  it.searchStatus = 200;
  const again = await ask({ q: "abd" });
  assert.equal(again.status, 429);
  assert.ok(again.body.wait > 80 && again.body.wait <= 90);
  assert.equal(it.searches.length, 1);
});

Deno.test("waits a minute when the limit answer has no time in it", async () => {
  const it = world();
  it.searchStatus = 429;
  const ask = await boot();
  assert.equal((await ask({ q: "abc" })).body.wait, 60);
});

Deno.test("reports a SoundCloud failure as its own error", async () => {
  const it = world();
  it.searchStatus = 500;
  const ask = await boot();
  const res = await ask({ q: "abc" });
  assert.equal(res.status, 502);
  assert.equal(res.body.error, "down");
});

Deno.test("still searches when the token table is missing", async () => {
  const it = world();
  it.tableStatus = 404;
  const ask = await boot();
  assert.equal((await ask({ q: "abc" })).status, 200);
  assert.equal((await ask({ q: "abd" })).status, 200);
  assert.equal(it.logins.length, 1);
  assert.ok(it.log.length);
});

Deno.test("one address can not spend the whole limit", async () => {
  const it = world();
  const ask = await boot();
  const all = [];
  for (let i = 0; i < 61; i++) all.push(await ask({ q: "abc" }, { ip: "10.0.0.9, 1.1.1.1" }));
  assert.equal(all.filter(x => x.status === 200).length, 60);
  assert.equal(all[60].status, 429);
  assert.ok(all[60].body.wait > 0);
  assert.equal(it.searches.length, 60);
  assert.equal((await ask({ q: "abc" }, { ip: "10.0.0.8" })).status, 200);
});

Deno.test("gives a phone the address of the whole song in the best sound", async () => {
  const it = world();
  const ask = await boot();
  const res = await ask({ play: "77" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { url: it.leads });
  assert.deepEqual(it.streamed, ["GET /tracks/soundcloud:tracks:77/streams", "HEAD /tracks/soundcloud:tracks:77/streams/aac/hls"]);
});

Deno.test("takes the older format when the best one is not made yet", async () => {
  const it = world();
  delete it.streams.hls_aac_160_url;
  const ask = await boot();
  assert.equal((await ask({ play: "77" })).body.url, it.leads);
  assert.equal(it.streamed[1], "HEAD /tracks/soundcloud:tracks:77/streams/mp3/hls");
});

Deno.test("a song with only a cut of it has no address", async () => {
  const it = world();
  it.streams = { preview_mp3_128_url: it.streams.preview_mp3_128_url };
  const ask = await boot();
  assert.deepEqual((await ask({ play: "77" })).body, { url: null });
  assert.equal(it.streamed.length, 1);
});

Deno.test("a deleted or closed song has no address", async () => {
  const it = world();
  const ask = await boot();
  for (const status of [403, 404]) {
    it.streamStatus = status;
    const res = await ask({ play: "77" });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { url: null });
  }
});

Deno.test("the token goes only to SoundCloud and never comes back in the address", async () => {
  const it = world();
  const ask = await boot();
  it.streams = { hls_aac_160_url: "https://evil.test/tracks/1/hls" };
  assert.deepEqual((await ask({ play: "77" })).body, { url: null });
  it.streams = { hls_aac_160_url: it.leads };
  assert.deepEqual((await ask({ play: "77" })).body, { url: it.leads });
  it.streams = { hls_aac_160_url: "https://api.soundcloud.com/tracks/soundcloud:tracks:77/streams/aac/hls" };
  it.leads = "https://evil.test/playlist.m3u8";
  assert.deepEqual((await ask({ play: "77" })).body, { url: null });
  it.leads = "https://evil.test/?a=https://x.sndcdn.com/";
  assert.deepEqual((await ask({ play: "77" })).body, { url: null });
});

Deno.test("the spent limit of songs leaves the search alone", async () => {
  const it = world();
  it.streamStatus = 429;
  it.streamHeaders = { "Retry-After": "900" };
  const ask = await boot();
  const res = await ask({ play: "77" });
  assert.equal(res.status, 429);
  assert.deepEqual(res.body, { error: "busy", wait: 900 });
  assert.equal((await ask({ play: "78" })).status, 429);
  assert.equal(it.streamed.length, 1);
  assert.equal((await ask({ q: "abc" })).status, 200);
});

Deno.test("the spent limit of searches leaves the songs alone", async () => {
  const it = world();
  it.searchStatus = 429;
  const ask = await boot();
  assert.equal((await ask({ q: "abc" })).status, 429);
  assert.equal((await ask({ play: "77" })).status, 200);
});

Deno.test("a refused song spends no new tokens and leaves the search alone", async () => {
  const it = world();
  it.streamStatus = 401;
  const ask = await boot();
  assert.equal((await ask({ q: "abc" })).status, 200);
  assert.deepEqual([(await ask({ play: "77" })).status, (await ask({ play: "78" })).status], [502, 502]);
  assert.equal(it.streamed.length, 1);
  assert.equal(it.logins.length, 1);
  assert.equal((await ask({ q: "abd" })).status, 200);
});

Deno.test("a failure of SoundCloud on a song is its own error", async () => {
  const it = world();
  it.streamStatus = 500;
  const ask = await boot();
  const res = await ask({ play: "77" });
  assert.equal(res.status, 502);
  assert.equal(res.body.error, "down");
});

Deno.test("a song to play is only a number", async () => {
  const it = world();
  const ask = await boot();
  for (const play of ["1/../../me", "77?x=1", "abc", "", "9".repeat(21), 77]) assert.equal((await ask({ play })).status, 400);
  assert.equal(it.streamed.length + it.logins.length, 0);
});

Deno.test("one address can not spend the songs of everyone", async () => {
  const it = world();
  const ask = await boot();
  const all = [];
  for (let i = 0; i < 21; i++) all.push(await ask({ play: "77" }, { ip: "10.0.0.9" }));
  assert.equal(all.filter(x => x.status === 200).length, 20);
  assert.equal(all[20].status, 429);
  assert.equal(it.streamed.length, 40);
  assert.equal((await ask({ q: "abc" }, { ip: "10.0.0.9" })).status, 200);
  assert.equal((await ask({ play: "77" }, { ip: "10.0.0.8" })).status, 200);
});

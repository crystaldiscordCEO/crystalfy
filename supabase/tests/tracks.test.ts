import assert from "node:assert/strict";
import { base, type Row } from "./base.ts";

type Base = Awaited<ReturnType<typeof base>>;
type User = Awaited<ReturnType<Base["user"]>>;

const MB = 1048576;
const test = (name: string, body: (db: Base) => Promise<void>) =>
  Deno.test(name, async () => {
    const db = await base("setup.sql", "plus.sql", "profile.sql", "tracks.sql");
    try {
      await body(db);
    } finally {
      await db.close();
    }
  });

const denied = (job: Promise<unknown>) => assert.rejects(job, /permission denied|row-level security/);
const plus = (db: Base, u: User) => db.root("select public.plus_add($1, interval '30 days', 'stars', null)", [u.id]);
const honor = (db: Base, u: User) => db.root("insert into public.honors (id, honor) values ($1, 'owner')", [u.id]);
const start = async (u: User, title = "Ночь", kind = "mp3", long = 180) => (await u.sql("select public.track_start($1, $2, $3) as id", [title, kind, long]))[0].id as string;
const put = (u: User, name: string, size = MB) => u.sql("insert into storage.objects (bucket_id, name, metadata) values ('tracks', $1, $2::jsonb)", [name, JSON.stringify({ size })]);
const done = async (u: User, id: string) => (await u.sql("select public.track_done($1) as t", [id]))[0].t as Row;
const upload = async (u: User, title?: string, size?: number) => {
  const id = await start(u, title);
  await put(u, `${u.id}/${id}.mp3`, size);
  await done(u, id);
  return id;
};
const rows = async (sql: User["sql"], call: string, params: unknown[] = []) => (await sql(`select x from public.${call} x`, params)).map(r => r.x as Row);
const found = async (u: User, words: string) => (await rows(u.sql, "track_find($1)", [words])).map(t => t.title);
const report = (u: User, id: string, why = "rights") => u.sql("select public.track_report($1, $2)", [id, why]);
const people = (db: Base, n: number) => Promise.all(Array.from({ length: n }, (_, i) => db.user(`fan${i}`)));

test("with Plus a track goes up and everybody finds it, guests included, under the nickname of its author", async db => {
  const [luna, mira] = [await db.user("luna"), await db.user("mira")];
  await plus(db, luna);
  const id = await start(luna, "  Ночной   город ");
  assert.deepEqual(await found(mira, "ночной"), []);
  await put(luna, `${luna.id}/${id}.mp3`);
  await put(luna, `${luna.id}/${id}.jpg`, 1000);
  const card = await done(luna, id);
  assert.equal(card.title, "Ночной город");
  assert.equal(card.artist, "luna");
  assert.equal(card.art, true);
  assert.deepEqual(await found(mira, "ГОРОД luna"), ["Ночной город"]);
  assert.deepEqual(await found(mira, "город mira"), []);
  assert.deepEqual(await found(mira, "%"), []);
  assert.deepEqual(await found(mira, "  "), []);
  assert.equal((await rows(db.anon, "track_shelf()")).length, 1);
  assert.equal((await rows(db.anon, "track_find('ночной')")).length, 1);
});

test("without Plus nothing goes up, and when it ends the tracks stay", async db => {
  const [luna, mira] = [await db.user("luna"), await db.user("mira")];
  await assert.rejects(start(luna), /plus/);
  await denied(put(luna, `${luna.id}/x.mp3`));
  await plus(db, luna);
  await upload(luna, "Ночь");
  await db.root("update public.plus set until = now() - interval '1 minute'");
  await assert.rejects(start(luna), /plus/);
  assert.deepEqual(await found(mira, "ночь"), ["Ночь"]);
});

test("only the promised file fits, it cannot be changed afterwards, and nobody touches a stranger's", async db => {
  const [luna, mira] = [await db.user("luna"), await db.user("mira")];
  await plus(db, luna);
  await plus(db, mira);
  const id = await start(luna);
  await assert.rejects(done(luna, id), /file/);
  await denied(put(luna, `${luna.id}/other.mp3`));
  await denied(put(luna, `${luna.id}/${id}.m4a`));
  await denied(put(mira, `${luna.id}/${id}.mp3`));
  await put(luna, `${luna.id}/${id}.mp3`);
  await assert.rejects(done(mira, id), /unknown/);
  await done(luna, id);
  await assert.rejects(done(luna, id), /unknown/);
  await denied(put(luna, `${luna.id}/${id}.jpg`));
  await mira.sql("delete from storage.objects");
  await mira.sql("select public.track_drop($1)", [id]);
  assert.equal((await db.root("select 1 from storage.objects")).length, 1);
  assert.deepEqual(await found(mira, "ночь"), ["Ночь"]);
  await luna.sql("delete from storage.objects");
  await luna.sql("select public.track_drop($1)", [id]);
  assert.equal((await db.root("select 1 from storage.objects")).length, 0);
  assert.deepEqual(await found(mira, "ночь"), []);
});

test("broken data is refused, the limits hold for one person and for the whole storage", async db => {
  const [luna, mira] = [await db.user("luna"), await db.user("mira")];
  await plus(db, luna);
  await plus(db, mira);
  for (const [title, kind, long] of [["", "mp3", 100], ["x".repeat(121), "mp3", 100], ["a", "wav", 100], ["a", "mp3", 5], ["a", "mp3", 1300], ["a", null, 100], ["a", "mp3", null]])
    await assert.rejects(luna.sql("select public.track_start($1, $2, $3)", [title, kind, long]), /track/);
  const late = await start(luna, "Поздний");
  await upload(luna, "Большой", 99 * MB);
  await put(luna, `${luna.id}/${late}.mp3`, 2 * MB);
  await assert.rejects(done(luna, late), /full/);
  await assert.rejects(start(luna), /full/);
  await db.root("delete from storage.objects");
  for (let i = 2; i < 20; i++) await upload(luna, `Трек ${i}`, 1);
  await assert.rejects(start(luna), /many/);
  await db.root("insert into storage.objects (bucket_id, name, metadata) values ('tracks', 'a/b.mp3', '{\"size\": 734003200}')");
  await assert.rejects(start(mira), /space/);
});

test("a listener counts once a day, the author does not count", async db => {
  const [luna, mira] = [await db.user("luna"), await db.user("mira")];
  await plus(db, luna);
  const id = await upload(luna);
  for (const u of [mira, mira, luna]) await u.sql("select public.track_heard($1)", [id]);
  assert.equal((await rows(mira.sql, "track_shelf('top')"))[0].plays, 1);
  await denied(db.anon("select public.track_heard($1)", [id]));
});

test("three reports hide a track until the owner decides, and a returned one is not hidden again", async db => {
  const [luna, boss] = [await db.user("luna"), await db.user("boss")];
  const fans = await people(db, 6);
  await plus(db, luna);
  await honor(db, boss);
  const id = await upload(luna);
  await assert.rejects(report(luna, id), /unknown/);
  await report(fans[0], id);
  await report(fans[0], id);
  await report(fans[1], id, "bad");
  assert.deepEqual(await found(boss, "ночь"), ["Ночь"]);
  await report(fans[2], id);
  assert.deepEqual(await found(boss, "ночь"), []);
  assert.equal((await rows(fans[0].sql, "track_reported()")).length, 0);
  const [seen] = await rows(boss.sql, "track_reported()");
  assert.equal(seen.reports, 3);
  await assert.rejects(fans[0].sql("select public.track_judge($1, true)", [id]), /keeper/);
  await boss.sql("select public.track_judge($1, true)", [id]);
  for (const fan of fans.slice(3)) await report(fan, id);
  assert.deepEqual(await found(boss, "ночь"), ["Ночь"]);
});

test("after three removed tracks a person uploads no more and cannot wipe the record", async db => {
  const [luna, boss] = [await db.user("luna"), await db.user("boss")];
  await plus(db, luna);
  await honor(db, boss);
  for (let i = 0; i < 3; i++) {
    const id = await upload(luna, `Чужая ${i}`);
    await boss.sql("delete from storage.objects where name like $1", [`%${id}%`]);
    await boss.sql("select public.track_judge($1, false)", [id]);
    await luna.sql("select public.track_drop($1)", [id]);
  }
  assert.equal((await db.root("select 1 from storage.objects")).length, 0);
  assert.deepEqual(await found(luna, "чужая"), []);
  await assert.rejects(start(luna), /banned/);
  const mine = (await rows(luna.sql, "track_mine()"))[0];
  assert.deepEqual((mine.tracks as Row[]).map(t => t.state), ["removed", "removed", "removed"]);
});

test("the tables are closed and a deleted account leaves no tracks", async db => {
  const luna = await db.user("luna");
  await plus(db, luna);
  await upload(luna);
  for (const table of ["tracks", "track_plays", "track_reports"]) await denied(luna.sql(`select * from public.${table}`));
  await denied(luna.sql("update public.tracks set plays = 1000"));
  await denied(luna.sql("select public.track_weight()"));
  await denied(db.anon("select public.track_mine()"));
  await db.root("delete from auth.users where id = $1", [luna.id]);
  assert.equal((await db.root("select 1 from public.tracks")).length, 0);
});

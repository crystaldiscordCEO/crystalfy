import assert from "node:assert/strict";
import { base, type Row } from "./base.ts";

type Base = Awaited<ReturnType<typeof base>>;
type User = Awaited<ReturnType<Base["user"]>>;

const test = (name: string, body: (db: Base) => Promise<void>) =>
  Deno.test(name, async () => {
    const db = await base("setup.sql", "plus.sql", "profile.sql", "showcase.sql");
    try {
      await body(db);
    } finally {
      await db.close();
    }
  });

const denied = (job: Promise<unknown>) => assert.rejects(job, /permission denied|row-level security/);
const song = (n: number, more: Row = {}) => ({ title: `Песня ${n}`, artist: "Mira", duration: 180, ...more });
const songs = (n: number) => Array.from({ length: n }, (_, i) => song(i + 1));
const plus = (db: Base, u: User, days = 30) => db.root("select public.plus_add($1, make_interval(days => $2), 'stars', null)", [u.id, days]);
const save = (u: User, list: unknown) => u.sql("select public.showcase_save($1::jsonb)", [JSON.stringify(list)]);
const seen = async (by: User, who: User) => (await by.sql("select public.showcase_of($1) as s", [who.id]))[0].s as Row[] | null;

test("with Plus six songs stand in the profile and everybody signed in sees them in order", async db => {
  const [luna, mira] = [await db.user("luna"), await db.user("mira")];
  await plus(db, luna);
  await save(luna, songs(6));
  assert.deepEqual((await seen(mira, luna))?.map(s => s.title), songs(6).map(s => s.title));
  await save(luna, [song(3), song(1)]);
  assert.deepEqual((await seen(mira, luna))?.map(s => s.title), ["Песня 3", "Песня 1"]);
  await save(luna, []);
  assert.deepEqual(await seen(mira, luna), []);
  assert.equal(await seen(luna, mira), null);
});

test("without Plus nothing is saved, and when it ends only the owner still sees the songs", async db => {
  const [luna, mira] = [await db.user("luna"), await db.user("mira")];
  await assert.rejects(save(luna, songs(1)), /plus/);
  await plus(db, luna);
  await save(luna, songs(2));
  await db.root("update public.plus set until = now() - interval '1 minute' where id = $1", [luna.id]);
  assert.equal(await seen(mira, luna), null);
  assert.equal((await seen(luna, luna))?.length, 2);
  await assert.rejects(save(luna, songs(3)), /plus/);
  await plus(db, luna);
  assert.equal((await seen(mira, luna))?.length, 2);
});

test("a seventh song, a broken list and a huge song are refused", async db => {
  const luna = await db.user("luna");
  await plus(db, luna);
  await save(luna, songs(2));
  for (const bad of [songs(7), {}, "text", null, [1], ["a"], [song(1, { title: "" })], [{ artist: "Mira" }], [song(1, { album: "x".repeat(1600) })]])
    await assert.rejects(save(luna, bad), /songs/, JSON.stringify(bad).slice(0, 60));
  assert.equal((await seen(luna, luna))?.length, 2);
  await save(luna, Array.from({ length: 6 }, (_, i) => song(i, { album: "x".repeat(1300) })));
  assert.equal((await seen(luna, luna))?.length, 6);
});

test("the table itself is closed, a guest sees nothing, a deleted account leaves nothing", async db => {
  const [luna, mira] = [await db.user("luna"), await db.user("mira")];
  await plus(db, luna);
  await save(luna, songs(1));
  await denied(mira.sql("select * from public.showcases"));
  await denied(luna.sql("insert into public.showcases (id, songs) values ($1, '[]')", [luna.id]));
  await denied(luna.sql("update public.showcases set songs = '[]'"));
  await denied(db.anon("select public.showcase_of($1)", [luna.id]));
  await denied(db.anon("select public.showcase_save('[]')"));
  await db.root("delete from auth.users where id = $1", [luna.id]);
  assert.equal((await db.root("select * from public.showcases")).length, 0);
});

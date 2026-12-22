import assert from "node:assert/strict";
import { base, type Row } from "./base.ts";

type Base = Awaited<ReturnType<typeof base>>;
type User = Awaited<ReturnType<Base["user"]>>;

const test = (name: string, body: (db: Base) => Promise<void>) =>
  Deno.test(name, async () => {
    const db = await base("setup.sql", "plus.sql", "profile.sql");
    try {
      await body(db);
    } finally {
      await db.close();
    }
  });

const denied = (job: Promise<unknown>) => assert.rejects(job, /permission denied|row-level security/);
const refused = (job: Promise<unknown>) => assert.rejects(job, /violates check constraint/);
const card = async (viewer: User, id: string) => (await viewer.sql("select * from public.people_of($1)", [[id]]))[0] as Row;
const give = (db: Base, u: User, days: number) => db.root("insert into public.plus (id, until, source) values ($1, now() + make_interval(days => $2), 'code') on conflict (id) do update set until = excluded.until", [u.id, days]);
const change = (who: User, id: string, column: string, value: unknown) => who.sql(`update public.profiles set ${column} = $1 where id = $2 returning id`, [value, id]);

test("everyone dresses their own profile and nobody else's", async db => {
  const asd = await db.user("asd");
  const kai = await db.user("kai");
  assert.equal((await change(asd, asd.id, "about", "Слушаю ночью")).length, 1);
  assert.equal((await change(asd, asd.id, "badges", ["owl", "likes-2"])).length, 1);
  assert.equal((await change(asd, asd.id, "banner_url", "https://x.test/b.jpg?v=1")).length, 1);
  assert.equal((await change(asd, asd.id, "song", { title: "Ночь", artist: "Кай" })).length, 1);
  assert.equal((await change(kai, asd.id, "about", "взлом")).length, 0);
  const seen = await card(kai, asd.id);
  assert.equal(seen.nickname, "asd");
  assert.equal(seen.about, "Слушаю ночью");
  assert.deepEqual(seen.badges, ["owl", "likes-2"]);
  assert.equal(seen.banner_url, "https://x.test/b.jpg?v=1");
  assert.deepEqual(seen.song, { title: "Ночь", artist: "Кай" });
  assert.ok(seen.since instanceof Date);
});

test("strange or heavy values do not get in", async db => {
  const asd = await db.user("asd");
  await refused(change(asd, asd.id, "about", "x".repeat(191)));
  await refused(change(asd, asd.id, "badges", ["<b>"]));
  await refused(change(asd, asd.id, "badges", ["a b"]));
  await refused(change(asd, asd.id, "badges", Array.from({ length: 9 }, (_, n) => `b${n}`)));
  await refused(change(asd, asd.id, "banner_url", "javascript:alert(1)"));
  await refused(change(asd, asd.id, "song", { title: "x".repeat(1600) }));
  await refused(change(asd, asd.id, "song", JSON.stringify(["list"])));
  const row = await card(asd, asd.id);
  assert.deepEqual([row.about, row.badges, row.banner_url, row.song], ["", [], null, null]);
});

test("the look is on the card only while Plus is on", async db => {
  const asd = await db.user("asd");
  const kai = await db.user("kai");
  await give(db, asd, 3);
  await asd.sql("insert into public.looks (id, look) values ($1, $2)", [asd.id, { ring: "fire", scene: "aurora" }]);
  assert.deepEqual((await card(kai, asd.id)).look, { ring: "fire", scene: "aurora" });
  await give(db, asd, -3);
  assert.equal((await card(kai, asd.id)).look, null);
  assert.equal((await card(kai, kai.id)).look, null);
});

test("the first thousand accounts are marked", async db => {
  const early = await db.user("early");
  await db.root("update auth.users set created_at = now() - interval '9 days'");
  await db.root("insert into auth.users (id, email, created_at) select gen_random_uuid(), 'u' || n || '@test.dev', now() - interval '1 day' + n * interval '1 second' from generate_series(1, 998) n");
  const last = await db.user("last");
  const late = await db.user("late");
  await db.root("update auth.users set created_at = now() + interval '1 minute' where id = $1", [late.id]);
  assert.deepEqual((await card(late, early.id)).honors, ["first"]);
  assert.deepEqual((await card(late, last.id)).honors, ["first"]);
  assert.deepEqual((await card(late, late.id)).honors, []);
});

test("the Plus badge grows with paid days", async db => {
  const asd = await db.user("asd");
  const honors = async () => ((await card(asd, asd.id)).honors as string[]).filter(h => h.startsWith("plus"));
  assert.deepEqual(await honors(), []);
  await asd.sql("select public.plus_try()");
  assert.deepEqual(await honors(), ["plus"]);
  await db.server("select public.plus_paid('r1', $1, '5', 'month', 100)", [asd.id]);
  assert.deepEqual(await honors(), ["plus-1"]);
  await db.server("select public.plus_paid('r2', $1, '5', 'month', 100)", [asd.id]);
  await db.server("select public.plus_paid('r3', $1, '5', 'month', 100)", [asd.id]);
  assert.deepEqual(await honors(), ["plus-3"]);
  await db.server("select public.plus_paid('r4', $1, '5', 'year', 750)", [asd.id]);
  assert.deepEqual(await honors(), ["plus-12"]);
  await db.server("select public.plus_refunded('r4')");
  assert.deepEqual(await honors(), ["plus-3"]);
  const code = (await db.server("select public.plus_make_codes(1, 90, 1) as c"))[0].c;
  await asd.sql("select public.plus_redeem($1)", [code]);
  assert.deepEqual(await honors(), ["plus-6"]);
  await db.root("update public.plus set until = now() - interval '2 days', renews = false");
  assert.deepEqual(await honors(), []);
});

test("only the server gives special badges", async db => {
  const asd = await db.user("Ночной Кай");
  const kai = await db.user("kai");
  await denied(asd.sql("insert into public.honors (id, honor) values ($1, 'owner')", [asd.id]));
  await denied(asd.sql("select public.honor_give('kai', 'owner', true)"));
  await denied(asd.sql("select * from public.honors"));
  assert.equal((await db.server("select public.honor_give('ночной кай', 'tester', true) as n"))[0].n, "Ночной Кай");
  assert.equal((await db.server("select public.honor_give('ночной кай', 'tester', true) as n"))[0].n, "Ночной Кай");
  assert.equal((await db.server("select public.honor_give('nobody', 'tester', true) as n"))[0].n, null);
  await refused(db.server("select public.honor_give('kai', 'king', true)"));
  assert.deepEqual((await card(kai, asd.id)).honors, ["tester", "first"]);
  assert.equal((await db.server("select public.honor_give('Ночной Кай', 'tester', false) as n"))[0].n, "Ночной Кай");
  assert.deepEqual((await card(kai, asd.id)).honors, ["first"]);
});

test("cards need an account and come at most a hundred at a time", async db => {
  const asd = await db.user("asd");
  await denied(db.anon("select * from public.people_of($1)", [[asd.id]]));
  await denied(db.anon("select public.plus_level($1)", [asd.id]));
  const ids = [asd.id];
  for (let i = 0; i < 101; i++) ids.unshift(crypto.randomUUID());
  assert.equal((await asd.sql("select * from public.people_of($1)", [ids])).length, 0);
  assert.equal((await asd.sql("select * from public.people_of($1)", [ids.slice(2)])).length, 1);
});

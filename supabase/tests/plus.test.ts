import assert from "node:assert/strict";
import { base, type Row } from "./base.ts";

type Base = Awaited<ReturnType<typeof base>>;
type User = Awaited<ReturnType<Base["user"]>>;

const DAY = 86_400_000;
const test = (name: string, body: (db: Base) => Promise<void>) =>
  Deno.test(name, async () => {
    const db = await base("setup.sql", "plus.sql");
    try {
      await body(db);
    } finally {
      await db.close();
    }
  });

const fails = (job: Promise<unknown>, text: string | RegExp) => assert.rejects(job, (e: Error) => typeof text === "string" ? e.message === text : text.test(e.message));
const denied = (job: Promise<unknown>) => fails(job, /permission denied|row-level security/);
const daysLeft = (until: unknown) => Math.round((new Date(until as string).getTime() - Date.now()) / DAY);
const state = async (u: User) => (await u.sql("select public.plus_state() as s"))[0].s as Row;
const give = (db: Base, u: User, days: number) => db.root("insert into public.plus (id, until, source) values ($1, now() + make_interval(days => $2), 'code') on conflict (id) do update set until = excluded.until, renews = false", [u.id, days]);
const code = async (db: Base, days: number, uses = 1) => (await db.server("select public.plus_make_codes(1, $1, $2) as c", [days, uses]))[0].c as string;

test("a new account has no Plus and can start one free trial", async db => {
  const asd = await db.user("asd");
  assert.deepEqual(await state(asd), { active: false, until: null, source: null, renews: false, tried: false });
  await asd.sql("select public.plus_try()");
  const now = await state(asd);
  assert.equal(now.active, true);
  assert.equal(now.source, "trial");
  assert.equal(now.tried, true);
  assert.equal(daysLeft(now.until), 14);
  await fails(asd.sql("select public.plus_try()"), "tried");
});

test("the trial does not start again after it ended", async db => {
  const asd = await db.user("asd");
  await asd.sql("select public.plus_try()");
  await db.root("update public.plus set until = now() - interval '1 minute'");
  assert.equal((await state(asd)).active, false);
  await fails(asd.sql("select public.plus_try()"), "tried");
});

test("the trial is not wasted while Plus is active", async db => {
  const asd = await db.user("asd");
  await give(db, asd, 5);
  await fails(asd.sql("select public.plus_try()"), "active");
  assert.equal((await state(asd)).tried, false);
});

test("strangers and the public key can not touch subscriptions", async db => {
  const asd = await db.user("asd");
  const other = await db.user("other");
  await give(db, asd, 30);
  assert.equal((await asd.sql("select * from public.plus")).length, 1);
  assert.equal((await other.sql("select * from public.plus")).length, 0);
  await denied(other.sql("insert into public.plus (id, until, source) values ($1, now() + interval '1 year', 'code')", [other.id]));
  await denied(asd.sql("update public.plus set until = now() + interval '9 years'"));
  await denied(asd.sql("delete from public.plus"));
  for (const call of ["plus_state()", "plus_try()", "plus_redeem('AAAA')", "has_plus()", "looks_of('{}')", "cloud_save(null, '', '')"]) await denied(db.anon(`select public.${call}`));
  await denied(db.anon("select * from public.plus"));
});

test("only the server can make codes and record payments", async db => {
  const asd = await db.user("asd");
  await denied(asd.sql("select public.plus_make_codes(1, 30)"));
  await denied(asd.sql("select public.plus_paid('c', $1, '1', 'year', 1)", [asd.id]));
  await denied(asd.sql("select public.plus_refunded('c')"));
  await denied(asd.sql("select public.plus_add($1, interval '1 year', 'code', null)", [asd.id]));
  await denied(asd.sql("select public.plus_report()"));
  await denied(asd.sql("select public.plus_holds($1)", [asd.id]));
  for (const table of ["plus_codes", "plus_code_uses", "plus_payments"]) await denied(asd.sql(`select * from public.${table}`));
});

test("a code gives its days once, however it is typed", async db => {
  const asd = await db.user("asd");
  const other = await db.user("other");
  const made = await code(db, 30);
  assert.match(made, /^[A-HJ-NP-Z2-9]{12}$/);
  await asd.sql("select public.plus_redeem($1)", [` ${made.slice(0, 4).toLowerCase()}-${made.slice(4, 8)}-${made.slice(8)} `]);
  const now = await state(asd);
  assert.equal(now.source, "code");
  assert.equal(daysLeft(now.until), 30);
  await fails(asd.sql("select public.plus_redeem($1)", [made]), "again");
  await fails(other.sql("select public.plus_redeem($1)", [made]), "spent");
  await fails(other.sql("select public.plus_redeem('NOSUCHCODE22')"), "unknown");
  await fails(other.sql("select public.plus_redeem(null)"), "unknown");
  assert.equal((await state(other)).active, false);
});

test("a shared code works for as many people as allowed", async db => {
  const made = await code(db, 7, 2);
  const [a, b, c] = [await db.user("aaa"), await db.user("bbb"), await db.user("ccc")];
  await a.sql("select public.plus_redeem($1)", [made]);
  await b.sql("select public.plus_redeem($1)", [made]);
  await fails(c.sql("select public.plus_redeem($1)", [made]), "spent");
});

test("a code past its date is refused", async db => {
  const asd = await db.user("asd");
  const made = await code(db, 7);
  await db.root("update public.plus_codes set ends_at = now() - interval '1 second'");
  await fails(asd.sql("select public.plus_redeem($1)", [made]), "spent");
});

test("new days are added after the days that are left", async db => {
  const asd = await db.user("asd");
  await give(db, asd, 10);
  await asd.sql("select public.plus_redeem($1)", [await code(db, 30)]);
  assert.equal(daysLeft((await state(asd)).until), 40);
  await give(db, asd, -10);
  await asd.sql("select public.plus_redeem($1)", [await code(db, 30)]);
  assert.equal(daysLeft((await state(asd)).until), 30);
});

test("codes come in batches and never repeat", async db => {
  const made = (await db.server("select public.plus_make_codes(50, 30, 1, 'розыгрыш') as c")).map(r => r.c);
  assert.equal(new Set(made).size, 50);
  assert.equal((await db.root("select count(*)::int as n from public.plus_codes where note = 'розыгрыш'"))[0].n, 50);
});

test("a payment counts once and a month keeps renewing", async db => {
  const asd = await db.user("asd");
  const pay = (charge: string, plan: string, stars: number) => db.server("select public.plus_paid($1, $2, '777', $3, $4) as until", [charge, asd.id, plan, stars]);
  await pay("one", "month", 100);
  await pay("one", "month", 100);
  let now = await state(asd);
  assert.equal(daysLeft(now.until), 30);
  assert.equal(now.renews, true);
  assert.equal(now.source, "stars");
  await pay("two", "month", 100);
  assert.equal(daysLeft((await state(asd)).until), 60);
  await asd.sql("select public.plus_redeem($1)", [await code(db, 10)]);
  now = await state(asd);
  assert.equal(now.renews, true);
  assert.equal(daysLeft(now.until), 70);
});

test("a year is paid once and does not renew", async db => {
  const asd = await db.user("asd");
  await db.server("select public.plus_paid('y', $1, '777', 'year', 750)", [asd.id]);
  const now = await state(asd);
  assert.equal(daysLeft(now.until), 365);
  assert.equal(now.renews, false);
});

test("a renewing month has a spare day for a late payment", async db => {
  const asd = await db.user("asd");
  await db.server("select public.plus_paid('m', $1, '777', 'month', 100)", [asd.id]);
  await db.root("update public.plus set until = now() - interval '20 hours'");
  assert.equal((await state(asd)).active, true);
  await db.root("update public.plus set until = now() - interval '25 hours'");
  assert.equal((await state(asd)).active, false);
});

test("a refund takes its days back once", async db => {
  const asd = await db.user("asd");
  await give(db, asd, 10);
  await db.server("select public.plus_paid('r', $1, '777', 'month', 100)", [asd.id]);
  await db.server("select public.plus_refunded('r')");
  await db.server("select public.plus_refunded('r')");
  await db.server("select public.plus_refunded('nothing')");
  const now = await state(asd);
  assert.equal(daysLeft(now.until), 10);
  assert.equal(now.renews, false);
});

test("a payment for a deleted account is reported back to the server", async db => {
  const gone = crypto.randomUUID();
  assert.equal((await db.server("select public.plus_paid('g', $1, '777', 'month', 100) as until", [gone]))[0].until, null);
  assert.equal((await db.root("select count(*)::int as n from public.plus_payments where charge = 'g' and id is null"))[0].n, 1);
});

test("the owner sees how many people pay", async db => {
  const [a, b, c] = [await db.user("aaa"), await db.user("bbb"), await db.user("ccc")];
  await a.sql("select public.plus_try()");
  await db.server("select public.plus_paid('1', $1, '1', 'month', 100)", [b.id]);
  await db.server("select public.plus_paid('2', $1, '2', 'year', 750)", [c.id]);
  await db.server("select public.plus_refunded('2')");
  assert.deepEqual((await db.server("select public.plus_report() as r"))[0].r, { active: 2, trials: 1, paying: 1, gifts: 0, stars_month: 100, stars_all: 100 });
});

test("profile looks need Plus and are shown only while it lasts", async db => {
  const [asd, friend] = [await db.user("asd"), await db.user("friend")];
  const save = (u: User, id: string, look: unknown) => u.sql("insert into public.looks (id, look) values ($1, $2) on conflict (id) do update set look = excluded.look, updated_at = now()", [id, look]);
  await denied(save(asd, asd.id, { frame: "chrome" }));
  await give(db, asd, 5);
  await save(asd, asd.id, { frame: "chrome" });
  await save(asd, asd.id, { frame: "aurora" });
  await denied(save(asd, friend.id, { frame: "chrome" }));
  await fails(save(asd, asd.id, { frame: "x".repeat(700) }), /check constraint/);
  await fails(save(asd, asd.id, [1]), /check constraint/);
  assert.equal((await friend.sql("select * from public.looks")).length, 0);
  const seen = () => friend.sql("select * from public.looks_of($1)", [[asd.id, friend.id]]);
  assert.deepEqual(await seen(), [{ id: asd.id, look: { frame: "aurora" } }]);
  await db.root("update public.plus set until = now()");
  assert.deepEqual(await seen(), []);
  await denied(save(asd, asd.id, { frame: "chrome" }));
});

test("someone with Plus and no look yet still gets the badge", async db => {
  const [asd, friend] = [await db.user("asd"), await db.user("friend")];
  await give(db, asd, 5);
  assert.deepEqual(await friend.sql("select * from public.looks_of($1)", [[asd.id]]), [{ id: asd.id, look: {} }]);
});

test("the cloud keeps the library private", async db => {
  const [asd, other] = [await db.user("asd"), await db.user("other")];
  const save = (u: User, from: unknown, data: string) => u.sql("select public.cloud_save($1, 'ПК', $2) as n", [from, data]);
  await give(db, asd, 5);
  const first = (await save(asd, null, "a"))[0].n;
  assert.deepEqual((await asd.sql("select n, device, data from public.clouds")), [{ n: first, device: "ПК", data: "a" }]);
  assert.equal((await other.sql("select * from public.clouds")).length, 0);
  await denied(db.anon("select * from public.clouds"));
  await denied(asd.sql("insert into public.clouds (id, data) values ($1, 'x')", [asd.id]));
  await denied(asd.sql("update public.clouds set data = 'x'"));
  await fails(save(asd, first, "x".repeat(3_000_001)), /check constraint/);
});

test("without Plus the account keeps one latest copy up to a megabyte", async db => {
  const asd = await db.user("asd");
  const save = async (from: unknown, data: string) => (await asd.sql("select public.cloud_save($1, '', $2) as n", [from, data]))[0].n;
  let last = await save(null, "day 0");
  for (let i = 1; i < 4; i++) {
    await db.root("update public.clouds set made_at = made_at - interval '1 day'");
    last = await save(last, `day ${i}`);
  }
  assert.deepEqual((await asd.sql("select data from public.clouds")).map(r => r.data), ["day 3"]);
  await fails(save(last, "x".repeat(1_000_001)), "big");
  last = await save(last, "x".repeat(1_000_000));
  await give(db, asd, 5);
  await save(last, "x".repeat(1_000_001));
  assert.equal((await asd.sql("select * from public.clouds")).length, 1);
});

test("copies made with Plus stay after it ends", async db => {
  const asd = await db.user("asd");
  const save = async (from: unknown, data: string) => (await asd.sql("select public.cloud_save($1, '', $2) as n", [from, data]))[0].n;
  await give(db, asd, 5);
  let last: unknown = null;
  for (let i = 0; i < 12; i++) {
    last = await save(last, `plus ${i}`);
    await db.root("update public.clouds set made_at = made_at - interval '1 day'");
  }
  last = await save(last, "plus today");
  await db.root("update public.plus set until = now()");
  last = await save(last, "free");
  last = await save(last, "free again");
  const kept = (await asd.sql("select data from public.clouds order by n desc")).map(r => r.data);
  assert.equal(kept.length, 10);
  assert.deepEqual(kept.slice(0, 4), ["free again", "plus today", "plus 11", "plus 10"]);
});

test("a copy made from an old version does not overwrite a newer one", async db => {
  const asd = await db.user("asd");
  await give(db, asd, 5);
  const save = async (from: unknown, data: string) => (await asd.sql("select public.cloud_save($1, '', $2) as n", [from, data]))[0].n;
  const first = await save(null, "a");
  const second = await save(first, "b");
  await fails(save(first, "c"), "moved");
  await fails(save(null, "c"), "moved");
  await save(second, "c");
  assert.deepEqual((await asd.sql("select data from public.clouds")).map(r => r.data), ["c"]);
});

test("the cloud keeps one copy a day for ten days", async db => {
  const asd = await db.user("asd");
  await give(db, asd, 5);
  let last: unknown = null;
  for (let i = 0; i < 13; i++) {
    last = (await asd.sql("select public.cloud_save($1, '', $2) as n", [last, `day ${i}`]))[0].n;
    await db.root("update public.clouds set made_at = made_at - interval '1 day'");
  }
  last = (await asd.sql("select public.cloud_save($1, '', 'today') as n", [last]))[0].n;
  await asd.sql("select public.cloud_save($1, '', 'today again')", [last]);
  const kept = (await asd.sql("select data from public.clouds order by n desc")).map(r => r.data);
  assert.equal(kept.length, 10);
  assert.deepEqual(kept.slice(0, 3), ["today again", "day 12", "day 11"]);
});

test("the library can still be taken home after Plus ends", async db => {
  const asd = await db.user("asd");
  await give(db, asd, 5);
  const n = (await asd.sql("select public.cloud_save(null, '', 'mine') as n"))[0].n;
  await db.root("update public.plus set until = now()");
  assert.equal((await asd.sql("select data from public.clouds"))[0].data, "mine");
  await asd.sql("select public.cloud_save($1, '', 'more')", [n]);
  await asd.sql("delete from public.clouds");
  assert.equal((await asd.sql("select * from public.clouds")).length, 0);
});

test("animated avatars go only to the own folder and only with Plus", async db => {
  const [asd, other] = [await db.user("asd"), await db.user("other")];
  const put = (u: User, folder: string) => u.sql("insert into storage.objects (bucket_id, name) values ('avatars-plus', $1)", [`${folder}/avatar.gif`]);
  await denied(put(asd, asd.id));
  await give(db, asd, 5);
  await put(asd, asd.id);
  await denied(put(asd, other.id));
  assert.equal((await other.sql("select * from storage.objects")).length, 0);
  const bucket = (await db.root("select public, file_size_limit::int as size, allowed_mime_types as types from storage.buckets where id = 'avatars-plus'"))[0];
  assert.deepEqual(bucket, { public: true, size: 2097152, types: ["image/gif", "image/webp"] });
});

test("everything of an account is gone when the account is deleted", async db => {
  const asd = await db.user("asd");
  await give(db, asd, 5);
  await asd.sql("insert into public.looks (id, look) values ($1, '{}')", [asd.id]);
  await asd.sql("select public.cloud_save(null, '', 'mine')");
  await db.server("select public.plus_paid('p', $1, '7', 'month', 100)", [asd.id]);
  await db.root("delete from auth.users");
  for (const table of ["plus", "looks", "clouds"]) assert.equal((await db.root(`select * from public.${table}`)).length, 0);
  assert.equal((await db.root("select id from public.plus_payments"))[0].id, null);
});

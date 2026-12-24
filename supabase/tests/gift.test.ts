import assert from "node:assert/strict";
import { base, type Row } from "./base.ts";

type Base = Awaited<ReturnType<typeof base>>;
type User = Awaited<ReturnType<Base["user"]>>;

const DAY = 86_400_000;
const test = (name: string, body: (db: Base) => Promise<void>) =>
  Deno.test(name, async () => {
    const db = await base("setup.sql", "plus.sql", "profile.sql", "friends.sql", "gift.sql");
    try {
      await body(db);
    } finally {
      await db.close();
    }
  });

const denied = (job: Promise<unknown>) => assert.rejects(job, /permission denied|row-level security/);
const daysLeft = (until: unknown) => Math.round((new Date(until as string).getTime() - Date.now()) / DAY);
const state = async (u: User) => (await u.sql("select public.plus_state() as s"))[0].s as Row;
const gifts = async (u: User) => (await u.sql("select public.plus_gifts() as g"))[0].g as { got: Row[]; given: Row[] };
const friends = (db: Base, a: User, b: User) => db.root("insert into public.friendships (user_id, friend_id) values (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid))", [a.id, b.id]);
const gift = async (db: Base, from: User, to: { id: string }, receipt: string, kind = "month", price = 100) =>
  (await db.server("select public.plus_gifted($1, $2, $3, '500', $4, $5) as g", [receipt, from.id, to.id, kind, price]))[0].g as Row | null;

test("a gift gives Plus to the friend and not to the one who paid", async db => {
  const [luna, mira] = [await db.user("luna"), await db.user("mira")];
  const made = await gift(db, luna, mira, "g1") as Row;
  assert.equal(made.name, "mira");
  assert.equal(daysLeft(made.until), 30);
  assert.equal((await state(mira)).active, true);
  assert.equal(daysLeft((await state(mira)).until), 30);
  assert.equal((await state(mira)).renews, false);
  assert.equal((await state(luna)).active, false);
  await gift(db, luna, mira, "g2", "year", 750);
  assert.equal(daysLeft((await state(mira)).until), 395);
});

test("the same payment is counted once", async db => {
  const [luna, mira] = [await db.user("luna"), await db.user("mira")];
  await gift(db, luna, mira, "g1");
  const again = await gift(db, luna, mira, "g1") as Row;
  assert.equal(daysLeft(again.until), 30);
  assert.equal(again.name, "mira");
  assert.equal((await db.root("select * from public.plus_payments")).length, 1);
});

test("the friend sees who gave it until the card is closed, the giver sees that it arrived", async db => {
  const [luna, mira, kai] = [await db.user("luna"), await db.user("mira"), await db.user("kai")];
  await gift(db, luna, mira, "g1");
  const { got, given } = await gifts(mira);
  assert.deepEqual([got.length, given.length], [1, 0]);
  assert.equal(got[0].name, "luna");
  assert.equal(got[0].from, luna.id);
  assert.equal(got[0].days, 30);
  assert.equal(String(got[0].id).includes("g1"), false);
  const mine = await gifts(luna);
  assert.deepEqual([mine.got.length, mine.given.length], [0, 1]);
  assert.equal(mine.given[0].to, mira.id);
  assert.equal(mine.given[0].name, "mira");
  assert.deepEqual(await gifts(kai), { got: [], given: [] });
  const seen = (who: User, ids: unknown[]) => who.sql("select public.plus_gift_seen($1)", [ids]);
  await seen(kai, [got[0].id]);
  assert.equal((await gifts(mira)).got.length, 1);
  await gift(db, luna, mira, "g2");
  await seen(mira, [got[0].id]);
  const left = (await gifts(mira)).got;
  assert.equal(left.length, 1);
  assert.notEqual(left[0].id, got[0].id);
  await seen(mira, left.map(g => g.id));
  assert.equal((await gifts(mira)).got.length, 0);
  assert.equal((await gifts(luna)).given.length, 2);
});

test("a gift does not switch off or on the friend's own renewal", async db => {
  const [luna, mira] = [await db.user("luna"), await db.user("mira")];
  await db.server("select public.plus_paid('own', $1, '7', 'month', 100)", [mira.id]);
  await gift(db, luna, mira, "g1");
  assert.equal((await state(mira)).renews, true);
  assert.equal(daysLeft((await state(mira)).until), 60);
  await db.server("select public.plus_refunded('g1')");
  assert.equal((await state(mira)).renews, true);
  assert.equal(daysLeft((await state(mira)).until), 30);
  assert.equal((await gifts(mira)).got.length, 0);
  assert.equal((await gifts(luna)).given.length, 0);
  await db.server("select public.plus_refunded('own')");
  assert.equal((await state(mira)).renews, false);
});

test("a gift to a deleted account is not taken", async db => {
  const luna = await db.user("luna");
  assert.equal(await gift(db, luna, { id: crypto.randomUUID() }, "g1"), null);
  assert.equal((await db.root("select id from public.plus_payments"))[0].id, null);
});

test("only a friend can be given Plus", async db => {
  const [luna, mira, kai] = [await db.user("luna"), await db.user("mira"), await db.user("kai")];
  await friends(db, luna, mira);
  const to = async (from: User, who: { id: string }) => (await db.server("select public.plus_gift_to($1, $2) as n", [from.id, who.id]))[0].n;
  assert.equal(await to(luna, mira), "mira");
  assert.equal(await to(mira, luna), "luna");
  assert.equal(await to(luna, kai), null);
  assert.equal(await to(luna, luna), null);
  assert.equal(await to(luna, { id: crypto.randomUUID() }), null);
});

test("nobody can make a gift without paying", async db => {
  const [luna, mira] = [await db.user("luna"), await db.user("mira")];
  await friends(db, luna, mira);
  await denied(luna.sql("select public.plus_gifted('x', $1, $2, '1', 'year', 1)", [mira.id, luna.id]));
  await denied(luna.sql("select public.plus_gift_to($1, $2)", [luna.id, mira.id]));
  for (const call of ["plus_gifts()", "plus_gift_seen('{}')"]) await denied(db.anon(`select public.${call}`));
  await denied(luna.sql("select giver from public.plus_payments"));
});

test("the owner's report counts gifts apart from subscriptions", async db => {
  const [luna, mira, kai] = [await db.user("luna"), await db.user("mira"), await db.user("kai")];
  await gift(db, luna, mira, "g1");
  await db.server("select public.plus_paid('own', $1, '7', 'year', 750)", [kai.id]);
  const report = (await db.server("select public.plus_report() as r"))[0].r as Row;
  assert.equal(report.paying, 1);
  assert.equal(report.gifts, 1);
  assert.equal(report.active, 2);
  assert.equal(report.stars_all, 850);
});

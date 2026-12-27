import assert from "node:assert/strict";
import { base, closed, type Row } from "./base.ts";

type Base = Awaited<ReturnType<typeof base>>;
type User = Awaited<ReturnType<Base["user"]>>;

const test = (name: string, body: (db: Base) => Promise<void>) => {
  for (const [kind, make] of Object.entries({ base, closed })) {
    Deno.test(`${name} (${kind})`, async () => {
      const db = await make("setup.sql", "shared_lists.sql");
      try {
        await body(db);
      } finally {
        await db.close();
      }
    });
  }
};

const denied = (job: Promise<unknown>) => assert.rejects(job, /permission denied|row-level security/);
const songs = (n: number, more: Row = {}) => Array.from({ length: n }, (_, i) => ({ title: `Песня ${i + 1}`, artist: "Mira", art: `https://art.test/${i % 6}.jpg`, ...more }));
const save = async (u: User, place: string, title: string, list: unknown = songs(5)) => (await u.sql("select public.shared_save($1, $2, $3::jsonb) as id", [place, title, JSON.stringify(list)]))[0].id as string;
const top = (u: User, most = 20) => u.sql("select * from public.shared_top($1)", [most]);
const play = (u: User, id: string) => u.sql("select public.shared_played($1)", [id]);
const open = async (u: User, id: string) => (await u.sql("select * from public.shared_open($1)", [id]))[0];

test("a shared playlist is seen by others with its author, size and four different covers", async db => {
  const [luna, mira] = [await db.user("luna"), await db.user("mira")];
  const id = await save(luna, "my_1", "Ночная дорога", songs(9));
  assert.deepEqual(await top(mira), [{ id, name: "Ночная дорога", author: "luna", size: 9, plays: 0, arts: [0, 1, 2, 3].map(n => `https://art.test/${n}.jpg`) }]);
  const page = await open(mira, id);
  assert.equal(page.author, "luna");
  assert.equal((page.songs as Row[]).length, 9);
});

test("one listener counts once a day, the author does not count, and the most played goes first", async db => {
  const [luna, mira, noa] = [await db.user("luna"), await db.user("mira"), await db.user("noa")];
  const first = await save(luna, "my_1", "Первый");
  const second = await save(mira, "my_1", "Второй");
  await play(luna, first);
  await play(mira, first);
  await play(mira, first);
  await play(noa, first);
  await play(noa, second);
  assert.deepEqual((await top(noa)).map(l => [l.name, l.plays]), [["Первый", 2], ["Второй", 1]]);
  await db.root("update public.shared_plays set day = day - 1");
  await play(noa, second);
  await play(noa, second);
  assert.equal((await open(noa, second)).plays, 2);
  assert.equal((await top(noa, 1)).length, 1);
});

test("saving again keeps the address and the plays, removing takes the list away from everybody", async db => {
  const [luna, mira] = [await db.user("luna"), await db.user("mira")];
  const id = await save(luna, "my_1", "Старое имя");
  await play(mira, id);
  assert.equal(await save(luna, "my_1", "Новое имя", songs(4)), id);
  assert.deepEqual((await top(mira)).map(l => [l.name, l.size, l.plays]), [["Новое имя", 4, 1]]);
  assert.deepEqual(await luna.sql("select * from public.shared_mine()"), [{ local: "my_1", plays: 1 }]);
  await mira.sql("select public.shared_drop('my_1')");
  assert.equal((await top(mira)).length, 1);
  await luna.sql("select public.shared_drop('my_1')");
  assert.equal((await top(mira)).length, 0);
  assert.equal(await open(mira, id), undefined);
});

test("a hidden list is gone for everybody except its author", async db => {
  const [luna, mira] = [await db.user("luna"), await db.user("mira")];
  const id = await save(luna, "my_1", "Спрятан");
  await db.root("update public.shared_lists set hidden = true");
  assert.equal((await top(mira)).length, 0);
  assert.equal(await open(mira, id), undefined);
  assert.equal((await open(luna, id)).name, "Спрятан");
  await play(mira, id);
  assert.equal((await open(luna, id)).plays, 0);
});

test("wrong lists are refused", async db => {
  const luna = await db.user("luna");
  await assert.rejects(save(luna, "my_1", "Мало", songs(2)), /songs/);
  await assert.rejects(save(luna, "my_1", "Много", songs(201)), /songs/);
  await assert.rejects(save(luna, "my_1", "Не список", { title: "x" }), /songs/);
  await assert.rejects(save(luna, "my_1", "Без названий", songs(3, { title: "" })), /songs/);
  await assert.rejects(save(luna, "my_1", "Тяжелые", songs(3, { album: "x".repeat(1700) })), /songs/);
  await assert.rejects(save(luna, "my 1", "Место"), /shared_lists/);
  await assert.rejects(save(luna, "my_1", "   "), /shared_lists/);
  for (let n = 0; n < 20; n++) await save(luna, `my_${n}`, `Список ${n}`, songs(3));
  await assert.rejects(save(luna, "my_20", "Лишний"), /many/);
  await save(luna, "my_3", "Можно обновить");
});

test("tables are closed and guests see nothing", async db => {
  const luna = await db.user("luna");
  await save(luna, "my_1", "Один");
  await denied(luna.sql("select * from public.shared_lists"));
  await denied(luna.sql("update public.shared_lists set plays = 1000"));
  await denied(luna.sql("insert into public.shared_plays (list, listener) select gen_random_uuid(), gen_random_uuid()"));
  await denied(luna.sql("select * from public.shared_plays"));
  for (const call of ["shared_top(5)", "shared_mine()", "shared_open(gen_random_uuid())", "shared_played(gen_random_uuid())", "shared_drop('x')", "shared_save('x', 'x', '[]')"]) await denied(db.anon(`select public.${call}`));
});

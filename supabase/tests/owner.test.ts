import assert from "node:assert/strict";
import { base, closed } from "./base.ts";

type Base = Awaited<ReturnType<typeof base>>;

const test = (name: string, body: (db: Base) => Promise<void>) =>
  Deno.test(name, async () => {
    const db = await base("setup.sql", "plus.sql");
    try {
      await body(db);
    } finally {
      await db.close();
    }
  });

const denied = (job: Promise<unknown>) => assert.rejects(job, /permission denied/);
const door = async (db: Base) => String((await db.root("select public.plus_door() as key"))[0].key);
const enter = async (db: Base, key: string | null, who: string) => (await db.server("select public.plus_enter($1, $2) as inside", [key, who]))[0].inside;
const owners = async (db: Base) => (await db.server("select person from public.plus_owner")).map(r => r.person);

test("the owner's door opens once and only with its key", async db => {
  assert.equal(await enter(db, null, "700"), false);
  const key = await door(db);
  assert.match(key, /^[0-9a-f]{32}$/);
  assert.equal(await enter(db, "0".repeat(32), "700"), false);
  assert.equal(await enter(db, null, "700"), false);
  assert.deepEqual(await owners(db), [null]);
  assert.equal(await enter(db, key, "700"), true);
  assert.equal(await enter(db, key, "800"), false);
  assert.deepEqual(await owners(db), ["700"]);
});

test("a new door does not throw the owner out until somebody comes in", async db => {
  await enter(db, await door(db), "700");
  const next = await door(db);
  assert.deepEqual(await owners(db), ["700"]);
  assert.equal(await enter(db, next, "800"), true);
  assert.deepEqual(await owners(db), ["800"]);
});

test("only the server knows the owner and only the project makes doors", async db => {
  const asd = await db.user("asd");
  for (const ask of [db.anon, asd.sql]) {
    await denied(ask("select * from public.plus_owner"));
    await denied(ask("select public.plus_enter('x', '1')"));
    await denied(ask("select public.plus_door()"));
  }
  await denied(db.server("select public.plus_door()"));
});

Deno.test("the bot may read every column it asks for in a project where tables start closed", async () => {
  const code = Deno.readTextFileSync(new URL("../functions/plus/index.ts", import.meta.url));
  const asked = [...code.matchAll(/database\(["`](\w+)\?([^"`]+)/g)].flatMap(([, table, query]) =>
    query.split("&").map(part => part.split("=")).flatMap(([name, value]) => name === "select" ? value.split(",") : [name]).map(column => [table, column]));
  assert.ok(asked.length >= 5);
  const db = await closed("setup.sql", "plus.sql");
  try {
    const shut = [];
    for (const [table, column] of asked) {
      const [{ may }] = await db.root("select has_column_privilege('service_role', 'public.' || $1, $2, 'select') as may", [table, column]);
      if (!may) shut.push(`${table}.${column}`);
    }
    assert.deepEqual(shut, []);
  } finally {
    await db.close();
  }
});

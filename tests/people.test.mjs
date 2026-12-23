import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../app/js/people.js", import.meta.url), "utf8");
const crowd = [...Array(12)].map((_, i) => ({ id: `n${i}`, nickname: `xasd${i}`, avatar_url: null })).concat({ id: "start", nickname: "asdik", avatar_url: null }, { id: "full", nickname: "ASD", avatar_url: "https://x/y.jpg" }, { id: "odd", nickname: "a_b", avatar_url: null });

const world = async () => {
  const asked = [];
  const table = () => {
    let rows = crowd;
    const it = {
      select: () => it,
      eq: () => it,
      single: async () => ({ data: { nickname: "me", avatar_url: null }, error: null }),
      ilike(_, pattern) {
        asked.push(pattern);
        const like = new RegExp("^" + pattern.replace(/\\([%_\\])|%/g, (all, c) => c || ".*") + "$", "i");
        rows = rows.filter(p => like.test(p.nickname));
        return it;
      },
      neq: () => it,
      limit: async n => ({ data: rows.slice(0, n), error: null })
    };
    return it;
  };
  const client = { from: table, rpc: async () => ({ data: [{ id: "me", nickname: "me" }], error: null }), storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "https://x/files/x" } }) }) } };
  const Crystal = { events: { on() {}, emit() {} }, lib: {}, looks: { clean: () => null }, plus: { active: () => false } };
  vm.runInContext(code, vm.createContext({ Crystal, console, TextEncoder, Date }));
  const { people } = Crystal;
  people.settle(await people.enter(client, { id: "me", email: "a@b.c" }));
  return { people, asked };
};

test("the full nick comes first, then the ones that start with it, then the rest", async () => {
  const { people } = await world();
  const got = await people.find(" asd ");
  assert.equal(got[0].id, "full");
  assert.equal(got[0].avatar, "https://x/y.jpg");
  assert.equal(got[1].id, "start");
  assert.equal(got.length, 8);
  assert.equal(new Set(got.map(p => p.id)).size, 8);
});

test("one letter asks nobody and signs of a pattern are plain letters", async () => {
  const { people, asked } = await world();
  assert.deepEqual([...await people.find("a")], []);
  assert.equal(asked.length, 0);
  assert.deepEqual([...await people.find("a_")].map(p => p.id), ["odd"]);
  assert.ok(asked.every(p => p.includes("\\_")));
});

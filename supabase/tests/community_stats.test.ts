import assert from "node:assert/strict";
import { closed } from "./base.ts";
Deno.test("aggregate presence counts accounts once, expires sessions, protects private rows", async () => {
  const db = await closed("setup.sql", "community_stats.sql");
  try {
    const a=await db.user("Alice"), b=await db.user("Bob"), c=await db.user("Carol");
    await db.root("update auth.users set created_at='2026-01-01 10:34:57+00' where id=$1",[a.id]);
    await db.root("update auth.users set created_at='2026-01-02 12:34:57+00' where id=$1",[b.id]);
    await db.root("update auth.users set created_at='2026-01-03 14:34:57+00' where id=$1",[c.id]);
    const stats=async()=> (await db.anon("select public.community_stats() as data"))[0].data as Record<string,unknown>;
    const counters=async()=>{const {total,online,listening,offline}=await stats();return {total,online,listening,offline}};
    assert.deepEqual(await counters(),{total:3,online:0,listening:0,offline:3});
    assert.equal(new Date(String((await stats()).last_registration)).toISOString(),"2026-01-03T14:34:00.000Z");
    const s1=crypto.randomUUID(),s2=crypto.randomUUID(),s3=crypto.randomUUID();
    await assert.rejects(()=>db.anon("select public.community_heartbeat($1,true,true)",[s1]));
    await assert.rejects(()=>a.sql("select * from public.community_presence"));
    await assert.rejects(()=>db.anon("select * from public.community_presence"));
    await a.sql("select public.community_heartbeat($1,true,true)",[s1]);
    await a.sql("select public.community_heartbeat($1,false,true)",[s2]);
    await b.sql("select public.community_heartbeat($1,false,true)",[s3]);
    assert.deepEqual(await counters(),{total:3,online:2,listening:1,offline:1});
    await a.sql("select public.community_heartbeat($1,false,true)",[s1]);
    assert.deepEqual(await counters(),{total:3,online:2,listening:0,offline:1});
    await b.sql("select public.community_heartbeat($1,false,false)",[s2]); // cannot clear another account
    await a.sql("select public.community_heartbeat($1,true,true)",[s1]);
    await a.sql("select public.community_heartbeat($1,false,false)",[s1]);
    assert.deepEqual(await counters(),{total:3,online:2,listening:0,offline:1});
    await db.root("update public.community_presence set seen_at=now()-interval '181 seconds' where user_id=$1",[a.id]);
    assert.deepEqual(await counters(),{total:3,online:1,listening:0,offline:2});
    const publicKeys=Object.keys(await stats()).sort();
    assert.deepEqual(publicKeys,["last_registration","listening","offline","online","total","updated_at"]);
    await b.sql("select public.community_heartbeat($1,true,true)",[s3]);
    assert.deepEqual(await counters(),{total:3,online:1,listening:1,offline:2});
    await b.sql("select public.community_heartbeat($1,false,false)",[s3]);
    assert.deepEqual(await counters(),{total:3,online:0,listening:0,offline:3});
  } finally {await db.close()}
});

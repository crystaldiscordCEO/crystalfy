import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = p => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const core = read("app/js/core.js");
const section = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
const plain = x => JSON.parse(JSON.stringify(x));
function networkWorld({native,fetch}={}) {
  const logged = [];
  const box = vm.createContext({window:{__TAURI__:native ? {core:native}:undefined}, URL, Headers, Response, AbortController, setTimeout, clearTimeout, performance, location:{protocol:"https:"}, fetch,
    state:{},events:{emit(){}},console:{warn:(_,x)=>logged.push(plain(x))}});
  vm.runInContext(section(core,"const PROXY_HOSTS =","const shelf =")+"\nthis.x={netFetch,nativeFetch,within,playbackDiagnostic};",box);
  return {...box.x, logged};
}
test("native response carries Retry-After and code, no auth fields are logged",async()=>{
  const w=networkWorld({native:{invoke:async()=>({status:429,retryAfter:"15",contentType:"application/json",body:"{}",url:"https://api.soundcloud.com/tracks"})}});
  const r=await w.netFetch("https://api.soundcloud.com/tracks");
  assert.equal(r.status,429);assert.equal(r.headers.get("Retry-After"),"15");
  w.playbackDiagnostic("match","yandex",Object.assign(new Error("token secret that must not appear"),{status:429}),performance.now());
  assert.equal(w.logged.at(-1).kind,"rate-limit");
  assert.ok(!JSON.stringify(w.logged).includes("secret"));
});
test("Yandex network failure is not re-routed via the web proxy",async()=>{
  const hits=[];
  const w=networkWorld({fetch:async(url)=>{hits.push(url);throw Error("CORS");}});
  await assert.rejects(w.netFetch("https://api.music.yandex.net/search"),e=>e.kind==="network");
  assert.deepEqual(hits,["https://api.music.yandex.net/search"]);
});
test("the program asks Yandex through its own network door",async()=>{
  const asked=[];
  const w=networkWorld({native:{invoke:async(name,{req})=>{asked.push([name,req.url]);return {status:451,contentType:"application/json",body:"{}",url:req.url};}}});
  assert.equal((await w.netFetch("https://api.music.yandex.net/search?text=a")).status,451);
  assert.deepEqual(asked,[["net_fetch","https://api.music.yandex.net/search?text=a"]]);
  assert.match(read("src-tauri/src/main.rs"),/"api\.music\.yandex\.net"/);
});
test("requests carrying authorization are not re-routed via the web proxy",async()=>{
  const hits=[];
  const w=networkWorld({fetch:async(url)=>{hits.push(url);throw Error("network");}});
  await assert.rejects(w.netFetch("https://api.soundcloud.com/tracks",{headers:{Authorization:"synthetic-test-secret"}}));
  assert.deepEqual(hits,["https://api.soundcloud.com/tracks"]);
});
test("deadline and cancellation settle even if upstream promise never answers",async()=>{
  const w=networkWorld();
  await assert.rejects(w.within(new Promise(()=>{}),10),e=>e.kind==="timeout");
  const ctl=new AbortController();
  const job=w.within(new Promise(()=>{}),1000,undefined,ctl.signal);ctl.abort();
  await assert.rejects(job,e=>e.kind==="cancelled");
});
function matchWorld(upgraders) {
  const box = vm.createContext({ registry:{upgraders}, performance, AbortController, setTimeout:(f,n)=>setTimeout(f,Math.min(n,30)), clearTimeout,setInterval,clearInterval,
    state:{},events:{emit(){}},console:{warn(){}},URL,Headers,Response,window:{},location:{protocol:"https:"} });
  const a=section(core,"const netFault =","const shelf =");
  const b=section(core,"const FALLBACK =","function applyMatch");
  vm.runInContext(a+"\n"+b+"\nthis.x={findFull,worthMatching};",box);
  return box.x;
}
test("a costly stalled provider is bounded and not negatively cached",async()=>{
  const w=matchWorld([{id:"stall",order:1,costly:true,ready:()=>true,find:()=>new Promise(()=>{})}]);
  const result=await w.findFull({id:"test",needsMatch:true},true);
  assert.equal(result.hit,null);assert.deepEqual(plain(result.tried),[]);
});
test("a stalled provider does not prevent an independently available match",async()=>{
  const w=matchWorld([{id:"stall",order:1,find:()=>new Promise(()=>{})},{id:"other",order:2,find:async()=>({ref:"synthetic",provider:"other"})}]);
  const result=await w.findFull({id:"test",needsMatch:true},true);
  assert.equal(result.hit.ref,"synthetic");assert.equal(result.hit.matchedBy,"other");
  assert.deepEqual(plain(result.tried),["other"]);
});
test("switching during a match aborts the active wait and cancels supported lookup",async()=>{
  let abandoned=false;
  const w=matchWorld([{id:"stall",order:1,find:(t,{signal})=>new Promise(()=>{signal.addEventListener("abort",()=>abandoned=true);})}]);
  const ctl=new AbortController();const job=w.findFull({id:"test"},true,ctl.signal);
  await Promise.resolve();ctl.abort();
  assert.equal((await job).hit,null);assert.equal(abandoned,true);
});
test("a signed URL is not persisted as a reusable stream",()=>{
  const box=vm.createContext({URL});
  vm.runInContext(section(core,"const SAVE_FIELDS =","const reuse =")+"\nthis.pack=packTrack;",box);
  const a=box.pack({id:"test",title:"test",src:"https://cdn.example.test/audio?signature=synthetic-secret",matchedBy:"other"});
  assert.equal(a.src,null);assert.equal(a.needsMatch,true);assert.ok(!JSON.stringify(a).includes("synthetic-secret"));
  const b=box.pack({src:"https://example.test/public.wav"});assert.equal(b.src,"https://example.test/public.wav");
});

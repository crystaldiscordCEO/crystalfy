const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
let def,provider;
const sandbox={URL,Set,encodeURIComponent,Crystal:{plugin:d=>def=d},fetch:()=>{throw Error("Unexpected network access")}};
vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,"../app/plugins/yandex.js"),"utf8"),sandbox);
def.start({addSearchProvider:p=>provider=p,ui:{css(){}},onDispose(){}});
const parse=sandbox.Crystal.services.yandexPlayback.parse;
const hosts=["music.yandex.ru","music.yandex.com","music.yandex.kz","music.yandex.by","music.yandex.uz","music.yandex.kg"];
for(const host of hosts)for(let k=1;k<=8;k++)test("canonical direct "+host+" "+k,async()=>{
 const album=100000+k,track=200000+k;
 const formats=[
  "https://"+host+"/album/"+album+"/track/"+track,
  "https://"+host+"/album/"+album+"/track/"+track+"?utm_source=share&from=test",
  "https://"+host+"/album/"+album+"/track/"+track+"/",
  host+"/album/"+album+"/track/"+track,
  "<https://"+host+"/album/"+album+"/track/"+track+">",
  "  https://"+host+"/album/"+album+"/track/"+track+"#ignored   ",
  "https://"+host+"/iframe/#track/"+album+"/"+track,
  "https://"+host+"/iframe#track/"+album+"/"+track
 ];
 const link=parse(formats[k-1]),canonical="https://"+host+"/album/"+album+"/track/"+track;
 assert.equal(link.url,canonical);assert.equal(link.embed,"https://"+host+"/iframe/#track/"+album+"/"+track);
 const list=await provider.search(formats[k-1]);assert.equal(list.length,1);assert.equal(list[0].link,canonical);
 assert.equal(list[0].needsMatch,false);assert.equal(provider.outside(formats[k-1]),canonical);assert.equal(provider.pages(formats[k-1]),0);
});
for(const host of hosts)for(const kind of ["album","track","playlist"])test("official "+kind+" "+host,async()=>{
 const url="https://"+host+(kind==="playlist"?"/users/demo/playlists/123":"/"+kind+"/123");
 const p=parse(url);assert.equal(p.kind,kind);assert.equal(p.url,url);assert.equal(p.embed,null);
 const list=await provider.search(url);assert.equal(list.length,1);assert.equal(list[0].source,"yandex");
});
const invalid=[""," ","abc",null,undefined,123,{}, "https://music.yandex.ru.evil.com/album/1/track/2","https://evil.com/music.yandex.ru/album/1/track/2","http://music.yandex.ru/album/1/track/2","https://user:pass@music.yandex.ru/album/1/track/2","https://music.yandex.ru:444/album/1/track/2","javascript:alert(1)","data:text/html,test","https://music.yandex.ru/album/0/track/2","https://music.yandex.ru/album/-1/track/2","https://music.yandex.ru/album/1/track/2/evil","https://music.yandex.ru/iframe/#wrong/1/2","https://music.yandex.ru/iframe/#track/1/a","https://music.yandex.ru/track/0123","https://music.yandex.ru/album/1/track/1234567890123456","https://music.yandex.ru/search?text=test","https://ya.cc/m/short","https://music.yandex.ru/%61lbum/1/track/2","https://music.yandex.fr/album/1/track/2","https://music.yandex.ru/album/1/track/%32"];
for(const value of invalid)test("reject malformed or non-track "+String(value).slice(0,55),async()=>{assert.equal(parse(value),null);assert.equal((await provider.search(value)).length,0)});
for(const query of ["тестовая песня","a+b & c", "rock #demo", "строка ?/<>","hello 🌙","https://evil.example/x?y=z"])test("safe official search "+query,async()=>{
 const response=await provider.search(query);assert.equal(response.length,0);
 const url=new URL(provider.outside(query));assert.equal(url.origin,"https://music.yandex.ru");assert.equal(url.pathname,"/search");assert.equal(url.searchParams.get("text"),query);
 assert.equal(url.searchParams.get("type"),"tracks");
});
test("no similar-service requests",async()=>assert.equal((await provider.more({})).length,0));

for(const host of hosts)test("share HTML safely "+host,async()=>{
 const url="https://"+host+"/iframe/#track/100/200";
 const text='<iframe frameborder="0" style="border:none" src="'+url+'"></iframe>';
 assert.equal(parse(text).embed,url);assert.equal((await provider.search(text)).length,1);
});
test("share text and closing punctuation",()=>assert.equal(parse("Поделиться треком https://music.yandex.ru/album/1/track/2.").url,"https://music.yandex.ru/album/1/track/2"));
test("ambiguous text rejected",()=>assert.equal(parse("https://music.yandex.ru/track/1 https://music.yandex.ru/track/2"),null));
test("ambiguous iframe attrs rejected",()=>assert.equal(parse('<iframe src="https://music.yandex.ru/iframe/#track/1/2" src="https://music.yandex.ru/iframe/#track/1/3"></iframe>'),null));
test("malicious iframe rejected",()=>assert.equal(parse('<iframe src="https://evil.example/iframe/#track/1/2"></iframe>'),null));
test("iframe srcdoc never treated as official link",()=>assert.equal(parse('<iframe srcdoc="https://music.yandex.ru/iframe/#track/1/2"></iframe>'),null));
test("tracking query stripped",()=>assert.equal(parse('<iframe src="https://music.yandex.ru/album/1/track/2?a=1&amp;b=2"></iframe>').url,"https://music.yandex.ru/album/1/track/2"));
test("modern UUID playlist link is canonicalized without fetching",async()=>{
 const raw="https://music.yandex.ru/playlists/12345678-1234-4321-8123-123456789abc?utm_source=web";
 const p=parse(raw);assert.equal(p.kind,"playlist");assert.equal(p.url,"https://music.yandex.ru/playlists/12345678-1234-4321-8123-123456789abc");assert.equal(p.embed,null);
 assert.equal((await provider.search(raw))[0].link,p.url);
});

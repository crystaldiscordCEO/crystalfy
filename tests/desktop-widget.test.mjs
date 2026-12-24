import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const code=fs.readFileSync(new URL('../app/js/desktop-widget.js',import.meta.url),'utf8');
const settle=()=>new Promise(r=>setImmediate(r));
function world({request=false,fail=false,platform='Windows'}={}){
 const calls=[],viewCalls=[],toasts=[],cls=new Set(),handlers={};
 const elem=()=>({hidden:true,disabled:false,attrs:{},classList:{toggle(){ }},addEventListener(e,fn){this[e]=fn;},setAttribute(k,v){this.attrs[k]=v;}});
 const toggle=elem(),nav=elem(),search={focus(){calls.push('focus');}};
 nav.querySelectorAll=()=>['library','search','profile','home'].map(id=>Object.assign(elem(),{dataset:{widgetView:id}}));
 const crystal={player:{next(){calls.push('next-track');},prev(){calls.push('prev-track');}},state:{view:'home',param:null},lang:{say:s=>s},events:{on(){}},ui:{navigate:async(v,p)=>{viewCalls.push([v,p]);crystal.state.view=v;crystal.state.param=p;},render(){calls.push('render');},drawWave(){},toast(t){toasts.push(t);}}};
 const native={core:{invoke:async(cmd,args)=>{calls.push([cmd,args]);if(cmd==='desktop_widget_request'){let old=request;request=false;return old;}if(fail)throw Error('failed');}},event:{listen:async(name,fn)=>{handlers[name]=fn;}}};
 const document={body:{classList:{toggle:(name,on)=>on?cls.add(name):cls.delete(name)}},getElementById:id=>({desktopWidgetToggle:toggle,desktopWidgetNav:nav,search})[id]};
 vm.runInNewContext(code,{window:{__TAURI__:native,Crystal:crystal},navigator:{userAgent:platform},document,requestAnimationFrame:fn=>fn()});
 return {calls,viewCalls,cls,toggle,nav,search,toasts,media:(payload)=>handlers['desktop-widget-media']?.({payload}),request:()=>{request=true;handlers['desktop-widget-open']();}};
}
test('startup flag opens compact view without touching account or playback',async()=>{
 const w=world({request:true});await settle();assert.ok(w.cls.has('desktop-widget'));assert.equal(w.nav.hidden,false);assert.deepEqual(w.viewCalls[0],['library',undefined]);
 w.nav.click({target:{closest:()=>({dataset:{widgetView:'profile'}})}});await settle();assert.deepEqual(w.viewCalls.at(-1),['page','account']);
 w.nav.click({target:{closest:()=>({dataset:{widgetView:'search'}})}});await settle();assert.deepEqual(w.viewCalls.at(-1),['search',undefined]);assert.ok(w.calls.includes('focus'));
 w.toggle.click();await settle();assert.equal(w.nav.hidden,true);assert.ok(!w.cls.has('desktop-widget'));
});
test('second launch asks existing instance, failed native resize leaves normal view',async()=>{
 const w=world({fail:true});await settle();w.request();await settle();assert.equal(w.nav.hidden,true);assert.equal(w.cls.size,0);assert.equal(w.toasts.length,1);
});
test('non-Windows remains untouched',async()=>{const w=world({platform:'Linux'});await settle();assert.equal(w.calls.length,0);assert.equal(w.toggle.hidden,true);});

test('desktop media commands invoke the existing queue without opening the widget',async()=>{
 const w=world();await settle();
 await w.media('next');await w.media('prev');await w.media('play');await w.media({arbitrary:'next'});
 assert.deepEqual(w.calls.filter(x=>typeof x==='string'),['next-track','prev-track']);
 assert.equal(w.nav.hidden,true);
 assert.deepEqual(w.viewCalls,[]);
});

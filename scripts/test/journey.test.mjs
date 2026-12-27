import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';

const read = file => readFileSync(new URL('../../'+file,import.meta.url),'utf8');
const html = read('index.html');
const config = JSON.parse(read('content/site.json'));
const script = read('journey.js');

test('prices, offers, FAQ and first screen have the same limits', () => {
  const graph = JSON.parse(html.match(/application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
  const offers = graph.find(v=>v['@type']==='SoftwareApplication').offers;
  assert.deepEqual(offers.map(v=>Number(v.price)),[0,0,9,29]);
  assert.match(offers.at(-1).description,/14 .*10 .*3 .*2 .*9 .*35 .*7 .*12 .*3 600/);
  for (const row of graph.find(v=>v['@type']==='FAQPage').mainEntity) {
    assert.ok(html.includes('<h3>'+row.name+'</h3>'));
    assert.ok(html.includes('<p>'+row.acceptedAnswer.text+'</p>'));
  }
  assert.doesNotMatch(html,/fri bruk|ubegrenset bruk|så mange søknader|\bAI\b/);
  assert.equal((html.match(/<a class="choice"/g)||[]).length,3);
  for (const kind of ['create','improve','apply','login']) assert.ok(html.includes(config.appUrl+'/#go='+kind));
});

function page(source) {
  const actions = [];
  const on = {};
  const app = {href:config.appUrl+'/#go=create',dataset:{},removeAttribute(){},closest(){return null;}};
  const play = {href:config.playUrl,dataset:{},removeAttribute(){},closest(){return null;}};
  let saved, tab;
  const target = 'https://example.invalid/';
  const env = {
    URL, URLSearchParams, crypto:{randomUUID},
    location:new URL(config.siteUrl+'/?utm_source='+source+'&utm_campaign=private-name'),
    localStorage:{getItem:()=>saved},sessionStorage:{getItem:()=>tab,setItem:(_,v)=>{tab=v;},removeItem:()=>{tab=null;}},
    document:{
      referrer:'',currentScript:{dataset:{app:config.appUrl,events:target}},
      links:[app,play], addEventListener:(kind,fn)=>{on[kind]=fn;},
    },
    addEventListener:(kind,fn)=>{on[kind]=fn;}, gtag:()=>{},
    fetch:(url,options)=>{
      assert.equal(url,target);
      assert.equal(options.credentials,'omit');
      assert.equal(options.referrerPolicy,'no-referrer');
      actions.push(JSON.parse(options.body));
      return Promise.resolve();
    },
    readycvConsent:{
      accept:()=>{saved=JSON.stringify({v:'granted',t:Date.now()});},
      reject:()=>{saved=JSON.stringify({v:'denied',t:Date.now()});},
    },
  };
  env.window = env;
  vm.runInNewContext(script,env);
  on.DOMContentLoaded();
  const click = link =>on.click({target:{closest:()=>link}});
  return {actions,app,play,click,consent:env.readycvConsent,sync:on.pageshow};
}

test('default, rejection and withdrawal send no campaign data', () => {
  const {app,click,consent,actions,play}=page('tiktok');
  click(app);
  consent.reject();
  click(play);
  assert.equal(actions.length,0);
  assert.doesNotMatch(app.href,/tiktok|utm_|private-name/);
  consent.accept();
  assert.match(app.href,/source=tiktok/);
  const before=actions.length;
  consent.reject();
  click(app);
  assert.equal(actions.length,before);
  assert.doesNotMatch(app.href,/tiktok|utm_|private-name/);
});

test('allowlisted source, one visit per tab, distinct steps and no raw identifiers', () => {
  for (const value of ['instagram','tiktok','facebook','google','unexpected']) {
    const {actions,app,play,click,consent,sync}=page(value);
    consent.accept();
    sync();
    for (const link of [app,play,app,play]) click(link);
    assert.deepEqual(actions.map(e=>e.step),['visit','web','play']);
    assert.equal(new Set(actions.map(e=>e.visit)).size,1);
    for (const e of actions) {
      assert.deepEqual(Object.keys(e).sort(),['source','step','visit']);
      assert.equal(e.source,value==='unexpected'?'unknown':value);
      assert.ok(!app.href.includes(e.visit));
    }
    assert.doesNotMatch(app.href,/private-name/);
    assert.match(app.href,/#go=create/);
  }
});

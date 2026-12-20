'use strict';
const { app } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { boot } = require('../desktop/main.cjs');
const out = path.resolve('.tmp','screens');
fs.mkdirSync(out, { recursive: true });
const dir = fs.mkdtempSync(path.resolve('.tmp','ui-'));
app.setPath('userData', dir);
app.dock?.hide();
async function run() {
  const start=Date.parse('2026-12-19T05:30:00Z');
  let now=start, items=[], calls=0;
  const notifications=[], launched=[];
  const plan='2134162240869916889', confirmed='2134413765903069224';
  const url=id=>'https://x.com/thsottiaux/status/'+id;
  const { win,check,heartbeat,publish,store,expand }=boot({dir, now:()=>now, notify:n=>notifications.push(n.id),
    request:async u=>{
      if (u.includes('whenreset.app')) return Response.json({ products:{codex:{latest_event:null}} });
      if (u.includes('quotawire.com')) return new Response('<rss><title>QuotaWire</title>'+items.map(id=>'<item><guid>codex-'+id+'</guid><description>Source: '+url(id)+'</description></item>').join('')+'</rss>');
      const post=new URL(u).searchParams.get('url');
      return Response.json({url:post,author_url:'https://x.com/thsottiaux',
        html:'<p>'+(post.endsWith(plan)?'Reset landing tomorrow by 4pm PST.':'Back to 100%.')+'</p>'});
    },
    read:async (exe,opts)=>{
      if(opts.balance) calls++;
      return {limits:{rateLimits:{primary:{usedPercent:[0,32,47,70,0][calls]??0,windowDurationMins:10080}}},models:[{id:'gpt-6.3-astra',name:'GPT-6.3-Astra',preferred:true,tiers:['fast'],efforts:['high','medium'],defaultEffort:'medium'}]};
    },
    launch:async (_exe,_models,prefs)=>launched.push(prefs.speed),
    launchDefault:async ()=>launched.push('normal')
  });
  const web = win.webContents;
  const exec = code => web.executeJavaScript(code);
  web.on('console-message', event => { if (event.level === 'error') console.error(event.message); });
  await new Promise(resolve => web.once('did-finish-load', resolve));
  await wait(250);
  async function click(selector) {
    await exec('document.querySelector(' + JSON.stringify(selector) + ').click()');
    await wait(120);
  }
  async function shot(name) {
    await exec('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    await wait(350);
    const [w, h] = win.getContentSize();
    const image = await web.capturePage();
    fs.writeFileSync(path.join(out, name + '.png'), image.toPNG());
    const size = await exec('[surface.offsetWidth, surface.offsetHeight]');
    console.log(name, w,h,size);
    assert.ok(Math.abs(size[1] - h) <= 1 && size[0] === w);
  }
  await check();
  assert.equal(win.isVisible(),false);
  assert.equal(calls,0);
  assert.deepEqual(await exec('[1509,1440,120,65,9].map(m=>{const el=document.createElement("div");countdown(el,m,false);return el.textContent})'),
    ['1天1小时9分','1天','2小时','1小时5分','9分']);
  items=[plan]; now=start+900000;
  await check(); await wait(200);
  assert.ok(win.isVisible());
  await shot('alert');
  await click('[data-act=log]');
  assert.match(await exec('document.getElementById("history").textContent'),/等待官方确认预计 12\/20 08:00 前/);
  await click('[data-act=back]');
  assert.deepEqual(notifications,[plan]);
  assert.equal(calls,1);
  assert.ok(win.isAlwaysOnTop());
  win.close();
  assert.equal(win.isDestroyed(),false);
  now+=30*60000;
  await click('[data-act=balance]');
  await shot('balance');
  assert.equal(calls,2);
  await click('[data-act=log]');
  await shot('waiting');
  await click('[data-act=back]');
  await click('#ack');
  await shot('confirmed');
  now=Date.parse('2026-12-19T21:50:00Z');
  await heartbeat(); publish();
  await shot('mini');
  assert.deepEqual(notifications,[plan]);
  now=Date.parse('2026-12-19T22:25:00Z');
  items=[confirmed,plan]; await check(); await wait(240);
  await shot('delivered');
  assert.equal(await exec('document.getElementById("percent").textContent'),'100%');
  assert.deepEqual(notifications,[plan,confirmed]);
  assert.equal(store.watch.floating,null);
  await click('#pinResult');
  await shot('result-mini');
  assert.equal(await exec('document.getElementById("miniTime").textContent'),'已生效06:21');
  await click('#miniClose');
  assert.equal(win.isVisible(),false);
  now+=1000000;await check();
  assert.equal(win.isVisible(),false);
  expand();
  await shot('normal');
  await click('[data-act=log]');
  await shot('log');
  assert.equal(await exec('document.querySelectorAll("#history article").length'),1);
  assert.match(await exec('document.getElementById("history").textContent'),/QuotaWire.*68%.*30%.*100%/);
  await click('[data-act=back]');
  await click('[data-act=settingsPage]');
  await shot('settings');
  await click('[data-tab=preset]');
  await click('#useSpeed');await click('#useModel');await click('#useEffort');
  await exec('document.getElementById("effort").value="high"');
  await exec('document.getElementById("speed").value = "fast"; document.getElementById("speed").dispatchEvent(new Event("change"))');
  await shot('preset');
  await click('#settings [type=submit]');
  assert.equal(store.prefs.speed,'fast');
  assert.deepEqual(launched, []);
  await click('#preset');
  assert.deepEqual(launched,[]);
  await click('[data-act=compact]');
  assert.equal(win.isVisible(),false);
  expand(); await wait(150);
  assert.equal(await exec('document.getElementById("preset").getAttribute("aria-pressed")'),'false');
  await click('#preset');
  await shot('armed');
  await click('[data-act=chat]');
  now += 5000;
  await click('[data-act=chat]');
  assert.deepEqual(launched, ['fast', 'normal']);
  await click('[data-act=settingsPage]');
  await click('[data-tab=source]');
  await shot('sources');
  await click('[data-tab=preset]');
  await click('#showPreset');
  assert.equal(store.prefs.showPreset,false);
  await click('[data-tab=alerts]');
  await click('[data-act=demo]');
  await shot('preview');
  await click('#ack');
  assert.equal(win.isVisible(),false);
  assert.deepEqual(notifications,[plan,confirmed]);
  assert.equal(calls,4);
  const feed=require('../desktop/whenreset.cjs');
  const fake=(key,posted,text)=>feed.classify({id:key,product:'Codex',author:'thsottiaux',posted,sources:['WhenReset'],url:url(key)},text);
  const planCard=fake('demo-plan',now+3600000,'We will give everyone a banked reset tomorrow by 4pm PST.');
  const card=fake('demo-card',now+86400000,'Banked reset is online.');
  now=card.posted+60000;
  store.watch.recent.unshift(card,planCard);
  store.watch.queue.push(card);
  publish();
  await wait(200);
  await shot('card');
  await click('[data-act=log]');
  await shot('card-log');
  assert.equal(await exec('document.querySelectorAll("#history article").length'),2);
  assert.match(await exec('document.querySelector("#history article").textContent'),/重置卡已发放.*发布预告.*发放重置卡/);
  await click('[data-act=back]');
  await click('#ack');
  assert.equal(win.isVisible(),false);
  console.log('Desktop UI passed');
}
app.whenReady().then(run).then(() => app.quit(), err => { console.error(err); app.exit(1); });

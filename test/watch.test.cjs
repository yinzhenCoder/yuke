'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const feed = require('../desktop/whenreset.cjs');
const core = require('../desktop/engine.cjs');
const plan = '2134162240869916889', done = '2134413765903069224';
const url = id => 'https://x.com/thsottiaux/status/'+id;
const before = Date.parse('2026-12-19T05:30:00Z');
const after = Date.parse('2026-12-19T22:30:00Z');
const interval=feed.INTERVAL;
function rss(ids) {
  return '<rss><channel><title>QuotaWire</title>'+ids.map(id=>'<item><guid isPermaLink="false">codex-'+id+'</guid><description>Source: '+url(id)+'</description></item>').join('')+'</channel></rss>';
}
function embed(id, text) {
  return {url:url(id),author_url:'https://x.com/thsottiaux',
    html:'<blockquote><p lang="en">'+text+' <a>https://t.co/link</a></p></blockquote>'};
}
function backend() {
  const f={ calls:[], wire:[], codex:{latest_event:null}, down:new Set(), wrong:false };
  f.request=async (uri,options)=>{
    f.calls.push(uri);
    assert.equal(options.credentials,'omit');
    if(f.down.has(uri)) throw Error('offline');
    if(uri===feed.LATEST) return Response.json({products:{codex:f.codex}});
    if(uri===feed.ARCHIVE) return Response.json({events:[]});
    if(uri===feed.WIRE) return new Response(rss(f.wire));
    assert.equal(new URL(uri).origin,'https://publish.x.com');
    const id=feed.status(new URL(uri).searchParams.get('url')).id;
    const result=embed(id,id===plan?'Reset landing tomorrow by 4pm PST.':'Back to 100%.');
    if (f.wrong) result.author_url='https://x.com/other';
    return Response.json(result);
  };
  return f;
}
test('real announcement time, Pacific calendar day, early confirmation and foreign time zone',()=>{
  const ref=feed.status(url(plan));
  assert.equal(feed.local(ref.posted),'12/19 13:41');
  assert.equal(feed.local(feed.status(url(done)).posted),'12/20 06:21');
  assert.equal(feed.deadlineInText('Reset landing tomorrow by 4pm PST.',ref.posted),Date.parse('2026-12-20T00:00:00Z'));
  assert.equal(feed.deadlineInText('Reset landing by 8pm PST.',Date.parse('2026-12-11T21:00:00Z')),Date.parse('2026-12-12T04:00:00Z'));
  assert.equal(feed.deadlineInText('Reset coming soon',ref.posted),null);
});
test('same tweet from two sources → one popup, then a distinct confirmation closes the timer',async()=>{
  let w=feed.init();
  const f=backend();
  const check=now=>feed.poll(w,{now,request:f.request});
  await check(before);
  f.wire=[plan]; f.codex.scheduled={certainty:'announced',url:url(plan),scheduled_for:'2026-12-20T00:00:00Z'};
  await check(before+3*interval);
  assert.equal(w.queue[0].kind,'plan');
  assert.deepEqual(w.recent[0].sources,['WhenReset','QuotaWire']);
  assert.equal(w.queue.length,1);
  assert.equal(w.sent.length,0);
  assert.equal(f.calls.filter(s=>s.includes('oembed')).length,1);
  assert.equal(feed.delivered(w,plan),true);
  w=JSON.parse(JSON.stringify(w));
  assert.equal(feed.delivered(w,plan),false);
  assert.equal(feed.acknowledge(w,'wrong',before),false);
  assert.equal(feed.acknowledge(w,plan,before+3*interval),true);
  assert.equal(w.floating.id,plan);
  f.wire=[done,plan]; f.codex.latest_event={url:url(plan),delivered_source_url:url(done)};
  await check(after);
  assert.equal(w.floating,null);
  assert.equal(w.queue.length,1);
  assert.equal(w.queue[0].kind,'confirmed');
  assert.equal(w.queue[0].at,null);
  feed.acknowledge(w,done,after);
  await check(after+3*interval);
  assert.deepEqual(w.queue,[]);
  assert.deepEqual(w.sent,[plan,done]);
});
test('historical calendar remarks and approximate times do not change the deadline wording',()=>{
  const dec12=feed.status(url('2131494304573215049'));
  const event=feed.classify(dec12,"It's December 11. Reset lands by 8pm PST. Enjoy.");
  assert.equal(feed.local(event.at),'12/12 12:00');
  assert.equal(event.timing,'before');
  const dec1=feed.status(url('2127647342405054646'));
  const approx=feed.classify(dec1,'Global reset tomorrow around 4pm PST.');
  assert.equal(feed.local(approx.at),'12/02 08:00');
  assert.match(approx.body,/左右/);
  assert.doesNotMatch(approx.body,/前自动/);
  assert.equal(feed.deadlineInText('Reset on Saturday by 4pm PST.',dec1.posted),null);
  assert.equal(feed.deadlineInText('Meeting at 3pm PST. Reset tomorrow.',dec1.posted),null);
  const w=core.restore({watch:{recent:[{...dec1,kind:'plan',text:approx.text,sources:['QuotaWire']}]}}).watch;
  assert.equal(w.recent[0].at,approx.at);
  assert.deepEqual(w.recent[0].sources,['QuotaWire']);
  assert.deepEqual(w.queue,[]);
});
test('cold start records historical events without replaying old notifications',async()=>{
  const w=feed.init(),f=backend();
  f.wire=[done,plan];
  await feed.poll(w,{now:after,request:f.request});
  assert.equal(w.recent.length,2);
  assert.equal(w.recent[0].id,done);
  assert.deepEqual(w.queue,[]);
});
test('sleep over both posts only presents confirmation, never prompts spending too late',async()=>{
  const w=feed.init(),f=backend();
  await feed.poll(w,{now:before,request:f.request});
  f.wire=[done,plan];
  await feed.poll(w,{now:after,request:f.request});
  assert.deepEqual(w.queue.map(e=>e.id),[done]);
});
test('rate limit persists across manual checks, wake and restart',async()=>{
  let w=feed.init();
  const f=backend();
  for(const offset of [0,200,interval-1,interval,interval*2,interval*3]) {
    w=JSON.parse(JSON.stringify(w));
    await feed.poll(w,{now:before+offset,request:f.request});
  }
  assert.equal(f.calls.filter(x=>x===feed.LATEST).length,4);
  assert.equal(f.calls.filter(x=>x===feed.WIRE).length,4);
});
test('failed X verification stays pending for retry, no message based on the aggregator alone',async()=>{
  const w=feed.init(),f=backend();
  await feed.poll(w,{now:before,request:f.request});
  f.wrong=true;
  f.down.add(feed.LATEST);
  f.wire=[plan];
  await feed.poll(w,{now:before+3*interval,request:f.request});
  assert.equal(w.sent.length,0);
  assert.equal(w.queue.length,0);
  assert.equal(w.retry.length,1);
  assert.ok(w.errors.length);
  f.wrong=false;
  await feed.poll(w,{now:before+4*interval,request:f.request});
  assert.equal(w.queue[0].id,plan);
  assert.equal(w.retry.length,0);
});
test('record is neither charged nor marked sent when only hints or estimates change',async()=>{
  const w=feed.init(),f=backend();
  f.codex={latest_event:null,scheduled:{certainty:'hinted',url:url(plan)},stats:{total:23},next_estimate:'2026-12-20',odds:{p:1}};
  await feed.poll(w,{request:f.request,now:before+3*interval});
  assert.equal(f.calls.length,3);
  assert.equal(w.queue.length,0);
});
test('reject wrong product, untrusted URLs, impersonation, unrelated content and speculation',()=>{
  assert.equal(feed.status('https://x.com.evil.org/thsottiaux/status/'+done),null);
  assert.equal(feed.status('https://x.com/user/status/'+done),null);
  assert.throws(()=>feed.embedText(embed(plan,'Back to 100%'),feed.status(url(done))));
  const ref=feed.status(url(plan));
  for(const line of ['Perhaps a reset tomorrow','Do you want a reset tomorrow?', 'My battery is back to 100%.','My weekly reset is tomorrow','The reset has not landed','Check the reset setting','Maybe a reset is coming','Reset your password tomorrow.']) {
    assert.equal(feed.classify(ref,line),null,line);
  }
  const dev=feed.status('https://x.com/OpenAIDevs/status/'+plan);
  assert.equal(feed.classify(dev,'Reset landed.'),null);
  assert.equal(feed.classify(dev,'Codex reset landed.').kind,'confirmed');
});
test('manual cards preserve the official instructions and never become an automatic deadline',()=>{
  const text='We are adding a banked reset for Plus and Pro users. Claim in settings. Use before January 2.';
  const e=feed.classify(feed.status(url(plan)),text);
  assert.equal(e.kind,'card');
  assert.equal(e.at,null);
  assert.ok(e.text.includes('January 2'));
  assert.match(e.body,/Plus、Pro/);
  assert.equal(feed.classify(feed.status(url(plan)),'A banked reset might be nice.'),null);
});
test('Claude is opt-in and limited to the official author',()=>{
  const d={products:{codex:{latest_event:null},claude:{latest_event:{url:'https://x.com/ClaudeDevs/status/'+done}}}};
  assert.equal(feed.candidates(d,false).length,0);
  assert.equal(feed.candidates(d,true)[0].product,'Claude Code');
});
test('upgrade drops v1.0 pending alerts, local quota snapshots and message sources',()=>{
  const upgraded=core.restore({prefs:{speed:'fast',thread:'legacy'},pending:[{}],automatic:[{}],compact:true});
  assert.equal(upgraded.prefs.speed,'fast');
  assert.equal(upgraded.prefs.thread,undefined);
  assert.equal(upgraded.automatic,undefined);
  assert.deepEqual(upgraded.watch.queue,[]);
});
test('colors are purely visual and never cause a new reminder',()=>{
  const s = core.fresh();
  for (const [left,stage] of [[100,'normal'],[20,'warn'],[5,'urgent'],[0,'due']]) {
    assert.equal(core.progress({at:before+left*60000,duration:6000000},s.prefs,before).stage,stage);
  }
  assert.equal(s.watch.queue.length,0);
});

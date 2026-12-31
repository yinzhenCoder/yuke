'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const feed=require('../desktop/whenreset.cjs');
const {groupRounds}=require('../desktop/rounds.cjs');
const {restore}=require('../desktop/engine.cjs');
const quota=require('../desktop/quota.cjs');
const ref=id=>feed.status('https://x.com/thsottiaux/status/'+id);
const early=ref('2137714741552595054'),progress=ref('2138086935554113935'),later=ref('2138488687654748540');
const previous=feed.classify(early,'We will reset again tomorrow.');
const start=later.posted+300000, step=feed.INTERVAL;
const opening='The December release included several features. Here is a longer update on usage and availability.';
const tail='When we announced the last reset, I had already scheduled another one. See you tomorrow.';
const full=opening+' More background. '+tail;
const rollout="OK. We're going, will be propagated by 6pm PST. Last one for a bit.";
function fixtures() {
  const data={
    author:'thsottiaux',head:opening+'…',quote:tail,full,reads:[],
    async request(uri) {
      if(uri===feed.LATEST) return Response.json({products:{codex:{latest_event:{id:later.id,type:'reset',url:later.url}}}});
      if(uri===feed.WIRE) return new Response('<rss><title>QuotaWire</title>'+[[later,data.quote],[progress,rollout]].map(([r,text])=>
        '<item><guid>codex-'+r.id+'</guid><description>'+text+' Source: '+r.url+'</description></item>').join('')+'</rss>');
      if(uri===feed.ARCHIVE) return Response.json({
        scheduled:{tweet_id:later.id,tweet_url:later.url,text:data.full,scheduled_for:'2027-01-01T08:00:00Z'},
        events:[{tweet_id:progress.id,tweet_url:progress.url,text:rollout}]
      });
      const url=new URL(uri).searchParams.get('url');
      data.reads.push(url);
      return Response.json({url,author_url:'https://x.com/'+data.author,
        html:'<p>'+(url===later.url?data.head:rollout)+'</p>'});
    }
  };
  return data;
}
test('upgrade recovers the current preview once, with both archives, preserving prior reads and the 09:37 rollout',async()=>{
  const f=fixtures();
  const w=restore({watch:{started:early.posted-10000,verified:{[progress.id]:start,[later.id]:start},
    recent:[{...previous,notified:early.posted+1,initial:{at:early.posted+1,values:[]}}],sent:[early.id],floating:previous,queue:[]}}).watch;
  await feed.poll(w,{now:start,request:f.request});
  assert.deepEqual(w.queue.map(e=>e.id),[later.id]);
  assert.equal(w.queue[0].kind,'plan');
  assert.equal(w.queue[0].at,null);
  assert.equal(w.queue[0].extended,true);
  assert.equal(w.queue[0].text,full);
  assert.deepEqual(w.queue[0].sources,['WhenReset','QuotaWire','Codex Resets']);
  assert.equal(w.floating,null);
  const [next,last]=groupRounds(w.recent,start);
  assert.equal(next.phase,'plan');
  assert.equal(last.plan.initial.at,early.posted+1);
  assert.equal(last.rollout.id,progress.id);
  assert.equal(feed.local(last.rollout.at),'12/30 10:00');
  assert.equal(last.result,null);
  assert.equal(last.phase,'archived');
  feed.delivered(w,later.id);
  feed.acknowledge(w,later.id,start,true);
  const saved=restore(JSON.parse(JSON.stringify({watch:w}))).watch;
  await feed.poll(saved,{now:start+step,request:f.request});
  assert.equal(saved.floating.id,later.id);
  assert.equal(saved.floating.readAt,start);
  assert.equal(saved.recent[0].kind,'plan');
  assert.deepEqual(saved.queue,[]);
  assert.equal(f.reads.length,2);
});
test('a truncated embed cannot be completed by a single source, mismatched prefix or unrelated tail',async()=>{
  for(const override of [{quote:''},{full:''},{full:'different '+full},{quote:tail+' also'},{author:'other'},{head:'Short…'}]){
    const f=Object.assign(fixtures(),override);
    const w=feed.init();
    await feed.poll(w,{request:f.request,now:start});
    assert.equal(w.queue.length,0);
    assert.ok(w.retry.some(e=>e.id===later.id));
    assert.ok(!w.verified[later.id]);
    Object.assign(f,{quote:tail,full,head:opening+'…',author:'thsottiaux'});
    await feed.poll(w,{request:f.request,now:start+step});
    assert.deepEqual(w.queue.map(e=>e.id),[later.id]);
  }
});
test('unsupported wording stays reviewable and can be recovered when contextual evidence appears',async()=>{
  const f=fixtures(),w=feed.init();
  const request=async uri=>uri===feed.ARCHIVE ? Response.json({events:[]}) : f.request(uri);
  await feed.poll(w,{now:progress.posted+10000,request});
  assert.equal(w.queue.length,0);
  assert.equal(w.retry[0].reason,'未找到明确重置表述');
  await feed.poll(w,{now:progress.posted+10000+step,request:f.request});
  assert.equal(w.queue[0].kind,'rollout');
});
test('deadline, read receipts and personal recovery cannot complete a rollout, but an explicit result can',()=>{
  const e=feed.classify({...progress,wire:rollout,archive:rollout},rollout);
  const w={...feed.init(),started:early.posted-10,recent:[e,{...previous,recovered:progress.posted}],queue:[previous],floating:previous};
  feed.enqueue(w,e,progress.posted+1);
  assert.deepEqual(w.queue.map(r=>r.id),[progress.id]);
  assert.equal(w.floating,null);
  assert.ok(feed.acknowledge(w,e.id,progress.posted+100));
  assert.equal(w.floating.id,e.id);
  for(const [time,phase] of [[e.at-1,'rollout'],[e.at,'waiting'],[e.at+1,'waiting']]) {
    const [r]=groupRounds(w.recent,time);
    assert.equal(r.phase,phase);
    assert.equal(r.result,null);
  }
  const result=feed.classify({...later,posted:e.at+5000},'Reset completed.');
  w.recent.unshift(result);
  feed.enqueue(w,result,e.at+5500);
  assert.equal(w.floating,null);
  assert.deepEqual(w.queue.map(r=>r.id),[result.id]);
  const [round]=groupRounds(w.recent,e.at+5500);
  assert.equal(round.result.id,result.id);
  assert.equal(round.rollout.id,progress.id);
  assert.equal(round.plan.id,early.id);
  assert.equal(quota.cutoff(w,previous),Math.min(previous.posted+86400000,progress.posted));
});
test('mixed post updates previous Plus scope and creates a separate next preview',()=>{
  const mixed=feed.classify(progress,'Plus reset was stuck, but done now. Tomorrow there is another one. Lands by 4pm PST.');
  const [next,old]=groupRounds([mixed,previous],progress.posted+1);
  assert.equal(next.phase,'plan');
  assert.equal(feed.local(next.plan.at),'12/31 08:00');
  assert.equal(old.result.previousScope,'Plus');
  assert.equal(old.result.context,true);
  assert.doesNotMatch(mixed.body,/Plus/);
});
test('no alerts for inferred archive entries, standalone jokes, speculations, other changes or incomplete rollouts as results',()=>{
  assert.deepEqual(feed.archivePosts({events:[
    {tweet_id:'observed-'+later.id,tweet_url:later.url,text:'Reset completed.'},
    {tweet_id:later.id,tweet_url:later.url,source:'observed',text:'Reset completed.'},
    {tweet_id:early.id,tweet_url:later.url,text:full}
  ]}),[]);
  for(const text of ['I scheduled another one. See you tomorrow.',rollout,'Will we reset tomorrow?','Our new feature is rolling out.','How about I reset every day?', 'No plans to reset tomorrow.','A reset has not landed.','A reset might be coming.','We have not reset the limits.','I reset the password.']){
    assert.equal(feed.classify(later,text),null,text);
  }
  assert.equal(feed.classify(later,'The reset is rolling out now.').kind,'rollout');
  assert.equal(feed.classify(later,'Reset will be completed by 4pm PST.').kind,'plan');
  assert.equal(feed.classify(later,'Reset fully propagated.').kind,'confirmed');
  assert.equal(feed.classify(later,'Back to 100%. What will you do this weekend?').kind,'confirmed');
  assert.equal(feed.classify(later,'Is the reset complete?'),null);
  assert.equal(feed.classify(later,'Reset not fully propagated.'),null);
});

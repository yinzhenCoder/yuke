'use strict';
// --lite-smoke runs in memory. Never contact a feed, notify, or start Codex.
const plan='2134162240869916889', done='2134413765903069224';
let now=Date.parse('2026-12-19T05:30:00Z'), posts=[], sent=[], reads=0;
function setup(host) {
  Object.assign(host,{
    autoPoll:false, clock:()=>now,
    notify:({id})=>sent.push(id),
    read:async()=>({limits:{rateLimits:{primary:{usedPercent:[32,52,0][reads++],windowDurationMins:10080}}}}),
    async request(url) {
      let text;
      if(url.includes('codex-resets.com')) text='{"events":[]}';
      else if(url.includes('whenreset.app')) text='{"products":{"codex":{"latest_event":null}}}';
      else if(url.includes('quotawire.com')) text='<rss><title>QuotaWire</title>'+posts.map(id=>
        '<item><guid>codex-'+id+'</guid>Source: https://x.com/thsottiaux/status/'+id+'</item>').join('')+'</rss>';
      else {
        const post=new URL(url).searchParams.get('url');
        text=JSON.stringify({url:post,author_url:'https://x.com/thsottiaux',
          html:'<p>'+(post.endsWith(plan)?'Reset landing tomorrow by 4pm PST.':'Back to 100%.')+'</p>'});
      }
      return {ok:true,text:async()=>text};
    }
  });
}
async function run(c,store,invoke) {
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  async function until(fn,name) {
    for(let n=0;n<75;n++){ if(fn()) return; await wait(50); }
    throw Error('验证失败 '+name);
  }
  const el=id=>document.getElementById(id);
  await c.check();
  posts=[plan]; now+=900000;
  await c.check();
  await until(()=>sent[0]===plan && el('percent').textContent==='68%','预告与余额');
  if (!document.querySelector('.brand img').naturalWidth) throw Error('图标未加载');
  el('ack').click();
  await until(()=>!el('mini').hidden && el('miniTime').textContent.includes('小时'),'悬浮倒计时');
  now+=1800000; await c.heartbeat();
  posts=[done,plan]; now=Date.parse('2026-12-19T22:25:00Z');
  await c.check();
  await until(()=>sent[1]===done && el('percent').textContent==='100%','生效通知');
  const samples=store.watch.recent.find(e=>e.id===plan).samples;
  if (sent.length!==2 || samples.at(-1).values[0].remaining!==48 || store.watch.floating) throw Error('重置前记录错误');
  el('pinResult').click();
  await until(()=>el('miniTime').textContent.includes('已生效') && !el('mini').hidden,'保留悬浮');
  await invoke('smoke_pass');
}
module.exports={setup,run};

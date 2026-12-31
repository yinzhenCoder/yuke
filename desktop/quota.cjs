'use strict';
const { normalize } = require('./engine.cjs');
const { groupRounds } = require('./rounds.cjs');

const MAX_AGE = 24*60*60*1000;
function cutoff(w,plan) {
  const round=groupRounds(w.recent).find(g=>g.plan?.id===plan.id);
  const next=w.recent.filter(e=>e.kind==='plan' && !e.cardPlan && e.product===plan.product && e.posted>plan.posted);
  return Math.min(plan.at || plan.posted+MAX_AGE,round?.rollout?.posted ?? Infinity,round?.result?.posted ?? Infinity,...next.map(e=>e.posted));
}
function begin(w,id,now) {
  const e=w.recent.find(e=>e.id===id);
  if (!e || e.product!=='Codex' || e.notified) return null;
  e.notified=now;
  return e;
}
function due(w,now) {
  const plan=w.recent.find(e=>e.kind==='plan' && !e.cardPlan && e.product==='Codex' && e.notified);
  if (!plan || plan.recovered) return;
  const left=cutoff(w,plan)-now;
  if (left<=0) return;
  const period=left<=60000 ? 60000 : 300000;
  if (now-(plan.lastAttempt||plan.notified)>=period) return plan;
}
function snapshot(w,id,limits,now,initial) {
  const event=w.recent.find(e=>e.id===id);
  if (!event || event.product!=='Codex' || !event.notified) return;
  // Native WebView host strips the ID before crossing the IPC boundary.
  const account=limits.accountId ? require('node:crypto').createHash('sha256').update(String(limits.accountId)).digest('hex') : limits.accountDigest || '';
  if (event.account!==undefined && event.account!==account) return;
  const windows=normalize(limits).filter(b=>b.id.startsWith('codex/') && b.remaining!=null && (!b.at || b.at>now));
  if (!windows.length) return;
  event.account=account;
  const sample={at:now,values:windows.map(({id,name,remaining})=>({id,name,remaining}))};
  if (initial && !event.initial) event.initial=sample;
  if (event.kind!=='plan' || event.cardPlan || now>=cutoff(w,event) || event.recovered) return;
  event.samples ||= [];
  // Balance can roll over before a separate confirmation post is collected.
  // Keep the last known pre-increase sample, never re-label the higher balance.
  const last=event.samples.at(-1);
  const longest=windows.slice().sort((a,b)=>b.duration-a.duration)[0];
  if (last && last.values.some(v=>v.id===longest.id && v.remaining<longest.remaining)) {
    event.recovered=now;
    return;
  }
  event.samples.push(sample);
  if (event.samples.length>320) event.samples.shift();
}
function history(w,now) {
  return w.recent.map(e=>{
    const {samples,account,lastAttempt,...row}=e;
    if (e.kind==='plan' && e.notified) {
      const end=cutoff(w,e);
      row.before=samples?.findLast(s=>s.at<end);
      row.closed=now>=end || !!e.recovered;
    }
    return row;
  });
}
module.exports={ begin,due,snapshot,history,cutoff };

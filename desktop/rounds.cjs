'use strict';
// Acknowledgement, local quota samples and wall time are never evidence of delivery.
const HOUR = 3600000;
const latest = r => r.result || r.rollout || r.plan;
const lane = e => e.product + (e.cardPlan || e.kind === 'card' ? '-card' : '-auto');
function groupRounds(events, now=Date.now()) {
  const groups=[], open=new Map();
  const ordered=[...events].sort((a,b)=>a.posted-b.posted || (b.kind==='plan')-(a.kind==='plan') || a.id.localeCompare(b.id));
  function match(key,post) {
    const r=open.get(key);
    if (!r) return;
    const last=latest(r);
    if (post.posted <= (last.at ? last.at+36*HOUR : last.posted+72*HOUR)) return r;
    open.delete(key);
  }
  for(const event of ordered) {
    const key=lane(event);
    let pending=match(key,event);
    if(event.kind==='plan') {
      if (pending && event.previousKind) {
        // A single post can update the previous round and announce the next.
        // Reference its original ID only once in the notification queue.
        const step={...event,kind:event.previousKind,at:null,initial:null,notified:null,context:true};
        if (step.kind==='confirmed') pending.result=step;
        else pending.rollout=step;
      }
      if(pending && !pending.result) pending.superseded=true;
      const group={plan:event,rollout:null,result:null};
      groups.push(group);
      open.set(key,group);
      continue;
    }
    if (event.kind==='rollout') {
      if (!pending) {
        pending={plan:null,result:null};
        groups.push(pending);
        open.set(key,pending);
      }
      pending.rollout=event;
      continue;
    }
    if(!pending && event.kind==='card') {
      const other=match(event.product+'-auto',event);
      if(other?.plan && !other.rollout && !/\b(?:automatic(?:ally)?|no (?:need to use )?(?:a )?reset card)\b/i.test(other.plan.text||'')) pending=other;
    }
    if(pending) {
      pending.result=event;
      open.delete(lane(pending.plan||pending.rollout));
    } else groups.push({plan:null,rollout:null,result:event});
  }
  for (const r of groups) {
    const e=latest(r);
    r.late=!!e.at && now>=e.at && !r.result;
    r.expired=!r.result && now >= (e.at || e.posted+24*HOUR)+24*HOUR;
    r.phase=r.result?.kind || (r.superseded || r.expired ? 'archived' : r.late ? 'waiting' : e.kind);
  }
  return groups.sort((a,b)=>latest(b).posted-latest(a).posted || Number(!!latest(a).context)-Number(!!latest(b).context));
}
module.exports={groupRounds,latest,lane};

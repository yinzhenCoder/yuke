'use strict';
// A round is a view over the original posts, never a synthetic announcement.
// Close the nearest compatible open plan once. A new plan supersedes an old
// one of the same type. Late discovery does not change post chronology.
const HOUR=3600000;
function groupRounds(events, now=Date.now()) {
  const groups=[], open=new Map();
  const ordered=[...events].sort((a,b)=>a.posted-b.posted || (b.kind==='plan')-(a.kind==='plan') || a.id.localeCompare(b.id));
  for(const event of ordered) {
    const lane=event.product+'-'+(event.cardPlan?'card':'auto');
    if(event.kind==='plan') {
      const previous=open.get(lane);
      if(previous) previous.superseded=true;
      const group={plan:event,result:null,late:!!event.at && now>=event.at};
      groups.push(group);
      open.set(lane,group);
      continue;
    }
    const isCard=event.kind==='card';
    const key=event.product+'-'+(isCard?'card':'auto');
    let pending=open.get(key);
    // A generic reset preview can be followed by a clarification about cards.
    if(!pending && isCard) {
      const other=open.get(event.product+'-auto');
      if(other && !/\b(?:automatic(?:ally)?|no (?:need to use )?(?:a )?reset card)\b/i.test(other.plan.text||'')) pending=other;
    }
    const plan=pending?.plan;
    const last=plan?.at ? plan.at+36*HOUR : (plan?.posted||0)+72*HOUR;
    if(plan && event.posted>=plan.posted && event.posted<=last) {
      pending.result=event;
      pending.late=false;
      open.delete(plan.product+'-'+(plan.cardPlan?'card':'auto'));
    } else groups.push({plan:null,result:event});
  }
  const posted=g=>(g.result||g.plan).posted;
  return groups.sort((a,b)=>posted(b)-posted(a));
}
module.exports={groupRounds};

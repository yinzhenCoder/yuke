'use strict';

// Discovery is untrusted. Match the canonical X status and author first.
// Truncated posts need matching excerpts from separate archives.
const LATEST = 'https://whenreset.app/api/v1/latest.json';
const WIRE = 'https://quotawire.com/feed.xml';
const ARCHIVE = 'https://codex-resets.com/resets.json';
const INTERVAL = 300000;
const { groupRounds, latest:current, lane } = require('./rounds.cjs');
const DAY = 86400000;
const authors = { thsottiaux: 'Codex', openaidevs: 'Codex', claudedevs: 'Claude Code' };
const china = new Intl.DateTimeFormat('zh-CN', {
  timeZone:'Asia/Shanghai', month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
});
const local = ms => china.format(ms);
function status(url) {
  if (typeof url !== 'string') return null;
  const match = url.match(/^https:\/\/(?:www\.)?(?:x|twitter)\.com\/(thsottiaux|openaidevs|claudedevs)\/status\/(\d{17,20})\/?(?:[?#].*)?$/i);
  if (!match) return null;
  const author = match[1].toLowerCase(), id = match[2];
  const posted = Number(BigInt(id) >> 22n) + 1288834974657;
  return { author, id, posted, product:authors[author], url:'https://x.com/' + author + '/status/' + id };
}
async function download(url, request) {
  const response = await request(url, {
    headers:{ Accept:url===WIRE ? 'application/rss+xml, application/xml' : 'application/json' }, credentials:'omit', redirect:'error',
    signal:AbortSignal.timeout(15000)
  });
  if (!response.ok) throw Error('HTTP ' + response.status);
  const text = await response.text();
  if (text.length > 1500000) throw Error('数据过大');
  return text;
}
async function json(url, request) { return JSON.parse(await download(url,request)); }
function latest(request = fetch) {
  return json(LATEST, request);
}
function candidates(data, claude) {
  if (!data?.products?.codex || !Object.hasOwn(data.products.codex,'latest_event')) throw Error('WhenReset 格式异常');
  const result = [];
  for (const [id, name] of [['codex','Codex'],['claude','Claude Code']]) {
    if (id === 'claude' && !claude) continue;
    const p = data.products[id];
    if (!p) continue;
    function include(url, deadline) {
      const ref = status(url);
      if (!ref || ref.product !== name) return;
      if (deadline && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(deadline)) {
        const ms = Date.parse(/[Z+-]\d{0,2}:?\d{0,2}$/.test(deadline.slice(11)) ? deadline : deadline+'Z');
        if (ms > ref.posted && ms - ref.posted < 31*DAY) ref.deadline = ms;
      }
      result.push(ref);
    }
    const e = p.latest_event;
    if (e && e.certainty !== 'hinted') {
      include(e.url);
      include(e.delivered_source_url ?? e.delivered_source);
    }
    const plan = p.scheduled;
    if (plan?.certainty === 'announced') {
      include(plan.url || plan.source_url || plan.tweet_url || plan.source, plan.scheduled_for);
    }
  }
  return result;
}
function wirePosts(xml) {
  if (!xml.includes('<title>QuotaWire</title>') || !xml.includes('</rss>')) throw Error('订阅格式异常');
  const refs = [];
  for (const [item] of xml.matchAll(/<item>[\s\S]*?<\/item>/g)) {
    const id = item.match(/<guid[^>]*>codex-(\d+)<\/guid>/)?.[1];
    const ref = status(item.match(/Source:\s*(https:\/\/(?:x|twitter)\.com\/\w+\/status\/\d+)/i)?.[1]);
    if (ref && ref.id === id && ref.product === 'Codex') {
      const excerpt=item.match(/<description>([\s\S]*?)\s+Source:/i)?.[1] || '';
      refs.push({...ref,wire:clean(excerpt).replace(/^Extra reset\.\s*/i,'').slice(0,3500)});
    }
  }
  return refs;
}
function archivePosts(data) {
  if (!Array.isArray(data?.events)) throw Error('Codex Resets 格式异常');
  const refs=[];
  for (const row of [data.scheduled,...data.events]) {
    const ref=status(row?.tweet_url);
    // Some entries are inferred from usage observations and reuse another post's URL.
    if (!ref || ref.id!==row.tweet_id || ref.product!=='Codex' || row.source==='observed' ||
        row.certainty==='hinted' || typeof row.text!=='string') continue;
    refs.push({...ref,archive:clean(row.text).slice(0,16000)});
  }
  return refs;
}
function clean(text) {
  return text.replace(/<[^>]*>/g,' ').replace(/https?:\/\/\S+/g,'')
    .replace(/&#39;|&#x27;|&apos;|’/gi,"'").replace(/&quot;/gi,'"').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim();
}
function completeText(ref,excerpt) {
  if (!/(?:…|\.\.\.)$/.test(excerpt)) return {text:excerpt};
  const prefix=excerpt.replace(/(?:…|\.\.\.)$/,'').trimEnd();
  const {archive,wire}=ref;
  // The end containing the announcement must be present independently in
  // QuotaWire. Never borrow the archive's inferred date or completion flag.
  if (prefix.length<60 || !archive?.startsWith(prefix) || archive.length<=prefix.length ||
      !wire || wire.length<40 || !archive.endsWith(wire) || /(?:…|\.\.\.)$/.test(archive)) return null;
  return {text:archive,extended:true};
}
function embedText(data, ref) {
  const actual = status(data?.url);
  const author = data?.author_url?.match(/^https:\/\/(?:www\.)?(?:x|twitter)\.com\/(\w+)\/?$/i)?.[1]?.toLowerCase();
  if (!actual || actual.id !== ref.id || actual.author !== ref.author || author !== ref.author) throw Error('原帖作者或 ID 不匹配');
  const html = data.html?.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1];
  if (!html) throw Error('原帖正文暂时不可读');
  return clean(html);
}
function timingInText(text, posted, rollout=false) {
  // Compute "tomorrow" in the author's explicitly stated time zone, not in UTC+8.
  const sentences=text.split(/[.!?]\s+/).filter(s=>/\breset(?:s|ting)?\b/i.test(s) || (rollout && /propagat|roll(?:ing)? out/i.test(s)));
  const times=sentences.flatMap(sentence=>[...sentence.matchAll(/\b(today|tomorrow|tonight)?\s*(by|at|before|around)\s+(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*(PST|PDT|UTC|GMT)\b(?![+-]\d)/gi)]);
  if (times.length!==1) return null;
  const m=times[0];
  if (/\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\s+\d/i.test(m.input)) return null;
  const [,day,relation,h,min='0',ampm,zone] = m;
  if (+h > 23 || +min > 59 || (ampm && (+h < 1 || +h > 12))) return null;
  const hour = ampm ? (+h % 12) + (ampm.toLowerCase()==='pm' ? 12 : 0) : +h;
  const shift = ({PST:-8,PDT:-7,UTC:0,GMT:0})[zone.toUpperCase()] * 3600000;
  const base = Math.floor((posted+shift)/DAY)*DAY - shift;
  const at = base + (day?.toLowerCase()==='tomorrow' ? DAY : 0) + hour*3600000 + +min*60000;
  if (at<=posted) return null;
  const timing=({at:'at',around:'around'})[relation.toLowerCase()] || 'before';
  return {at,timing};
}
function deadlineInText(text,posted) {
  return timingInText(text,posted)?.at ?? null;
}
function classify(ref, text) {
  // Ignore a trailing conversational question, e.g. "What will you build?".
  // A question about the reset itself is never confirmation.
  const s=text.toLowerCase().replaceAll('’',"'").replace(/([.!?])\s+/g,'$1\n').split('\n')
    .filter(sentence=>!sentence.endsWith('?')).join(' ');
  if (!s || /\b(?:if (?:a |the )?reset|not (?:all|fully|back)|partially (?:done|complete|propagated)|maybe|perhaps|rumou?rs?|might|hypothetical|just kidding|not (?:a |going to )?reset(?! card| credit)|no (?:more )?reset(?! card| credit)|no plans|wish|should we|would you|do you want|won't reset|don't reset|can't reset|password|reset (?:your |my )?(?:account|password|key|context|settings))\b/.test(s)) return null;
  if (ref.author==='openaidevs' && !/\bcodex\b/.test(s)) return null;
  if (/\b(?:battery|uptime|context window|weekly reset|5.hour window|if we reset|my quota|my limits|joking|unconfirmed|we may|isn't|wasn't|not yet|has not|hasn't|have not|haven't|without a reset|cancelled|canceled|not (?:done|live|scheduled|complete|propagated)|how about|could we|can we|should i|will (?:we|you|i|there)|no reset planned)\b/.test(s)) return null;
  const card = /\b(?:banked resets?|reset (?:credits?|cards?|tokens?|bank)|bank (?:a |your )?reset)\b/.test(s) &&
    !/\b(?:not (?:a )?|no (?:need to use )?(?:a )?)(?:banked reset|reset (?:card|credit))/.test(s);
  const cardPlan=card && /\b(?:will|we'll|tomorrow|tonight|coming|scheduled|going to)\b/.test(s) &&
    !/\b(?:now available|just issued|already sent|is online|just landed)\b/.test(s);
  if (card && !cardPlan && !/\b(?:adding|giving|getting|given|granted|issued|activated|available|online|landed|added|handing out|sent|received)\b/.test(s)) return null;

  // "Another one" only makes sense in a reset context, never as a free-standing promise.
  const another=/\breset\b[^!?]{0,155}\b(?:scheduled (?:another|one more)(?: one)?|tomorrow[ ,]+there(?:'s| is) another one)\b/.test(s);
  const planned = another || /\bresets?\b.{0,60}\b(?:lands?|landing|coming|scheduled|tomorrow|tonight|later today|rolls? out|by \d|will happen|will be|on the way|incoming)\b/.test(s) ||
    /\b(?:we will|we'll|i will|i'll|going to|planning to|announcing|giving|getting|today is a|today's a|time for a|scheduled (?:a|another|the))\b.{0,32}\bresets?\b/.test(s);
  const back = /^(?:we're |you're |everyone(?:'s| is) )?back to 100\s*%/.test(s) ||
    /\b(?:usage|limits?|quotas?|codex)\b[^.?!]{0,30}\bback to 100\s*%/.test(s);
  const complete = back || /\b(?:usage|limits?|quotas?|resets?)\b[^.?!]{0,45}\b(?:landed|completed?|done|is live|restored|refilled|has been reset|have been reset|is online|now reset|fully propagated)\b/.test(s) ||
    /\b(?:we|i)(?:'ve| have| just)?(?: just)? reset (?:the |your |all |everyone's |codex |usage |rate )*(?:limits?|quotas?|usage)\b/.test(s) ||
    /\b(?:we|i) (?:just )?(?:did|shipped) a (?:full |global )?reset\b/.test(s);
  const future = /\b(?:will|going to|tomorrow|tonight|soon|later today|scheduled|we'll|i'll|expect|should be|would be|going to be)\b/.test(s);
  const contextual=ref.author==='thsottiaux' && ref.wire && ref.archive &&
    ref.archive===clean(text) && ref.wire===clean(text);
  const rolling = !another && (
    (/\b(?:resets?|usage limits?|quotas?)\b/.test(s) && /\b(?:rolling out|rollout (?:has )?started|propagating|being rolled out|being propagated|started rolling out)\b/.test(s) && !/\b(?:will|going to) (?:be |start )?rolling out\b/.test(s)) ||
    (contextual && /\b(?:we're going|we are going|we've started|here we go)\b.{0,45}\bwill be propagated by \d/.test(s)));
  let kind;
  if (card) kind=cardPlan?'plan':'card';
  else if (rolling) kind='rollout';
  else if (complete && !future) kind='confirmed';
  else if (planned) kind='plan';
  else return null;
  let timingText=text;
  let previousKind,previousScope;
  if (kind==='plan' && another && /\breset\b[^.!?]{0,55}\bdone now[.!]\s+tomorrow\b/.test(s)) {
    // Scope (e.g. Plus) belongs to the earlier update, not the next plan.
    previousKind='confirmed';
    previousScope=text.match(/^(Plus|Pro|Business|Enterprise|Edu|Team|Max|Ultra)\s+reset/i)?.[1];
    timingText=text.replace(/^.*?done now[.!]\s+tomorrow\b/i,'Reset tomorrow').replace(/^Reset tomorrow[^.]*\. Lands by /i,'Reset tomorrow by ');
  }
  if (kind==='plan' && /^mostly propagated\./.test(s)) previousKind='rollout';
  const {at=null,timing=null} = (kind!=='card' && kind!=='confirmed' && timingInText(timingText,ref.posted,kind==='rollout')) || {};
  const suffix = timing==='around' ? ' 左右' : timing==='at' ? '' : ' 前';
  const scope = [...new Set((timingText.match(/\b(?:Plus|Pro|Go|Business|Enterprise|Edu|Team|Max|Ultra|all (?:paid )?users)\b/g) || [])
    .filter(v => v !== 'Go' || /\b(?:Plus|Pro|plan|users)\b/.test(text)))];
  const detail = cardPlan ? (at ? '预计 ' + local(at) + suffix + '发放重置卡。' : '发卡时间待定。')+'请等待官方确认。' :
    kind==='card' ? '官方宣布发放重置卡。请按原帖说明手动使用。' :
    kind==='confirmed' ? '官方已确认重置。个人额度是否恢复，请查看用量页。' :
    kind==='rollout' ? (at ? '预计 '+local(at)+suffix+'完成推送。' : '正在分批推送。')+'尚未确认全部完成。' :
    at ? '预计 ' + local(at) + suffix + '重置。可能提前生效，请留意后续公告。' :
    /\btomorrow\b/.test(s) ? '原帖提到「明天」，未公布具体时刻。请按当前可用额度安排使用。' :
    '官方已预告重置，具体时间待定。';
  return {
    id:ref.id, product:ref.product, url:ref.url, posted:ref.posted, kind, at, timing, sources:ref.sources || [],
    text:text.length>2600 ? text.slice(0,1150)+' … '+text.slice(-1400) : text, cardPlan,previousKind,previousScope,
    title:ref.product + ' · ' + ({card:'重置卡已发放',confirmed:'官方确认重置',rollout:'重置推送中',plan:cardPlan?'重置卡发放预告':'额外重置预告'})[kind],
    body:detail + (scope.length ? ' 原帖提及 ' + scope.join('、') + '。' : '')
  };
}

const RULES=2;
const hour=3600000;
function init() {
  return { started:null, attempted:null, checked:null, errors:[], verified:{}, sent:[], retry:[], recent:[], queue:[], floating:null };
}
function reconcile(w,now) {
  const rounds=groupRounds(w.recent,now);
  const active=new Set(rounds.filter(r=>r.phase!=='archived').map(r=>current(r).id));
  w.queue=w.queue.filter(e=>active.has(e.id));
  if (w.floating && !active.has(w.floating.id)) w.floating=null;
  return rounds;
}
function enqueue(w,event,now) {
  const rounds=reconcile(w,now);
  const round=rounds.find(r=>current(r).id===event.id && !current(r).context);
  if (!round || round.phase==='archived' || round.late) return;
  if (w.sent.includes(event.id) || w.queue.some(e=>e.id===event.id)) return;
  // On install / upgrade allow a still-relevant preview, never yesterday's results.
  const active=event.at>now || (!event.at && now-event.posted<DAY);
  if (['plan','rollout'].includes(event.kind)) {
    if (!active || (event.kind==='rollout' && !event.at && now-event.posted>2*hour)) return;
  } else if (event.posted<w.started || now-event.posted>DAY) return;
  if (rounds.some(r=>lane(current(r))===lane(event) && current(r).posted>event.posted)) return;
  w.queue.push(event);
}
function delivered(w, id) {
  if (w.queue[0]?.id !== id || w.sent.includes(id)) return false;
  w.sent = w.sent.slice(-249).concat(id);
  return true;
}
function acknowledge(w,id,now,pin=false) {
  if (w.queue[0]?.id !== id) return false;
  delivered(w,id);
  const event=w.queue.shift();
  event.readAt=now;
  if (event.kind==='plan' || event.kind==='rollout') {
    if (pin || event.at>now) w.floating=event;
  }
  return true;
}
async function poll(w,{now=Date.now(),request=fetch,claude=false,save=()=>{}}={}) {
  if (w.attempted!=null && now>=w.attempted && now-w.attempted<INTERVAL) return false;
  w.started ??=now;
  w.attempted=now;
  save();
  const errors=[];
  const channels=[
    ['WhenReset','latestChecked',latest(request).then(d=>candidates(d,claude))],
    ['QuotaWire','wireChecked',download(WIRE,request).then(wirePosts)],
    ['Codex Resets','archiveChecked',json(ARCHIVE,request).then(archivePosts)]
  ];
  const results=await Promise.allSettled(channels.map(([, ,p])=>p));
  const refs=new Map();
  function remember(entry,source) {
    const ref=status(entry?.url);
    if (!ref || ref.posted>now+60000 || (!claude && ref.product==='Claude Code')) return;
    if (ref.posted<now-30*DAY && !(entry.deadline>now)) return;
    const prev=refs.get(ref.id);
    const sources=[...new Set([...(prev?.sources||[]),...(source?[source]:entry.sources||[])])];
    refs.set(ref.id,{...prev,...entry,...ref,sources});
    const old=w.recent.find(e=>e.id===ref.id);
    if (old) old.sources=[...new Set([...(old.sources||[]),...sources])];
  }
  for (const e of w.retry) remember(e);
  results.forEach((r,i)=>{
    const [name,key]=channels[i];
    if (r.status==='fulfilled') {
      r.value.forEach(ref=>remember(ref,name));
      w[key]=now;
    } else errors.push(name+' 暂不可用');
  });
  if (results.some(r=>r.status==='fulfilled')) w.checked=now;
  // Old builds marked even unrecognised or truncated text as verified.
  // Keep delivered posts and samples but rebuild the classification cache.
  if (w.rules!==RULES) {
    w.verified=Object.fromEntries(w.recent.map(e=>[e.id,now]));
    w.rules=RULES;
  }
  const unseen=[...refs.values()].filter(r=>!Object.hasOwn(w.verified,r.id) && !w.recent.some(e=>e.id===r.id))
    .sort((a,b)=>b.posted-a.posted);
  w.retry=[];
  const found=[];
  let budget=12;
  await Promise.all(unseen.map(async ref=>{
    const evidence=[ref.wire||'',ref.archive||''].join('\n');
    if ((ref.next>now && ref.evidence===evidence) || budget--<=0) {
      w.retry.push(ref);
      return;
    }
    function defer(reason,delay) {
      // Revisit ambiguous text when the evidence changes, even within backoff.
      w.retry.push({...ref,reason,evidence,next:now+delay});
    }
    try {
      const data=await json('https://publish.x.com/oembed?url='+encodeURIComponent(ref.url)+'&omit_script=true',request);
      const excerpt=embedText(data,ref);
      const full=completeText(ref,excerpt);
      if (!full) return defer('等待长帖全文核对',now-ref.posted<DAY ? INTERVAL : DAY);
      const event=classify(ref,full.extended ? ref.wire : full.text);
      if (!event || (full.extended && (event.kind!=='plan' || classify(ref,full.text)?.kind!=='plan'))) {
        return defer('未找到明确重置表述',now-ref.posted<DAY ? hour : DAY);
      }
      if (full.extended) {
        event.extended=true;
        event.text=full.text.length<=2600 ? full.text : full.text.slice(0,1150)+' … '+full.text.slice(-1400);
        // A time inferred from the extra tail cannot start a countdown.
        if (event.at) { event.at=null; event.timing=null; event.body='长帖已预告重置，请查看原帖核对时间。'; }
      }
      found.push(event);
      w.verified[ref.id]=now;
    } catch { defer('X 原帖暂不可读',now-ref.posted<DAY ? INTERVAL : 3*hour); }
  }));
  w.retry.sort((a,b)=>b.posted-a.posted);
  w.retry=w.retry.slice(0,60);
  const pending=w.retry.filter(r=>now-r.posted<DAY && r.reason!=='未找到明确重置表述');
  if (pending.length) errors.push(pending.length+' 条新原帖待核对');
  w.errors=errors;
  w.recent=[...found,...w.recent].sort((a,b)=>b.posted-a.posted).slice(0,100);
  reconcile(w,now);
  for (const event of found.sort((a,b)=>a.posted-b.posted)) enqueue(w,event,now);
  w.verified=Object.fromEntries(Object.entries(w.verified).slice(-400));
  save();
  return true;
}
module.exports={LATEST,WIRE,ARCHIVE,INTERVAL,RULES,local,status,latest,candidates,wirePosts,archivePosts,completeText,embedText,deadlineInText,classify,init,reconcile,enqueue,delivered,acknowledge,poll};

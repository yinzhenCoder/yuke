'use strict';

// Discovery is untrusted. Only the X embed for a canonical, allow-listed status
// can supply notification text. No cookies, local user data or model calls.
const LATEST = 'https://whenreset.app/api/v1/latest.json';
const WIRE = 'https://quotawire.com/feed.xml';
const INTERVAL = 300000;
const { groupRounds } = require('./rounds.cjs');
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
    if (ref && ref.id === id && ref.product === 'Codex') refs.push(ref);
  }
  return refs;
}
function embedText(data, ref) {
  const actual = status(data?.url);
  const author = data?.author_url?.match(/^https:\/\/(?:www\.)?(?:x|twitter)\.com\/(\w+)\/?$/i)?.[1]?.toLowerCase();
  if (!actual || actual.id !== ref.id || actual.author !== ref.author || author !== ref.author) throw Error('原帖作者或 ID 不匹配');
  const html = data.html?.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1];
  if (!html) throw Error('原帖正文暂时不可读');
  return html.replace(/<[^>]*>/g,' ').replace(/https?:\/\/\S+/g, '')
    .replace(/&#39;|&apos;|’/gi,"'").replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim();
}
function timingInText(text, posted) {
  // Compute "tomorrow" in the author's explicitly stated time zone, not in UTC+8.
  const sentences=text.split(/[.!?]\s+/).filter(s=>/\breset(?:s|ting)?\b/i.test(s));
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
  const s = text.toLowerCase();
  if (!s || /\b(?:maybe|perhaps|rumou?rs?|might|hypothetical|just kidding|not (?:a |going to )?reset(?! card| credit)|no (?:more )?reset(?! card| credit)|no plans|wish|should we|would you|do you want|won't reset|don't reset|can't reset|password|reset (?:your |my )?(?:account|password|key|context|settings))\b/.test(s)) return null;
  if (ref.author === 'openaidevs' && !/\bcodex\b/.test(s)) return null;
  if (/\b(?:battery|uptime|context window|weekly reset|5.hour window|if we reset|my quota|my limits|joking|unconfirmed|we may|might|isn't|wasn't|not yet|has not|hasn't|without a reset)\b/.test(s)) return null;
  const card = /\b(?:banked resets?|reset (?:credits?|cards?|tokens?|bank)|bank (?:a |your )?reset)\b/.test(s) &&
    !/\b(?:not (?:a )?|no (?:need to use )?(?:a )?)(?:banked reset|reset (?:card|credit))/.test(s);
  const future = /\b(?:will|going to|tomorrow|tonight|soon|later today|scheduled|rolling out|we'll|i'll)\b/.test(s);
  const back = /^(?:we're |you're |everyone(?:'s| is) )?back to 100\s*%/.test(s) ||
    /\b(?:usage|limits?|quotas?|codex)\b.{0,30}\bback to 100\s*%/.test(s);
  const complete = /\b(?:usage|limits?|quotas?|resets?)\b.{0,45}\b(?:landed|completed?|done|is live|restored|refilled|has been reset|have been reset|is online|now reset)\b/.test(s) ||
    /\b(?:we|i)(?:'ve| have| just)?(?: just)? reset (?:the |your |all |everyone's |codex |usage |rate )*(?:limits?|quotas?|usage)\b/.test(s) ||
    /\b(?:we|i) (?:just )?(?:did|shipped) a (?:full |global )?reset\b/.test(s);
  const done = back || (complete && !future);
  const planned = /\bresets?\b.{0,60}\b(?:lands?|landing|coming|scheduled|tomorrow|tonight|later today|rolls? out|rolling out|by \d|will happen|will be|on the way|incoming)\b/.test(s) ||
    /\b(?:we will|we'll|i will|i'll|going to|planning to|announcing|giving|getting|today is a|today's a|time for a)\b.{0,32}\bresets?\b/.test(s);
  const cardPlan=card && /\b(?:will|we'll|tomorrow|tonight|coming|scheduled|going to)\b/.test(s) &&
    !/\b(?:now available|just issued|already sent|is online|just landed)\b/.test(s);
  if (card && !cardPlan && !/\b(?:adding|giving|getting|given|granted|issued|activated|available|online|landed|added|rolling out|handing out|sent|received)\b/.test(s)) return null;
  if (!card && !done && !planned) return null;
  const kind = cardPlan ? 'plan' : card ? 'card' : done ? 'confirmed' : 'plan';
  // Do not let a third party invent a deadline absent from the post.
  const {at=null,timing=null} = (kind==='plan' && timingInText(text,ref.posted)) || {};
  const suffix = timing==='around' ? ' 左右' : timing==='at' ? '' : ' 前';
  const scope = [...new Set((text.match(/\b(?:Plus|Pro|Go|Business|Enterprise|Edu|Team|Max|Ultra|all (?:paid )?users)\b/g) || [])
    .filter(v => v !== 'Go' || /\b(?:Plus|Pro|plan|users)\b/.test(text)))];
  const detail = cardPlan ? (at ? '预计 ' + local(at) + suffix + '发放重置卡。' : '官方已预告发放重置卡。')+'等待官方确认。' :
    kind === 'card' ? '手动重置卡，不会自动使用。下方为官方说明。' :
    kind === 'confirmed' ? '官方已确认自动重置，无需用卡。个人余额以用量页为准。' :
    at ? '预计 ' + local(at) + suffix + '自动重置，无需用卡。尚未确认到账。' : '已预告自动重置，无需用卡。具体时间请看原帖。';
  return {
    id:ref.id, product:ref.product, url:ref.url, posted:ref.posted, kind, at, timing, sources:ref.sources || [], text:text.slice(0,2400),
    cardPlan,
    title:ref.product + ' · ' + ({card:'重置卡已发放',confirmed:'额外重置已生效',plan:cardPlan?'重置卡发放预告':'额外重置预告'})[kind],
    body:detail + (scope.length ? ' 原帖提及 ' + scope.join('、') + '。' : '')
  };
}
function init() {
  return { started:null, attempted:null, checked:null, errors:[], verified:{}, sent:[], retry:[], recent:[], queue:[], floating:null };
}
function enqueue(w, event, now) {
  const round=groupRounds(w.recent,now).find(r=>r.plan?.id===event.id || r.result?.id===event.id);
  if (round?.result && round.plan) {
    // If the app slept through both posts, never encourage spending after confirmation.
    w.queue = w.queue.filter(e => e.id!==round.plan.id);
    if (w.floating?.id===round.plan.id) w.floating = null;
  }
  if (w.sent.includes(event.id) || w.queue.some(e=>e.id===event.id)) return;
  if (event.kind === 'plan' && ((event.at && event.at <= now) || round?.result || round?.superseded)) return;
  if (event.posted < w.started && !(event.at > now)) return;
  w.queue.push(event);
}
function delivered(w, id) {
  if (w.queue[0]?.id !== id || w.sent.includes(id)) return false;
  w.sent = w.sent.slice(-249).concat(id);
  return true;
}
function acknowledge(w,id,now) {
  if (w.queue[0]?.id !== id) return false;
  delivered(w,id);
  const event = w.queue.shift();
  if (event.kind==='plan' && event.at > now) w.floating = event;
  return true;
}
async function poll(w, { now=Date.now(), request=fetch, claude=false, save=()=>{} }={}) {
  if (w.attempted != null && now >= w.attempted && now-w.attempted < INTERVAL) return false;
  w.started ??= now;
  w.attempted = now;
  save();
  const errors = [];
  const wireDue = !w.wireAttempt || w.wireAttempt > now || now-w.wireAttempt >= 3*INTERVAL;
  if (wireDue) { w.wireAttempt=now; save(); }
  const sources = await Promise.allSettled([
    latest(request).then(d=>candidates(d,claude)),
    ...(wireDue ? [download(WIRE,request).then(wirePosts)] : [])
  ]);
  const refs = new Map();
  function remember(ref,sources) {
    if (!ref || ref.posted > now+60000 || (!claude && ref.product === 'Claude Code')) return;
    if (ref.posted < Math.min(now-30*DAY,w.started) && !(ref.deadline > now)) return;
    const previous=refs.get(ref.id);
    ref.sources=[...new Set([...(previous?.sources||[]),...sources])];
    refs.set(ref.id,{...previous,...ref});
    const old=w.recent.find(e=>e.id===ref.id);
    if (old) old.sources=[...new Set([...(old.sources||[]),...ref.sources])];
  }
  for (const entry of w.retry) remember(status(entry.url),entry.sources||[]);
  sources.forEach((r,i) => {
    if (r.status === 'fulfilled') {
      r.value.forEach(ref=>remember(ref,[i===0?'WhenReset':'QuotaWire']));
      if (i===1) w.wireChecked=now;
      else w.latestChecked=now;
    } else if (i===0) errors.push('WhenReset 暂不可用');
  });
  if (w.wireChecked!==w.wireAttempt) errors.push('QuotaWire 暂不可用');
  const unseen = [...refs.values()].filter(r=>!Object.hasOwn(w.verified,r.id)).sort((a,b)=>b.posted-a.posted);
  const batch = unseen.slice(0,12);
  w.retry = unseen.slice(batch.length);
  const found = [];
  await Promise.all(batch.map(async ref => {
    try {
      const data = await json('https://publish.x.com/oembed?url='+encodeURIComponent(ref.url)+'&omit_script=true',request);
      const text = embedText(data,ref);
      const event = classify(ref,text);
      if (event) found.push(event);
      w.verified[ref.id] = now;
    } catch { w.retry.push(ref); }
  }));
  if (w.retry.length) errors.push(w.retry.length + ' 条原帖待核对');
  w.errors = errors;
  if (sources.some(s=>s.status==='fulfilled')) w.checked = now;
  w.recent = [...found,...w.recent].sort((a,b)=>b.posted-a.posted).slice(0,100);
  for (const event of found.sort((a,b)=>a.posted-b.posted)) enqueue(w,event,now);
  w.verified = Object.fromEntries(Object.entries(w.verified).slice(-400));
  save();
  return true;
}
module.exports = { LATEST,WIRE,INTERVAL,local,status,latest,candidates,wirePosts,embedText,deadlineInText,classify,init,enqueue,delivered,acknowledge,poll };

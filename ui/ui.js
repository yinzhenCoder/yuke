'use strict';
const $ = id => document.getElementById(id);
const api = window.yuke;
const paths = {
  history:'M3 11a9 9 0 1 1 2 7m-2-13v6h6m3-4v5l3 2',
  gear:'M10 3h4l.6 2.1 2 .9 2.1-1 2.6 3.6-1.6 1.9.1 2.4 1.6 1.9-2.4 3.8-2.5-.6-1.8 1-.6 2h-4.2L9 18.8l-2-1-2.2.7-2.3-3.8L4 13v-2.3L2.5 9 5 5l2.2 1L9 5.1ZM15.3 12a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 0 1 6.6 0',
  refresh:'M20.5 10a8.6 8.6 0 0 0-15-3.8L3 9m0-5v5h5m-4.5 5a8.6 8.6 0 0 0 15 3.8L21 15m0 5v-5h-5',
  minus:'M5 12h14', down:'m6 9 6 6 6-6', plus:'M5 12h14m-7-7v14',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6v6l4 2',
  bell:'M5 10a7 7 0 1 1 14 0c0 6 3 5 2 8H3c-1-3 2-2 2-8m5 11h4',
  check:'m5 12 5 5 9-10', back:'m15 5-7 7 7 7', close:'M6 6l12 12M6 18 18 6',
  bolt:'M14 2 4 14h7l-1 8 10-12h-7Z', folder:'M3 5h7l2 3h9v12H3Z',
  grip:'M9 6v.1m6-.1v.1M9 12v.1m6-.1v.1M9 18v.1m6-.1v.1',
  expand:'M14 4h6v6m0-6-6 6M4 14v6h6m-6 0 6-6', external:'M10 5H4v15h15v-6m-9 0L20 4m0 7V4h-7'
};
for (const el of document.querySelectorAll('[data-icon]')) {
  const name = el.dataset.icon;
  el.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' +
    (name === 'grip' ? 3 : 1.75) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
    paths[name] + '"/></svg>';
  if (el.title) el.setAttribute('aria-label', el.title);
}

const cn = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const dateTime = ms => cn.format(ms);
const speedNames = { default:'标准', fast:'快速', ultrafast:'极速' };
const displayName = model => model?.name.replace(/-(?=[A-Z][a-z])/g,' ') ?? '';
let state, page = 'home', toastTimeout;
function toast(text) {
  clearTimeout(toastTimeout);
  $('toast').textContent = text;
  $('toast').hidden = false;
  toastTimeout = setTimeout(() => { $('toast').hidden = true; }, 3500);
}
async function call(command, value) {
  const result = await api.call(command, value);
  if (result?.error) throw Error(result.error);
  return result?.value;
}
function setHidden(id, value) { $(id).hidden = !!value; }
function showPage(name) {
  page = name;
  $('toast').hidden = true;
  setHidden('panel', name === 'home');
  setHidden('home', name !== 'home');
  setHidden('settings', name !== 'settings');
  setHidden('logPage', name !== 'log');
  $('panelTitle').textContent=name==='log'?'重置日志':'设置';
  $('panel').style.maxHeight = Math.min(730, screen.availHeight - 30) + 'px';
  $('panel').scrollTop = 0;
}
function switchTab(tab) {
  if (tab === 'preset') call('models').catch(err=>toast(err.message));
  for (const button of document.querySelectorAll('[data-tab]')) {
    const selected = tab === button.dataset.tab;
    button.classList.toggle('active', selected);
    setHidden(button.dataset.tab + 'Tab', !selected);
  }
  $('panel').scrollTop = 0;
}
function countdown(el, minutes, mini) {
  const values=[Math.floor(minutes/1440),Math.floor(minutes/60)%24,minutes%60];
  const content=values.join('-');
  if (el.dataset.value===content) return;
  el.dataset.value=content;
  el.classList.toggle('long',values[0]>99);
  el.replaceChildren();
  values.forEach((value,i)=>{
    if (!value && (i!==2 || minutes>0)) return;
    const number=document.createElement(mini?'span':'strong');
    number.textContent=String(value);
    const unit=document.createElement('small');
    unit.textContent=['天','小时','分'][i];
    el.append(number,unit);
  });
}
function historyView(rounds) {
  function el(tag,label='',cls='') {
    const node=document.createElement(tag);
    node.textContent=label;
    node.className=cls;
    return node;
  }
  const list=$('history');
  $('roundCount').textContent='共 '+rounds.length+' 轮';
  $('logNote').hidden=!rounds.some(r=>r.plan?.before);
  if (!rounds.length) { list.textContent='暂无已核实的重置公告'; return; }
  const expanded=new Set([...list.querySelectorAll('details[open]')].map(d=>d.dataset.post));
  const suffix=e=>e.timing==='around'?' 左右':e.timing==='at'?'':' 前';
  const expected=e=>e.at?'预计 '+dateTime(e.at)+suffix(e):'官方暂未公布时间';
  function step(item,name,extra) {
    const block=el('div','','milestone'+(!item?' placeholder':''));
    const heading=el('div',name,'stepTitle');
    if(item){
      const original=el('button','原帖 ↗','postLink');
      original.dataset.act='original';
      original.dataset.id=item.id;
      heading.append(el('time',dateTime(item.posted)),original);
    }
    const subtitle=el('div',extra,'stepDetail');
    for (const source of item?.sources || []) {
      const link=el('button',source);
      link.dataset.act=source==='WhenReset'?'whenreset':source==='QuotaWire'?'wire':'codexArchive';
      subtitle.append(subtitle.textContent?' · ':'',link);
    }
    block.append(heading,subtitle);
    return block;
  }
  function readings(wrap,plan,result,rollout) {
    const samples=[];
    if (plan?.notified) {
      samples.push(['预告提醒时',plan.initial]);
      if(!plan.cardPlan && result?.kind!=='card') samples.push([result?'重置前':plan.closed?'末次读数':'最近读数',plan.before]);
    }
    if(rollout?.notified && !result) samples.push(['推送提醒时',rollout.initial]);
    if(result?.notified) samples.push([result.kind==='card'?'发卡提醒时':'确认提醒时',result.initial]);
    if(!samples.length) return;
    const buckets=new Map(samples.flatMap(([,s])=>s?.values.map(v=>[v.id,v.name])||[]));
    if(!buckets.size) return wrap.append(el('div','未记录个人额度','noSample'));
    for (const [id,label] of buckets) {
      const meter=el('div','','historyMeter');
      meter.append(el('div',label+'剩余','meterTitle'));
      const grid=el('div','','meterValues');
      for(const [title,sample] of samples) {
        const value=sample?.values.find(v=>v.id===id);
        const cell=el('div');
        cell.append(el('span',title),el('strong',value?value.remaining+'%':'—'),el('time',value?dateTime(sample.at):'未记录'));
        grid.append(cell);
      }
      meter.append(grid);wrap.append(meter);
    }
  }
  list.replaceChildren(...rounds.map(({plan,rollout,result,phase})=>{
    const current=result||rollout||plan;
    const isCard=result?.kind==='card'||plan?.cardPlan;
    const tag=phase==='archived'?'archived':result?isCard?'issued':'done':rollout?'inFlight':'waiting';
    const wrap=el('article','','round '+tag);
    const title=el('div',current.product+' · '+(isCard?'重置卡':'额外重置'),'roundTitle');
    const caption={plan:'已预告',waiting:'待确认',rollout:'推送中',archived:'未获确认',card:'已发放',confirmed:'已生效'};
    title.append(el('span',result?.previousScope?result.previousScope+' 已确认':caption[phase],'badge'));
    const timeline=el('div','','timeline');
    if(plan) timeline.append(step(plan,'发布预告',plan.extended?'长帖交叉核对':(result||rollout) && plan.at?expected(plan):''));
    if(rollout) timeline.append(step(rollout,'推送进展',rollout.context?'大部分已推送':rollout.at?expected(rollout):'推送中'));
    if(result) timeline.append(step(result,isCard?'发放重置卡':'确认生效',isCard?'手动使用':result.previousScope?'仅确认 '+result.previousScope:'官方确认'));
    else if(phase==='archived') timeline.append(step(null,'未见完成公告','已归档 · 无法确认个人到账'));
    else timeline.append(step(null,'等待官方确认',phase==='waiting'?'已过预计时间 · '+dateTime(current.at):rollout?'尚未确认全部完成':expected(plan)));
    wrap.append(title,timeline);
    readings(wrap,plan,result,rollout);
    for (const item of [plan,rollout,result]) {
      if(!item?.text) continue;
      const details=el('details');
      details.dataset.post=item.id;
      details.open=expanded.has(item.id);
      details.append(el('summary',item.kind==='plan'?'查看预告原文':'查看官方说明'),el('p',item.text));
      wrap.append(details);
    }
    return wrap;
  }));
}
let armed=false;
function presetUI() {
  const p=state.prefs;
  const available=p.showPreset && (p.useModel||p.useSpeed||p.useEffort);
  if (!available) armed=false;
  const info=[p.useModel && p.model,p.useEffort && p.effort,p.useSpeed && speedNames[p.speed]].filter(Boolean).join(' · ');
  $('preset').setAttribute('aria-pressed',String(armed));
  $('preset').firstElementChild.hidden=!available;
  $('presetName').textContent=available?'仅本次用预设':'设置对话预设';
  $('preset').title=available?info+' · 在终端中打开':'设置模型、思考等级和速度';
  $('chatLabel').textContent=armed?'预设新对话':'新对话';
  $('chatLabel').parentElement.title=armed?info:'在 ChatGPT 桌面端打开普通新对话';
  setHidden('presetBox',!p.showPreset);
}
function render(next) {
  const { event, timer, alert, compact, prefs, models, balances, busy, syncError, errors }=next;
  const changedCatalog = JSON.stringify(models) !== JSON.stringify(state?.models);
  const newAlert = alert && alert.id !== state?.alert?.id;
  if (newAlert || compact) { armed=false; showPage('home'); $('home').scrollTop=0; }
  if (event?.id !== state?.event?.id) $('quote').open=event?.kind==='card';
  $('quote').querySelector('summary').textContent=event?.extended?'查看交叉核对的长帖':event?.kind==='card'?'重置卡公告原文':'查看官方原文';
  state=next;
  const isClaude=event?.product==='Claude Code';
  const surface=$('surface');
  $('home').style.maxHeight=Math.min(750,screen.availHeight-30)+'px';
  $('checkInfo').classList.toggle('issue',!!errors.length);
  surface.classList.toggle('compact',compact);
  surface.classList.toggle('hasAlert',!!alert);
  surface.classList.toggle('cardNotice',event?.kind==='card' && !!(alert||next.pinned));
  surface.dataset.stage=timer?.stage ?? 'normal';
  setHidden('mini',!compact);
  setHidden('card',compact);
  const close=document.querySelector('[data-act=compact]');
  close.disabled=!!alert;
  close.title=next.tracking||next.pinned?'缩成悬浮条':'隐藏到托盘';
  close.setAttribute('aria-label',close.title);
  document.querySelector('.brand span:last-child').textContent=isClaude?'Claude Code':'Codex';
  const phase=next.phase;
  const round=next.rounds.find(r=>(r.result||r.rollout||r.plan).id===event?.id && !(r.result||r.rollout)?.context);
  const active=['plan','rollout','waiting'].includes(phase);
  const isCard=event?.cardPlan || event?.kind==='card';
  const timed=timer?.minutes>0 && active;
  const lastCheck=next.checked;
  const suffix=event?.timing==='around'?' 左右':event?.timing==='at'?'':' 前';
  const featured=!!(alert||next.pinned||next.tracking||active);
  const names={plan:'已预告',rollout:'推送中',confirmed:'已生效',waiting:'待确认',card:'已发放',archived:'未获确认'};
  const stamp=ms=>dateTime(ms).slice(-5);
  const stage=names[phase];
  surface.dataset.phase=phase||'idle';
  $('label').textContent=timed?(phase==='rollout'?'距预计推送完成':event.cardPlan?'距预计发卡时间':event.timing==='before'?'距预告截止时间':'距预计重置时间'):featured?(isCard?'官方重置卡':'官方额外重置'):'官方公告监听';
  setHidden('miniClose',!compact);
  const single=alert && next.pending===1 && alert.id!=='demo';
  const keep=single && active && !next.tracking;
  setHidden('dismiss',!keep);
  setHidden('pinResult',!(single && !active && !next.tracking));
  if (timed) {
    $('timer').classList.remove('words');
    countdown($('timer'),timer.minutes,false);
    countdown($('miniTime'),timer.minutes,true);
    $('target').textContent=dateTime(event.at)+suffix+'  (UTC+8)';
    $('miniOpen').title=event.product+' · '+stage+' · '+dateTime(event.at)+suffix+'（UTC+8）';
  } else {
    $('timer').className='row digits words';
    delete $('timer').dataset.value;
    $('timer').textContent=featured ? stage : next.checking?'正在核对':errors.length?'待核对':'监听中';
    const detail={plan:'具体时间待定',rollout:'等待完成公告',waiting:'预计时间已过 · 等待官方确认'};
    $('target').textContent=featured ? detail[phase]||dateTime(event.posted)+' 发布  (UTC+8)' : lastCheck?'上次检查 '+dateTime(lastCheck)+'  (UTC+8)':'等待首次检查';
    delete $('miniTime').dataset.value;
    const mini=document.createElement('small');
    mini.textContent=phase==='plan'?'时间待定':phase==='waiting'?'等公告':event?stamp(event.posted):'';
    $('miniTime').replaceChildren(phase==='card'?'已发卡':stage||'监听中',mini);
    $('miniOpen').title=event?event.product+' · '+stage+' · '+dateTime(event.posted)+'（UTC+8）':'展开';
  }
  const stages=$('stages');
  stages.hidden=!featured || isCard || alert?.id==='demo';
  const items=[['plan','预告'],['rollout','推送中'],['confirmed','官方确认']];
  stages.replaceChildren(...items.map(([key,label])=>{
    const step=document.createElement('li');
    const exists=!!round?.[key==='confirmed'?'result':key];
    step.textContent=label;
    if(phase===key) step.setAttribute('aria-current','step');
    else if(exists) step.className='recorded';
    else if(phase==='confirmed'||(phase==='rollout' && key==='plan')) step.hidden=true;
    return step;
  }));
  for (const hidden of stages.querySelectorAll('li[hidden]')) hidden.remove();
  if (stages.children.length<2) stages.hidden=true;
  $('noticeTitle').textContent=event ? (phase==='waiting'||phase==='archived'?event.product+' · 尚无完成公告':event.title) : '暂无可显示的公告';
  $('clues').textContent=event?.sources?.length?event.sources.join(' · ')+'   ›':'';
  $('clues').hidden=!event?.sources?.length;
  $('noticeBody').textContent=phase==='waiting'?'已过预计时间。仍在核对官方消息，个人额度请看用量页。':
    phase==='archived'?'上轮已归档，未找到明确的完成公告。':event ? event.body : '有新公告时，会在这里弹出并等你处理。';
  $('pending').textContent=next.pending>1?next.pending+' 条':alert?'未读':next.tracking?'悬浮中':featured?'已读':'上次公告';
  $('published').textContent=event?dateTime(event.posted)+' 发布 · UTC+8':'';
  $('originalText').textContent=event?.text || '';
  setHidden('quote',!event?.text);
  document.querySelector('.sourceLine').hidden=!event?.url;
  document.querySelector('[data-act=original]').dataset.id=event?.id || '';
  setHidden('ack',!alert);
  if (alert) $('ackLabel').textContent=next.pending>1?'已读，下一条':alert.id==='demo'?'结束预览':keep?(timed?'已读，保留倒计时':'已读，保留悬浮'):'已读，收回托盘';
  $('ack').dataset.act=keep?'pinResult':'ack';
  const count=[next.latestChecked,next.wireChecked,next.archiveChecked].filter(v=>v && v===lastCheck).length;
  $('checkInfo').textContent=next.checking?'正在核对公告…':lastCheck?stamp(lastCheck)+' 检查 · '+count+'/3 个来源':'等待首次检查';
  $('checkInfo').title='查看来源与待核对的原帖';
  $('checkNow').disabled=next.checking;
  $('uncertain').replaceChildren(...next.pendingPosts.map(post=>{
    const button=document.createElement('button');
    button.type='button'; button.dataset.act='original'; button.dataset.id=post.id;
    button.textContent=post.product+' · '+stamp(post.posted)+' '+(post.reason||'等待核对')+' ↗';
    return button;
  }));
  const primary=balances.find(b=>b.id.startsWith('codex/'))||balances[0];
  const balance=primary?.remaining;
  const valid=balance!=null;
  const percent=valid?balance+'%':'';
  $('miniPercent').textContent=percent|| (isClaude?'CC':'CX');
  $('quotaLabel').textContent=busy?'正在读取…':valid?primary.name+'剩余':'查看个人余额';
  $('quotaLabel').parentElement.title=balances.map(b=>b.name+' · '+(b.remaining==null?'未知':b.remaining+'%')).join('\n')
    + (next.syncedAt?'\n'+dateTime(next.syncedAt)+' 快照，点击再查':'仅点击后读取一次');
  $('percent').textContent=percent;
  setHidden('balanceRow',isClaude);
  setHidden('meter',!valid||isClaude);
  surface.dataset.balance=valid&&balance<=10?'urgent':valid&&balance<=30?'warn':'normal';
  surface.style.setProperty('--amount',valid?percent:timer?timer.percent+'%':'0%');
  const status=next.diskError||syncError||errors.join(' · ')||'';
  $('status').textContent=status;
  setHidden('status',!status);
  document.querySelector('.actions').hidden=isClaude;
  $('latestChecked').textContent=next.latestChecked?dateTime(next.latestChecked)+' · 每 5 分钟':'每 5 分钟';
  $('wireChecked').textContent=next.wireChecked?dateTime(next.wireChecked)+' · 每 5 分钟':'每 5 分钟';
  $('archiveChecked').textContent=next.archiveChecked?dateTime(next.archiveChecked)+' · 每 5 分钟':'每 5 分钟';
  $('sourceStatus').textContent=errors.join(' · ')||'按原帖 ID 去重。长帖需同时匹配 X 的开头和两份存档中的结尾。';
  $('modelState').textContent=next.loadingModels?'正在读取可用模型…':syncError;
  historyView(next.rounds);
  presetUI();
  $('folderLabel').textContent = prefs.folder ? prefs.folder.split(/[\\/]/).pop() || prefs.folder : '选择会话工作目录';
  $('folderLabel').title = prefs.folder || '默认在蹬了么的独立目录启动';
  document.querySelector('[data-act=clearFolder]').hidden = !prefs.folder;
  if (page==='settings' && changedCatalog) fillModels();
  fit();
  if (newAlert && alert.id!=='demo') {
    requestAnimationFrame(()=>requestAnimationFrame(()=>call('rendered',alert.id)));
  }
}
function fillModels() {
  const { prefs,models }=state;
  $('model').replaceChildren(...models.map(m=>new Option(displayName(m),m.id)));
  if (!models.some(m=>m.id===prefs.model)) $('model').add(new Option(prefs.model||'等待模型列表',prefs.model));
  $('model').value=prefs.model;
  fillChoices(prefs.speed,prefs.effort);
}
function fillChoices(speed,effort) {
  const all=state.models;
  const model=$('useModel').checked?all.find(m=>m.id===$('model').value):all.find(m=>m.preferred)||all[0];
  const tiers=['default',...(model?.tiers||[]).filter(t=>['fast','ultrafast'].includes(t))];
  const efforts=model?.efforts||[];
  const names={none:'关闭',minimal:'最低',low:'低',medium:'中',high:'高',xhigh:'超高',max:'Max',ultra:'Ultra'};
  $('speed').replaceChildren(...tiers.map(t=>new Option(speedNames[t],t)));
  $('speed').value=tiers.includes(speed)?speed:'default';
  $('effort').replaceChildren(...efforts.map(e=>new Option(names[e]||e,e)));
  $('effort').value=efforts.includes(effort)?effort:model?.defaultEffort||efforts[0]||'';
  $('useEffort').disabled=!efforts.length;
  $('useModel').disabled=$('useSpeed').disabled=!all.length;
  for (const [opt,field] of [['useModel','model'],['useEffort','effort'],['useSpeed','speed']]) {
    $(field).disabled=$(opt).disabled || !$(opt).checked;
  }
  updateCost();
}
function updateCost() {
  const fast=$('useSpeed').checked && $('speed').value!=='default';
  $('cost').textContent=fast?'加速会消耗更多额度。':'未勾选的项沿用 Codex 的默认设置。';
  $('cost').style.color=fast?'var(--amber)':'';
}
function settings(tab) {
  showPage('settings');
  switchTab(tab);
  for (const id of ['warn','urgent']) $(id).value = state.prefs[id];
  for (const id of ['sound','login','showPreset','claude','record','useModel','useSpeed','useEffort']) $(id).checked = state.prefs[id];
  fillModels();
}
$('showPreset').onchange = async () => {
  if (!$('showPreset').checked) {
    await call('hidePreset');
    toast('预设按钮已隐藏，不影响已打开的会话');
  }
};
$('model').onchange=() => fillChoices('default','');
for(const id of ['useModel','useSpeed','useEffort']) {
  $(id).onchange=()=>fillChoices($('speed').value,$('effort').value);
}
api.onLog(()=>showPage('log'));
api.onDisarm(()=>{ armed=false; if (state) presetUI(); showPage('home'); });
$('speed').onchange = updateCost;
document.addEventListener('click',async e=>{
  const button=e.target.closest('button');
  if (button?.dataset.tab) return switchTab(button.dataset.tab);
  const action=button?.dataset.act;
  if (!action) return;
  try {
    switch(action) {
      case 'back': showPage('home'); break;
      case 'sourcePage': settings('source'); break;
      case 'check':
        if (Date.now()<state.nextCheck) toast('刚刚检查过，下次检查 '+dateTime(state.nextCheck));
        else await call('check');
        break;
      case 'settingsPage': settings('alerts'); break;
      case 'presetPage': settings('preset'); break;
      case 'original': await call(action,button.dataset.id); break;
      case 'dismiss':
      case 'pinResult':
      case 'ack': await call(action,state.alert?.id); break;
      case 'log': showPage('log'); break;
      case 'togglePreset':
        if (state.prefs.useModel || state.prefs.useEffort || state.prefs.useSpeed) {
          armed=!armed;
          presetUI();
        } else settings('preset');
        break;
      case 'chat': {
        const preset=armed;
        armed=false;
        presetUI();
        await call(preset?'preset':'chat');
        break;
      }
      default: await call(action);
    }
  } catch(err) { toast(err.message); }
});
$('settings').onsubmit = async e => {
  e.preventDefault();
  try {
    await call('settings', {
      warn: +$('warn').value, urgent: +$('urgent').value, sound: $('sound').checked,
      login: $('login').checked, claude: $('claude').checked, showPreset: $('showPreset').checked,
      model: $('model').value, speed: $('speed').value, effort:$('effort').value,record:$('record').checked,
      useModel:$('useModel').checked, useSpeed:$('useSpeed').checked,useEffort:$('useEffort').checked
    });
    armed=false; presetUI(); showPage('home');
  } catch (err) { toast(err.message); }
};
window.addEventListener('keydown',e=>{
  if (e.key!=='Escape') return;
  if (page!=='home') showPage('home');
  else if (!state?.alert) void call('hide');
});
function fit() {
  const bounds = $('surface').getBoundingClientRect();
  api.resize(Math.ceil(bounds.width), Math.ceil(bounds.height));
}
new ResizeObserver(fit).observe($('surface'));
api.subscribe(render);
call('ready').catch(e => toast(e.message));

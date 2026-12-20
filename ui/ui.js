'use strict';
const $ = id => document.getElementById(id);
const api = window.yuke;
const paths = {
  history:'M3 11a9 9 0 1 1 2 7m-2-13v6h6m3-4v5l3 2',
  mark:'M20.8 11a9 9 0 1 1-9-8m.2 4v5l3 2m3-13q0 4 4 4-4 0-4 4 0-4-4-4 4 0 4-4Z',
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
      link.dataset.act=source==='WhenReset'?'whenreset':'wire';
      subtitle.append(subtitle.textContent?' · ':'',link);
    }
    block.append(heading,subtitle);
    return block;
  }
  function readings(wrap,plan,result) {
    const samples=[];
    if (plan?.notified) {
      samples.push(['预告提醒时',plan.initial]);
      if(!plan.cardPlan && result?.kind!=='card') samples.push([result||plan.closed?'重置前':'最近读数',plan.before]);
    }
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
  list.replaceChildren(...rounds.map(({plan,result,late,superseded})=>{
    const current=result||plan;
    const isCard=result?.kind==='card'||plan?.cardPlan;
    const wrap=el('article','','round '+(result?isCard?'issued':'done':'waiting'));
    const title=el('div',current.product+' · '+(isCard?'重置卡':'额外重置'),'roundTitle');
    title.append(el('span',result?isCard?'已发放':'已生效':superseded?'未核实':'待确认','badge'));
    const timeline=el('div','','timeline');
    if(plan) timeline.append(step(plan,'发布预告',result && plan.at?expected(plan):''));
    if(result) timeline.append(step(result,isCard?'发放重置卡':'确认生效',isCard?'手动使用':'自动重置'));
    else timeline.append(step(null,superseded?'未找到对应结果':'等待官方确认',late && !superseded?'已过预告时间 · '+dateTime(plan.at):expected(plan)));
    wrap.append(title,timeline);
    readings(wrap,plan,result);
    for (const item of [plan,result]) {
      if(!item?.text || (!isCard && !item.body?.includes('原帖提及'))) continue;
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
  if (newAlert || compact) { armed=false; showPage('home'); }
  if (event?.id !== state?.event?.id) $('quote').open=event?.kind==='card';
  $('quote').querySelector('summary').textContent=event?.kind==='card'?'重置卡公告原文':'查看官方原文';
  state=next;
  const isClaude=event?.product==='Claude Code';
  const surface=$('surface');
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
  const timed=timer && timer.minutes>0 && (alert || next.tracking);
  const lastCheck=Math.max(next.latestChecked||0,next.wireChecked||0);
  const suffix=event?.timing==='around'?' 左右':event?.timing==='at'?'':' 前';
  const featured=alert||next.pinned;
  $('label').textContent=timed?(event.timing==='before'?'距预告截止时间':event.cardPlan?'距预计发卡时间':'距预计重置时间'):featured?event.kind==='card'?'官方重置卡':'官方额外重置':'官方公告监听';
  setHidden('miniClose',!next.pinned);
  setHidden('pinResult',!(alert && next.pending===1 && event.kind!=='plan' && !next.tracking));
  if(next.pinned) {
    delete $('miniTime').dataset.value;
    const time=document.createElement('small');
    time.textContent=dateTime(event.posted).slice(-5);
    $('miniTime').replaceChildren(event.kind==='card'?'已发卡':'已生效',time);
    $('miniOpen').title=event.title+' · '+dateTime(event.posted)+'（UTC+8）';
  }
  if (timed) {
    $('timer').classList.remove('words');
    countdown($('timer'),timer.minutes,false);
    countdown($('miniTime'),timer.minutes,true);
    $('target').textContent=dateTime(event.at)+suffix+'  (UTC+8)';
    $('miniOpen').title=event.product+' · '+dateTime(event.at)+suffix+'（UTC+8）';
  } else {
    $('timer').className='row digits words';
    delete $('timer').dataset.value;
    $('timer').textContent=featured ? event.kind==='confirmed'?'已生效':event.kind==='card'?'已发放':timer?'等待确认':'时间待定'
      : next.checking?'正在核对':errors.length?'等待重试':'监听中';
    $('target').textContent=featured?dateTime(event.posted)+' 发布  (UTC+8)':lastCheck?'上次检查 '+dateTime(lastCheck)+'  (UTC+8)':'等待首次检查';
  }
  $('noticeTitle').textContent=event ? event.title : '暂无可显示的公告';
  $('clues').textContent=event?.sources?.length?'线索 · '+event.sources.join(' + ')+'   ›':'';
  $('clues').hidden=!event?.sources?.length;
  $('noticeBody').textContent=event ? event.body : '有新公告时，会在这里弹出并等你确认。';
  $('pending').textContent=next.pending>1?next.pending+' 条':featured?'':next.tracking?'倒计时':'上次公告';
  $('published').textContent=event?dateTime(event.posted)+' 发布 · UTC+8':'';
  $('originalText').textContent=event?.text || '';
  setHidden('quote',!event?.text);
  document.querySelector('.sourceLine').hidden=!event?.url;
  document.querySelector('[data-act=original]').dataset.id=event?.id || '';
  setHidden('ack',!alert);
  if (alert) $('ackLabel').textContent=next.pending>1?'确认并查看下一条':alert.id==='demo'?'结束预览':timed?'知道了，保持倒计时':'知道了，收回托盘';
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
  $('wireChecked').textContent=next.wireChecked?dateTime(next.wireChecked)+' · 每 15 分钟':'每 15 分钟';
  $('sourceStatus').textContent=errors.join(' · ')||'两个来源按原帖 ID 去重，通过 X 公开接口核对作者和正文。';
  $('modelState').textContent=next.loadingModels?'正在读取可用模型…':syncError;
  historyView(next.rounds);
  presetUI();
  $('folderLabel').textContent = prefs.folder ? prefs.folder.split(/[\\/]/).pop() || prefs.folder : '选择会话工作目录';
  $('folderLabel').title = prefs.folder || '默认在重置了没的独立目录启动';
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
      case 'settingsPage': settings('alerts'); break;
      case 'presetPage': settings('preset'); break;
      case 'original': await call(action,button.dataset.id); break;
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

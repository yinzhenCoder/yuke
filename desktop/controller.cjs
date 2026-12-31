'use strict';
// One state machine for the Electron and system-WebView builds. The host owns
// native I/O. A notification counts as sent only after the popup has rendered.
const core = require('./engine.cjs');
const feed = require('./whenreset.cjs');
const quota = require('./quota.cjs');
const { groupRounds, latest } = require('./rounds.cjs');

function createController(store, host) {
  const clock = host.clock ?? Date.now;
  const { reveal, save } = host;
  let busy=false, loadingModels=false, syncError='', models=[], balances=[], syncedAt;
  let quitting=false, lastLaunch=0, ready=false, lastSent='', polling=false;
  let compact=!!store.watch.floating, preview=null, shownId, balanceRequest=0;
  let pinnedResult = null;
  const watch = store.watch;
  function activeAlert() { return watch.queue[0] || preview; }
  function clearBalance() {
    balanceRequest++;
    balances=[];
    syncedAt=null;
    syncError='';
  }
  function publish(force = false) {
    if (!ready || quitting || host.destroyed()) return;
    const now = clock();
    const alert = activeAlert();
    if (alert && shownId !== alert.id) { clearBalance(); pinnedResult=null; }
    const recent = quota.history(watch,now).filter(e => store.prefs.claude || e.product === 'Codex');
    const rounds = groupRounds(recent,now);
    const active=rounds.find(r=>!r.result && r.phase!=='archived');
    const shown=alert || watch.floating || pinnedResult || (active ? latest(active) : recent[0]);
    const event=recent.find(e=>e.id===shown?.id) || shown;
    const round=rounds.find(r=>latest(r).id===event?.id && !latest(r).context);
    const phase=round?.phase || event?.kind;
    const timer=event?.at && ['plan','rollout'].includes(phase)
      ? core.progress({at:event.at,duration:event.at-event.posted},store.prefs,now) : null;
    const pendingPosts=watch.retry.filter(e=>now-e.posted<86400000 && (store.prefs.claude || e.product==='Codex'))
      .map(({id,product,posted,sources,reason})=>({id,product,posted,sources,reason}));
    const state = {
      prefs:store.prefs, models, busy, loadingModels, syncError, balances, syncedAt, diskError:host.error(),
      event, timer, alert:alert ? {id:alert.id} : null, pending:watch.queue.length, compact:compact && !alert,
      latestChecked:watch.latestChecked, wireChecked:watch.wireChecked,
      errors:watch.errors, checking:polling, tracking:!!watch.floating, pinned:!!pinnedResult,
      rounds, phase, pendingPosts, archiveChecked:watch.archiveChecked,
      checked:watch.checked, nextCheck:(watch.attempted||0)+feed.INTERVAL
    };
    const json = JSON.stringify(state);
    if (!force && lastSent === json) return;
    lastSent = json;
    host.render(state);
    if (alert && shownId !== alert.id) {
      shownId = alert.id;
      reveal();
    } else if (!alert) shownId = null;
    host.tooltip(alert?.title || (watch.errors.length ? watch.errors.join(' · ') : '正在监听官方额外重置'));
  }
  function onRendered(id) {
    const event = watch.queue[0];
    if (!event || event.id !== id || !host.visible() || watch.sent.includes(id)) return;
    const title = event.title;
    const body = feed.local(event.posted) + '（UTC+8）' + event.body;
    // The visible, rendered, persistent popup is the delivery receipt even if
    // system banners are disabled. A restarted app restores it without a second beep.
    host.notify({ title, body, id, sound:store.prefs.sound });
    feed.delivered(watch,id);
    const current=quota.begin(watch,id,clock());
    save();
    if (current && store.prefs.record) void record(current,true);
  }
  let sampling=false;
  async function record(entry,initial=false) {
    if (!initial && (sampling || busy)) return;
    const stamp=balanceRequest;
    sampling=true;
    entry.lastAttempt=clock();
    if (initial) { busy=true; publish(); }
    try {
      const {limits}=await host.read({catalog:false,balance:true});
      if (!store.prefs.record || quitting) return;
      const now=clock();
      quota.snapshot(watch,entry.id,limits,now,initial);
      if (stamp===balanceRequest && host.visible()) {
        balances=core.normalize(limits);
        syncedAt=now;
      }
    } catch {
      if (initial && stamp===balanceRequest) syncError='未读到个人额度，可点击重试。';
    } finally {
      sampling=false;
      if (initial) busy=false;
      save();
      publish();
    }
  }
  async function heartbeat() {
    await check();
    if (store.prefs.record && !polling && !quitting) {
      const entry=quota.due(watch,clock());
      if (entry) await record(entry);
    }
    if (watch.floating && !watch.queue.length && groupRounds(watch.recent,clock()).some(r=>latest(r).id===watch.floating.id && r.phase==='archived')) {
      if (compact) hide();
      else { watch.floating=null; save(); }
    }
    if (host.visible() || watch.floating) publish();
  }
  async function check() {
    if (polling || quitting) return;
    if (watch.attempted && clock() >= watch.attempted && clock()-watch.attempted < feed.INTERVAL) return;
    polling = true;
    publish();
    try {
      await feed.poll(watch,{ now:clock(), request:host.request,
        claude:store.prefs.claude, save });
      if (!store.prefs.claude) watch.queue=watch.queue.filter(e=>e.product==='Codex');
      if (compact && !watch.queue.length && !watch.floating && !pinnedResult) hide();
      if (watch.queue.length) {
        compact=false;
        preview=null;
      }
    } catch {
      watch.errors=['暂时无法完成检查，将自动重试'];
    } finally {
      polling=false;
      save();
      publish();
    }
  }
  async function readLocal(catalog) {
    if (catalog ? loadingModels : busy) return;
    if (catalog) loadingModels=true;
    else busy=true;
    const ticket=balanceRequest;
    syncError='';
    publish();
    try {
      const result = await host.read({catalog,balance:!catalog});
      if (catalog) {
        models=result.models || [];
        if (!models.length) throw Error('未找到可用模型。');
        if (!store.prefs.model) store.prefs.model=(models.find(m=>m.preferred)||models[0]).id;
        save();
      } else if (ticket===balanceRequest) {
        balances=core.normalize(result.limits);
        syncedAt=clock();
        if (!balances.length) throw Error('账号未返回可用额度。');
        const plan=watch.recent.find(e=>e.product==='Codex' && e.kind==='plan' && !e.cardPlan && e.notified);
        if (store.prefs.record && plan) {
          quota.snapshot(watch,plan.id,result.limits,syncedAt,false);
          save();
        }
      }
    } catch (err) {
      if (catalog || ticket===balanceRequest) syncError=err.message;
    } finally {
      if (catalog) loadingModels=false;
      else busy=false;
      publish();
    }
  }
  function expand() {
    if (!ready) return;
    compact=false;
    publish(true);
    reveal(true);
  }
  function hide() {
    if (activeAlert()) return reveal();
    watch.floating=null;
    pinnedResult=null;
    compact=false;
    clearBalance();
    if (ready && !quitting) host.disarm();
    host.hide();
    save();
  }
  function collapse() {
    if (activeAlert()) return reveal();
    if (!watch.floating && !pinnedResult) return hide();
    compact=true;
    publish();
  }

  async function action(type, payload) {
    switch (type) {
      case 'ready':
        ready=true;
        publish(true);
        if (watch.floating && !activeAlert()) reveal();
        if (host.autoPoll) void heartbeat();
        break;
      case 'rendered': onRendered(payload); return;
      case 'check': await check(); return;
      case 'compact': collapse(); return;
      case 'hide': hide(); return;
      case 'expand': expand(); break;
      case 'balance': if (!busy) await readLocal(false); break;
      case 'models': if (!models.length) await readLocal(true); break;
      case 'pinResult': {
        const event=watch.queue[0];
        if (!event || event.id!==payload || watch.queue.length!==1 || watch.floating) return;
        if (!feed.acknowledge(watch,payload,clock(),true)) return;
        if (!watch.floating) pinnedResult=event;
        compact=true;
        break;
      }
      case 'dismiss': {
        if (watch.queue[0]?.id!==payload || watch.queue.length!==1) return;
        const prior=watch.floating;
        if (!feed.acknowledge(watch,payload,clock())) return;
        watch.floating=prior;
        collapse();
        break;
      }
      case 'ack':
        if (preview && preview.id===payload) preview=null;
        else if (!feed.acknowledge(watch,payload,clock())) return;
        save();
        if (!activeAlert()) collapse();
        break;
      case 'settings': {
        const prior=store.prefs;
        const next=core.validatePrefs(payload,prior,models);
        if (prior.login!==next.login) await host.login(next.login);
        store.prefs=next;
        if (!next.claude) {
          watch.queue=watch.queue.filter(e=>e.product==='Codex');
          if (watch.floating?.product==='Claude Code') watch.floating=null;
          if (pinnedResult?.product==='Claude Code') pinnedResult=null;
        }
        break;
      }
      case 'hidePreset': store.prefs.showPreset=false; break;
      case 'folder': {
        const folder = await host.pickFolder();
        if (folder) store.prefs.folder=folder;
        break;
      }
      case 'clearFolder': store.prefs.folder=''; break;
      case 'original': {
        const event=[...watch.queue,watch.floating,...watch.recent,...watch.retry].find(e=>e?.id===payload);
        const post=feed.status(event?.url);
        if (!post || post.id!==payload) throw Error('原帖链接不可用。');
        await host.open(post.url);
        break;
      }
      case 'whenreset': await host.open('https://whenreset.app/api/'); break;
      case 'wire': await host.open('https://quotawire.com/'); break;
      case 'codexArchive': await host.open('https://codex-resets.com/'); break;
      case 'claudeArchive': await host.open('https://claude-resets.com/'); break;
      case 'usage': await host.open('https://chatgpt.com/codex/settings/usage'); break;
      case 'chat':
      case 'preset':
        if (clock()-lastLaunch < 1200) return;
        lastLaunch=clock();
        try {
          if (type==='preset') {
            if (!store.prefs.showPreset || !core.hasPreset(store.prefs)) throw Error('请先勾选预设。');
            if (!models.length) await readLocal(true);
            if (!models.length) throw Error(syncError || '请先读取可用模型。');
            await host.launch(models,store.prefs);
          } else await host.open('codex://threads/new');
        } catch (e) {
          throw Error(type==='preset' ? (e.code ? '无法启动终端，请检查本机 Codex 安装。' : e.message)
            : '请安装支持新对话链接的 ChatGPT 桌面端。');
        }
        break;
      case 'demo':
        if (!activeAlert()) preview={id:'demo',kind:'plan',product:'Codex',title:'预览 · 额外重置预告',
          body:'这是提醒效果预览，没有新重置消息。',posted:clock()-36000000,at:clock()+6300000};
        break;
      case 'quit': host.quit(); return;
      default: throw Error('不支持此操作。');
    }
    save();
    publish();
  }
  return { check, heartbeat, publish, action, expand, hide, collapse, activeAlert,
    stop() { quitting=true; save(); }, isQuitting:()=>quitting };
}
module.exports = { createController };

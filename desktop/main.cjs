'use strict';
const { app, net, Notification, BrowserWindow, ipcMain, Menu, Tray, nativeImage, powerMonitor, screen, shell, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const core = require('./engine.cjs');
const { locateCodex, readAccount } = require('./codex.cjs');
const { openPreset } = require('./launch.cjs');
const feed = require('./whenreset.cjs');
const quota = require('./quota.cjs');
const {groupRounds} = require('./rounds.cjs');
const {registerGuide,openGuide} = require('./guide.cjs');
const mac = process.platform === 'darwin';
const root = path.join(__dirname, '..');

function boot(test) {
  const dir = test?.dir ?? app.getPath('userData');
  const file = path.join(dir, 'state.json');
  let store = core.fresh();
  let diskError = '';
  let snapshot = '';
  fs.mkdirSync(dir, { recursive: true });
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    store = core.restore(saved);
  } catch (e) {
    if (e.code !== 'ENOENT') {
      diskError = '配置无法读取，已恢复默认值。';
      try { fs.copyFileSync(file, file + '.backup-' + Date.now()); } catch { /* keep working in memory */ }
    }
  }
  function save() {
    const json = JSON.stringify(store);
    if (snapshot === json) return;
    try {
      fs.writeFileSync(file + '.tmp', json, { mode: 0o600 });
      fs.renameSync(file + '.tmp', file);
      snapshot = json;
    } catch { diskError = '本地保存失败，请检查磁盘权限。'; }
  }
  const clock = test?.now ?? Date.now;
  let busy = false, loadingModels = false, syncError = '', models = [], exe, balances = [], syncedAt;
  let quitting = false, tray, lastLaunch = 0, ready = false, lastSent = '', polling = false;
  let compact = !!store.watch.floating, preview = null, desktopMessage, shownId, balanceRequest=0;
  let pinnedResult = null;
  const watch = store.watch;
  const win = new BrowserWindow({
    width: 368, height: 346, frame: false, transparent: true, alwaysOnTop: true,
    resizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
    show: false, hasShadow: false, backgroundColor: '#00000000', autoHideMenuBar: true,
    title: '重置了没', webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
      sandbox: true, nodeIntegration: false, backgroundThrottling: false
    }
  });
  win.setAlwaysOnTop(true, 'floating');
  if (mac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_web, _permission, respond) => respond(false));
  function position(width, height, initial = false) {
    const box = win.getBounds();
    const previous = initial ? store.position : { right: box.x + box.width, y: box.y };
    const area = (previous ? screen.getDisplayNearestPoint({ x: previous.right - 20, y: previous.y + 20 }) :
      screen.getPrimaryDisplay()).workArea;
    const right = previous?.right ?? area.x + area.width - 16;
    const y = previous?.y ?? area.y + 36;
    win.setBounds({
      width, height, x: Math.max(area.x, Math.min(right - width, area.x + area.width - width)),
      y: Math.max(area.y, Math.min(y, area.y + area.height - height))
    });
  }
  position(368, 346, true);
  function clampToDisplay() {
    const { width, height } = win.getBounds();
    position(width, height);
  }
  screen.on('display-removed', clampToDisplay);
  screen.on('display-metrics-changed', clampToDisplay);
  let movement;
  win.on('move', () => {
    clearTimeout(movement);
    movement = setTimeout(() => {
      if (win.isDestroyed()) return;
      const box = win.getBounds();
      store.position = { right: box.x + box.width, y: box.y };
      save();
    }, 250);
  });
  ipcMain.on('resize-widget', (event, width, height) => {
    if (event.sender !== win.webContents || !Number.isInteger(width) || !Number.isInteger(height)) return;
    if (width < 200 || width > 450 || height < 38 || height > 800) return;
    position(width, height);
  });
  function reveal(focus = false) {
    if (win.isMinimized()) win.restore();
    if (focus) { win.show(); win.focus(); } else win.showInactive();
    win.moveTop();
  }
  function activeAlert() { return watch.queue[0] || preview; }
  function clearBalance() {
    balanceRequest++;
    balances=[];
    syncedAt=null;
    syncError='';
  }
  function publish(force = false) {
    if (!ready || quitting || win.isDestroyed()) return;
    const now = clock();
    const alert = activeAlert();
    if (alert && shownId !== alert.id) { clearBalance(); pinnedResult=null; }
    if (watch.floating && watch.floating.at <= now) {
      watch.floating = null;
      save();
      if (compact && !alert) hide();
    }
    const recent = quota.history(watch,now).filter(e => store.prefs.claude || e.product === 'Codex');
    const shown = alert || watch.floating || pinnedResult || recent[0];
    const event = recent.find(e=>e.id===shown?.id) || shown;
    const timer = event?.at && (alert || watch.floating) ? core.progress({at:event.at, duration:event.at-event.posted},store.prefs,now) : null;
    const state = {
      prefs:store.prefs, models, busy, loadingModels, syncError, balances, syncedAt, diskError,
      event, timer, alert:alert ? {id:alert.id} : null, pending:watch.queue.length, compact:compact && !alert,
      latestChecked:watch.latestChecked, wireChecked:watch.wireChecked,
      errors:watch.errors, checking:polling, tracking:!!watch.floating, pinned:!!pinnedResult,
      rounds:groupRounds(recent,now)
    };
    const json = JSON.stringify(state);
    if (!force && lastSent === json) return;
    lastSent = json;
    win.webContents.send('state',state);
    if (alert && shownId !== alert.id) {
      shownId = alert.id;
      reveal();
    } else if (!alert) shownId = null;
    tray?.setToolTip('重置了没 · ' + (alert?.title || (watch.errors.length ? watch.errors.join(' · ') : '正在监听官方额外重置')));
  }
  function onRendered(id) {
    const event = watch.queue[0];
    if (!event || event.id !== id || !win.isVisible() || watch.sent.includes(id)) return;
    const title = event.title;
    const body = feed.local(event.posted) + '（UTC+8）' + event.body;
    // The visible, rendered, persistent popup is the delivery receipt even if
    // system banners are disabled. A restarted app restores it without a second beep.
    if (test) test.notify?.({title,body,id});
    else {
      try {
        if (Notification.isSupported()) {
          desktopMessage = new Notification({title,body,silent:true});
          desktopMessage.on('click',expand);
          desktopMessage.on('failed',()=>{ diskError='系统通知未送达，请检查通知权限。'; publish(); });
          desktopMessage.show();
        }
      } catch { diskError = '系统消息暂不可用，置顶提醒仍然有效。'; }
      if (store.prefs.sound) shell.beep();
    }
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
      exe ||= test ? 'test' : locateCodex();
      const {limits}=await (test?.read ?? readAccount)(exe,{catalog:false,balance:true});
      if (!store.prefs.record || quitting) return;
      const now=clock();
      quota.snapshot(watch,entry.id,limits,now,initial);
      if (stamp===balanceRequest && win.isVisible()) {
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
    if (win.isVisible() || watch.floating) publish();
  }
  async function check() {
    if (polling || quitting) return;
    if (watch.attempted && clock() >= watch.attempted && clock()-watch.attempted < feed.INTERVAL) return;
    polling = true;
    publish();
    try {
      await feed.poll(watch,{ now:clock(), request:test?.request ?? ((url,opts)=>net.fetch(url,opts)),
        claude:store.prefs.claude, save });
      if (!store.prefs.claude) watch.queue=watch.queue.filter(e=>e.product==='Codex');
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
      exe ||= test ? 'test' : locateCodex();
      const result = await (test?.read ?? readAccount)(exe,{ catalog,balance:!catalog });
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
      exe=null;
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
    if (ready && !quitting) win.webContents.send('disarm');
    win.hide();
    save();
  }
  function collapse() {
    if (activeAlert()) return reveal();
    if (!watch.floating && !pinnedResult) return hide();
    compact=true;
    publish();
  }
  win.on('close', e => {
    if (!quitting) { e.preventDefault(); collapse(); }
  });
  win.on('minimize', e => {
    if (activeAlert()) { e.preventDefault(); reveal(); }
  });
  app.on('before-quit', () => { quitting = true; save(); });
  app.on('second-instance', expand);
  app.on('activate', expand);

  async function action(type, payload) {
    switch (type) {
      case 'ready':
        ready=true;
        publish(true);
        if (watch.floating && watch.floating.at > clock()) reveal();
        if (!test) void heartbeat();
        break;
      case 'rendered': onRendered(payload); return;
      case 'compact': collapse(); return;
      case 'hide': hide(); return;
      case 'expand': expand(); break;
      case 'balance': if (!busy) await readLocal(false); break;
      case 'models': if (!models.length) await readLocal(true); break;
      case 'pinResult': {
        const event=watch.queue[0];
        if (!event || event.id!==payload || event.kind==='plan' || watch.queue.length!==1 || watch.floating) return;
        if (!feed.acknowledge(watch,payload,clock())) return;
        pinnedResult=event;
        compact=true;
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
        if (prior.login!==next.login && !test) {
          if (!app.isPackaged) throw Error('请在打包后的应用中设置登录自启。');
          app.setLoginItemSettings({openAtLogin:next.login});
        }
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
        const result=await dialog.showOpenDialog(win,{properties:['openDirectory'],title:'选择预设会话工作目录'});
        if (!result.canceled) store.prefs.folder=result.filePaths[0];
        break;
      }
      case 'clearFolder': store.prefs.folder=''; break;
      case 'original': {
        const event=[...watch.queue,watch.floating,...watch.recent].find(e=>e?.id===payload);
        const post=feed.status(event?.url);
        if (!post || post.id!==payload) throw Error('原帖链接不可用。');
        await shell.openExternal(post.url);
        break;
      }
      case 'whenreset': await shell.openExternal('https://whenreset.app/api/'); break;
      case 'wire': await shell.openExternal('https://quotawire.com/'); break;
      case 'codexArchive': await shell.openExternal('https://codex-resets.com/'); break;
      case 'claudeArchive': await shell.openExternal('https://claude-resets.com/'); break;
      case 'usage': await shell.openExternal('https://chatgpt.com/codex/settings/usage'); break;
      case 'chat':
      case 'preset':
        if (clock()-lastLaunch < 1200) return;
        lastLaunch=clock();
        try {
          if (type==='preset') {
            if (!store.prefs.showPreset || !core.hasPreset(store.prefs)) throw Error('请先勾选预设。');
            if (!models.length || !exe) await readLocal(true);
            if (!exe || !models.length) throw Error(syncError || '请先读取可用模型。');
            await (test?.launch ?? openPreset)(exe,models,store.prefs,dir);
          } else if (test) await test.launchDefault();
          else await shell.openExternal('codex://threads/new');
        } catch (e) {
          throw Error(type==='preset' ? (e.code ? '无法启动终端，请检查本机 Codex 安装。' : e.message)
            : '请安装支持新对话链接的 ChatGPT 桌面端。');
        }
        break;
      case 'demo':
        if (!activeAlert()) preview={id:'demo',kind:'plan',product:'Codex',title:'预览 · 额外重置预告',
          body:'这是提醒效果预览，没有新重置消息。',posted:clock()-36000000,at:clock()+6300000};
        break;
      case 'quit': app.quit(); return;
      default: throw Error('不支持此操作。');
    }
    save();
    publish();
  }
  ipcMain.handle('widget', async (event, command, value) => {
    if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) return;
    try { return { value: await action(command, value) }; }
    catch (error) { return { error: error.message }; }
  });
  if (!test) {
    const icon = nativeImage.createFromPath(path.join(root, 'assets', mac ? 'trayTemplate.png' : 'tray.png'));
    if (mac) icon.setTemplateImage(true);
    tray = new Tray(icon);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '查额度重置', click: () => { expand(); void check(); } },
      { label: '重置日志', click: () => { expand(); win.webContents.send('show-log'); } },
      { label: '使用说明', click: () => openGuide() },
      { label: '隐藏悬浮窗', click:hide },
      { type:'separator' },{ label:'退出重置了没', click:()=>app.quit() }
    ]));
    if (!mac) tray.on('click',expand);
    function wake() { publish(); void heartbeat(); }
    powerMonitor.on('resume',wake);
    powerMonitor.on('unlock-screen',wake);
    setInterval(heartbeat,5000);
  }
  win.loadFile(path.join(root,'ui','index.html'));
  return {win,check,heartbeat,publish,store,action,expand};
}
if (require.main === module) {
  registerGuide();
  app.setName('重置了没');
  // Keep the local history and single-instance lock of installations before the rename.
  const previousDir = path.join(app.getPath('appData'), '余刻');
  if (!fs.existsSync(path.join(app.getPath('userData'), 'state.json')) && fs.existsSync(path.join(previousDir,'state.json'))) {
    app.setPath('userData',previousDir);
  }
  if (!app.requestSingleInstanceLock()) app.quit();
  else {
    if (mac) app.dock?.hide();
    else app.setAppUserModelId('app.yuke.quota');
    app.whenReady().then(() => {
      Menu.setApplicationMenu(mac ? Menu.buildFromTemplate([{ role:'appMenu' }, { role:'editMenu' }]) : null);
      boot();
      if (process.argv.includes('--guide')) openGuide();
    });
  }
}
module.exports={boot};

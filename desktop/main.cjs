'use strict';
const { app, net, Notification, BrowserWindow, ipcMain, Menu, Tray, nativeImage, powerMonitor, screen, shell, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const core = require('./engine.cjs');
const { createController } = require('./controller.cjs');
const { locateCodex, readAccount } = require('./codex.cjs');
const { openPreset } = require('./launch.cjs');
const {registerGuide,openGuide} = require('./guide.cjs');
const mac = process.platform === 'darwin';
const root = path.join(__dirname, '..');
const { productName } = require('../package.json');
const { profileDirectory } = require('./profile.cjs');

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
  let tray, desktopMessage, exe;
  const win = new BrowserWindow({
    width: 368, height: 346, frame: false, transparent: true, alwaysOnTop: true,
    resizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
    show: false, hasShadow: false, backgroundColor: '#00000000', autoHideMenuBar: true,
    title: productName, webPreferences: {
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
  const controller=createController(store,{
    save, reveal, clock:test?.now, autoPoll:!test,
    error:()=>diskError, destroyed:()=>win.isDestroyed(), visible:()=>win.isVisible(),
    render:state=>win.webContents.send('state',state),
    disarm:()=>win.webContents.send('disarm'), hide:()=>win.hide(),
    tooltip:message=>tray?.setToolTip(productName+' · '+message),
    notify({title,body,id,sound}) {
      if (test) return test.notify?.({title,body,id});
      try {
        if (Notification.isSupported()) {
          desktopMessage = new Notification({title,body,silent:true});
          desktopMessage.on('click',expand);
          desktopMessage.on('failed',()=>{ diskError='系统通知未送达，请检查通知权限。'; publish(); });
          desktopMessage.show();
        }
      } catch { diskError = '系统消息暂不可用，置顶提醒仍然有效。'; }
      if (sound) shell.beep();
    },
    request:test?.request ?? ((url,opts)=>net.fetch(url,opts)),
    async read(options) {
      exe ||= test ? 'test' : locateCodex();
      try { return await (test?.read ?? readAccount)(exe,options); }
      catch (error) { exe=null; throw error; }
    },
    login(openAtLogin) {
      if (test) return;
      if (!app.isPackaged) throw Error('请在打包后的应用中设置登录自启。');
      app.setLoginItemSettings({openAtLogin});
    },
    async pickFolder() {
      const result=await dialog.showOpenDialog(win,{properties:['openDirectory'],title:'选择预设会话工作目录'});
      if (!result.canceled) return result.filePaths[0];
    },
    launch:(models,prefs)=>(test?.launch ?? openPreset)(exe || locateCodex(),models,prefs,dir),
    open:url=>test && url==='codex://threads/new' ? test.launchDefault() : shell.openExternal(url),
    quit:()=>app.quit()
  });
  const {check,heartbeat,publish,action,expand,hide,collapse,activeAlert}=controller;
  win.on('close', e => {
    if (!controller.isQuitting()) { e.preventDefault(); collapse(); }
  });
  win.on('minimize', e => {
    if (activeAlert()) { e.preventDefault(); reveal(); }
  });
  app.on('before-quit',controller.stop);
  app.on('second-instance', expand);
  app.on('activate', expand);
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
      { type:'separator' },{ label:'退出'+productName, click:()=>app.quit() }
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
  app.setName(productName);
  const current = app.getPath('userData');
  const profile = profileDirectory(current, app.getPath('appData'));
  if (profile !== current) app.setPath('userData',profile);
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

'use strict';
const {createController}=require('../desktop/controller.cjs');
const core=require('../desktop/engine.cjs');
const {argumentsFor}=require('../desktop/arguments.cjs');
const {modelOptions}=require('../desktop/models.cjs');
const invoke=(op,value=null)=>window.__TAURI__.core.invoke('widget',{op,value})
  .catch(message=>{ throw Error(String(message)); });
let render, log, disarm, controller, store, issue='', closing=false, visible=false;
let writing=Promise.resolve(), showing=Promise.resolve(), snapshot='', lastSize;
const report=error=>{ issue=error.message; controller?.publish(); };
function save() {
  const text=JSON.stringify(store);
  if (text===snapshot) return;
  snapshot=text;
  writing=writing.then(()=>invoke('save',text)).catch(e=>{snapshot=''; report(e);});
}
async function quit() {
  if (closing) return;
  closing=true;
  controller.stop();
  await writing;
  await invoke('quit');
}
const host={
  save, quit, autoPoll:true, destroyed:()=>closing, error:()=>issue,
  render:state=>render(state), disarm:()=>disarm(), visible:()=>visible,
  reveal(focus=false) {
    showing=invoke('show',focus).then(()=>{visible=true;}).catch(report);
  },
  hide() {visible=false; void invoke('hide').catch(report);},
  tooltip:title=>void invoke('tooltip',title).catch(report),
  notify:message=>void invoke('notify',message).catch(report),
  login:on=>invoke('login',on),
  pickFolder:()=>invoke('folder'),
  open:url=>invoke('open',url),
  launch:(models,prefs)=>invoke('launch',{args:argumentsFor(models,prefs),folder:prefs.folder}),
  async request(url) {
    const text=await invoke('request',url);
    return {ok:true,text:async()=>text};
  },
  async read({catalog}) {
    const data=await invoke('account',catalog);
    return catalog ? {models:modelOptions(data)} : {limits:data};
  }
};
async function start() {
  const initial=await invoke('load');
  issue=initial.warning||'';
  try { store=core.restore(initial.state || {}); }
  catch { throw Error('读取本机记录失败，已保留原始文件。'); }
  store.prefs.login=initial.login;
  if (initial.smoke) require('./smoke.cjs').setup(host);
  controller=createController(store,host);
  window.liteMenu=key=>{
    switch(key) {
      case 'tick': void controller.heartbeat(); break;
      case 'show': controller.expand(); break;
      case 'check': controller.expand(); void controller.check(); break;
      case 'log': controller.expand(); log(); break;
      case 'hide': controller.hide(); break;
      case 'collapse': controller.collapse(); break;
      case 'quit': void quit(); break;
    }
  };
  await controller.action('ready');
  if (lastSize) await invoke('resize',lastSize);
  if (initial.smoke) await require('./smoke.cjs').run(controller,store,invoke);
}
window.yuke={
  subscribe:cb=>{render=cb;}, onLog:cb=>{log=cb;}, onDisarm:cb=>{disarm=cb;},
  resize(width,height) {
    lastSize=[width,height];
    if (controller) void invoke('resize',lastSize).catch(report);
  },
  async call(type,value) {
    try {
      if (type==='ready') {
        try { await start(); }
        catch(e) { await invoke('startup_error',e.message); throw e; }
      } else {
        if (type==='rendered') await showing;
        await controller.action(type,value);
      }
    } catch (error) { return {error:error.message}; }
  }
};
document.addEventListener('mousedown',e=>{
  if (e.button===0 && e.target.closest('header,.grip') && !e.target.closest('button,input,select')) {
    e.preventDefault();
    void invoke('drag').catch(report);
  }
});
document.addEventListener('contextmenu',e=>e.preventDefault());

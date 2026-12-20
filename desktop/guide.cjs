'use strict';
const {app,protocol,session,BrowserWindow,shell,net}=require('electron');
const path=require('node:path');
const {pathToFileURL}=require('node:url');

const scheme='yuke-help';
const home=scheme+'://local/';
const root=path.resolve(__dirname,app.isPackaged?'../guide':'../preview/.vitepress/dist');
let guide,docs;
function registerGuide(){
  protocol.registerSchemesAsPrivileged([{scheme,privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);
}
function openExternal(url){
  const link=new URL(url);
  if (link.href==='https://github.com/yinzhenCoder/yuke' || link.protocol==='https:' && ['x.com','whenreset.app','quotawire.com','chatgpt.com','codex-resets.com','claude-resets.com'].includes(link.hostname)) {
    void shell.openExternal(link.href).catch(()=>{});
  }
}
function openGuide({show=true}={}) {
  if (guide && !guide.isDestroyed()) {
    if(show){guide.show();guide.focus();}
    return guide;
  }
  if(!docs) {
    docs=session.fromPartition('yuke-docs');
    docs.setPermissionRequestHandler((_w,_p,reply)=>reply(false));
    docs.protocol.handle(scheme,req=>{
      const url=new URL(req.url);
      const rel=url.pathname.slice(1)||'index.html';
      // Only VitePress build artifacts under the dedicated docs directory.
      if (url.host!=='local' || !/^[A-Za-z0-9_-][@A-Za-z0-9_./-]*\.(?:html|js|css|json|png|svg|woff2)$/.test(rel) ||
          rel.includes('..') || !['GET','HEAD'].includes(req.method)) return new Response('',{status:404});
      return net.fetch(pathToFileURL(path.join(root,rel)).href);
    });
  }
  const win=guide=new BrowserWindow({
    width:1200,height:850,minWidth:370,minHeight:480,title:'重置了没 · 使用说明',show:false,
    autoHideMenuBar:true,backgroundColor:'#fcfdfa',
    webPreferences:{session:docs,nodeIntegration:false,contextIsolation:true,sandbox:true}
  });
  win.webContents.setWindowOpenHandler(({url})=>{openExternal(url);return {action:'deny'};});
  win.webContents.on('will-navigate',(e,url)=>{
    if(!url.startsWith(home)){e.preventDefault();openExternal(url);}
  });
  if(show) win.once('ready-to-show',()=>win.show());
  win.on('closed',()=>{guide=null;});
  win.loadURL(home);
  return win;
}
module.exports={registerGuide,openGuide};

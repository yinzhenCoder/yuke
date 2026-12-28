'use strict';
const {app,BrowserWindow}=require('electron');
const path=require('node:path');
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const docs=path.resolve('docs');
const out=path.join(docs,'previews');
fs.mkdirSync(out,{recursive:true});
fs.mkdirSync('.tmp',{recursive:true});
const dir=fs.mkdtempSync(path.resolve('.tmp','boards-'));
app.setPath('userData',dir);
app.dock?.hide();
app.on("window-all-closed",()=>{});
const img=n=>'<img src="'+pathToFileURL(path.join(docs,n+'.png')).href+'">';
async function board(name,width,height,body){
  const win=new BrowserWindow({width,height,useContentSize:true,show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
  const file=path.join(dir,name+'.html');
  fs.writeFileSync(file,`<!doctype html><html lang="zh-CN"><meta charset="UTF-8">
  <style>
  *{box-sizing:border-box}
  body{margin:0;background:radial-gradient(ellipse 84% 110% at 0 0,#c3e1da,transparent),linear-gradient(145deg,#eff5ef,#e6efeb);color:#122f30;
  font:15px/1.65 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft Yahei",sans-serif;display:flex;align-items:center;justify-content:center;gap:38px;height:100vh}
  img{display:block;width:354px;filter:drop-shadow(0 12px 14px #012c291b)}
  section{width:325px}
  h1{font-size:27px;letter-spacing:-.6px;line-height:1.3;margin:6px 0 20px}
  small{color:#226c5e;font-weight:550;letter-spacing:.4px}
  section img{width:258px;margin:9px 0 1px -7px}
  h2{font-size:15px;font-weight:650;margin:0}
  article{border-top:1px solid #204f442a;padding:19px 0 16px}
  p{font-size:13px;margin:3px 0 0;color:#41615c}
  footer{font-size:12px;color:#52716a;margin-top:6px}
  figure{margin:0;text-align:center}figure h2{margin-bottom:7px;font-size:18px}figure{position:relative}
  figure+figure:before{content:"→";position:absolute;top:48%;left:-32px;font-size:24px;color:#47736b}
  </style><body>${body}</body></html>`);
  await win.loadFile(file);
  await win.webContents.executeJavaScript('Promise.all([...document.images].map(i=>i.decode())).then(()=>document.fonts.ready).then(()=>true)');
  const screenshot=await win.webContents.capturePage();
  fs.writeFileSync(path.join(out,name+'.png'),screenshot.toPNG());
  win.destroy();
}
app.whenReady().then(async()=>{
  const icon=pathToFileURL(path.resolve('preview/public/dengleme.svg')).href;
  const tray=pathToFileURL(path.resolve('assets/trayTemplate@2x.png')).href;
  await board('brand',780,470,`
    <style>
      body{background:radial-gradient(ellipse 72% 100% at 88% 100%,#8fcdb8,transparent),linear-gradient(117deg,#f3f6ee,#d2eee3);gap:74px}
      .identity{width:235px;text-align:center}
      .identity img{width:156px;height:156px;margin:0 auto 27px;filter:drop-shadow(0 14px 14px #00362b24)}
      .identity h1{font-size:40px;letter-spacing:2px;margin:0 0 6px;font-weight:700;color:#0a3735}
      .identity p{font-size:15px;letter-spacing:1px}
      .status{display:inline-flex;gap:12px;align-items:center;margin-top:27px;padding:8px 15px;border-radius:16px;background:#ffffff8f;color:#234642;font-size:13px;font-weight:500}
      .status img{width:17px;height:17px;margin:0;filter:none}
      .panel img{width:292px;filter:drop-shadow(0 14px 18px #00383024)}
    </style>
    <div class="identity">
      <img src="${icon}"><h1>蹬了么</h1><p>桌面额度重置提醒</p>
      <div class="status"><img src="${tray}">macOS　/　Windows</div>
    </div>
    <div class="panel">${img('alert')}</div>`);
  await board('notification',820,565,img('delivered')+'<section><small>蹬了么　/　桌面提醒</small><h1>从预告到重置生效</h1><article><h2>预告后 · 悬浮倒计时</h2>'+img('mini')+'<p>圆环显示剩余额度，右侧显示离预告时间还有多久。</p></article><article><h2>生效后 · 可选保留悬浮</h2>'+img('result-mini')+'<p>显示确认帖的发布时间和个人余额快照。<br>点 × 收起，回到后台监听。</p></article><footer>界面截图 · 余额为模拟数据 · 北京时间</footer></section>');
  await board('rounds',810,463,'<figure><h2>预告后，等待官方确认</h2>'+img('waiting')+'</figure><figure><h2>确认后，更新同一轮记录</h2>'+img('log')+'</figure>');
}).then(()=>app.quit(),e=>{console.error(e);app.exit(1)});

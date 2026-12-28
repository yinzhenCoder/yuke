'use strict';
const {app,BrowserWindow,nativeImage} = require('electron');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const work = path.resolve('.tmp','icons');
fs.mkdirSync(work,{recursive:true});
app.setPath('userData',work);
app.dock?.hide();

// The transparent vector is also used as the badge on the dark desktop header.
const vector=fs.readFileSync('assets/dengleme.svg','utf8');
const symbol=vector.slice(vector.indexOf('<defs>'),vector.indexOf('</svg>')).trim();
const tile=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <title>蹬了么</title>
  <defs>
    <linearGradient id="sky" x1=".25" y1="0" x2=".7" y2="1">
      <stop stop-color="#165958"/><stop offset=".55" stop-color="#073837"/><stop offset="1" stop-color="#041e26"/>
    </linearGradient>
    <linearGradient id="edge" x1="0" y1="0" x2=".2" y2="1">
      <stop stop-color="#47837e"/><stop offset=".45" stop-color="#125050"/><stop offset="1" stop-color="#02171d"/>
    </linearGradient>
  </defs>
  <rect x=".75" y=".75" width="126.5" height="126.5" rx="29.5" fill="url(#sky)" stroke="url(#edge)" stroke-width="1.5"/>
  <g transform="translate(12 12) scale(.81)">${symbol}</g>
</svg>\n`;
// Leave room around the native app tile. Website icons use the full square.
const appIcon=tile.replace('viewBox="0 0 128 128"','viewBox="-7 -7 142 142"');
const mono=vector.replace('stroke-width="5.6"','stroke-width="7.4"').replace(/url\(#[a-z]+\)/g,'black');
const resize=(image,size)=>image.resize({width:size,height:size,quality:'best'}).toPNG();
async function render(win,svg){
  const data='data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64');
  const result=await win.webContents.executeJavaScript(`(async()=>{
    const image=new Image(1024,1024);
    image.src=${JSON.stringify(data)};
    await image.decode();
    const canvas=document.createElement("canvas");
    canvas.width=canvas.height=1024;
    canvas.getContext("2d").drawImage(image,0,0,1024,1024);
    return canvas.toDataURL();
  })()`);
  return nativeImage.createFromDataURL(result);
}
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
  await win.loadURL('about:blank');
  const [logo,tray,web]=await Promise.all([appIcon,mono,tile].map(s=>render(win,s)));
  fs.writeFileSync('preview/public/dengleme.svg',tile);
  fs.writeFileSync('assets/tray.png',resize(web,32));
  fs.writeFileSync('assets/trayTemplate.png',resize(tray,17));
  fs.writeFileSync('assets/trayTemplate@2x.png',resize(tray,34));
  fs.writeFileSync(path.join(work,'logo.png'),resize(logo,420));
  const iconSet=path.join(work,'DengLeMe.iconset');
  fs.mkdirSync(iconSet,{recursive:true});
  for(const n of [16,32,128,256,512]){
    fs.writeFileSync(path.join(iconSet,'icon_'+n+'x'+n+'.png'),resize(logo,n));
    fs.writeFileSync(path.join(iconSet,'icon_'+n+'x'+n+'@2x.png'),resize(logo,2*n));
  }
  const sizes=[16,24,32,48,64,128,256];
  const header=Buffer.alloc(6+16*sizes.length);
  header.writeUInt16LE(1,2);header.writeUInt16LE(sizes.length,4);
  let offset=header.length;
  const pngs=sizes.map((n,index)=>{
    const bytes=resize(web,n);
    const start=6+16*index;
    header[start]=header[start+1]=n%256;
    header.writeUInt16LE(1,start+4);header.writeUInt16LE(32,start+6);
    header.writeUInt32LE(bytes.length,start+8);header.writeUInt32LE(offset,start+12);
    offset+=bytes.length;
    return bytes;
  });
  fs.writeFileSync('assets/icon.ico',Buffer.concat([header,...pngs]));
  if(process.platform==='darwin') execFileSync('iconutil',['--convert','icns','--output','assets/icon.icns',iconSet]);
  app.quit();
}).catch(err=>{console.error(err);app.exit(1)});

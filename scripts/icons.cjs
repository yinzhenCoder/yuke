'use strict';
// Render the same vector dial for both desktop platforms.
const { app, BrowserWindow, nativeImage } = require('electron');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const work = path.resolve('.tmp', 'icons');
fs.mkdirSync(work, {recursive:true});
app.setPath('userData', work);
app.dock?.hide();

function draw(template) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d');
  if (!template) {
    const bg = c.createLinearGradient(150,0,950,1050);
    bg.addColorStop(0, '#2c5058');
    bg.addColorStop(.5, '#142d38');
    bg.addColorStop(1, '#0d191f');
    c.fillStyle = bg;
    c.beginPath(); c.roundRect(46,46,932,932,215); c.fill();
    c.strokeStyle = '#719299'; c.lineWidth = 4; c.stroke();
    c.translate(512,512); c.scale(.79,.79); c.translate(-512,-512);
  }
  const paint = c.createLinearGradient(150,60,780,960);
  paint.addColorStop(0, '#deffed'); paint.addColorStop(.65, '#91f7cf'); paint.addColorStop(1, '#44cab9');
  c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = template ? 100 : 89;
  c.strokeStyle = template ? 'black' : paint;
  c.beginPath(); c.arc(484,543,392,-.13,4.74); c.stroke();
  c.beginPath(); c.moveTo(480,328); c.lineTo(480,549); c.lineTo(630,639); c.stroke();
  c.beginPath(); c.moveTo(790,10);
  c.bezierCurveTo(824,160,859,175,997,211);
  c.bezierCurveTo(859,247,824,262,790,412);
  c.bezierCurveTo(756,262,721,247,583,211);
  c.bezierCurveTo(721,175,756,160,790,10);
  c.fillStyle = template ? 'black' : '#ffefb6'; c.fill();
  return canvas.toDataURL();
}
app.whenReady().then(async () => {
  const win = new BrowserWindow({show:false});
  await win.loadURL('about:blank');
  const png = async template => nativeImage.createFromDataURL(await win.webContents.executeJavaScript('(' + draw + ')(' + template + ')'));
  const [logo, tray] = await Promise.all([png(false), png(true)]);
  const resize = (image, size) => image.resize({width:size,height:size,quality:'best'}).toPNG();
  fs.mkdirSync('assets', {recursive:true});
  fs.writeFileSync('assets/tray.png', resize(logo,32));
  fs.writeFileSync('assets/trayTemplate.png', resize(tray,17));
  fs.writeFileSync('assets/trayTemplate@2x.png', resize(tray,34));
  const iconSet = path.join(work, 'Yuke.iconset');
  fs.mkdirSync(iconSet, {recursive:true});
  for (const n of [16,32,128,256,512]) {
    fs.writeFileSync(path.join(iconSet, 'icon_' + n + 'x' + n + '.png'), resize(logo,n));
    fs.writeFileSync(path.join(iconSet, 'icon_' + n + 'x' + n + '@2x.png'), resize(logo,2*n));
  }
  const sizes = [16,24,32,48,64,128,256];
  const header = Buffer.alloc(6 + 16*sizes.length);
  header.writeUInt16LE(1,2); header.writeUInt16LE(sizes.length,4);
  let offset = header.length;
  const pngs = sizes.map((n, index) => {
    const bytes = resize(logo,n);
    const start = 6+16*index;
    header[start] = header[start+1] = n % 256;
    header.writeUInt16LE(1,start+4); header.writeUInt16LE(32,start+6);
    header.writeUInt32LE(bytes.length,start+8); header.writeUInt32LE(offset,start+12);
    offset += bytes.length;
    return bytes;
  });
  fs.writeFileSync('assets/icon.ico', Buffer.concat([header,...pngs]));
  if (process.platform === 'darwin') execFileSync('iconutil',['--convert','icns','--output','assets/icon.icns',iconSet]);
  app.quit();
}).catch(err => { console.error(err); app.exit(1); });

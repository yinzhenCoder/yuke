'use strict';
// Keep this build separate from the existing release pipeline until both
// platforms pass acceptance testing. No Electron or downloaded runtime.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { productName, version } = require('../package.json');
const root = path.resolve(__dirname,'..');
process.chdir(root);
const lite = path.join(root,'lite');
const web = path.join(lite,'frontend');
const options = process.argv.slice(2);
const target = options.find(a=>a.startsWith('--target='))?.slice(9) || '';
const win = target ? /^x86_64-pc-windows-(msvc|gnu|gnullvm)$/.test(target) : process.platform === 'win32';
if (target && !win) throw Error('不支持此交叉编译目标');
const liteName = productName+'轻量版';
const name = 'ResetYet-Lite-'+version+'-'+(win ? 'Windows-x64' : 'macOS-arm64');
const dist = path.resolve('dist','lite');
function run(cmd, args, cwd=lite) { execFileSync(cmd,args,{stdio:'inherit',cwd}); }
function stage() {
  const guide=path.resolve('preview/.vitepress/dist');
  if (!fs.existsSync(path.join(guide,'index.html'))) throw Error('请先运行 npm run docs:build');
  fs.rmSync(web,{ recursive:true, force:true });
  fs.cpSync(guide,web,{recursive:true});
  const widget=path.join(web,'widget');
  fs.cpSync('ui',widget,{recursive:true});
  fs.copyFileSync('assets/dengleme.svg',path.join(web,'assets/dengleme.svg'));
  fs.copyFileSync('LICENSE',path.join(web,'LICENSE.txt'));
  const page=path.join(widget,'index.html');
  const html=fs.readFileSync(page,'utf8')
    .replace("connect-src 'none'",'connect-src ipc: http://ipc.localhost https://ipc.localhost')
    .replace('<script defer src="ui.js">','<script defer src="bridge.js"></script>\n  <script defer src="ui.js">');
  fs.writeFileSync(page,html);
  require('../preview/node_modules/esbuild').buildSync({
    entryPoints:['lite/bridge.cjs'],outfile:path.join(widget,'bridge.js'),bundle:true,
    external:['node:crypto'],minify:true,platform:'browser',target:['safari16.4','chrome110']
  });
}
stage();
if (options.includes('--stage')) process.exit(0);
if (!win && (process.platform!=='darwin' || process.arch!=='arm64')) throw Error('Mac 轻量版须在 Apple 芯片上构建');
if (win && !target && process.arch!=='x64') throw Error('Windows 轻量版需要 x64 构建环境');
run('cargo',['build','--release','--locked',...(target ? ['--target',target] : [])]);
const executable=path.join(lite,'target',target,'release','reset-yet-lite'+(win?'.exe':''));
fs.mkdirSync(dist,{recursive:true});
const archive=path.join(dist,name+'.zip');
const staging=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'reset-lite-'));
try {
  if (win) {
    fs.copyFileSync(executable,path.join(staging,liteName+'.exe'));
    // MSVC links the loader statically. On GNU builds, include the small
    // runtime libraries next to the EXE, not the entire WebView2 runtime.
    const binary=fs.readFileSync(executable);
    if (binary.includes('WebView2Loader.dll')) {
      fs.copyFileSync(path.join(path.dirname(executable),'WebView2Loader.dll'),path.join(staging,'WebView2Loader.dll'));
    }
    if (binary.includes('libunwind.dll')) {
      const compiler=process.env.CC_x86_64_pc_windows_gnullvm || 'x86_64-w64-mingw32-clang';
      const lib=execFileSync(compiler,['-print-file-name=libunwind.a'],{encoding:'utf8'}).trim();
      if (!path.isAbsolute(lib)) throw Error('无法定位 LLVM 运行库');
      const tools=path.resolve(path.dirname(lib),'..');
      fs.copyFileSync(path.join(tools,'bin/libunwind.dll'),path.join(staging,'libunwind.dll'));
      fs.copyFileSync(path.join(tools,'../LICENSE.TXT'),path.join(staging,'LICENSE-LLVM.txt'));
    }
    fs.copyFileSync('LICENSE',path.join(staging,'LICENSE.txt'));
    if (process.platform==='win32') {
      run('powershell.exe',['-NoProfile','-Command',"Compress-Archive -Path .\\* -DestinationPath '"+archive.replaceAll("'","''")+"' -Force"],staging);
    } else {
      // macOS zip/ditto omit the UTF-8 name flag, which garbles Chinese names in Explorer.
      run('python3',['-m','zipfile','-c',archive,...fs.readdirSync(staging)],staging);
    }
  } else {
    const app=path.join(staging,liteName+'.app');
    const contents=path.join(app,'Contents');
    const bin=path.join(contents,'MacOS','reset-yet-lite');
    const resources=path.join(contents,'Resources');
    fs.mkdirSync(resources,{recursive:true});
    fs.mkdirSync(path.dirname(bin),{recursive:true});
    fs.copyFileSync(executable,bin);
    fs.copyFileSync('assets/icon.icns',path.join(resources,'icon.icns'));
    fs.copyFileSync('LICENSE',path.join(resources,'LICENSE.txt'));
    fs.writeFileSync(path.join(contents,'Info.plist'),`<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>reset-yet-lite</string>
<key>CFBundleIconFile</key><string>icon.icns</string>
<key>CFBundleIdentifier</key><string>${require('../lite/tauri.conf.json').identifier}</string>
<key>CFBundleName</key><string>${liteName}</string>
<key>CFBundleDisplayName</key><string>${liteName}</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
<key>CFBundleVersion</key><string>${version}</string>
<key>LSMinimumSystemVersion</key><string>13.3</string>
<key>LSUIElement</key><true/>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>`);
    run('/usr/bin/codesign',['--force','--sign','-',app]);
    run('/usr/bin/codesign',['--verify','--deep','--strict',app]);
    // This bundle contains regular files only. Keep Unix executable bits and
    // the UTF-8 flag, excluding Finder extended attributes from the archive.
    run('python3',['-m','zipfile','-c',archive,path.basename(app)],staging);
  }
} finally { fs.rmSync(staging,{recursive:true,force:true}); }
const bytes=fs.readFileSync(archive);
fs.writeFileSync(archive+'.sha256',createHash('sha256').update(bytes).digest('hex')+'  '+path.basename(archive)+'\n');
console.log(archive, (bytes.length/1048576).toFixed(2)+' MiB');

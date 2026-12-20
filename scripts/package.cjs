'use strict';
const { packager } = require('@electron/packager');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const electronVersion = require('electron/package.json').version;
const pkg = require('../package.json');
const out = path.resolve('dist');
const cache = path.resolve('.tmp/runtime');
const targets = {
  mac: ['darwin', 'arm64'], intel: ['darwin', 'x64'], win: ['win32', 'x64']
};
const args = process.argv.slice(2);
const builds = args.length ? args : process.platform === 'darwin' ? ['mac','win'] : ['win'];
function run(command, args, cwd = process.cwd()) {
  execFileSync(command, args, { stdio: 'inherit', cwd });
}
async function build(target) {
  const [platform, arch] = targets[target];
  const mac = platform === 'darwin';
  const runtime = 'electron-v' + electronVersion + '-' + platform + '-' + arch + '.zip';
  const file = path.join(cache, runtime);
  const cached = fs.existsSync(file);
  if (cached) {
    const actual = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    if (actual !== require('electron/checksums.json')[runtime]) throw Error('运行时校验失败 ' + runtime);
  }
  fs.mkdirSync(path.resolve('.tmp'),{ recursive:true });
  const source = fs.mkdtempSync(path.resolve('.tmp','stage-' + target + '-'));
  for (const folder of ['desktop','assets','ui']) fs.cpSync(folder, path.join(source,folder), { recursive:true });
  fs.cpSync(path.resolve('preview/.vitepress/dist'),path.join(source,'guide'),{recursive:true});
  fs.copyFileSync(path.resolve('LICENSE'),path.join(source,'LICENSE'));
  const { name, productName, description, main, version } = pkg;
  fs.writeFileSync(path.join(source,'package.json'), JSON.stringify({ name, productName, description, main, version, author:'yinzhenCoder', license:'MIT' }));
  fs.mkdirSync(out,{ recursive:true });
  // Keep the build away from Finder tags and file providers until after signing.
  const staging = mac ? fs.mkdtempSync(path.join(os.tmpdir(),'yuke-build-')) : out;
  const [built] = await packager({
    dir:source, out:staging, name:productName, platform, arch, electronVersion,
    electronZipDir: cached ? cache : undefined, appBundleId:'app.yuke.quota', appVersion:version,
    extendInfo:{ LSUIElement:true }, win32metadata:{ CompanyName:'yinzhenCoder', ProductName:productName },
    icon:path.resolve('assets/icon' + (mac ? '.icns' : '.ico')),
    prune:false, asar:true, overwrite:true, tmpdir:mac ? staging : path.resolve('.tmp','build-' + target)
  });
  const archive = path.join(out,'ResetYet-' + version + '-' + (mac ? 'macOS' : 'Windows') + '-' + arch + '.zip');
  if (mac) {
    const bundle = path.join(built,productName+'.app');
    for (const name of ['LICENSE','LICENSES.chromium.html']) {
      fs.copyFileSync(path.join(built,name),path.join(bundle,'Contents','Resources',name));
    }
    run('/usr/bin/codesign',['--force','--deep','--sign','-',bundle]);
    run('/usr/bin/codesign',['--verify','--deep','--strict',bundle]);
    run('/usr/bin/ditto',['-c','-k','--sequesterRsrc','--keepParent',bundle,archive]);
    run('/usr/bin/ditto',[built,path.join(out,path.basename(built))]);
    fs.rmSync(staging, { recursive:true, force:true });
  } else if (process.platform === 'win32') {
    run('powershell.exe',['-NoProfile','-Command',"Compress-Archive -Path .\\* -DestinationPath '" + archive.replaceAll("'","''") + "' -Force"], built);
  } else {
    run('zip',['-q','-r','-FS',archive,'.'],built);
  }
  console.log(archive);
}
(async () => {
  for (const target of builds) await build(target);
})().catch(error => { console.error(error); process.exitCode=1; });

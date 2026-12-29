'use strict';
// Local preparation is offline. Only the explicit upload command uses the COS SDK.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {version}=require('../package.json');
const project=path.resolve(__dirname,'..');
const defaultBase='https://dl.msfpswlai.cn/reset';
const basePattern=/^https:\/\/[a-z0-9.-]+\/reset$/;
const versionPattern=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const builds={mac:'macOS-arm64',windows:'Windows-x64'};

async function digest(readable) {
  const hash=createHash('sha256');
  let bytes=0;
  for await(const chunk of readable){hash.update(chunk);bytes+=chunk.length;}
  return {bytes,sha256:hash.digest('hex')};
}

async function prepare({dist=path.join(project,'dist'),tag='v'+version,base=defaultBase,notes,now=new Date()}={}) {
  if(!versionPattern.test(version)||tag!=='v'+version) throw Error('版本标签须与 package.json 一致');
  if(!basePattern.test(base)||new URL(base).href!==base) throw Error('下载地址须为 https://下载域名/reset');
  if(!notes) notes=JSON.parse(fs.readFileSync(path.join(__dirname,'notes.json'),'utf8'))[version];
  if(!Array.isArray(notes)||!notes.length||notes.some(line=>typeof line!=='string'||!line.trim())) throw Error('请补充当前版本更新说明');
  const files=[];
  const manifest={version,edition:'lite',publishedAt:now.toISOString(),changelog:notes,downloads:{}};
  for(const [platform,label] of Object.entries(builds)){
    const name='ResetYet-Lite-'+version+'-'+label+'.zip';
    const file=path.join(dist,'lite',name);
    const fd=fs.openSync(file,'r');
    const header=Buffer.alloc(4);
    try {fs.readSync(fd,header,0,4,0);} finally {fs.closeSync(fd);}
    if(header.readUInt32LE()!==0x04034b50) throw Error('无效的压缩包 '+name);
    const hash=await digest(fs.createReadStream(file));
    const url=base+'/lite/'+tag+'/'+name;
    manifest.downloads[platform]={url,...hash};
    files.push({file,name,key:'reset/lite/'+tag+'/'+name,url,...hash});
  }
  const dir=path.join(dist,'release','lite-'+tag);
  fs.mkdirSync(dir,{recursive:true});
  const checksums=files.map(f=>f.sha256+'  '+f.name+'\n').join('');
  const sums=path.join(dir,'SHA256SUMS.txt');
  fs.writeFileSync(sums,checksums);
  fs.writeFileSync(path.join(dir,'latest.json'),JSON.stringify(manifest,null,2)+'\n');
  files.push({file:sums,name:'SHA256SUMS.txt',key:'reset/lite/'+tag+'/SHA256SUMS.txt',url:base+'/lite/'+tag+'/SHA256SUMS.txt',...await digest(fs.createReadStream(sums))});
  return {manifest,files,dir};
}

// Provide a self-contained Nginx document root. No network or COS dependencies.
function stageDownloads({manifest,files,dir}) {
  const root=path.resolve(dir,'../../downloads/reset');
  const target=path.join(root,'lite','v'+manifest.version);
  fs.mkdirSync(target,{recursive:true});
  for(const {file,name} of files)
    fs.copyFileSync(file,path.join(target,name),fs.constants.COPYFILE_FICLONE);
  fs.copyFileSync(path.join(dir,'latest.json'),path.join(root,'latest.json'));
  return root;
}

async function verifyDownload(f,request=fetch) {
  const res=await request(f.url,{redirect:'error',signal:AbortSignal.timeout(300000)});
  if(!res.ok || !res.body || (await digest(res.body)).sha256!==f.sha256)
    throw Error('公网下载校验未通过 '+f.name);
}

function compareVersions(a,b) {
  if(!versionPattern.test(a)||!versionPattern.test(b)) throw Error('无效的版本号');
  const parts=b.split('.');
  return a.split('.').map((n,i)=>Number(n)-Number(parts[i])).find(n=>n!==0)||0;
}
async function publish(bundle,cos,{Bucket,Region},request=fetch) {
  if(!/^[a-z0-9-]+-\d+$/.test(Bucket)||!/^([a-z]+-)+[a-z0-9]+$/.test(Region)) throw Error('COS 桶或地域配置错误');
  const target={Bucket,Region};
  const {files,manifest}=bundle;
  let previous;
  try {previous=await cos.getObject({...target,Key:'reset/latest.json'});}
  catch(err){ if(err.statusCode!==404) throw err; }
  if(previous && compareVersions(JSON.parse(previous.Body.toString()).version,manifest.version)>=0)
    throw Error('已发布相同或更新的版本，停止发布');
  // Existing versioned objects may be reused only if they are byte-identical.
  for(const f of files) {
    let current;
    try {current=await cos.headObject({...target,Key:f.key});}
    catch(err){if(err.statusCode!==404) throw err;}
    if(current && current.headers['x-cos-meta-sha256']!==f.sha256) throw Error('同名文件内容不同，请递增版本号');
    if(!current) await cos.putObject({...target,Key:f.key,Body:fs.createReadStream(f.file),ContentLength:f.bytes,
      CacheControl:'public, max-age=31536000, immutable',ContentType:f.name.endsWith('.zip')?'application/zip':'text/plain; charset=utf-8',
      Headers:{'x-cos-meta-sha256':f.sha256,'x-cos-forbid-overwrite':'true'}});
    await verifyDownload(f,request);
  }
  // Promote only after both platforms and their checksums can be downloaded.
  await cos.putObject({...target,Key:'reset/latest.json',CacheControl:'no-cache, max-age=0, must-revalidate',
    ContentType:'application/json; charset=utf-8',Body:JSON.stringify(manifest,null,2)+'\n'});
}
async function main(){
  const mode=process.argv[2]||'prepare';
  if(!['prepare','publish','stage','verify'].includes(mode)) throw Error('未知操作');
  const env=process.env;
  const base=env.YUKE_DOWNLOAD_BASE||defaultBase;
  const bundle=await prepare({tag:env.YUKE_TAG,base});
  if(mode==='publish'){
    if(!env.YUKE_TAG||!env.COS_SECRET_ID||!env.COS_SECRET_KEY||env.YUKE_PUBLISH!=='true') throw Error('发布开关或凭据未配置');
    const COS=require('cos-nodejs-sdk-v5');
    const cos=new COS({SecretId:env.COS_SECRET_ID,SecretKey:env.COS_SECRET_KEY});
    await publish(bundle,cos,{Bucket:env.COS_BUCKET,Region:env.COS_REGION});
    console.log('COS 发布完成',base);
  } else if(mode==='stage') {
    console.log('本地下载目录，未上传',stageDownloads(bundle));
  } else if(mode==='verify') {
    for(const f of bundle.files) await verifyDownload(f);
    console.log('公网文件校验通过',base);
  } else console.log('本地生成版本清单与 SHA-256，未上传',bundle.dir);
}
if(require.main===module) main().catch(e=>{console.error(e.code||e.message);process.exitCode=1;});
module.exports={prepare,digest,publish,compareVersions,stageDownloads,verifyDownload,defaultBase};

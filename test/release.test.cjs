'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {prepare,stageDownloads,publish,compareVersions,defaultBase}=require('../deploy/release.cjs');
const {version}=require('../package.json');
const target={Bucket:'demo-123456',Region:'ap-shanghai'};
const latest='reset/latest.json';

async function fixtures(t) {
  const dist=fs.mkdtempSync(path.join(os.tmpdir(),'resetyet-test-'));
  t.after(()=>fs.rmSync(dist,{recursive:true,force:true}));
  fs.mkdirSync(path.join(dist,'lite'));
  for(const arch of ['macOS-arm64','Windows-x64'])
    fs.writeFileSync(path.join(dist,'lite','ResetYet-Lite-'+version+'-'+arch+'.zip'),Buffer.concat([Buffer.from([80,75,3,4]),Buffer.from(arch)]));
  return {dist,bundle:await prepare({dist})};
}

function cloud() {
  const data=new Map(), writes=[], reads=[];
  const get=Key=>{
    if(!data.has(Key)) throw Object.assign(Error('Missing'),{statusCode:404});
    return data.get(Key);
  };
  const cos={
    async getObject({Key}) {return {Body:get(Key).content};},
    async headObject({Key}) {return {headers:get(Key).headers};},
    async putObject({Key,Body,Headers}) {
      const content=typeof Body==='string'?Body:Buffer.from(await new Response(Body).arrayBuffer());
      data.set(Key,{content,headers:Headers});
      writes.push(Key);
    }
  };
  async function fetchFile(url,options) {
    assert.equal(options.redirect,'error');
    const key=new URL(url).pathname.slice(1);
    reads.push(key);
    return new Response(get(key).content);
  }
  return {data,writes,reads,cos,fetchFile};
}

test('two self-hosted downloads and checksum file match the public manifest',async t=>{
  const {bundle,dist}=await fixtures(t);
  assert.equal(defaultBase,'https://dl.msfpswlai.cn/reset');
  assert.equal(bundle.manifest.edition,'lite');
  const legacy=path.join(dist,'downloads/reset','v'+version);
  fs.mkdirSync(legacy,{recursive:true});
  fs.writeFileSync(path.join(legacy,'SHA256SUMS.txt'),'unchanged');
  const dir=stageDownloads(bundle);
  assert.equal(fs.readFileSync(path.join(legacy,'SHA256SUMS.txt'),'utf8'),'unchanged');
  for(const file of bundle.files){
    assert.equal(file.key,'reset/lite/v'+version+'/'+file.name);
    assert.equal(file.url,defaultBase+'/lite/v'+version+'/'+file.name);
  }
  assert.equal(dir,path.join(dist,'downloads/reset'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'latest.json'))),bundle.manifest);
  const sums=fs.readFileSync(path.join(dir,'lite','v'+version,'SHA256SUMS.txt'),'utf8');
  for(const platform of ['mac','windows']){
    const item=bundle.manifest.downloads[platform];
    const file=path.join(dist,'downloads',new URL(item.url).pathname);
    assert.equal(fs.statSync(file).size,item.bytes);
    assert.ok(item.url.startsWith(defaultBase+'/lite/v'+version+'/ResetYet-Lite-'+version+'-'));
    assert.ok(sums.includes(item.sha256+'  '+path.basename(file)+'\n'));
  }
});

test('a missing platform, invalid archive, tag mismatch or insecure URL stops publication',async t=>{
  const {dist,bundle}=await fixtures(t);
  await assert.rejects(prepare({dist,tag:'v0.0.0-invalid'}),/版本标签/);
  await assert.rejects(prepare({dist,base:'http://example.org/reset'}),/下载地址/);
  fs.writeFileSync(bundle.files[1].file,'oops');
  await assert.rejects(prepare({dist}),/无效的压缩包/);
  fs.unlinkSync(bundle.files[1].file);
  await assert.rejects(prepare({dist}),{code:'ENOENT'});
});

test('publish verifies all three files before promoting latest and refuses repeats or downgrades',async t=>{
  const {bundle}=await fixtures(t);
  const f=cloud();
  const keys=bundle.files.map(x=>x.key);
  await publish(bundle,f.cos,target,f.fetchFile);
  assert.deepEqual(f.reads,keys);
  assert.deepEqual(f.writes,[...keys,latest]);
  assert.deepEqual(JSON.parse(f.data.get(latest).content),bundle.manifest);
  await assert.rejects(publish(bundle,f.cos,target,f.fetchFile),/相同或更新/);
  f.data.set(latest,{content:JSON.stringify({version:'999.0.0'})});
  await assert.rejects(publish(bundle,f.cos,target,f.fetchFile),/相同或更新/);
  assert.equal(f.writes.length,4);
  assert.ok(compareVersions('1.10.1','1.9.9')>0);
});

test('download corruption keeps latest untouched, retry may reuse only identical files',async t=>{
  const {bundle}=await fixtures(t);
  const f=cloud();
  const previous={content:JSON.stringify({version:'0.0.0'})};
  f.data.set(latest,previous);
  await assert.rejects(publish(bundle,f.cos,target,async()=>new Response('bad bytes')),/校验未通过/);
  assert.equal(f.data.get(latest),previous);
  assert.equal(f.writes.length,1);
  const old=f.data.get(bundle.files[0].key);
  const metadata=old.headers;
  old.headers={};
  await assert.rejects(publish(bundle,f.cos,target,f.fetchFile),/同名文件/);
  old.headers=metadata;
  await publish(bundle,f.cos,target,f.fetchFile);
  assert.equal(f.writes.length,4);
  assert.equal(f.writes.at(-1),latest);
});

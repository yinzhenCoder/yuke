'use strict';
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const {defaultBase}=require('./release.cjs');

// Keep the online build separate from the app's offline VitePress guide.
const base=process.env.YUKE_DOWNLOAD_BASE || defaultBase;
if(!/^https:\/\/[a-z0-9.-]+\/reset$/.test(base) || new URL(base).href!==base)
  throw Error('下载地址须为 https://下载域名/reset');
execFileSync(process.execPath,[
  process.env.npm_execpath, '--prefix','preview','run','build','--',
  '--outDir',path.resolve(__dirname,'../dist/site')
],{cwd:path.resolve(__dirname,'..'),stdio:'inherit',env:{...process.env,VITE_YUKE_DOWNLOAD_BASE:base}});

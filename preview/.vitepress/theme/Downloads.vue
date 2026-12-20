<script setup>
import {ref,onMounted} from 'vue'
const base=import.meta.env.VITE_YUKE_DOWNLOAD_BASE
const current=ref(null)
const platforms=[['mac','macOS · Apple 芯片','macOS-arm64'],['windows','Windows · x64','Windows-x64']]
onMounted(async()=>{
  // Offline guides and unpublished sites do not contact a download server.
  if(!base || !/^https:\/\/[a-z0-9.-]+\/reset$/.test(base)) return
  try {
    const res=await fetch(base+'/latest.json',{credentials:'omit',cache:'no-cache',redirect:'error',signal:AbortSignal.timeout(9000)})
    if(!res.ok) return
    const data=await res.json()
    if(!/^\d+\.\d+\.\d+$/.test(data.version)) return
    for(const [k,,arch] of platforms){
      const file=data.downloads[k]
      if(file.url!==base+'/v'+data.version+'/ResetYet-'+data.version+'-'+arch+'.zip'||
        !/^[\da-f]{64}$/.test(file.sha256)||!(file.bytes>0)) return
    }
    current.value=data
  } catch { /* Leave the guide available if there is no published release. */ }
})
</script>
<template>
<section class="releaseLinks" v-if="current" aria-label="下载重置了没">
  <h3>下载重置了没 {{ current.version }}</h3>
  <div class="binaryLinks">
    <a v-for="[key,label] of platforms" :key="key" :href="current.downloads[key].url">
      <span>{{ label }} ↓</span>
      <small>ZIP · {{ (current.downloads[key].bytes / 1048576).toFixed(1) }} MB</small>
    </a>
  </div>
  <a class="more" :href="base+'/v'+current.version+'/SHA256SUMS.txt'" target="_blank" rel="noopener">SHA-256 校验文件 ↗</a>
  <details v-if="Array.isArray(current.changelog)"><summary>本次更新</summary>
    <ul><li v-for="line of current.changelog" :key="line">{{ line }}</li></ul>
  </details>
</section>
</template>
<style scoped>
.releaseLinks{margin:0 0 24px;padding:16px 0;border-top:1px solid var(--vp-c-divider)}
.releaseLinks h3{font-weight:600;margin:0 0 8px;font-size:15px}
.binaryLinks{display:flex;gap:8px;flex-wrap:wrap}
.binaryLinks a{display:grid;gap:3px;flex:1;min-width:158px;background:#0e6552;border-radius:13px;padding:9px 14px;color:white;text-decoration:none;font-size:14px;font-weight:550}
.binaryLinks a:hover{background:#097f66}
.binaryLinks small{opacity:.8;font-size:12px;font-weight:400}
.releaseLinks .more,.releaseLinks details{font-size:12px;line-height:1.8;color:var(--vp-c-brand-1);margin-top:7px}
.releaseLinks summary{cursor:pointer}
@media (max-width:480px) {
  .binaryLinks a{min-width:166px;padding:10px;font-size:13px}
  .binaryLinks a span{white-space:nowrap}
}
</style>

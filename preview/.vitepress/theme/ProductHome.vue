<script setup>
import {ref,computed} from 'vue'
import {version} from '../../../package.json'
import {shot} from './shots.js'
const scenes=[
 ['alert','预告弹窗','有明确时间就能保留倒计时，时间待定时也可以悬浮。'],
 ['mini','悬浮倒计时','圆环显示上次读到的余额，右侧显示距预告时间还有多久。'],
 ['rollout','推送中','正在分批推送。到点后等待官方确认。'],
 ['delivered','生效确认','官方确认后弹窗再次出现。可以收回托盘，也可以保留悬浮。'],
 ['result-mini','生效悬浮','小窗保留确认时间和余额快照。点右侧 × 即可收起。'],
 ['card','重置卡','示例发卡公告。是否用卡由你决定，「蹬了么」不会替你领取或使用。']
]
const logs=[
 ['waiting','等待确认','预告下方留出结果的位置。时间到了仍未收到原帖确认，就继续等待。'],
 ['log','已生效','同一轮预告和确认放在一起。三个百分比分别来自预告提醒、重置前末次读数和确认提醒。'],
 ['card-log','已发卡','发卡与自动重置分开显示。收到重置卡不代表个人额度已经恢复。']
]
const index=ref(0)
const pane=ref(0)
const current=computed(()=>scenes[index.value])
const features=[
 ['alerts','桌面提醒','标记已读、拖动悬浮条，设置倒计时变色的时机。','M5 10a7 7 0 1 1 14 0c0 5 2 6 2 8H3c0-2 2-3 2-8m5 11h4'],
 ['history','重置日志','按轮次核对官方原帖和提醒前后的个人额度。','M5 3h14v18H5zM9 8h6M9 12h6M9 16h4'],
 ['presets','一次性预设','分别选择模型、思考等级和速度，只用于下一次对话。','M4 7h6m4 0h6M4 17h11m4 0h1M10 5h4v4h-4zM15 15h4v4h-4z']
]
</script>
<template>
<main class="product">
  <section class="intro">
    <div class="introCopy">
      <div class="platforms"><span>蹬了么 {{ version }}</span>macOS &nbsp; / &nbsp; Windows</div>
      <h1>额度重置时<br><em>在桌面提醒你</em></h1>
      <p>跟踪 Codex 和 Claude Code 的官方额外重置公告。预告、推送进展和官方确认分开展示，有明确时间才显示倒计时。</p>
      <div class="actions">
        <a class="start" href="/guide/start.html">快速上手 <span aria-hidden="true">→</span></a>
        <a class="more" href="#rounds">查看重置日志 ↓</a>
      </div>
      <Downloads />
      <div class="switcher">
        <span>切换提醒效果</span>
        <div class="sceneButtons" role="group" aria-label="切换提醒效果">
          <button v-for="(s,i) in scenes" :key="s[0]" :aria-pressed="i===index" @click="index=i">{{s[1]}}</button>
        </div>
      </div>
    </div>
    <div class="windowStage" aria-live="polite">
      <div class="skyDots"></div>
      <div class="appShot"><img :key="current[0]" :src="shot(current[0])" :alt="current[1]" :width="current[0].includes('mini')?258:348"></div>
      <div class="screenCaption">{{current[2]}}</div>
    </div>
  </section>
  <div class="disclaimer">桌面实拍 · 余额和发卡情节为模拟数据，时间均为北京时间。</div>
  <section class="rounds" id="rounds">
    <div class="roundArt"><img :src="shot(logs[pane][0])" :alt="logs[pane][1]+'的重置日志'" width="354" loading="lazy"></div>
    <div class="roundCopy">
      <div class="overline">重置日志</div>
      <h2>一轮重置，一张记录卡</h2>
      <div class="logChoices" role="group" aria-label="选择日志状态">
        <button v-for="(item,i) in logs" :key="item[0]" :aria-pressed="pane===i" @click="pane=i"><i></i>{{item[1]}}</button>
      </div>
      <p aria-live="polite">{{logs[pane][2]}}</p>
      <a class="more" href="/guide/history.html">了解额度记录规则 →</a>
    </div>
  </section>
  <section class="guideLinks">
    <h2>使用指南</h2>
    <div>
      <a v-for="f in features" :key="f[0]" :href="'/guide/'+f[0]+'.html'">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round"><path :d="f[3]"/></svg>
        <h3>{{f[1]}} <span aria-hidden="true">↗</span></h3>
        <p>{{f[2]}}</p>
      </a>
    </div>
  </section>
  <footer><span>蹬了么 · 桌面额度重置提醒</span><a href="/guide/sources.html">公告来源与隐私</a><a href="/guide/faq.html">常见问题</a></footer>
</main>
</template>

<script setup>
import {shot} from './shots.js'
import {ref} from 'vue'
const popup=ref(null)
defineProps({name:String,caption:String,mini:Boolean})
</script>
<template>
  <figure class="guideShot">
    <button type="button" :aria-label="'查看大图 · '+caption" @click="popup.showModal()"><img :src="shot(name)" :width="mini?258:368" :alt="caption" loading="lazy"></button>
    <dialog ref="popup" @click="popup.close()" aria-label="大图"><img :src="shot(name)" :alt="caption" loading="lazy"><button type="button">关闭大图</button></dialog>
    <figcaption>{{ caption }}</figcaption>
  </figure>
</template>

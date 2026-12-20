'use strict';
const watch = require('./whenreset.cjs');
const MINUTE = 60000;
const clamp = n => Math.min(100, Math.max(0, n));

function fresh() {
  return { prefs:{ warn:20, urgent:5, sound:true, login:false, showPreset:true,
    model:'', speed:'default', effort:'', useModel:false, useSpeed:false, useEffort:false,
    folder:'', claude:false, record:true },
    position:null, watch:watch.init() };
}
function restore(saved) {
  const s = fresh();
  // An upgrade must never replay personal threshold alerts from v1.0.
  for (const field of Object.keys(s.prefs)) {
    if (typeof saved.prefs?.[field] === typeof s.prefs[field]) s.prefs[field] = saved.prefs[field];
  }
  s.position = saved.position ?? null;
  if (saved.watch) s.watch = {...s.watch, ...saved.watch};
  for (const event of s.watch.recent) {
    if (event.kind!=='plan' || 'timing' in event || !event.text) continue;
    const ref=watch.status(event.url);
    const updated=ref && watch.classify({...ref,sources:event.sources},event.text);
    if (updated?.kind==='plan' && updated.at) Object.assign(event,updated);
  }
  const restoreEvent=e=>e && (s.watch.recent.find(r=>r.id===e.id)||e);
  s.watch.queue=s.watch.queue.map(restoreEvent);
  s.watch.floating=restoreEvent(s.watch.floating);
  return s;
}
function normalize(limits) {
  const buckets = Object.entries(limits.rateLimitsByLimitId || {});
  if (!buckets.length && limits.rateLimits) buckets.push([limits.rateLimits.limitId || 'codex', limits.rateLimits]);
  const windows = [];
  for (const [id, bucket] of buckets) {
    for (const slot of ['primary', 'secondary']) {
      const w = bucket?.[slot];
      if (!w) continue;
      const mins = w.windowDurationMins > 0 ? w.windowDurationMins : null;
      const duration = mins == null ? null : mins * MINUTE;
      const label = !mins ? (slot === 'primary' ? '主额度' : '次额度')
        : mins === 10080 ? '每周额度' : mins % 1440 === 0 ? mins / 1440 + ' 天额度'
        : mins % 60 === 0 ? mins / 60 + ' 小时额度' : mins + ' 分钟额度';
      windows.push({
        id: id + '/' + slot,
        name: id === 'codex' ? label : (bucket.limitName || id) + ' · ' + label,
        duration, at: Number.isFinite(w.resetsAt) && w.resetsAt > 0 ? w.resetsAt * 1000 : null,
        remaining: Number.isFinite(w.usedPercent) ? clamp(100 - w.usedPercent) : null,
        blocked: limits.ordinaryUsageAllowed === false || bucket.spendControlReached === true
      });
    }
  }
  return windows;
}
function progress(w, prefs, now) {
  if (!w?.at) return { percent: null, stage: 'normal', minutes: null };
  const left = w.at - now;
  const percent = w.duration ? clamp(100 * left / w.duration) : null;
  const stage = left <= 0 ? 'due' : percent == null ? 'normal' :
    percent <= prefs.urgent ? 'urgent' : percent <= prefs.warn ? 'warn' : 'normal';
  return { stage, percent: percent == null ? null : +percent.toFixed(1), minutes: Math.max(0, Math.ceil(left / MINUTE)) };
}
function validatePrefs(raw, previous, models) {
  if (!Number.isInteger(raw.warn) || !Number.isInteger(raw.urgent) || raw.warn > 99 || raw.urgent < 1 || raw.urgent >= raw.warn) {
    throw Error('请设置 1–99 的整数，红色阈值须低于橙色。');
  }
  const next = { ...previous, warn: raw.warn, urgent: raw.urgent, claude: !!raw.claude,
    record: !!raw.record, showPreset:!!raw.showPreset, sound: !!raw.sound, login: !!raw.login };
  if (models.length) {
    Object.assign(next,{ model:raw.model, speed:raw.speed, effort:raw.effort,
      useModel:!!raw.useModel, useSpeed:!!raw.useSpeed, useEffort:!!raw.useEffort });
    if (hasPreset(next)) resolvePreset(models,next);
  }
  return next;
}
function hasPreset(p) { return p.useModel || p.useSpeed || p.useEffort; }
function resolvePreset(models,prefs) {
  if (!hasPreset(prefs)) throw Error('请先勾选至少一个预设项。');
  const model=prefs.useModel ? models.find(m=>m.id===prefs.model) : models.find(m=>m.preferred) || models[0];
  validatePreset(models,model?.id,prefs.useSpeed ? prefs.speed : 'default');
  if (prefs.useEffort && !model.efforts?.includes(prefs.effort)) throw Error('该模型不支持所选思考等级。');
  return model;
}
function validatePreset(models, id, speed) {
  const model = models.find(m => m.id === id);
  if (!model || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(id)) throw Error('请同步后选择账号支持的模型。');
  if (speed !== 'default' && (!['fast', 'ultrafast'].includes(speed) || !model.tiers.includes(speed))) {
    throw Error('该模型当前不支持所选速度。');
  }
}
module.exports = { fresh, restore, normalize, progress, validatePrefs, validatePreset, hasPreset, resolvePreset };

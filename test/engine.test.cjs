'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../desktop/engine.cjs');
const { argumentsFor, terminalScript } = require('../desktop/launch.cjs');
test('use multi-bucket values ahead of legacy view, preserve nulls and clamp', () => {
  const rows = core.normalize({ rateLimits:{primary:{usedPercent:36}}, rateLimitsByLimitId: {
    codex: { primary:{ usedPercent:-4 }, secondary:{ usedPercent:112 } },
    other: { primary:{ usedPercent:null, windowDurationMins:300 } }
  } });
  assert.deepEqual(rows.map(w => w.remaining),[100,0,null]);
  assert.equal(rows[0].at,null);
  assert.equal(rows[2].duration,300*60000);
  assert.equal(core.progress(rows[0],core.fresh().prefs,0).minutes,null);
});
test('invalid thresholds and unsupported speeds are refused', () => {
  const {prefs} = core.fresh();
  assert.throws(() => core.validatePrefs({...prefs,warn:5,urgent:5},prefs,[]));
  assert.throws(() => core.validatePreset([{id:'example',tiers:[]}],'example','fast'));
  assert.throws(() => core.validatePreset([{id:'bad name',tiers:[]}],'bad name','default'));
});
test('preset arguments are local to a single process without a message or saved settings', () => {
  const models = [{id:'example',tiers:['fast']}];
  const args = argumentsFor(models,{ model:'example',speed:'fast',useModel:true,useSpeed:true });
  assert.deepEqual(args,['--model','example','-c','service_tier=fast']);
  assert.equal(argumentsFor(models,{model:'example',speed:'default',useSpeed:true}).at(-1),'service_tier=default');
  const script = terminalScript('/bin/codex',"/Users/it's me",args);
  assert.equal(script.split('\n')[2],"cd '/Users/it'\\''s me'");
  assert.equal(script.includes('config.toml'),false);
});
test('only checked overrides apply and reasoning levels follow the selected model', () => {
  const models = [{id:'one',preferred:true,tiers:['fast'],efforts:['medium']},
    {id:'two',tiers:[],efforts:['high']}];
  const prefs = {model:'two',effort:'medium',speed:'fast'};
  assert.throws(()=>argumentsFor(models,prefs));
  assert.deepEqual(argumentsFor(models,{...prefs,useEffort:true}),['-c','model_reasoning_effort=medium']);
  assert.deepEqual(argumentsFor(models,{...prefs,useSpeed:true}),['-c','service_tier=fast']);
  assert.deepEqual(argumentsFor(models,{...prefs,useModel:true}),['--model','two']);
  assert.throws(()=>argumentsFor(models,{...prefs,useEffort:true,useModel:true}));
  assert.throws(()=>argumentsFor(models,{...prefs,useModel:true,useSpeed:true}));
  assert.deepEqual(argumentsFor(models,{...prefs,model:'one',useSpeed:true,useEffort:true,useModel:true}),
    ['--model','one','-c','service_tier=fast','-c','model_reasoning_effort=medium']);
});

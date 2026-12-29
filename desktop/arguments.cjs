'use strict';
const { resolvePreset } = require('./engine.cjs');

function argumentsFor(models, prefs) {
  resolvePreset(models, prefs);
  const args=[];
  if (prefs.useModel) args.push('--model',prefs.model);
  if (prefs.useSpeed) args.push('-c','service_tier='+prefs.speed);
  if (prefs.useEffort) args.push('-c','model_reasoning_effort='+prefs.effort);
  return args;
}
module.exports={argumentsFor};

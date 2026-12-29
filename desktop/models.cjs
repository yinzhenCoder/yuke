'use strict';
function modelOptions(list) {
  return list?.data?.filter(m => !m.hidden && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(m.model)).map(m => ({
    id: m.model, name: m.displayName || m.model, preferred: m.isDefault,
    efforts:(m.supportedReasoningEfforts || []).map(e=>e.reasoningEffort)
      .filter(e=>/^(none|minimal|low|medium|high|xhigh|max|ultra)$/.test(e)),
    defaultEffort:m.defaultReasoningEffort,
    tiers: [...new Set([...(m.serviceTiers || []).map(s => s.id), ...(m.additionalSpeedTiers || [])])]
  }));
}
module.exports={modelOptions};

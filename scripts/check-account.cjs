const { locateCodex, readAccount } = require('../desktop/codex.cjs');
readAccount(locateCodex()).then(({ limits, models }) => {
  const main = limits.rateLimitsByLimitId?.codex ?? limits.rateLimits;
  console.log(JSON.stringify({ primary: main.primary, secondary: main.secondary, models }, null, 2));
}).catch(e => { console.error(e.message); process.exitCode = 1; });

'use strict';
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { spawn, execFileSync } = require('node:child_process');
const { createInterface } = require('node:readline');
const { productName, version } = require('../package.json');

function locateCodex() {
  const home = os.homedir();
  const candidates = [];
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(p => path.isAbsolute(p));
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const roaming = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    const apps = [path.join(local, 'Programs', 'Codex'), path.join(local, 'Programs', 'ChatGPT')];
    try {
      const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const installed = execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command',
        'Get-AppxPackage OpenAI.* | Select-Object -ExpandProperty InstallLocation'],
      { windowsHide: true, timeout: 4500, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      for (const dir of installed.split(/\r?\n/).filter(Boolean)) apps.push(path.join(dir, 'app'), dir);
    } catch { /* npm and standalone installations are still supported */ }
    for (const dir of apps) {
      candidates.push(path.join(dir, 'resources', 'codex.exe'), path.join(dir, 'resources', 'codex-cli', 'bin', 'codex.exe'));
    }
    for (const dir of [path.join(home, '.local', 'bin'), path.join(roaming, 'npm'), ...dirs]) {
      candidates.push(path.join(dir, 'codex.exe'));
      const root = path.join(dir, 'node_modules', '@openai', 'codex');
      for (const [arch, triple] of [['x64', 'x86_64'], ['arm64', 'aarch64']]) {
        for (const base of [path.join(root, 'node_modules', '@openai', 'codex-win32-' + arch), root]) {
          candidates.push(path.join(base, 'vendor', triple + '-pc-windows-msvc', 'codex', 'codex.exe'));
        }
      }
    }
  } else {
    for (const dir of ['/Applications', path.join(home, 'Applications')]) {
      for (const name of ['ChatGPT', 'Codex']) {
        const resources = path.join(dir, name + '.app', 'Contents', 'Resources');
        candidates.push(path.join(resources, 'codex-cli', 'bin', 'codex'), path.join(resources, 'codex'));
      }
    }
    for (const dir of [path.join(home, '.local', 'bin'), ...dirs, '/opt/homebrew/bin', '/usr/local/bin']) {
      candidates.push(path.join(dir, 'codex'));
    }
  }
  return candidates.find(file => {
    try {
      fs.accessSync(file, fs.constants.X_OK);
      return fs.statSync(file).isFile();
    } catch { return false; }
  });
}

// A short-lived local JSON-RPC connection. No thread or turn is created.
async function readAccount(executable, { catalog = true, balance = true } = {}) {
  if (!executable) throw Error('未找到 Codex，请安装桌面端或 Codex CLI。');
  const child = spawn(executable, ['app-server', '--listen', 'stdio://'], {
    cwd: os.homedir(), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true
  });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const pending = new Map();
  let seq = 0;
  let closed = false;
  function disconnect() {
    closed = true;
    for (const { reject } of pending.values()) reject(Error('无法连接 Codex，请检查安装和登录状态。'));
    pending.clear();
  }
  child.on('error', disconnect);
  child.on('exit', disconnect);
  child.stdin.on('error', disconnect);
  lines.on('line', line => {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    const caller = pending.get(message.id);
    if (!caller || message.method) return;
    pending.delete(message.id);
    if (message.error) caller.reject(Error('读取失败，请检查网络和 Codex 的 ChatGPT 登录状态。'));
    else caller.resolve(message.result);
  });
  function send(message) { child.stdin.write(JSON.stringify(message) + '\n'); }
  function rpc(method, params) {
    return new Promise((resolve, reject) => {
      if (closed) return reject(Error('Codex 已断开连接。'));
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error('同步超时，请检查网络后重试。'));
      }, method === 'account/rateLimits/read' ? 20000 : 10000);
      pending.set(id, {
        resolve: result => { clearTimeout(timer); resolve(result); },
        reject: error => { clearTimeout(timer); reject(error); }
      });
      send({ id, method, params });
    });
  }
  try {
    await rpc('initialize', { clientInfo: { name: 'yuke', title: productName, version }, capabilities: { experimentalApi: true } });
    send({ method: 'initialized' });
    const [limits, list] = await Promise.all([
      balance ? rpc('account/rateLimits/read') : null,
      catalog ? rpc('model/list', { limit: 100 }) : null
    ]);
    return {
      limits,
      models: list?.data?.filter(m => !m.hidden && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(m.model)).map(m => ({
        id: m.model, name: m.displayName || m.model, preferred: m.isDefault,
        efforts:(m.supportedReasoningEfforts || []).map(e=>e.reasoningEffort)
          .filter(e=>/^(none|minimal|low|medium|high|xhigh|max|ultra)$/.test(e)),
        defaultEffort:m.defaultReasoningEffort,
        tiers: [...new Set([...(m.serviceTiers || []).map(s => s.id), ...(m.additionalSpeedTiers || [])])]
      }))
    };
  } finally {
    lines.close();
    child.stdin.end();
    if (!closed) child.kill();
  }
}

module.exports = { locateCodex, readAccount };

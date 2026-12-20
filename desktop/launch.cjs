'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const run = require('node:util').promisify(execFile);
const { resolvePreset } = require('./engine.cjs');

function argumentsFor(models, prefs) {
  resolvePreset(models, prefs);
  const args=[];
  if (prefs.useModel) args.push('--model',prefs.model);
  if (prefs.useSpeed) args.push('-c','service_tier='+prefs.speed);
  if (prefs.useEffort) args.push('-c','model_reasoning_effort='+prefs.effort);
  return args;
}
function shellQuote(s) {
  return "'" + s.replaceAll("'", "'\\''") + "'";
}
function terminalScript(exe, cwd, args) {
  return ['#!/bin/sh', 'set -e', 'cd ' + shellQuote(cwd),
    'exec ' + [exe, ...args].map(shellQuote).join(' '), ''].join('\n');
}
// Only called for an explicit preset launch. Never edit the user's config.toml.
async function openPreset(exe, models, prefs, dataDir) {
  if (!exe) throw Error('请先安装 Codex CLI。');
  const args = argumentsFor(models, prefs);
  const cwd = prefs.folder || path.join(dataDir, 'Chats');
  if (!prefs.folder) await fs.mkdir(cwd, { recursive: true });
  if (!await fs.stat(cwd).then(d => d.isDirectory()).catch(() => false)) throw Error('请在设置中重新选择工作目录。');
  if (process.platform === 'darwin') {
    const script = path.join(dataDir, '重置了没-' + randomUUID() + '.command');
    await fs.writeFile(script, terminalScript(exe, cwd, args), { flag: 'wx', mode: 0o700 });
    try {
      await run('/usr/bin/open', ['-a', 'Terminal', script]);
    } finally {
      setTimeout(() => fs.unlink(script).catch(() => {}), 60000).unref();
    }
  } else if (process.platform === 'win32') {
    const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    await run(shell, ['-NoProfile', '-NonInteractive', '-Command',
      'Start-Process -FilePath $env:YUKE_EXE -ArgumentList $env:YUKE_ARGS -WorkingDirectory $env:YUKE_DIR -ErrorAction Stop'],
    { windowsHide: true, env: { ...process.env, YUKE_EXE: exe, YUKE_ARGS: args.join(' '), YUKE_DIR: cwd } });
  } else throw Error('预设启动支持 macOS 和 Windows。');
}
module.exports = { argumentsFor, terminalScript, openPreset };

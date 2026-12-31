'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { resolverFile } = require('./semantics');

function binaries(appRoot, config = {}) {
  const bin = (custom, paths, fallback) => {
    if (custom && !path.isAbsolute(custom)) throw new Error(fallback + ' 需要绝对路径');
    return custom || paths.find(p => fs.existsSync(p)) || fallback;
  };
  const vs = path.join(appRoot, 'node_modules.asar.unpacked', '@vscode');
  return {
    codex: bin(config.codexPath, [path.join(os.homedir(), '.local/bin/codex'), '/opt/homebrew/bin/codex'], 'codex'),
    rg: bin(config.ripgrepPath, [
      path.join(vs, 'ripgrep-universal/bin', process.platform + '-' + process.arch, 'rg'),
      path.join(vs, 'ripgrep/bin/rg'), '/opt/homebrew/bin/rg'
    ], 'rg')
  };
}

function select(ids, candidates, mode) {
  if (!Array.isArray(ids) || (mode === 'definition' && ids.length > 1) ||
      ids.some(i => !Number.isInteger(i) || i < 1 || i > candidates.length)) {
    throw new Error('模型返回了无效的候选编号');
  }
  return [...new Set(ids)].map(id => candidates[id - 1]);
}

// One short-lived model request. Only IDs cross back from the model. Never run
// commands, read a path or apply edits suggested by a completion.
function choose(payload, options, signal, timing = {}) {
  if (options.provider && options.provider !== 'codex') {
    return require('./http-model').chooseHttp(payload, options, signal);
  }
  const { codex, model, effort } = options;
  const started = performance.now();
  signal.throwIfAborted();
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'lua-pinpoint-'));
  const args = [
    '--no-daemon', 'exec', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check',
    '--no-read-memories', '--no-subagents', '--web-search', 'disabled', '--sandbox', 'read-only',
    '--disable', 'shell_tool', '--disable', 'plugins', '--disable', 'hooks', '--disable', 'shell_snapshot',
    '--enable', 'omit_skill_descriptions', '--disable', 'code_mode_host',
    '-c', 'project_doc_max_bytes=0', '-c', 'approval_policy="never"',
    '-c', 'model_instructions_file=' + JSON.stringify(resolverFile(payload, options.dataModel)),
    '--model', model, '--effort', effort, '--output-schema', path.join(__dirname, 'choice.json'), '--json', '-'
  ];
  return new Promise((resolve, reject) => {
    const proc = spawn(codex, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let stderr = '', error = '', answer, complete = false;
    const kill = () => { if (proc.exitCode == null) proc.kill('SIGKILL'); };
    const cancel = () => { kill(); reject(signal.reason); };
    signal.addEventListener('abort', cancel, { once: true });
    proc.once('error', reject);
    proc.stdin.on('error', e => { if (e.code !== 'EPIPE') reject(e); });
    proc.stderr.on('data', b => { stderr = (stderr + b).slice(-800); });
    const lines = readline.createInterface({ input: proc.stdout });
    lines.on('line', line => {
      let ev;
      try { ev = JSON.parse(line); } catch { return; }
      if (ev.type === 'turn.started') timing.beforeTurnMs = Math.round(performance.now() - started);
      if (ev.type === 'turn.failed' || ev.type === 'error') error = ev.error?.message || ev.message;
      if (ev.type === 'item.completed' && ev.item?.type === 'agent_message' &&
          (!ev.item.phase || ev.item.phase === 'final_answer')) answer = ev.item.text;
      if (ev.type === 'turn.completed') {
        complete = true;
        fs.rm(cwd, { recursive: true, force: true }, () => {});
        try { resolve(JSON.parse(answer)); }
        catch { reject(new Error('模型没有返回有效 JSON')); }
        // The CLI may take a moment to flush after returning the answer.
        setTimeout(kill, 3000).unref();
      }
    });
    proc.once('close', code => {
      signal.removeEventListener('abort', cancel);
      fs.rmSync(cwd, { recursive: true, force: true });
      if (!complete) {
        // The CLI or its gateway can echo the request in either error stream.
        const message = 'Codex 未完成 (' + code + ')';
        reject(new Error(payload.projectConventions
          ? message + '，已隐藏可能包含项目语义的错误详情'
          : error || message + ' ' + stderr.trim().split('\n').at(-1)));
      }
    });
    proc.stdin.end(JSON.stringify(payload));
  });
}
module.exports = { binaries, choose, select };

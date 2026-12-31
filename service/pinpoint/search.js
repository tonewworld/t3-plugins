'use strict';
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const execute = promisify(execFile);
const { choose, select } = require('./model');
const { digest, queryKey } = require('./cache');

const { isDispatch, directDefinition } = require('./lua');
const { decide, choices } = require('./decision');
const { matchRules } = require('./semantics');

function childPath(root, relative) {
  if (typeof relative !== 'string' || !relative.trim() || path.isAbsolute(relative) ||
      relative.split(/[\\/]/).includes('..')) throw new Error('源码目录和排除目录必须位于工作区内');
  return path.resolve(root, relative);
}

function luaRoots(folders, config = {}) {
  return [...new Set(folders.flatMap(dir => {
    const list = Object.hasOwn(config, path.basename(dir)) && config[path.basename(dir)];
    return Array.isArray(list) && list.length ? list.map(rel => childPath(dir, rel)) : [dir];
  }))];
}

function inScope(file, roots, exclude = []) {
  return file.endsWith('.lua') && roots.some(root => file.startsWith(root + path.sep)) &&
    !exclude.some(dir => file.startsWith(dir + path.sep));
}

function searchScope(folders, cfg) {
  const roots = luaRoots(folders, cfg.get('sourceRoots'));
  const exclude = roots.flatMap(dir => cfg.get('exclude').map(rel => childPath(dir, rel)));
  return { roots, exclude };
}

function contextOf(input) {
  const { source, row, col, symbol } = input;
  if (!/^[a-zA-Z_]\w*$/.test(symbol)) throw new Error('请将光标放在 Lua 标识符上');
  const lines = source.split(/\r?\n/);
  const here = lines[row];
  if (!here || here.slice(col, col + symbol.length) !== symbol) throw new Error('光标位置已变化');
  const start = Math.max(0, row - 8);
  const nearby = lines.slice(start, row + 3);
  const owner = here.slice(0, col).match(/(\w+)\s*[.:]\s*$/)?.[1];
  const imports = lines.slice(0, row).filter(l => l.length < 200 && !l.trim().startsWith('--') &&
    (/\b(?:require|\w*class\d*)\s*[( "']/i.test(l) ||
      (owner && new RegExp('\\b' + owner + '\\s*=').test(l))));
  const top = [...new Set([...imports.slice(0, 9), ...imports.slice(-5)])];
  const around = nearby.map((l, i) => i + start === row
    ? l.slice(Math.max(0, col - 150), col) + '⟦' + symbol + '⟧' + l.slice(col + symbol.length, col + symbol.length + 120)
    : l.slice(0, 195));
  const bindings = Array.from(new Set([...nearby.join('\n').matchAll(/\b(?:resolve|inject|[a-zA-Z_]\w*Bean)\s*\(\s*["'](\w+)["']/g)].map(m => m[1])));
  // For chained calls, expose the small accessor that produced the receiver.
  const chain = here.slice(0, col).match(/([A-Za-z_]\w*)\s*\([^()]*\)\s*[:.]\s*$/);
  if (chain) {
    const method = new RegExp('\\bfunction\\s+[\\w.]+[:.](' + chain[1] + '|\\w+Path)\\s*\\(');
    for (let i = 0; i < lines.length && top.length < 21; i++) {
      if (method.test(lines[i]) && !lines[i].trim().startsWith('--')) {
        top.push(lines.slice(i, i + 3).join(' ').slice(0, 200));
      }
    }
  }
  if (isDispatch(here.slice(0, col - 1)) && /["']/.test(here[col - 1])) {
    top.push('The marked string names a dynamically dispatched method. Consider the dispatch target and receiver.');
  }
  return { top, around, bindings, owner, cursor: { index: row - start, offset: Math.min(col, 150) } };
}

function compact(line, col) {
  return line.slice(Math.max(0, col - 85), col + 95).trim();
}

function isDeclaration(line, col, symbol) {
  const before = line.slice(0, col);
  return /\bfunction\s+(?:[\w.]+\s*[.:]\s*)?$/.test(before) ||
    /^\s*(?:local\s+)?(?:[\w.]+\s*\.\s*)?$/.test(before) &&
      /^\s*=(?!=)/.test(line.slice(col + symbol.length));
}

function matches(line, symbol, mode) {
  const found = [];
  for (const m of line.matchAll(new RegExp('\\b' + symbol + '\\b', 'g'))) {
    const col = m.index;
    if (line.slice(0, col).includes('--')) break;
    if (isDeclaration(line, col, symbol) === (mode === 'definition')) found.push(col);
  }
  return found;
}

async function prepare(input, { rg }, signal) {
  const { mode, symbol, file, row, col, source, roots } = input;
  const { top, around, bindings, owner, cursor } = contextOf(input);
  const dirty = new Map(input.dirty);
  dirty.set(file, source);
  const rootOf = name => roots.find(r => name.startsWith(r + path.sep));
  const label = name => path.basename(rootOf(name)) + '/' + path.relative(rootOf(name), name).split(path.sep).join('/');
  if (!inScope(file, roots, input.exclude)) throw new Error('请从工作区内的 Lua 源码文件发起查询');
  const def = '\\bfunction\\s+(?:[\\w.]+\\s*[.:]\\s*)?' + symbol + '\\b|^\\s*(?:local\\s+)?(?:[\\w.]+\\s*\\.\\s*)?' + symbol + '\\s*=';
  const registration = bindings.length ? '\\bid\\s*=\\s*["\\x27](?:' + bindings.join('|') + ')["\\x27]' : '';
  const pattern = (mode === 'definition' ? def : '\\b' + symbol + '\\b') + (registration ? '|' + registration : '');
  const regex = new RegExp(pattern);
  const idLine = registration && new RegExp(registration);
  const args = ['--no-config', '-n', '-H', '--null', '--no-heading', '--color=never', '-g', '*.lua',
    '--max-columns', '1800', '-e', pattern, '--', ...roots];
  let stdout;
  try {
    ({ stdout } = await execute(rg, args, { maxBuffer: 12 * 1024 * 1024, signal }));
  } catch (err) {
    if (err.code === 1) stdout = '';
    else if (err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw new Error('同名项过多，请缩小工作区后重试');
    else throw err;
  }
  const hits = [], registrations = [];
  const key = new Set();
  // The lexical pass can see calls beyond the regex's line and comment
  // cutoffs. Keep those verified positions even when the model omits them.
  if (mode === 'references' && input.confirmed?.length) {
    const lines = source.split(/\r?\n/);
    for (const { row, col } of input.confirmed) {
      const line = lines[row];
      if (line?.slice(col, col + symbol.length) !== symbol) throw new Error('调用位置已变化');
      key.add([file, row, col].join('\0'));
      hits.push({ file, row, col, line, confirmed: true });
    }
  }
  const confirmed = hits.length;
  function collect(name, lineNo, line) {
    if (idLine && idLine.test(line) && registrations.length < 8) registrations.push([name, lineNo]);
    for (const index of matches(line, symbol, mode)) {
      if (file === name && lineNo === row && col === index) continue;
      const identity = [name, lineNo, index].join('\0');
      if (key.has(identity)) continue;
      key.add(identity);
      hits.push({ file: name, row: lineNo, col: index, line });
    }
  }
  for (const item of stdout.split('\n')) {
    const r = item.match(/^([^\0]+)\0(\d+):(.*)$/);
    if (r && !dirty.has(r[1]) && inScope(r[1], roots, input.exclude)) collect(r[1], +r[2] - 1, r[3].replace(/\r$/, ''));
  }
  for (const [name, content] of dirty) {
    if (!inScope(name, roots, input.exclude)) continue;
    content.split(/\r?\n/).forEach((line, i) => { if (regex.test(line)) collect(name, i, line); });
  }
  const evidence = await Promise.all(registrations.map(async ([name, i]) => {
    const content = dirty.get(name) ?? await fs.readFile(name, { encoding: 'utf8', signal });
    return content.split(/\r?\n/).slice(i, i + 2).join(' ').trim().slice(0, 180);
  }));
  const hints = [...top, ...around, ...evidence].join('\n').replaceAll('.', '/');
  const base = file.split(path.sep);
  for (const h of hits) {
    const parts = h.file.split(path.sep);
    let n = 0;
    while (n < base.length && base[n] === parts[n]) n++;
    const stem = path.basename(h.file, '.lua');
    const suffix = parts.slice(-2).join('/').slice(0, -4);
    h.score = n + (file === h.file ? 100 : 0) + (owner === stem ? 40 : 0) +
      (hints.includes(suffix) ? 60 : hints.includes(stem) ? 15 : 0) -
      (/\/(mock|unittest|tests?)\//i.test(h.file) ? 18 : 0);
  }
  const compare = (a, b) => a.file.localeCompare(b.file) || a.row - b.row || a.col - b.col;
  const limit = mode === 'definition' ? 40 : 80;
  // On overflow, save model slots for calls which still need disambiguation.
  const overflow = confirmed > 0 && hits.length > limit;
  hits.sort((a, b) => (overflow && Number(!!a.confirmed) - Number(!!b.confirmed)) ||
    b.score - a.score || compare(a, b));
  const candidates = hits.slice(0, limit).sort(compare);
  const extra = overflow ? hits.filter((h, i) => i >= limit && h.confirmed) : [];
  const payload = { mode, symbol, file: label(file), top, around, evidence,
    candidates: candidates.map((h, i) => [i + 1, label(h.file), compact(h.line, h.col)]) };
  return { payload, candidates, total: hits.length, cursor, confirmed, extra };
}

// Preview, initial resolution and post-picker revalidation share this path.
// Inspect only the bounded payload we were already going to send.
async function planQuery(input, settings, signal) {
  const query = await prepare(input, settings, signal);
  const direct = input.mode === 'definition'
    ? query.total === 1 && await directDefinition(input, query.candidates[0], signal)
    : query.confirmed > 0 && query.confirmed === query.total;
  const semantics = !direct && query.candidates.length && settings.rules?.length
    ? matchRules(query.payload, settings.rules, query.cursor) : undefined;
  if (semantics?.prompt) query.payload.projectConventions = semantics.prompt;
  return { ...query, direct, semantics };
}

async function resolve(input, settings, signal) {
  const start = performance.now();
  const cache = settings.cache;
  await cache?.prune(settings.cacheDays);
  signal.throwIfAborted();
  let epoch = cache?.epoch;
  const key = cache && queryKey(input, settings);
  const previous = cache?.memory(key);
  if (previous) return { ...previous, sent: 0, cache: 'memory', searchMs: 0, modelMs: 0 };

  let { candidates, payload, total, direct, semantics, confirmed, extra } = await planQuery(input, settings, signal);
  const inputDigest = digest([payload, direct]);
  const saved = cache?.disk.get(key);
  const reuse = saved?.[0] === inputDigest && (saved[1].length > 0 || confirmed > 0);
  const searchMs = Math.round(performance.now() - start);
  const timing = {};
  if (settings.test) timing.inputDigest = inputDigest;
  let ids = [], decision = 'empty', confidence, modelMs = 0;
  if (reuse) {
    ids = saved[1];
    decision = 'cached';
  } else if (direct) {
    ids = input.mode === 'definition' ? [1] : [];
    decision = 'local';
  } else if (candidates.length) {
    const begin = performance.now();
    const answer = await choose(payload, { ...settings, dataModel: semantics?.dataModel }, signal, timing);
    modelMs = Math.round(performance.now() - begin);
    signal.throwIfAborted();
    ({ ids, decision, confidence } = decide(answer, candidates, input.mode, settings.confidenceThreshold));
    if (decision === 'confirm') {
      const items = choices(candidates, payload, ids[0]);
      const picked = await settings.pick(items, confidence, candidates);
      signal.throwIfAborted();
      if (!picked) return { cancelled: true };
      ids = [picked.id];
      decision = 'manual';
    }
  }
  signal.throwIfAborted();
  settings.checkOrigin?.();
  if (decision === 'manual' || (cache && epoch !== cache.epoch)) {
    // Recheck after a picker or filesystem event, even when caching is off.
    epoch = cache?.epoch;
    const fresh = await planQuery(input, settings, signal);
    if (digest([fresh.payload, fresh.direct]) !== inputDigest) throw new Error('相关候选发生变化，请重新查询');
    candidates = fresh.candidates;
    total = fresh.total;
    extra = fresh.extra;
    signal.throwIfAborted();
    settings.checkOrigin?.();
  }
  if (confirmed) {
    const certain = candidates.flatMap((h, i) => h.confirmed ? [i + 1] : []);
    ids = [...new Set([...ids, ...certain])].sort((a, b) => a - b);
  }
  const locations = select(ids, candidates, input.mode).concat(extra).map(({ file, row, col, line }) =>
    ({ file, row, col, hash: digest(line) }));
  const sent = decision === 'model' || decision === 'manual' ? candidates.length : 0;
  const result = { locations, ...timing, total, retained: candidates.length + extra.length, sent, searchMs, decision, confidence, confirmed,
    ruleCount: semantics?.matches.length ?? 0, skippedRules: semantics?.skipped ?? 0,
    cache: reuse ? 'disk' : 'miss', modelMs };
  await cache?.store(key, inputDigest, ids, result, epoch);
  return result;
}

module.exports = { searchScope, luaRoots, inScope, prepare, matches, contextOf, planQuery, resolve };

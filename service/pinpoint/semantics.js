'use strict';
const path = require('node:path');

const MAX_RULES = 32;
const MAX_SELECTED = 2;
const MAX_PROMPT = 768;
const filters = ['symbols', 'line', 'receiver', 'context', 'candidates'];
const fields = new Set(['name', 'enabled', 'mode', 'file', 'prompt', 'profile', 'stop', ...filters]);
const text = (v, max) => typeof v === 'string' && v.length <= max && !!v.trim();

// Each segment has at most one wildcard or named capture. A single ** can
// consume directories in the middle. No user regex, glob expansion or I/O.
function parsePath(pattern) {
  if (!text(pattern, 256) || pattern.includes('\\')) return;
  const parts = pattern.split('/');
  const names = new Set(['symbol', 'stem']);
  if (parts.indexOf('**') !== parts.lastIndexOf('**')) return;
  const segments = [];
  for (const part of parts) {
    if (!part || part === '.' || part === '..') return;
    if (part === '**') {
      segments.push('**');
      continue;
    }
    const match = /^([^*{}]*)(?:([*]|\{([A-Za-z_]\w*)\})([^*{}]*))?$/.exec(part);
    if (!match) return;
    const [, prefix, wildcard, name, suffix] = match;
    if (name && names.has(name)) return;
    if (name) names.add(name);
    segments.push(wildcard ? { prefix, suffix, name } : part);
  }
  return segments;
}

function parseRule(raw, index) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
      Object.keys(raw).some(k => !fields.has(k)) || !text(raw.prompt, MAX_PROMPT) ||
      (raw.name !== undefined && !text(raw.name, 80)) ||
      (raw.mode !== undefined && !['definition', 'references', 'both'].includes(raw.mode)) ||
      (raw.profile !== undefined && !['general', 'dataModel'].includes(raw.profile)) ||
      ['stop', 'enabled'].some(k => raw[k] !== undefined && typeof raw[k] !== 'boolean')) return;
  const file = raw.file === undefined ? undefined : parsePath(raw.file);
  if (raw.file !== undefined && !file) return;
  // Never broaden an invalid condition into an unconditional match.
  if (!file && !filters.some(k => raw[k] !== undefined)) return;
  for (const k of filters) {
    const list = raw[k];
    if (list !== undefined && (!Array.isArray(list) || !list.length || list.length > 16 ||
        !list.every(s => text(s, 160) && (k !== 'symbols' || /^[A-Za-z_]\w*$/.test(s))))) return;
  }
  return { ...raw, file, index };
}

function compileRules(value, mode) {
  const rules = [], invalid = [];
  if (!Array.isArray(value)) return { rules, invalid: ['projectSemantics'] };
  for (const [i, raw] of value.slice(0, MAX_RULES).entries()) {
    if (raw?.enabled === false) continue;
    const rule = parseRule(raw, i + 1);
    if (!rule) invalid.push(i + 1);
    else if (!rule.mode || rule.mode === 'both' || rule.mode === mode) rules.push(rule);
  }
  if (value.length > MAX_RULES) invalid.push('33+');
  return { rules, invalid };
}

function matchPath(pattern, parts, vars) {
  const extra = parts.length - pattern.length;
  if (pattern.includes('**') ? extra < -1 : extra !== 0) return false;
  let pos = 0;
  for (const segment of pattern) {
    if (segment === '**') {
      pos += extra + 1;
      continue;
    }
    const actual = parts[pos++];
    if (typeof segment === 'string') {
      if (actual !== segment) return false;
    } else {
      const { prefix, suffix, name } = segment;
      const end = actual.length - suffix.length;
      if (!actual.startsWith(prefix) || !actual.endsWith(suffix) || end < prefix.length) return false;
      if (name) {
        if (end === prefix.length) return false;
        vars[name] = actual.slice(prefix.length, end);
      }
    }
  }
  return true;
}

function expand(str, vars) {
  return str.replace(/\{([A-Za-z_]\w*)\}/g, (all, k) => Object.hasOwn(vars, k) ? vars[k] : all);
}

// Follow only the receiver at the cursor, using the existing bounded snippets.
// Two simple assignments cover a local alias of an injected field. Do not
// treat unrelated nearby assignments as evidence about this receiver.
function receiverEvidence(before, top, preceding) {
  let expr = before.match(/\b([A-Za-z_]\w*(?:[.:]\w+)*(?:\s*\([^()]*\))?)\s*[.:]\s*$/)?.[1];
  if (!expr) return [];
  const values = [expr];
  const prior = [...top, ...preceding, before.slice(0, before.lastIndexOf(';') + 1)];
  for (let i = prior.length - 1; i >= 0 && values.length < 3; i--) {
    if (!/^[A-Za-z_]\w*(?:\.\w+)*$/.test(expr)) break;
    const binding = prior[i].match(/^\s*(?:local\s+)?([\w.]+)\s*=\s*(?!=)([^;]+)/);
    if (binding?.[1] !== expr) continue;
    expr = binding[2].split('--')[0].trim();
    values.push(expr);
  }
  // contextOf already extracts a few lines of a chained accessor, if present.
  const accessor = expr.match(/(\w+)\s*\([^()]*\)$/)?.[1];
  if (accessor) values.push(...top.filter(s =>
    s.match(/^\s*function\s+[\w.]+[:.](\w+)\s*\(/)?.[1] === accessor));
  return values;
}

function matchRules(payload, rules, cursor) {
  const { file, symbol, candidates, top, around } = payload;
  // The first segment is the source-root label added by search.prepare.
  const parts = file.split('/').slice(1);
  const mark = '⟦' + symbol + '⟧';
  // A comment or string may contain a literal ⟦name⟧. Use the actual cursor
  // coordinates in the bounded snippet, never a marker found in the source.
  const { index, offset } = cursor;
  const before = around[index].slice(0, offset);
  const after = around[index].slice(offset + mark.length);
  const line = before + symbol + after;
  const context = [...top, ...around.map((s, i) => i === index ? line : s)];
  const snippets = candidates.map(([, , s]) => s);
  const matches = [], prompts = new Set();
  let receiver;
  let skipped = 0;
  for (const rule of rules) {
    if (rule.symbols && !rule.symbols.includes(symbol)) continue;
    const vars = Object.assign(Object.create(null), { symbol, stem: path.posix.basename(file, '.lua') });
    if (rule.file && !matchPath(rule.file, parts, vars)) continue;
    if (rule.line && !rule.line.some(s => {
      const parts = s.split('{symbol}');
      if (parts.length === 1) return line.includes(expand(s, vars));
      return parts.length === 2 && before.endsWith(expand(parts[0], vars)) && after.startsWith(expand(parts[1], vars));
    })) continue;
    const contains = (needles, lines) => !needles || needles.some(s => {
      const pattern = expand(s, vars);
      return lines.some(l => l.includes(pattern));
    });
    if (rule.receiver && !contains(rule.receiver,
      receiver ??= receiverEvidence(before, top, around.slice(0, index)))) continue;
    if (!contains(rule.context, context) || !contains(rule.candidates, snippets)) continue;

    const prompt = expand(rule.prompt, vars).trim();
    if (prompt.length > MAX_PROMPT) {
      skipped++;
      continue;
    }
    if (!prompts.has(prompt)) {
      if (matches.length >= MAX_SELECTED) skipped++;
      else {
        matches.push({ index: rule.index, name: rule.name, profile: rule.profile, prompt });
        prompts.add(prompt);
      }
    }
    if (rule.stop) break;
  }
  return { matches, skipped, prompt: [...prompts].join('\n'),
    dataModel: matches.length > 0 && matches.every(m => m.profile === 'dataModel') };
}

// Only packaged instructions can be selected. Project text is sent as data
// in the user JSON, never as a system instruction or a CLI argument.
function resolverFile(payload, dataModel) {
  const file = !payload.projectConventions ? 'resolver.txt'
    : payload.mode === 'definition' ? 'resolver-definition.txt'
    : dataModel ? 'resolver-model.txt' : 'resolver-references.txt';
  return path.join(__dirname, file);
}

module.exports = { compileRules, matchRules, resolverFile };

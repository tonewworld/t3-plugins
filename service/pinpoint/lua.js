'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');

function isDispatch(prefix) {
  return /:(?:call|invoke|dispatch|emit|send)(?:[A-Z_]\w*)?\s*\(\s*$/.test(prefix);
}

// Preserve UTF-16 offsets. The binding scanner needs one placeholder per
// string so an initializer ending with a string doesn't swallow the next use.
function codeOnly(text, markStrings = false, onComment) {
  const tokens = /--(?:\[(=*)\[)?|\[(=*)\[|["']/g;
  let match, from = 0, code = '';
  while ((match = tokens.exec(text))) {
    const [word, comment, string] = match;
    const start = match.index;
    if (word === '--' || comment !== undefined) onComment?.(start);
    code += text.slice(from, start);
    if (comment !== undefined || string !== undefined) {
      const close = ']' + (comment ?? string) + ']';
      const end = text.indexOf(close, tokens.lastIndex);
      tokens.lastIndex = end < 0 ? text.length : end + close.length;
    } else if (word === '--') {
      const end = text.indexOf('\n', tokens.lastIndex);
      tokens.lastIndex = end < 0 ? text.length : end;
    } else {
      while (tokens.lastIndex < text.length) {
        const ch = text[tokens.lastIndex++];
        if (ch === '\\') {
          const escape = text[tokens.lastIndex++];
          if (escape === 'z') while (/\s/.test(text[tokens.lastIndex] || '')) tokens.lastIndex++;
          if (escape === '\r' && text[tokens.lastIndex] === '\n') tokens.lastIndex++;
        }
        else if (ch === word || ch === '\n') break;
      }
    }
    from = tokens.lastIndex;
    const literal = markStrings && word !== '--' && comment === undefined;
    code += (literal ? '"' : '') + text.slice(start + Number(literal), from).replace(/[^\r\n]/g, ' ');
  }
  return code + text.slice(from);
}

function blockDepth(code) {
  let depth = 0;
  for (const [word] of code.matchAll(/\b(?:function|if|do|repeat|end|until)\b/g)) {
    depth += word === 'end' || word === 'until' ? -1 : 1;
    if (depth < 0) return -1;
  }
  return depth;
}

function atTopLevel(code) {
  return blockDepth(code) === 0;
}

// A common Lua pattern is local c = self.canvas, where a constructor
// assigned self.canvas = registry:resolve("Canvas"). Accept only an exact
// exported class name, a single assignment, and the same enclosing table.
function boundClass(source, code, index, receiver, owner) {
  const lines = source.split(/\r?\n/);
  const alias = code[index].match(new RegExp('^\\s*local\\s+' + receiver +
    '\\s*=\\s*self\\.(\\w+)\\s*;?\\s*$'));
  const field = alias?.[1];
  const key = field ? 'self\\.' + field : receiver;
  const binding = new RegExp('(?:^|\\s)' + key + '\\s*=(?!=)');
  const indices = [];
  for (let i = 0; i < code.length; i++) if (binding.test(code[i])) indices.push(i);
  if (indices.length !== 1 || indices[0] > index) return false;
  const prior = indices[0];
  if (field) {
    const enclosing = n => [...code.slice(0,n).join('\n').matchAll(/\bfunction\s+(\w+):/g)].at(-1)?.[1];
    if (!enclosing(prior) || enclosing(prior) !== enclosing(index)) return false;
  }
  return new RegExp('^\\s*(?:local\\s+)?' + key +
    '\\s*=\\s*(?:\\w+[.:])*(?:resolve|inject|\\w+Bean)\\s*\\(\\s*["\\x27]' +
    owner + '["\\x27]\\s*\\)\\s*;?\\s*(?:--.*)?$').test(lines[prior]);
}

// An exact spelling alone is insufficient. Check a visible declaration or
// a simple require binding and its exported table. Defer dynamic cases to AI.
async function directDefinition(input, target, signal) {
  const { source, file, row, col, symbol } = input;
  const maxSize = 512 * 1024;
  if (source.length > maxSize) return false;
  const code = codeOnly(source).split(/\r?\n/);
  const line = code[row];
  if (line.slice(col, col + symbol.length) !== symbol ||
      !/^\s*\(/.test(line.slice(col + symbol.length))) return false;
  const prefix = line.slice(0, col);
  if (/\bfunction\s+(?:[\w.]+\s*[.:]\s*)?$/.test(prefix)) return false;
  const receiver = prefix.match(/(?<![\w.:])([a-zA-Z_]\w*)\s*[.:]\s*$/)?.[1];
  const same = file === target.file;
  let dest = code;
  if (!same) {
    if (receiver === 'self') return false;
    let text = new Map(input.dirty).get(target.file);
    if (text === undefined) {
      if ((await fs.stat(target.file)).size > maxSize) return false;
      text = await fs.readFile(target.file, { encoding: 'utf8', signal });
    }
    if (text.length > maxSize) return false;
    dest = codeOnly(text).split(/\r?\n/);
  }
  const decl = dest[target.row];
  if (!decl || decl.slice(target.col, target.col + symbol.length) !== symbol ||
      !/^\s*\(/.test(decl.slice(target.col + symbol.length)) ||
      !atTopLevel(dest.slice(0, target.row).join('\n'))) return false;
  const head = decl.slice(0, target.col).trim();
  const before = code.slice(0, row).concat(prefix).join('\n');
  if (!receiver) {
    const visible = same ? target.row < row && /^(?:local\s+)?function$/.test(head) :
      head === 'function' && !new RegExp('\\blocal\\s+' + symbol + '\\b').test(dest.slice(0,target.row).join('\n'));
    return visible && !/[.:]\s*$/.test(prefix) &&
      !new RegExp('\\b(?:local\\s+|function\\b[^()]*\\([^)]*\\b)' + symbol + '\\b|\\b' + symbol + '\\s*=(?!=)').test(before);
  }
  const owner = head.match(/^function\s+(\w+)\s*[.:]$/)?.[1];
  if (!owner || /[.:]\s*\w+\s*[.:]\s*$/.test(prefix)) return false;
  if (same && receiver === 'self') {
    const enclosing = [...before.matchAll(/\bfunction\b\s*(\w+)?\s*([.:])?/g)].at(-1);
    return enclosing?.[1] === owner && enclosing[2] === ':' &&
      blockDepth(before.slice(enclosing.index)) > 0 && !/\bself\s*=/.test(before.slice(enclosing.index));
  }
  const binding = new RegExp('(?<![\\w.:])' + receiver + '\\s*=(?!=)', 'g');
  const assignments = [...before.matchAll(binding)];
  if (new RegExp('\\bfunction\\b[^()]*\\([^)]*\\b' + receiver + '\\b').test(before)) return false;
  if (same) return owner === receiver && assignments.length <= 1 &&
    (!assignments.length || assignments[0].index < code.slice(0, target.row).join('\n').length);
  if (assignments.length !== 1) return false;
  const index = before.slice(0, assignments[0].index).split('\n').length - 1;
  const original = source.split(/\r?\n/)[index];
  if (!new RegExp('\\breturn\\s+' + owner + '\\s*;?\\s*$').test(dest.join('\n'))) return false;
  if (path.basename(target.file, '.lua') === owner && boundClass(source, code, index, receiver, owner)) return true;
  const imp = original.match(new RegExp('^\\s*local\\s+' + receiver +
    '\\s*=\\s*require\\s*\\(?\\s*["\\x27]([\\w./-]+)["\\x27]\\s*\\)?\\s*;?\\s*(?:--.*)?$'));
  if (!imp || !atTopLevel(code.slice(0, index).join('\n'))) return false;
  const name = imp[1].replaceAll('.', '/');
  const normalized = target.file.split(path.sep).join('/');
  return normalized.endsWith('/' + name + '.lua') || normalized.endsWith('/' + name + '/init.lua');
}

module.exports = { isDispatch, directDefinition, codeOnly };

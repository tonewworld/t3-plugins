'use strict';
const { codeOnly } = require('./lua');

// Read just the declaration and its adjoining comments. Lua text is never
// interpreted as Markdown, including links, command URIs or embedded HTML.
const truncate = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
function leadingComments(lineAt, row) {
  const last = lineAt(row - 1)?.trim();
  if (!last) return [];
  const block = last.match(/\](=*)\]\s*(?:--)?$/);
  const out = [];
  const opener = block && '--[' + block[1] + '[';
  for (let i = row - 1; i >= Math.max(0, row - 24); i--) {
    let line = lineAt(i)?.trim();
    if (line == null || line.length > 2048) break;
    if (block) {
      if (i === row - 1) line = line.slice(0, block.index);
      if (line.startsWith(opener)) {
        out.unshift(line.slice(opener.length).trim());
        return out;
      }
      out.unshift(line.replace(/^\*\s?/, ''));
    } else {
      if (!line.startsWith('--') || /^--\[=*\[/.test(line)) break;
      out.unshift(line.replace(/^-+\s*/, ''));
    }
  }
  return block ? [] : out;
}

function documentation(lineAt, row, col, symbol) {
  const line = lineAt(row);
  if (line == null || line.length > 8192 || line.slice(col, col + symbol.length) !== symbol) return;
  let first = row, signature = line.trim();
  const before = line.slice(0, col), after = line.slice(col + symbol.length);
  // Include a function head split across lines, without copying its body.
  if (/^\s*\(/.test(after) && !/\bfunction\b/.test(before)) {
    for (let i = row - 1; i >= Math.max(0, row - 3); i--) {
      const prefix = lineAt(i)?.trim();
      if (!prefix || !/^[\w.:\s]+$/.test(prefix)) break;
      if (/\bfunction\b/.test(prefix)) { first = i; break; }
    }
  }
  const notes = leadingComments(lineAt, first);
  const fn = first !== row || /\bfunction\b/.test(codeOnly(line));
  if (fn) {
    const parts = [];
    for (let i = first; i <= row + 7; i++) {
      const part = lineAt(i);
      if (part == null || part.length > 8192) break;
      const code = codeOnly(part, true);
      const close = code.indexOf(')', i === row ? col + symbol.length : 0);
      if (close >= 0) {
        parts.push(part.slice(0, close + 1).trim());
        const comment = part.slice(close + 1).match(/^\s*--+\s*(.+)/)?.[1];
        if (comment) notes.push(comment);
        break;
      }
      parts.push(code.trim());
    }
    if (parts.at(-1)?.endsWith(')')) signature = parts.join(' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
  } else {
    // An inline "--" inside a string is not documentation.
    let comment;
    codeOnly(line, false, start => { comment ??= start; });
    if (comment !== undefined) {
      signature = line.slice(0, comment).trim();
      notes.push(line.slice(comment).replace(/^-+\s*/, ''));
    }
  }
  const comments = notes.map(s => s.trim()).filter(Boolean).join('\n');
  return { signature: truncate(signature, 320), comments: truncate(comments, 1600) };
}

function hoverText(vscode, { signature, comments }) {
  const md = new vscode.MarkdownString();
  md.isTrusted = false;
  md.supportHtml = false;
  md.appendCodeblock(signature, 'lua');
  if (comments) md.appendMarkdown('\n\n').appendText(comments);
  return md;
}
module.exports = { documentation, hoverText };

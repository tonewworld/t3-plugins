'use strict';
const { codeOnly } = require('./lua');

const keywords = new Set(('and break do else elseif end false for function goto if in local nil ' +
  'not or repeat return then true until while').split(' '));
const operators = new Set('or and < > <= >= ~= == | ~ & << >> .. + - * / // % ^'.split(' '));
const endings = new Set(['end', 'else', 'elseif', 'until']);
const name = value => /^[a-zA-Z_]/.test(value) && !keywords.has(value);

// Follow one spelling in one buffer. Each declaration has a distinct identity,
// even in the same block. No syntax tree or source survives this query.
function inspect(source, offset, symbol) {
  // Large data-only tables have no lexical bindings or method definitions.
  // Check before masking strings, which would copy the entire buffer.
  if (!/\b(?:local|function|for)\b/.test(source)) return {};
  const code = codeOnly(source, true);
  if (code.slice(offset, offset + symbol.length) !== symbol) return {};
  const tokens = /[A-Za-z_]\w*|0[xX][\da-fA-F]+(?:\.[\da-fA-F]*)?(?:[pP][+-]?\d+)?|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|\.\.\.|\.\.|==|~=|<=|>=|<<|>>|::|\/\/|\S/g;
  const next = () => {
    const m = tokens.exec(code);
    return m ? { text: m[0], start: m.index } : { text: '', start: code.length };
  };
  let token = next(), look = token.text ? next() : token;
  function take() {
    const item = token;
    token = look;
    if (look.text) look = next();
    return item;
  }
  function eat(text) {
    if (token.text !== text) return false;
    take();
    return true;
  }

  // For a simple function T:f() declaration, track T and its implicit self
  // alongside the requested spelling. Only plain calls on that same binding
  // can be confirmed without relying on a model to infer the receiver.
  const owner = code.slice(Math.max(0, offset - 200), offset)
    .match(/\bfunction\s+([A-Za-z_]\w*)\s*[.:]\s*$/)?.[1];
  const tableIdentity = () => ({ calls: [], definitions: 0, reassigned: false });
  let scope = { table: owner && tableIdentity() };
  let selected, target, method = false;
  function declare(id) {
    if (id.text === owner) scope.table = tableIdentity();
    if (id.text === 'self') scope.self = undefined;
    if (id.text !== symbol) return;
    scope.binding = { declaration: id.start, uses: [] };
    if (id.start === offset) selected = scope.binding;
  }
  function use(id) {
    if (id.text !== symbol || !scope.binding) return;
    scope.binding.uses.push(id.start);
    if (id.start === offset) selected = scope.binding;
  }
  function identifier(field = false) {
    const id = take();
    if (!field) use(id);
    if (id.start === offset && token.text === '=' && look.text === 'function') method = true;
  }
  function names(attributes = false) {
    // A name can repeat in one parameter or local list (often _, _, value).
    // Declare each in order so earlier placeholders still have an identity.
    const found = [];
    do {
      if (!name(token.text)) break;
      const id = take();
      if (id.text === symbol || (owner && (id.text === owner || id.text === 'self'))) found.push(id);
      if (attributes && eat('<')) { take(); eat('>'); } // Lua 5.4 <const>, <close>
    } while (eat(','));
    return found;
  }

  function block(parameters = [], implicitSelf) {
    const outer = scope;
    scope = { ...outer };
    if (implicitSelf !== undefined) {
      scope.self = implicitSelf;
      if (symbol === 'self') scope.binding = undefined;
    }
    parameters.forEach(declare);
    statements();
    scope = outer;
  }
  function body(implicitSelf) {
    if (!eat('(')) return;
    const parameters = names();
    eat('...');
    eat(')');
    block(parameters, implicitSelf);
    eat('end');
  }
  function namedFunction(local) {
    if (!name(token.text)) return;
    let id = take(), colon = false, depth = 0;
    const first = id.text;
    if (local) declare(id); // local function f() sees f inside its own body.
    else use(id); // In function M:f(), M is a use, f is a field.
    while (token.text === '.' || token.text === ':') {
      depth++;
      colon = take().text === ':';
      if (!name(token.text)) break;
      id = take();
    }
    const receiver = first === owner && depth === 1 ? scope.table : null;
    if (receiver && id.text === symbol) {
      receiver.definitions++;
      if (id.start === offset) target = receiver;
    }
    if (id.start === offset) method = true;
    body(colon ? receiver : undefined);
  }
  function table() {
    while (token.text && token.text !== '}') {
      const first = token;
      if (name(token.text) && look.text === '=') {
        identifier(true);
        take();
      } else if (eat('[')) {
        expression();
        eat(']');
        eat('=');
      }
      expression();
      if (!eat(',')) eat(';');
      if (token === first) break;
    }
    eat('}');
  }

  // Expression boundaries matter for local x = x, for-loop initializers and
  // repeat ... until. Operator precedence doesn't affect binding visibility.
  function expression(writes) {
    do {
      while (['-', 'not', '#', '~'].includes(token.text)) take();
      let receiver;
      if (name(token.text)) {
        if (owner) receiver = token.text === 'self' ? scope.self : token.text === owner ? scope.table : undefined;
        identifier();
        if (writes && receiver && (token.text === '=' || token.text === ',') &&
            (receiver === scope.self || receiver.definitions || receiver.calls.length)) {
          writes.push(receiver);
        }
      } else if (eat('function')) body();
      else if (eat('{')) table();
      else if (eat('(')) { expression(); eat(')'); }
      else if (/^[\d."]/.test(token.text) || ['true', 'false', 'nil'].includes(token.text)) take();
      else return;
      while (token.text) {
        if (eat('.') || eat(':')) {
          if (name(token.text)) {
            const field = token;
            identifier(true);
            if (receiver && field.text === symbol) {
              if (writes && (token.text === '=' || token.text === ',')) writes.push(receiver);
              if (['(', '{', '"'].includes(token.text)) receiver.calls.push(field.start);
            }
          }
        } else if (eat('[')) { expression(); eat(']'); }
        else if (eat('(')) { expressions(); eat(')'); }
        else if (eat('{')) table();
        else if (!eat('"')) break;
        receiver = undefined; // self.child:f() does not call self:f().
      }
      if (!operators.has(token.text)) return;
      take();
    } while (token.text);
  }
  function expressions(writes) {
    do { expression(writes); } while (eat(','));
  }
  function statements() {
    while (token.text && !endings.has(token.text)) {
      const first = token;
      if (eat('local')) {
        if (eat('function')) namedFunction(true);
        else {
          const variables = names(true);
          if (eat('=')) expressions();
          variables.forEach(declare); // Only visible after the entire initializer.
        }
      } else if (eat('function')) namedFunction(false);
      else if (eat('if')) {
        do { expression(); eat('then'); block(); } while (eat('elseif'));
        if (eat('else')) block();
        eat('end');
      } else if (eat('for')) {
        const variables = names();
        if (!eat('=')) eat('in');
        expressions();
        eat('do');
        block(variables);
        eat('end');
      } else if (eat('repeat')) {
        const outer = scope;
        scope = { ...outer };
        statements();
        if (eat('until')) expression();
        scope = outer;
      } else if (eat('do')) {
        block();
        eat('end');
      } else if (eat('goto') || eat('::')) {
        if (name(token.text)) take();
        if (first.text === '::') eat('::');
      } else {
        // "while" and "return" precede expressions. "do" opens the loop.
        if (token.text === 'while' || token.text === 'return') take();
        // Only the list to the left of an assignment is a write. In
        // particular, self, other = ... differs from f(self, other).
        const writes = owner ? [] : undefined;
        expressions(writes);
        if (eat('=')) {
          if (writes) for (const receiver of writes) receiver.reassigned = true;
          expressions();
        }
      }
      if (first === token) take(); // Keep moving through unfinished edits.
    }
  }
  // A stray terminator in a partly edited file must not hide later locals.
  while (token.text) {
    statements();
    if (token.text) take();
  }
  const calls = target?.definitions === 1 && !target.reassigned ? target.calls : [];
  return { method, selected, calls };
}

function navigation(requested, source, offset, symbol) {
  const { method, selected, calls } = inspect(source, offset, symbol);
  const declaration = method || selected?.declaration === offset;
  const mode = requested === 'navigate' ? (declaration ? 'references' : 'definition') : requested;
  if (!selected) return { mode, declaration: method ? offset : undefined,
    calls: mode === 'references' && calls?.length ? calls : undefined };
  const offsets = mode === 'definition' ? [selected.declaration] : selected.uses.filter(pos => pos !== offset);
  return { mode, offsets, declaration: selected.declaration, uses: selected.uses };
}

// A modifier preview and a click at an unchanged caret have the same VS Code
// request shape. In that case only answer from a provable in-buffer binding.
function sameDocumentDefinition(source, offset, symbol) {
  if (!name(symbol) || !/^\w+$/.test(symbol)) return;
  const { selected, method } = inspect(source, offset, symbol);
  if (method) return offset;
  if (selected) return selected.declaration;
  if (!/[.:]\s*$/.test(source.slice(Math.max(0, offset - 80), offset))) return;
  const pattern = new RegExp('\\bfunction\\s+[A-Za-z_]\\w*\\s*[.:]\\s*' + symbol + '\\b', 'g');
  const code = codeOnly(source);
  const match = pattern.exec(code);
  if (!match || pattern.test(code)) return;
  const declaration = match.index + match[0].length - symbol.length;
  if (inspect(source, declaration, symbol).calls?.includes(offset)) return declaration;
}

module.exports = { navigation, sameDocumentDefinition };

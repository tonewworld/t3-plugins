import { read, write } from "../preferences.js";

const levels = ["medium", "high", "xhigh"];
const effortId = "reasoningEffort";
const complex = /跨(端|仓|模块|天)|架构|迁移|偶现|竞态|死锁|并发|重构|根因|端到端|全量回归|完整(开发|实现)|边界条件|全链路|\b(architect(?:ure)?|race condition|deadlock|concurren\w*|intermittent|migrat\w*|refactor\w*|root cause|end.to.end)\b/i;
const failed = /还是(不|错|报错|失败)|又失败|仍(然)?(报错|失败|不行)|还没解决|\b(still (fails?|broken|doesn.t work)|failed again)\b/i;
const action = /修复|排查|实现|改动|修改|评审|审查|写.*测试|设计|调试|优化|\b(fix|implement|change|review|debug|design|optimize|test)\b/i;
const simple = /什么意思|做什么|有什么用|是什么|看不懂|哪一行|解释|翻译|总结|\b(what (does|is)|explain|translate|summarize|where is)\b/i;
const follow = /^(?:那|然后|继续|详细|再|按这个|就这么|接着|可以|好的?|嗯|试试|照做|为什么|怎么改|go ahead|continue|do it|why|and |what about|more detail)/i;

export function classify(text, recent = []) {
  const s = text.trim().slice(0, 4096);
  if (failed.test(s)) return [2, "修复后仍然失败"];
  if (complex.test(s) || s.length >= 1800) return [2, "复杂任务或长上下文"];
  if (s.length < 260 && simple.test(s) && !action.test(s)) return [0, "局部解释或文本处理"];
  if (s.length <= 72 && follow.test(s)) {
    const previous = recent.slice(-3).reverse().map(x => x.trim().slice(0, 4096))
      .find(x => x && !special(x) && !(x.length < 40 && follow.test(x)));
    if (previous) return [classify(previous)[0], "参考本会话最近的问题"];
  }
  if (action.test(s) || s.length > 100) return [1, "开发、审查或分析"];
  return [0, "简短问题"];
}

export function special(text) {
  return !text.trim() || /^\s*[/!]/.test(text) || /(?:^|\s)\$[a-z][\w-]*/i.test(text);
}

export function setting(scope, selection) {
  return "auto:" + JSON.stringify([scope, selection.instanceId, selection.model]);
}

export function manual(scope, selection) {
  const key = setting(scope, selection);
  if (read(key) !== null) write(key, null);
}

export function capability(provider, models, selection, reported) {
  if (provider !== "codex") return null;
  const model = models?.find(x => x.slug === selection.model);
  const desc = model?.capabilities?.optionDescriptors?.find(x => x.id === effortId && x.type === "select");
  if (!desc?.options?.length) return null;
  const all = desc.options.map(x => x.id);
  const supported = levels.filter(x => all.includes(x));
  const current = value => value?.options?.find(x => x.id === effortId)?.value;
  const same = reported?.instanceId === selection.instanceId && reported?.model === selection.model;
  const baseline = current(selection) ?? (same ? current(reported) : undefined)
    ?? desc.currentValue ?? desc.options.find(x => x.isDefault)?.id;
  return supported.length >= 2 ? { all, supported, baseline } : null;
}

export function withEffort(selection, value) {
  const options = (selection.options ?? []).filter(x => x.id !== effortId);
  return { ...selection, options: [...options, { id: effortId, value }] };
}

// Only while the controls are mounted. Read up to three prior user prompts for a follow-up.
const mounted = new Map();
export function register(scope, target, history) {
  const entry = { target, history };
  mounted.set(scope, entry);
  return () => { if (mounted.get(scope) === entry) mounted.delete(scope); };
}

export function keyboardPick(target, selection) {
  for (const [scope, entry] of mounted) {
    const key = t => typeof t === "string" ? t : JSON.stringify([t.environmentId, t.threadId]);
    if (key(target) === key(entry.target)) manual(scope, selection);
  }
}

export function estimate(scope, text, caps) {
  if (!caps || special(text)) return null;
  let recent = [];
  if (text.trim().length <= 72 && follow.test(text.trim())) {
    try {
      recent = mounted.get(scope)?.history?.().entries.slice(-3).map(x => x.prompt) ?? [];
    } catch { /* History may be unavailable during navigation. */ }
  }
  const [index, reason] = classify(text, recent);
  // On a tie prefer the higher of the available levels.
  const value = levels.slice(index).concat(levels.slice(0, index).reverse())
    .find(x => caps.supported.includes(x));
  return value ? { value, reason } : null;
}

export function route({ scope, selection, text, provider, models, ordinary }) {
  try {
    if (!ordinary || !read(setting(scope, selection))) return selection;
    const decision = estimate(scope, text, capability(provider, models, selection));
    return decision ? withEffort(selection, decision.value) : selection;
  } catch {
    return selection;
  }
}

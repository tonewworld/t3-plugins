import { read, write } from "../preferences.js";
import { modeRequest } from "./modes.js";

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
  const find = id => model?.capabilities?.optionDescriptors?.find(x => x.id === id && x.type === "select");
  const desc = find(effortId);
  if (!desc?.options?.length) return null;
  const all = desc.options.map(x => x.id);
  const supported = levels.filter(x => all.includes(x));
  const same = reported?.instanceId === selection.instanceId && reported?.model === selection.model;
  const current = descriptor => selection.options?.find(x => x.id === descriptor.id)?.value
    ?? (same ? reported.options?.find(x => x.id === descriptor.id)?.value : undefined)
    ?? descriptor.currentValue ?? descriptor.options.find(x => x.isDefault)?.id;
  const speed = find("serviceTier");
  const tiers = speed?.options?.map(x => x.id) ?? [];
  const fast = speed?.options?.find(x => x.id === "priority" || x.id === "fast" || x.label === "Fast")?.id;
  const selected = tiers.length ? current(speed) : undefined;
  const tier = tiers.includes(selected) ? selected : ["priority", "fast"].includes(selected) && fast
    ? fast : tiers.find(id => id === "default");
  return supported.length >= 2 ? { all, supported, baseline: current(desc), tiers, fast, tier } : null;
}

// v0.1 stored just the original effort. Save speed too, since T3 remembers
// the last turn's service tier and omitting it can leave Fast on.
export function baselineFor(caps, saved) {
  const [effort, tier] = (saved ?? "").split("|");
  return {
    effort: caps.all.includes(effort) ? effort : caps.baseline,
    tier: caps.tiers.includes(tier) ? tier : caps.tier,
  };
}

export function saveBaseline(key, { effort, tier }) {
  write(key, tier ? effort + "|" + tier : effort);
}

export function withOptions(selection, effort, tier) {
  const options = (selection.options ?? []).filter(x => x.id !== effortId &&
    (!tier || (x.id !== "serviceTier" && x.id !== "fastMode")));
  if (tier) options.push({ id: "serviceTier", value: tier });
  options.push({ id: effortId, value: effort });
  return { ...selection, options };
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

// A T3 quote URL can be much longer than either message. The comment is
// the user's instruction. The quoted answer and attachment IDs are context.
function userText(prompt) {
  return prompt
    .replace(/\[Assistant quote\]\(t3-citation:\/\/v1\/[^\s)?]+\?([^\s)]*)\)/g,
      (_, query) => new URLSearchParams(query).get("comment") ?? "")
    .replace(/!?\[[^\[\]\n]{0,512}\]\(t3-context:\/\/v1\/[^\s)]+\)/g, " ")
    .trim();
}

export function estimate(scope, prompt, caps, baselineTier = caps?.tier) {
  if (!caps) return null;
  const text = userText(prompt);
  if (special(text)) return null;
  let recent = [];
  if (text.length <= 72 && follow.test(text)) {
    try {
      recent = mounted.get(scope)?.history?.().entries.slice(-3).map(x => userText(x.prompt)) ?? [];
    } catch { /* History may be unavailable during navigation. */ }
  }
  const request = modeRequest(text);
  const [index, reason] = classify(text, recent);
  const persistent = request.persistent && caps.all?.includes("persistent");
  // On a tie prefer the higher of the available levels.
  const value = persistent ? "persistent" : levels.slice(index).concat(levels.slice(0, index).reverse())
    .find(x => caps.supported.includes(x));
  const standard = caps.tiers?.includes("default") ? "default" : undefined;
  const tier = request.fast === true ? caps.fast ?? baselineTier
    : request.fast === false ? standard ?? baselineTier : baselineTier;
  const notes = [persistent ? "本条明确要求 Persistent" : reason];
  if (request.persistent && !persistent) notes.push("当前模型不支持 Persistent");
  if (request.fast && !caps.fast) notes.push("当前连接不支持 Fast");
  const speed = tier && tier === caps.fast ? "Fast" : tier === "ultrafast" ? "Ultrafast" : null;
  return value ? { value, tier, speed, reason: notes.join(" · ") } : null;
}

// Match T3's dispatch policy, including the time before the provider is ready.
const live = run => ["preparing", "starting", "running", "waiting"].includes(run?.status);
export function activeRun(phase, thread, runs) {
  const run = runs?.findLast(live);
  if (run) return run;
  if (live(thread?.latestRun)) return thread.latestRun;
  if (phase === "running" || phase === "connecting" || thread?.runtime?.activeRunId != null) {
    return thread ?? { status: phase };
  }
  return null;
}

export function route({ scope, selection, text, provider, models, ordinary,
  dispatchMode = "auto", phase, thread, getProjection }) {
  try {
    const key = setting(scope, selection);
    const saved = read(key);
    if (!saved || provider !== "codex" || !["steer", "auto"].includes(dispatchMode)) return selection;

    // T3 can resolve "auto" to steer when a run starts during an upload.
    // A stale composer selection can itself change the turn, even without
    // calling estimate(). Reuse the run verbatim. Undefined lets T3 inherit.
    let projection;
    try { projection = getProjection?.(); } catch { /* Shell may still be available. */ }
    const run = activeRun(phase, thread, projection?.runs);
    if (dispatchMode === "steer" || run) {
      const current = run?.modelSelection ?? projection?.thread?.modelSelection ?? thread?.modelSelection;
      // Never put the draft's settings on another model during a handoff.
      if (current?.instanceId !== selection.instanceId || current?.model !== selection.model) return undefined;
      return current;
    }
    if (!ordinary) return selection;
    const caps = capability(provider, models, selection);
    if (!caps) return selection;
    const baseline = baselineFor(caps, saved);
    const decision = estimate(scope, text, caps, baseline.tier);
    if (!decision) return selection;
    if (baseline.tier && !saved.includes("|")) saveBaseline(key, baseline);
    return withOptions(selection, decision.value, decision.tier);
  } catch {
    return selection;
  }
}

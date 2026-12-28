import test from "node:test";
import assert from "node:assert/strict";
import { modeRequest } from "../plugins/auto-reasoning/modes.js";
import { capability, estimate, activeRun, route, setting } from "../plugins/auto-reasoning/router.js";
import { read, write } from "../plugins/preferences.js";

const model = "astra";
const selection = {
  model, instanceId: "codex-A",
  options: [
    { id: "serviceTier", value: "default" },
    { id: "reasoningEffort", value: "xhigh" },
    { id: "other", value: true },
  ],
};
function catalog(fast = "priority", persistent = true) {
  const efforts = ["medium", "high", "xhigh"];
  if (persistent) efforts.push("persistent");
  const optionDescriptors = [{
    type: "select", id: "reasoningEffort", options: efforts.map(id => ({ id })),
  }];
  if (fast) optionDescriptors.push({
    type: "select", id: "serviceTier", currentValue: "default",
    options: [{ id: "default" }, { id: fast, label: "Fast" }, { id: "ultrafast" }],
  });
  return [{ slug: model, capabilities: { optionDescriptors } }];
}
function request(scope, overrides = {}) {
  write(setting(scope, selection), "xhigh");
  return { scope, selection, models: catalog(), provider: "codex", ordinary: true,
    text: "用 Fast 和 Persistent 模式", ...overrides };
}
function options(result) {
  return Object.fromEntries(result.options.map(({ id, value }) => [id, value]));
}

test("direct requests, negations, and references to modes in Chinese and English", () => {
  for (const prompt of ["快速", "快速看下这里", "请快速帮我排查", "用快速模式", "FAST模式", "use Fast", "fast mode please"]) {
    assert.deepEqual(modeRequest(prompt), { fast: true }, prompt);
  }
  for (const prompt of ["Persistent", "persistent模式", "开持久模式", "use PERSISTENT mode"]) {
    assert.deepEqual(modeRequest(prompt), { persistent: true }, prompt);
  }
  for (const prompt of [
    "快速排序怎么实现", "持久化文件", "解释 Fast 模式", "怎么开启 persistent？", "what is Fast mode?",
    "fast 模式和 persistent 模式有什么区别", "FastAPI", "ultrafast", "persistent storage",
    "用户提到了快速，fast模式之类的时候，就要选择对应模式，persistent模式也是",
    "用 `fast` 参数", "“用快速模式”", "   > 用 Fast 模式", "```\n用 persistent 模式\n```",
  ]) assert.deepEqual(modeRequest(prompt), {}, prompt);
  for (const prompt of ["不要用快速模式", "不使用 fast", "关闭 Fast", "don't use fast mode"]) {
    assert.deepEqual(modeRequest(prompt), { fast: false }, prompt);
  }
  assert.deepEqual(modeRequest("别开启 persistent 模式，改成 fast"), { persistent: false, fast: true });
  assert.deepEqual(modeRequest("use fast and persistent mode"), { fast: true, persistent: true });
  assert.deepEqual(modeRequest("打开 fast，还是关掉 fast"), { fast: false });
});

test("Fast uses the offered speed and keeps independent effort; Persistent is explicit only", () => {
  for (const tier of ["priority", "fast"]) {
    const req = request("local:" + tier, { models: catalog(tier) });
    assert.deepEqual(options(route({ ...req, text: "快速帮我处理跨天竞态" })),
      { other: true, serviceTier: tier, reasoningEffort: "xhigh" });
    const sent = route(req);
    assert.deepEqual(options(sent), { other: true, serviceTier: tier, reasoningEffort: "persistent" });
    assert.deepEqual(options(route({ ...req, text: "解释一下", selection: sent })),
      { other: true, serviceTier: "default", reasoningEffort: "medium" });
    assert.equal(read(setting(req.scope, selection)), "xhigh|default");
    assert.deepEqual(options(route({ ...req, text: "别用 persistent，修复这里" })),
      { other: true, serviceTier: "default", reasoningEffort: "high" });
  }
});

test("original speed survives temporary overrides; no unsupported options are synthesized", () => {
  const req = request("local:defaults");
  write(setting(req.scope, selection), "xhigh|priority");
  const normal = route({ ...req, text: "不要开快速模式" });
  assert.equal(options(normal).serviceTier, "default");
  assert.equal(options(route({ ...req, text: "解释它", selection: normal })).serviceTier, "priority");
  const limited = request("local:managed", {
    models: catalog(null, false), selection: { ...selection, options: selection.options.slice(1) },
  });
  assert.deepEqual(options(route(limited)), { other: true, reasoningEffort: "medium" });
  const caps = capability("codex", limited.models, limited.selection);
  const preview = estimate(limited.scope, limited.text, caps);
  assert.match(preview.reason, /不支持 Fast/);
  assert.match(preview.reason, /不支持 Persistent/);
  assert.equal(preview.speed, null);
});

test("steering takes the running selection even if the draft, phase or requested mode disagrees", () => {
  const req = request("local:steer");
  const stale = route(req);
  for (const status of ["preparing", "starting", "running", "waiting"]) {
    const runs = [
      { status, modelSelection: selection },
      { status: "queued", modelSelection: stale },
    ];
    assert.equal(activeRun("ready", {}, runs), runs[0]);
    for (const dispatchMode of ["steer", "auto"]) {
      const result = route({ ...req, phase: "ready", dispatchMode, selection: stale,
        thread: { modelSelection: stale }, getProjection: () => ({ runs }) });
      assert.equal(result, selection);
    }
  }
  const steer = { ...req, selection: stale, dispatchMode: "steer", ordinary: false };
  assert.equal(route(steer), undefined); // T3 inherits, never write a stale draft
  assert.equal(route({ ...steer, thread: { modelSelection: selection } }), selection);
  assert.equal(route({ ...steer, thread: { modelSelection: { ...selection, model: "other" } } }), undefined);
  assert.equal(route({ ...steer, dispatchMode: "queue" }), stale);
  assert.equal(route({ ...steer, dispatchMode: "restart" }), stale);
  assert.equal(route({ ...req, phase: "connecting", thread: { modelSelection: stale } }), stale);
  assert.equal(route({ ...req, phase: "running", thread: { modelSelection: selection } }), selection);
  assert.equal(activeRun("ready", null, [{ status: "completed" }]), null);
  assert.equal(options(route(req)).reasoningEffort, "persistent");
  write(setting(req.scope, selection), null);
  assert.equal(route(steer), stale);
});

test("T3 inline replies use the comment, ignoring quoted instructions and attachment identifiers", () => {
  const req = request("local:citations");
  const quote = (comment) => {
    const query = new URLSearchParams({ text: "开启 Persistent 和 Fast 模式".repeat(120), comment });
    return "[Assistant quote](t3-citation://v1/env/thread/message?" + query + ")";
  };
  assert.deepEqual(options(route({ ...req, text: quote("解释这个参数") })),
    { other: true, serviceTier: "default", reasoningEffort: "medium" });
  assert.equal(options(route({ ...req, text: quote("用持久模式") })).reasoningEffort, "persistent");
  const image = "![image.png](t3-context://v1/image/example)";
  assert.equal(route({ ...req, text: image }), selection);
  assert.equal(options(route({ ...req, text: image + " 快速帮我看下" })).serviceTier, "priority");
});

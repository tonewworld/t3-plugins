import { weeklyLabels } from "../plugins/usage-focus/index.js";
import { archiveOne } from "../plugins/archive-on-done/index.js";
import {
  placeholder,
  hidePanelButtons,
  hideMicrophone,
} from "../plugins/compact-chat/index.js";

import test from "node:test";
import assert from "node:assert/strict";
import { read, write } from "../plugins/preferences.js";
import {
  capability,
  classify,
  estimate,
  keyboardPick,
  manual,
  register,
  route,
  setting,
} from "../plugins/auto-reasoning/router.js";
import { visibility, setInline, mode } from "../plugins/quiet-details/index.js";
import { allowBoot } from "../plugins/compatibility.js";

const selection = {
  model: "gpt-test",
  instanceId: "codex-A",
  options: [
    { id: "serviceTier", value: "fast" },
    { id: "reasoningEffort", value: "xhigh" },
    { id: "cyberAccessProgram", value: false },
  ],
};
const models = [
  {
    slug: selection.model,
    capabilities: {
      optionDescriptors: [
        {
          type: "select",
          id: "reasoningEffort",
          currentValue: "high",
          options: ["medium", "high", "xhigh"].map((id) => ({ id })),
        },
      ],
    },
  },
];
const ordinary = {
  ordinary: true,
  selection,
  text: "解释这个函数",
  provider: "codex",
  models,
};
const ref = { threadId: "a", environmentId: "local" };

test("Chinese, English and short follow-ups", () => {
  for (const [s, expected] of [
    ["解释这个函数", 0],
    ["What does this field mean?", 0],
    ["把这段代码改一下并修复报错", 1],
    ["Implement a parser", 1],
    ["跨仓库迁移并验证", 2],
    ["Still broken", 2],
    ["还是不行", 2],
    ["a".repeat(1900), 2],
  ])
    assert.equal(classify(s)[0], expected, s);
  assert.equal(classify("继续", ["定位并发死锁", "好的"])[0], 2);
  assert.equal(classify("解释这个参数", ["排查跨天异常"])[0], 0);
});

test("no change until explicitly enabled, then only effort changes", () => {
  const scope = "local:send";
  const request = { ...ordinary, scope };
  assert.equal(route(request), selection);
  write(setting(scope, selection), "xhigh");
  const routed = route(request);
  assert.equal(routed.model, selection.model);
  assert.equal(routed.instanceId, selection.instanceId);
  assert.deepEqual(routed.options, [
    selection.options[0],
    selection.options[2],
    { id: "reasoningEffort", value: "medium" },
  ]);
  assert.equal(selection.options[1].value, "xhigh");
  assert.equal(route({ ...request, scope: "other:send" }), selection);
  for (const change of [
    { text: "/compact" },
    { text: "$tool run" },
    { text: "" },
    { text: "请用 $my-skill 调查" },
    { ordinary: false },
    { models: [] },
    { provider: "claude" },
  ]) {
    assert.equal(route({ ...request, ...change }), selection);
  }
  manual(scope, selection);
  assert.equal(route(request), selection);
});

test("per model, provider instance and keyboard overrides", () => {
  const key = setting("local:a", selection);
  write(key, "xhigh");
  assert.equal(
    read(setting("local:a", { ...selection, model: "another" })),
    null,
  );
  assert.equal(
    read(setting("local:a", { ...selection, instanceId: "codex-B" })),
    null,
  );
  const cleanup = register("local:a", ref, () => ({
    entries: [{ prompt: "处理竞态条件" }],
  }));
  assert.equal(
    route({ ...ordinary, scope: "local:a", text: "继续" }).options.at(-1).value,
    "xhigh",
  );
  keyboardPick({ ...ref }, selection);
  assert.equal(read(key), null);
  cleanup();
});

test("use only model-supported levels, preserve the manual selection", () => {
  const caps = capability("codex", models, selection);
  assert.equal(caps.baseline, "xhigh");
  assert.equal(
    estimate("local:a", "解释这个变量", { supported: ["high", "xhigh"] }).value,
    "high",
  );
  assert.equal(
    estimate("local:a", "迁移", { supported: ["medium", "high"] }).value,
    "high",
  );
  assert.equal(estimate("local:a", "迁移", null), null);
  assert.equal(
    capability("codex", models, { ...selection, options: [] }).baseline,
    "high",
  );
});

test("details modes isolate native visibility, environment and popovers", () => {
  const store = {
    setState: (callback) => callback({ threadPanelVisibilityByThreadKey: {} }),
  };
  assert.equal(mode(), "collapsed");
  assert.equal(visibility(ref, "inline", true), false);
  assert.equal(setInline(ref, true, store), true);
  assert.equal(visibility(ref, "inline", false), true);
  assert.equal(
    visibility({ ...ref, environmentId: "remote" }, "inline", true),
    false,
  );
  assert.equal(visibility(ref, "popover", true), true);
  write("details", "hidden");
  assert.equal(visibility(ref, "inline", true), false);
  assert.equal(visibility(ref, "popover", true), false);
  write("details", "stock");
  assert.equal(setInline(ref, true, store), false);
  assert.equal(visibility(ref, "inline", false), false);
  assert.equal(visibility(ref, "inline", true), true);
});

test("available updates do not disable plugins until the app actually changes", async () => {
  let restores = 0;
  const bridge = {
    getUpdateState: async () => ({
      currentVersion: "1",
      availableVersion: "2",
    }),
    restoreBundledFrontend: async () => {
      restores++;
    },
  };
  globalThis.document = {
    createElement: () => ({ style: {} }),
    body: { append() {} },
  };
  assert.equal(await allowBoot(bridge, "1"), true);
  assert.equal(restores, 0);
  assert.equal(await allowBoot(bridge, "0"), false);
  bridge.getUpdateState = async () => {
    throw Error();
  };
  assert.equal(await allowBoot(bridge, "1"), false);
  bridge.getUpdateState = () => new Promise(() => {});
  assert.equal(await allowBoot(bridge, "1", 10), false);
  assert.equal(restores, 3);
  assert.equal(await allowBoot(undefined, "1"), false);
});

test("compact chat only changes the fallback, leaving provider suggestions intact", () => {
  const show = (suggestion) => suggestion ?? placeholder("Ask anything");
  assert.equal(show("Continue with a test"), "Continue with a test");
  assert.equal(show(null), "说些什么");
  assert.equal(hidePanelButtons && hideMicrophone, true);
});

test("native Codex weekly pool gets the plan and a local reset time only", () => {
  const now = new Date(2030, 0, 1).getTime();
  const reset = new Date(2030, 0, 4, 10, 8).toISOString();
  const member = {
    account: { driver: "codex", plan: "ChatGPT Pro 100 Subscription" },
    window: { kind: "weekly", resetsAt: reset },
  };
  const pool = { kind: "weekly", members: [member], remainingPercent: 96 };
  assert.deepEqual(weeklyLabels(pool, now), {
    label: member.account.plan,
    description: "重置于 1月4日 10:08",
  });
  assert.deepEqual(weeklyLabels(pool, Date.parse(reset)), { label: member.account.plan });
  const second = { account: { driver: "codex", plan: "Plus" }, window: {} };
  assert.deepEqual(weeklyLabels({ ...pool, members: [member, second] }, now), {
    label: member.account.plan + " / Plus",
    description: "最近一次重置于 1月4日 10:08",
  });
  for (const change of [
    { kind: "session" }, { kind: "monthly" }, { members: [] },
    { members: [{ ...member, account: { driver: "claude" } }] },
    { members: [{ ...member, window: { ...member.window, model: "other" } }] },
  ]) assert.deepEqual(weeklyLabels({ ...pool, ...change }, now), {});
});

test("archive honors confirmation, ignores double clicks, releases failures for retry", async () => {
  const pending = new Set();
  const calls = [];
  const input = {
    pending,
    key: "local:a",
    target: ref,
    confirm: async () => false,
    archive: async (target) => {
      calls.push(target);
      return { _tag: "Success" };
    },
    failed: assert.fail,
  };
  await archiveOne(input);
  assert.deepEqual(calls, []);
  input.confirm = async () => true;
  await Promise.all([archiveOne(input), archiveOne(input)]);
  assert.deepEqual(calls, [ref]);
  let reported = false;
  await archiveOne({
    ...input,
    confirm: null,
    archive: async () => ({ _tag: "Failure" }),
    failed: () => (reported = true),
  });
  assert.ok(reported);
  await assert.rejects(
    archiveOne({
      ...input,
      archive: async () => {
        throw Error("offline");
      },
    }),
  );
  assert.equal(pending.size, 0);
});

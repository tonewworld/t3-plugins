import { weeklyLabels } from "../plugins/usage-focus/index.js";
import { archiveOne } from "../plugins/archive-on-done/index.js";
import {
  placeholder,
  hidePanelButtons,
  hideMicrophone,
} from "../plugins/compact-chat/index.js";

import test from "node:test";
import assert from "node:assert/strict";
import { write } from "../plugins/preferences.js";
import { visibility, setInline, mode } from "../plugins/quiet-details/index.js";
import { allowBoot } from "../plugins/compatibility.js";

const ref = { threadId: "a", environmentId: "local" };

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

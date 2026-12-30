import test from "node:test";
import assert from "node:assert/strict";
import { arrange, move, plan } from "../plugins/thread-slots/layout.js";

const abc = ["local:a", "local:b", "other:a"];

test("initial placement persists and moving to an empty slot leaves all other positions intact", () => {
  const { rows, snapshot } = arrange(abc, null);
  assert.equal(rows.length, 32);
  assert.deepEqual(rows.slice(0, 3), abc);
  const moved = move(snapshot, { key: abc[1], index: 1 }, { key: null, index: 5 });
  const again = arrange([...abc].reverse(), moved);
  assert.deepEqual(again.rows.slice(0, 6), [abc[0], null, abc[2], null, null, abc[1]]);
  assert.equal(again.snapshot, moved);
  const added = arrange(["local:new", abc[1], abc[0]], moved);
  assert.deepEqual(added.rows.slice(0, 7), [abc[0], "local:new", null, null, null, abc[1], null]);
  assert.equal(arrange(abc, added.snapshot).rows[2], abc[2]);
});

test("new threads fill gaps from the top before appending, without shifting saved cards", () => {
  const raw = JSON.stringify([[3, "d"], [1, "b"]]);
  const keys = ["new1", "new2", "new3", "b", "d"];
  const added = arrange(keys, raw);
  assert.deepEqual(added.rows.slice(0, 5), ["new1", "b", "new2", "d", "new3"]);
  assert.equal(added.used, 5);
  assert.deepEqual(arrange([...keys].reverse(), added.snapshot), added);
});

test("removing a thread leaves its slot empty until a new thread arrives", () => {
  const initial = arrange(abc, null);
  const removed = arrange(abc.slice(1), initial.snapshot);
  assert.deepEqual(removed.rows.slice(0, 3), [null, abc[1], abc[2]]);
  const added = arrange([...abc.slice(1), "new"], removed.snapshot);
  assert.deepEqual(added.rows.slice(0, 3), ["new", abc[1], abc[2]]);
  assert.deepEqual(arrange([...abc, "new"], added.snapshot).rows.slice(0, 4),
    ["new", abc[1], abc[2], abc[0]]);
});

test("exchange is atomic, stale moves are ignored and a partial load keeps the map", () => {
  const { snapshot } = arrange(abc, null);
  const a = { key: abc[0], index: 0 }, c = { key: abc[2], index: 2 };
  const swapped = move(snapshot, a, c);
  assert.deepEqual(arrange(abc, swapped).rows.slice(0, 3), [abc[2], abc[1], abc[0]]);
  assert.equal(move(swapped, a, c), swapped);
  assert.equal(move(swapped, { key: abc[1], index: 1 }, c), swapped);
  assert.equal(arrange([], swapped).snapshot, swapped);
  assert.equal(arrange([abc[0]], swapped).snapshot, swapped);
  assert.equal(move(snapshot, a, { index: -1 }), snapshot);
});

test("navigation skips gaps, groups and parked sections remain intact, spare capacity grows", () => {
  const raw = JSON.stringify([[31, abc[0]], [1, abc[1]], [32, abc[2]]]);
  const board = plan(abc, raw, "test");
  const cards = abc.map(key => ({ kind: "thread", key, section: "active" }));
  const group = [{ kind: "group", key: "group" }, { kind: "thread", key: "member" }];
  const other = [{ kind: "marker", marker: "snoozed-header" }, { kind: "thread", key: "later" }];
  const projected = board.project([...group, ...cards, ...other]);
  const keys = [...abc, "member", "later"];
  assert.deepEqual(board.order(keys), [abc[1], abc[0], abc[2], "member", "later"]);
  assert.deepEqual(projected.filter(item => item.kind === "thread").map(item => item.key), board.order(keys));
  assert.equal(projected[0].spare, false);
  assert.equal(projected[31], cards[0]);
  assert.equal(projected[32], cards[2]);
  assert.equal(projected[44].spare, true);
  assert.deepEqual(projected.slice(45), [...group, ...other]);
});

test("corrupt or duplicate saved entries never duplicate visible threads", () => {
  for (const raw of ["{", "{}", JSON.stringify([[0, abc[0]], [1, abc[0]],
    [0, abc[1]], [-1, abc[1]], [1e10, abc[1]], ["3", abc[1]], null])]) {
    const { rows } = arrange(abc, raw);
    assert.deepEqual(rows.filter(Boolean), abc);
  }
});

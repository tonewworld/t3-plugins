// The saved pairs are [zero-based position, scoped thread key]. No titles,
// messages, geometry or backend pin/order keys are stored.
export const BASE_SLOTS = 32;
const valid = n => Number.isSafeInteger(n) && n >= 0 && n < 10000;

function positions(raw) {
  const saved = new Map();
  const seen = new Set();
  try {
    const entries = JSON.parse(raw ?? "[]");
    if (!Array.isArray(entries)) return saved;
    for (const entry of entries) {
      if (!Array.isArray(entry)) continue;
      const [index, key] = entry;
      if (!valid(index) || typeof key !== "string" || !key || seen.has(key) || saved.has(index)) continue;
      saved.set(index, key);
      seen.add(key);
    }
  } catch { /* Ignore a malformed local preference. */ }
  return saved;
}

export function arrange(keys, raw) {
  const saved = positions(raw);
  const remaining = new Set(keys);
  const rows = [];
  // A temporarily filtered, archived or offline thread leaves a hole. Never
  // shift the remaining cards to fill it, even before the first manual drag.
  for (const [index, key] of saved) {
    if (remaining.delete(key)) rows[index] = key;
  }
  // Fill visible gaps from the top. Keep unseen mappings until their slot
  // is actually reused, and scan the board only once for a batch of arrivals.
  let next = 0;
  for (const key of remaining) {
    while (rows[next] !== undefined) next++;
    rows[next] = key;
    saved.set(next, key);
    next++;
  }
  const length = Math.max(BASE_SLOTS, rows.length + 12);
  return {
    rows: Array.from({ length }, (_, index) => rows[index] ?? null),
    used: rows.length,
    snapshot: remaining.size ? JSON.stringify([...saved]) : raw,
  };
}

export function move(raw, source, target) {
  if (!valid(target.index) || source.index === target.index) return raw;
  const saved = positions(raw);
  // Reject a stale drag if another window moved either visible participant.
  if (saved.get(source.index) !== source.key ||
      (target.key && saved.get(target.index) !== target.key)) return raw;
  if (target.key) saved.set(source.index, target.key);
  else saved.delete(source.index);
  saved.set(target.index, source.key);
  return JSON.stringify([...saved]);
}

export function plan(eligible, raw, scope) {
  const { rows, used, snapshot } = arrange(eligible, raw);
  const byKey = new Map();
  rows.forEach((key, index) => {
    if (key) byKey.set(key, { index, key, scope });
  });
  return {
    byKey, snapshot,
    // Keep groups, drafts and secondary shelves intact, outside the grid.
    // Keyboard navigation and rendering must agree on the order of real rows.
    order(keys) {
      return [...byKey.keys(), ...keys.filter(key => !byKey.has(key))];
    },
    project(items) {
      if (!byKey.size) return items;
      const cards = new Map();
      const other = [];
      for (const item of items) {
        if (item.kind === "thread" && byKey.has(item.key)) cards.set(item.key, item);
        else other.push(item);
      }
      if (cards.size !== byKey.size) return items;
      return [...rows.map((key, index) => key ? cards.get(key) :
        { kind: "empty-slot", index, spare: index >= used }), ...other];
    },
  };
}

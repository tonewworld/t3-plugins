// Decorate only T3's existing Codex weekly pool. Leave percentages, account
// weighting, refresh, progress bars, and relative countdowns to T3.
export function weeklyLabels(pool, now) {
  const members = pool.members ?? [];
  if (pool.kind !== "weekly" || !members.length ||
      !members.every(({ account, window }) => account.driver === "codex" && !window.model)) {
    return {};
  }
  const plans = new Set(members.map(({ account }) => account.plan?.trim() || "ChatGPT 每周额度"));
  const resets = members.map(({ window }) => Date.parse(window.resetsAt)).filter(at => at > now);
  const label = [...plans].join(" / ");
  if (!resets.length) return { label };
  const date = new Date(Math.min(...resets));
  const pad = number => String(number).padStart(2, "0");
  const time = (date.getMonth() + 1) + "月" + date.getDate() + "日 " +
    pad(date.getHours()) + ":" + pad(date.getMinutes());
  const shared = resets.length === members.length && new Set(resets).size === 1;
  return { label, description: (shared ? "重置于 " : "最近一次重置于 ") + time };
}

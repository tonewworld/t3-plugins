// Use the same accounts T3 has already filtered and deduplicated. No credentials or extra requests.
export function weeklyRows(accounts, now) {
  const rows = [];
  for (const account of accounts) {
    if (account.driver !== "codex") continue;
    const window = account.limits?.windows?.find(w => w.kind === "weekly" &&
      !w.model && Number.isFinite(w.usedPercent));
    if (!window) continue;
    const reset = Date.parse(window.resetsAt);
    const expired = Number.isFinite(reset) && reset <= now;
    rows.push({
      plan: account.plan ?? "",
      left: expired ? null : Math.round(100 - Math.min(100, Math.max(0, window.usedPercent))),
      reset: Number.isFinite(reset) && !expired ? reset : null,
    });
  }
  return rows;
}

export function WeeklyAllowance({ react: R, accounts, now }) {
  const h = R.createElement;
  const rows = weeklyRows(accounts, now);
  return h("section", {
    "aria-label": "ChatGPT 每周额度",
    className: "space-y-3 rounded-xl border p-4",
  },
    h("div", { className: "text-sm font-medium" }, "ChatGPT · Codex 每周额度"),
    !rows.length && h("p", { className: "text-sm text-muted-foreground" },
      "未获取每周额度。请检查当前筛选、ChatGPT 登录状态或刷新用量。"),
    ...rows.map(({ plan, left, reset }, index) => h("div", { key: index, className: "space-y-2" },
      h("div", { className: "flex flex-wrap items-center justify-between gap-2 text-sm" },
        h("strong", { className: "tabular-nums" },
          [rows.length > 1 && "账户 " + (index + 1), plan, left === null ? "等待刷新" : "剩余 " + left + "%"]
            .filter(Boolean).join(" · ")),
        reset && h("time", { dateTime: new Date(reset).toISOString(), className: "text-xs text-muted-foreground" },
          "重置于 " + new Date(reset).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }))),
      left !== null && h("div", {
        role: "meter", "aria-label": "每周剩余", "aria-valuenow": left, "aria-valuemin": 0, "aria-valuemax": 100,
        className: "h-2 overflow-hidden rounded-full bg-muted",
      }, h("div", { className: "h-full rounded-full bg-primary", style: { width: left + "%" } }))
    ))
  );
}

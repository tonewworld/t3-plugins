import { read, subscribe, write } from "../preferences.js";
import { baselineFor, capability, estimate, register, saveBaseline, setting, withOptions } from "./router.js";

const names = { medium: "Medium", high: "High", xhigh: "XHigh", persistent: "Persistent" };

// The host passes its own React and native draft/model actions. No second React runtime.
export function AutoPicker({ react: R, picker, scope, controls, drafts, apply }) {
  const { selectedProvider: provider, selectedProviderModels: models,
    selectedModelSelection: selection, reportedModelSelection: reported,
    draftId, routeKind, routeThreadRef, localHistory, localPrompt, localActive } = controls;
  const target = routeKind === "draft" && draftId ? draftId : routeThreadRef;
  const key = setting(scope, selection);
  const saved = R.useSyncExternalStore(subscribe, () => read(key));
  R.useLayoutEffect(() => register(scope, target, localHistory), [scope, target, localHistory]);

  const caps = capability(provider, models, selection, reported);
  if (!caps || controls.multipleModelSelections !== null || controls.providerCatalogPending) return picker;
  const baseline = baselineFor(caps, saved);
  if (!caps.all.includes(baseline.effort)) return picker;
  const active = Boolean(saved);
  const locked = Boolean(localActive || controls.isSendBusy);
  const decision = active && !locked ? estimate(scope, localPrompt ?? "", caps, baseline.tier) : null;
  const preview = decision && [names[decision.value], decision.speed].filter(Boolean).join(" + ");
  const running = localActive?.modelSelection?.options;
  const effort = running?.find(x => x.id === "reasoningEffort")?.value;
  const tier = running?.find(x => x.id === "serviceTier")?.value;
  const current = effort && [names[effort] ?? effort, ["priority", "fast"].includes(tier) && "Fast"]
    .filter(Boolean).join(" + ");
  const detail = localActive ? (current ? "本轮 " + current : "沿用本轮") : preview;
  const label = active && detail ? "Auto · " + detail : "Auto";
  const title = localActive ? "引导沿用当前任务的推理强度和速度，结束后可切换 Auto"
    : !active ? "自动推理 · 仅当前会话和模型，支持指定 Fast 和 Persistent"
    : (decision ? preview + " · " + decision.reason : "本次无自动预估")
      + "。仅普通发送生效，点击恢复 " + baseline.effort + " 和原速度";
  function toggle() {
    if (locked) return;
    if (!active) {
      saveBaseline(key, baseline);
      return;
    }
    write(key, null);
    const restored = withOptions(selection, baseline.effort, baseline.tier);
    drafts.getState().setProviderModelOptions(target, provider, restored.options, {
      instanceId: selection.instanceId, model: selection.model, persistSticky: false,
    });
    void apply(target);
  }

  return R.createElement(R.Fragment, null,
    active ? R.cloneElement(picker, { triggerSuffix: null, triggerDetail: null }) : picker,
    R.createElement("button", {
      type: "button", title, "aria-pressed": active, "aria-label": "Auto Reasoning",
      disabled: locked, onClick: toggle, "data-t3-auto": "",
      className: "shrink-0 rounded-md px-1.5 py-1 text-xs hover:bg-accent disabled:opacity-50",
      style: {
        fontWeight: active ? 600 : 500, whiteSpace: "nowrap",
        color: active ? "var(--foreground)" : "var(--muted-foreground)",
        backgroundColor: active ? "color-mix(in srgb, var(--primary) 12%, transparent)" : undefined,
      },
    }, label)
  );
}

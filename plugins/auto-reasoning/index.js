import { read, subscribe, write } from "../preferences.js";
import { capability, estimate, register, setting, withEffort } from "./router.js";

const names = { medium: "Medium", high: "High", xhigh: "XHigh" };

// The host passes its own React and native draft/model actions. No second React runtime.
export function AutoPicker({ react: R, picker, scope, controls, drafts, apply }) {
  const { selectedProvider: provider, selectedProviderModels: models,
    selectedModelSelection: selection, reportedModelSelection: reported,
    draftId, routeKind, routeThreadRef, localHistory } = controls;
  const target = routeKind === "draft" && draftId ? draftId : routeThreadRef;
  const key = setting(scope, selection);
  const saved = R.useSyncExternalStore(subscribe, () => read(key));
  const text = drafts(state => saved ? state.getComposerDraft(target)?.prompt ?? "" : "");
  R.useLayoutEffect(() => register(scope, target, localHistory), [scope, target, localHistory]);

  const caps = capability(provider, models, selection, reported);
  if (!caps || controls.multipleModelSelections !== null || controls.providerCatalogPending) return picker;
  const baseline = caps.all.includes(saved) ? saved : caps.baseline;
  if (!caps.all.includes(baseline)) return picker;
  const active = Boolean(saved);
  const decision = active && !controls.isSendBusy ? estimate(scope, text, caps) : null;
  const title = !active
    ? "自动推理 · 仅当前会话和模型，按问题选择推理强度"
    : (decision ? names[decision.value] + " · " + decision.reason : "本次无自动预估")
      + "。仅普通发送生效，点击恢复 " + baseline;
  function toggle() {
    if (!active) {
      write(key, baseline);
      return;
    }
    write(key, null);
    const restored = withEffort(selection, baseline);
    drafts.getState().setProviderModelOptions(target, provider, restored.options, {
      instanceId: selection.instanceId, model: selection.model, persistSticky: false,
    });
    void apply(target);
  }

  return R.createElement(R.Fragment, null,
    active ? R.cloneElement(picker, { triggerSuffix: null, triggerDetail: null }) : picker,
    R.createElement("button", {
      type: "button", title, "aria-pressed": active, "aria-label": "Auto Reasoning",
      disabled: controls.isSendBusy, onClick: toggle, "data-t3-auto": "",
      className: "shrink-0 rounded-md px-1.5 py-1 text-xs hover:bg-accent disabled:opacity-50",
      style: {
        fontWeight: active ? 600 : 500, whiteSpace: "nowrap",
        color: active ? "var(--foreground)" : "var(--muted-foreground)",
        backgroundColor: active ? "color-mix(in srgb, var(--primary) 12%, transparent)" : undefined,
      },
    }, decision ? "Auto · " + names[decision.value] : "Auto")
  );
}

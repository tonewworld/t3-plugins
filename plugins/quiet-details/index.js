import { read, subscribe, write } from "../preferences.js";

const labels = { collapsed: "默认收起", hidden: "完全隐藏", stock: "跟随官方" };
const openKey = ref => "details:open:" + JSON.stringify([ref.environmentId, ref.threadId]);

export function mode() {
  const value = read("details");
  return Object.hasOwn(labels, value) ? value : "collapsed";
}

export function visibility(ref, presentation, original) {
  if (mode() === "hidden") return false;
  if (presentation !== "inline" || mode() === "stock" || !ref) return original;
  return read(openKey(ref)) === "1";
}

// Keep T3's persisted visibility intact. Notify its existing selectors after a local change.
function refresh(store) {
  store.setState(state => ({ threadPanelVisibilityByThreadKey: { ...state.threadPanelVisibilityByThreadKey } }));
}

export function setInline(ref, open, store) {
  if (mode() === "stock") return false;
  if (mode() === "collapsed") {
    write(openKey(ref), open ? "1" : null);
    refresh(store);
  }
  return true;
}

export function useHidden(R, store) {
  const current = R.useSyncExternalStore(subscribe, mode);
  R.useLayoutEffect(() => { refresh(store); }, [store, current]);
  return current === "hidden";
}

export function DetailsHost({ react: R, host, ...props }) {
  const current = R.useSyncExternalStore(subscribe, mode);
  return current === "hidden" ? null : R.createElement(host, props);
}

export function DetailsSettings({ react: R, row, select, trigger, value, popup, item }) {
  const current = R.useSyncExternalStore(subscribe, mode);
  const h = R.createElement;
  return h(row, {
    title: "会话详情 · Quiet Details",
    description: "仅本机生效。默认收起时记住每个会话的展开状态，完全隐藏时同时关闭详情按钮和快捷键。",
    devicePreference: true,
    control: h("div", { className: "w-full sm:w-40" },
      h(select, {
        value: current,
        onValueChange: next => { if (Object.hasOwn(labels, next)) write("details", next); },
      },
        h(trigger, { size: "sm", className: "w-full min-w-0", "aria-label": "Quiet Details" },
          h(value, null, labels[current])),
        h(popup, { align: "end", alignItemWithTrigger: false },
          ...Object.entries(labels).map(([id, name]) => h(item, { key: id, value: id }, name)))
      )
    ),
  });
}

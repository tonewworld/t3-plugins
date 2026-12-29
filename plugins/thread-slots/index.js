import { flags } from "../options.js";
import { read, subscribe, write } from "../preferences.js";
import { plan, move } from "./layout.js";
import { beginDrag } from "./drag.js";

if (typeof document !== "undefined") {
  document.documentElement.dataset.t3Slots = flags.threadSlots ? "on" : "off";
  if (flags.threadSlots) {
    // The published theme supplies the row outlines. Also ship them with the
    // plugin so that another device or a change of palette keeps usable slots.
    for (const file of ["theme.css", "slots.css"]) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = new URL(file, import.meta.url).href;
      document.head.append(link);
    }
  }
}

const stock = { byKey: new Map(), project: items => items, order: keys => keys };

export function useSlots(R, keys, sections, outlines, scope, folders) {
  const storage = "slots:" + scope;
  const enabled = flags.threadSlots && !folders;
  const raw = R.useSyncExternalStore(subscribe, () => enabled ? read(storage) : null);
  // T3 rebuilds its section map on streaming updates. Cache by membership and
  // order, not by map identity, to preserve memoized props on quiet cards.
  const signature = enabled ? JSON.stringify(keys.filter(key => {
    const section = sections.get(key);
    return (section === "active" || section === "pinned") && !outlines.has(key);
  })) : null;
  const layout = R.useMemo(() => signature === null ? stock :
    plan(JSON.parse(signature), raw, storage), [signature, raw, storage]);
  R.useLayoutEffect(() => {
    if (enabled && layout.snapshot !== raw && read(storage) === raw) {
      write(storage, layout.snapshot);
    }
  }, [enabled, layout, raw, storage]);
  return layout;
}

export function empty(R, item) {
  return R.createElement("li", {
    key: "empty-slot:" + item.index, "data-t3-slot": item.index,
    "data-t3-empty": "", "data-t3-spare": item.spare ? "" : undefined,
    "aria-hidden": true,
  });
}

function assign(source, row) {
  const target = { index: Number(row.dataset.t3Slot), key: row.dataset.threadItem ?? null };
  const raw = read(source.scope);
  const next = move(raw, source, target);
  if (next !== raw) write(source.scope, next);
}

// Keep the original <li>, ref, file drop handlers, row content and T3 actions.
export function card(R, li, props, Sensor) {
  const slot = props.localSlot;
  if (!slot) return li;
  return R.cloneElement(li, {
    "data-t3-slot": slot.index,
    onPointerDown(event) {
      if (event.altKey || event.shiftKey || event.metaKey || event.ctrlKey ||
          props.isRenaming || !event.isPrimary || event.button !== 0 ||
          event.target.closest("button, input, textarea, a, [contenteditable=true]")) {
        return li.props.onPointerDown?.(event);
      }
      beginDrag(event, Sensor, props.localSensor, props.localDragRef, slot, props.thread.title,
        row => assign(slot, row));
    },
    onKeyDown(event) {
      if (props.isRenaming || !event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key) ||
          !event.target.hasAttribute("data-sidebar-row")) return li.props.onKeyDown?.(event);
      event.preventDefault();
      event.stopPropagation();
      const index = slot.index + (event.key === "ArrowUp" ? -1 : 1);
      const target = event.currentTarget.parentElement.querySelector(
        '[data-t3-slot="' + index + '"]:not([inert])');
      if (target) {
        const row = event.currentTarget;
        assign(slot, target);
        row.ownerDocument.defaultView.requestAnimationFrame(() => row.scrollIntoView({ block: "nearest" }));
      }
    },
  });
}

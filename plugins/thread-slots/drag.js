// Use T3's pointer sensor for the movement threshold, click suppression, Escape,
// blur, and unmount. It calls onDrop with the actual release point.
const noop = () => {};
export function beginDrag(event, Sensor, native, dragRef, slot, title, drop) {
  const source = event.currentTarget;
  const list = source.parentElement;
  const doc = source.ownerDocument;
  const win = doc.defaultView;
  const viewport = list.closest('[data-slot="scroll-area-viewport"]');
  let target, ghost, label, frame, point;
  const find = ({ x, y }) => {
    const row = doc.elementFromPoint(x, y)?.closest("[data-t3-slot]");
    return row && row.parentElement === list && !row.inert ? row : null;
  };
  const highlight = row => {
    if (row === target) return;
    target?.removeAttribute("data-t3-target");
    target = row;
    target?.setAttribute("data-t3-target", "");
  };
  const preview = () => {
    const row = find(point);
    highlight(row === source ? null : row);
    label.textContent = target
      ? (target.hasAttribute("data-thread-item") ? "交换到 " : "移到 ") +
        String(Number(target.dataset.t3Slot) + 1).padStart(2, "0")
      : "拖到插槽固定";
    ghost.style.transform = "translate(" + (point.x + 14) + "px," + (point.y + 12) + "px)";
  };
  const scroll = () => {
    frame = null;
    if (!viewport || !source.isConnected) return;
    const { top, bottom } = viewport.getBoundingClientRect();
    if (point.y < top || point.y > bottom) return;
    const speed = Math.max(0, point.y - bottom + 36) - Math.max(0, top + 36 - point.y);
    if (!speed) return;
    const before = viewport.scrollTop;
    viewport.scrollTop += Math.sign(speed) * Math.ceil(Math.abs(speed) / 3);
    if (viewport.scrollTop !== before) {
      preview();
      frame = win.requestAnimationFrame(scroll);
    }
  };

  new Sensor({
    active: slot.key, event: event.nativeEvent,
    onPending: noop, onAbort: noop, onCancel: noop, onEnd: noop, onMove: noop,
    onStart() {
      dragRef.current = slot.key;
      list.setAttribute("data-t3-placing", "");
      source.setAttribute("data-t3-moving", "");
      ghost = doc.createElement("div");
      ghost.setAttribute("data-t3-ghost", "");
      ghost.setAttribute("aria-hidden", "true");
      const caption = doc.createElement("span");
      caption.textContent = title;
      label = doc.createElement("span");
      ghost.append(caption, label);
      doc.body.append(ghost);
    },
    options: {
      distance: native.distance, commitReleasePosition: true, onAttach: native.onAttach,
      onMove(next) {
        point = next;
        // Outside the sidebar, T3 still owns the drag into the composer.
        ghost.hidden = native.onMove(point);
        if (ghost.hidden) {
          highlight(null);
          win.cancelAnimationFrame(frame);
          frame = null;
        } else {
          preview();
          if (frame == null) frame = win.requestAnimationFrame(scroll);
        }
        return true;
      },
      onDrop(point) {
        if (!source.isConnected || source.dataset.threadItem !== slot.key ||
            Number(source.dataset.t3Slot) !== slot.index || native.onDrop(point)) return true;
        const row = find(point);
        if (row && row !== source) drop(row);
        return true;
      },
      onFinish() {
        win.cancelAnimationFrame(frame);
        highlight(null);
        list.removeAttribute("data-t3-placing");
        source.removeAttribute("data-t3-moving");
        ghost?.remove();
        native.onFinish(false);
      },
    },
  });
}
